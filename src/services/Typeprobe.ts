import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Context, Effect, Layer } from "effect";
import {
	type Node,
	type SourceFile,
	SyntaxKind,
	type TypeParameterDeclaration,
} from "typescript/unstable/ast";
import {
	isClassDeclaration,
	isEnumDeclaration,
	isExportDeclaration,
	isFunctionDeclaration,
	isInterfaceDeclaration,
	isMethodDeclaration,
	isMethodSignatureDeclaration,
	isNamedExports,
	isPropertyAccessExpression,
	isTypeAliasDeclaration,
} from "typescript/unstable/ast/is";
import {
	API,
	type Checker,
	DiagnosticCategory,
	type Diagnostic as NativeDiagnostic,
	NodeBuilderFlags,
	type Project,
	SignatureKind,
	type Snapshot,
	SymbolFlags,
	type Symbol as TsSymbol,
	type Type,
	TypeFlags,
	type UnionType,
} from "typescript/unstable/async";
import type { FileSystem } from "typescript/unstable/fs";
import { formatApiExport } from "../core/api-format.ts";
import { nearbyCandidates } from "../core/candidates.ts";
import {
	clearTs6CostCache,
	createTs6CostSession,
	measureTs6PositionCosts,
	type Ts6CostSession,
} from "../core/cost-ts6.ts";
import {
	DTS_EXT_RE,
	findNearestPackageJson,
	readPackageExportMap,
	resolveAuditInputs,
	suggestPackageExports,
} from "../core/entrypoints.ts";
import { lineStarts, offsetForLineColumn, positionAt, stripBom } from "../core/lines.ts";
import { type ParsedTarget, parseTargetArg } from "../core/target.ts";
import { resolveTextColumn } from "../core/text-target.ts";
import {
	collectAuditableDeclarations,
	enclosingCall,
	findNodeAtPosition,
	getNameNode,
	getSymbolKind,
	isTypeReferenceName,
	lookupName,
	nodeNameText,
	tokenAtPosition,
} from "../core/ts7-ast.ts";
import { resolveTs7Executable, runTs7ExtendedDiagnostics } from "../core/ts7-exe.ts";
import { type HoverVerbosityLevel, queryTs7LspHover } from "../core/ts7-lsp.ts";
import { runTs7Trace } from "../core/ts7-trace.ts";
import {
	computeTypeMetrics,
	type ReadabilityRules,
	singleLine,
	sortUnionMembers,
	typeReadabilityIssues,
} from "../core/type-analysis.ts";
import {
	CompilerError,
	DEFAULT_TIMEOUT_HINT,
	FileNotFoundError,
	GitError,
	SymbolNotFoundError,
	TargetParseError,
	TimeoutError,
	type TypeprobeError,
} from "../errors.ts";
import type {
	ApiExport,
	ApiOutput,
	AuditFile,
	AuditOutput,
	AuditSymbol,
	AuditViolation,
	CheckCostBreakdown,
	CompilerInfo,
	CompletionEntry,
	CompletionsOutput,
	CompletionsTargetResult,
	DiffOutput,
	DiffSymbolChange,
	EvalDiagnostic,
	EvalOutput,
	HoverOutput,
	HoverResult,
	ProjectCost,
	TraceOutput,
	TypeCost,
} from "../schema.ts";

const execFileAsync = promisify(execFile);

export interface HoverCommandOptions {
	readonly project?: string;
	readonly full?: boolean;
	readonly verbosity?: HoverVerbosityLevel;
	readonly includeDocs?: boolean;
	readonly sortUnions?: boolean;
	readonly readable?: boolean | ReadabilityRules;
	readonly noAny?: boolean;
	readonly allow?: readonly string[];
	readonly includeCost?: boolean;
	readonly timeoutMs?: number;
}

export type AuditSortMode = "source" | "name" | "cost" | "chars" | "size";

export interface AuditOptions {
	readonly project?: string;
	readonly includeAll?: boolean;
	readonly readable?: boolean;
	readonly noAny?: boolean;
	readonly maxTypeChars?: number;
	readonly maxNodes?: number;
	readonly maxDepth?: number;
	readonly maxInstantiations?: number;
	readonly maxTypes?: number;
	readonly maxTotalInstantiations?: number;
	readonly maxCheckInstantiations?: number;
	readonly includeCost?: boolean;
	readonly includeProjectCost?: boolean;
	readonly allow?: readonly string[];
	readonly sort?: AuditSortMode;
	readonly sortUnions?: boolean;
	readonly full?: boolean;
	readonly timeoutMs?: number;
}

export interface EvalOptions {
	readonly project?: string;
	readonly cwd?: string;
	/** Optional virtual file path (relative to cwd or absolute) where the in-memory snippet is placed so relative imports resolve naturally without touching disk. */
	readonly file?: string;
	readonly full?: boolean;
	readonly readable?: boolean;
	readonly noAny?: boolean;
	readonly allow?: readonly string[];
	readonly includeCost?: boolean;
	readonly sortUnions?: boolean;
	/** Fast single-file isolated mode inheriting tsconfig options without loading tsconfig.include (default: true). */
	readonly isolated?: boolean;
	readonly timeoutMs?: number;
}

export interface DiffOptions {
	readonly baseRef?: string;
	readonly files?: readonly string[];
	readonly project?: string;
	readonly failOnRegressions?: boolean;
	readonly allow?: readonly string[];
	readonly cwd?: string;
	readonly timeoutMs?: number;
}

export interface ApiOptions {
	readonly symbol?: string;
	readonly symbols?: readonly string[];
	readonly grep?: string;
	readonly limit?: number;
	readonly full?: boolean;
	readonly inherited?: boolean;
	readonly includeDocs?: boolean;
	readonly project?: string;
	readonly cwd?: string;
	readonly timeoutMs?: number;
}

export interface CompletionQuery {
	readonly file: string;
	readonly line: number;
	readonly column: number;
	readonly project?: string;
	readonly timeoutMs?: number;
}

export type CompletionCursor = "start" | "end" | number;

export interface TargetCompletionsOptions {
	readonly project?: string;
	readonly cursor?: CompletionCursor;
	readonly contains?: readonly string[];
	readonly timeoutMs?: number;
}

export interface EvalCompletionsOptions {
	readonly project?: string;
	readonly cwd?: string;
	/** Optional virtual file path (relative to cwd or absolute) where the in-memory snippet is placed so relative imports resolve naturally without touching disk. */
	readonly file?: string;
	readonly line?: number;
	readonly column?: number;
	readonly contains?: readonly string[];
	/** Fast single-file isolated mode inheriting tsconfig options without loading tsconfig.include (default: true). */
	readonly isolated?: boolean;
	readonly timeoutMs?: number;
}

export interface TraceOptions {
	readonly project?: string;
	readonly cwd?: string;
	readonly top?: number;
	readonly groupDepth?: number;
	readonly minMs?: number;
	readonly maxCheckMs?: number;
	readonly timeoutMs?: number;
}

export interface TypeprobeShape {
	readonly hover: (
		targets: readonly (string | ParsedTarget)[],
		options?: HoverCommandOptions,
	) => Effect.Effect<HoverOutput, TypeprobeError>;
	readonly audit: (
		inputs: readonly string[],
		options?: AuditOptions,
	) => Effect.Effect<AuditOutput, TypeprobeError>;
	readonly diff: (options?: DiffOptions) => Effect.Effect<DiffOutput, TypeprobeError>;
	readonly api: (
		specifierOrFile: string,
		options?: ApiOptions,
	) => Effect.Effect<ApiOutput, TypeprobeError>;
	readonly evalCode: (
		code: string,
		options?: EvalOptions,
	) => Effect.Effect<EvalOutput, TypeprobeError>;
	readonly completions: (
		query: CompletionQuery,
	) => Effect.Effect<readonly CompletionEntry[], TypeprobeError>;
	readonly completionsAtTargets: (
		targets: readonly (string | ParsedTarget)[],
		options?: TargetCompletionsOptions,
	) => Effect.Effect<CompletionsOutput, TypeprobeError>;
	readonly evalCompletions: (
		code: string,
		options?: EvalCompletionsOptions,
	) => Effect.Effect<CompletionsOutput, TypeprobeError>;
	readonly projectCost: (options?: {
		readonly project?: string;
		readonly file?: string;
		readonly cwd?: string;
		readonly timeoutMs?: number;
	}) => Effect.Effect<ProjectCost, TypeprobeError>;
	readonly trace: (options?: TraceOptions) => Effect.Effect<TraceOutput, TypeprobeError>;
}

export class Typeprobe extends Context.Service<Typeprobe, TypeprobeShape>()(
	"typeprobe/Typeprobe",
) {}

// ------------------------------------------------------------------ TS7 Session

interface ResolvedProjectRef {
	readonly key: string;
	readonly root: string;
	readonly projectFile?: string;
}

function normPathKey(p: string): string {
	const resolved = path.resolve(p).replace(/\\/g, "/");
	return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function canonicalPathKey(p: string): string {
	let resolved = path.resolve(p);
	try {
		resolved =
			typeof fs.realpathSync.native === "function"
				? fs.realpathSync.native(resolved)
				: fs.realpathSync(resolved);
	} catch {
		// Keep resolved path for virtual or inaccessible files
	}
	return normPathKey(resolved);
}

function findNearestTsconfig(startDir: string): string | undefined {
	let current = path.resolve(startDir);
	for (;;) {
		const candidate = path.join(current, "tsconfig.json");
		if (fs.existsSync(candidate)) return candidate;
		const parent = path.dirname(current);
		if (parent === current) return undefined;
		current = parent;
	}
}

function resolveProjectRef(fileOrDir: string, project?: string): ResolvedProjectRef {
	if (project) {
		const resolved = path.resolve(process.cwd(), project);
		if (!fs.existsSync(resolved)) {
			throw new FileNotFoundError({
				file: resolved,
				message: `TypeScript project not found: ${resolved}`,
				hint: "Pass -p/--project as a path to tsconfig.json or its directory.",
			});
		}
		const projectFile = fs.statSync(resolved).isDirectory()
			? path.join(resolved, "tsconfig.json")
			: resolved;
		if (!fs.existsSync(projectFile)) {
			throw new FileNotFoundError({
				file: projectFile,
				message: `TypeScript config not found: ${projectFile}`,
				hint: "Pass a directory containing tsconfig.json or the config file path directly.",
			});
		}
		const root = path.dirname(projectFile);
		return { key: normPathKey(projectFile), root, projectFile };
	}

	const startDir =
		fs.existsSync(fileOrDir) && fs.statSync(fileOrDir).isDirectory()
			? fileOrDir
			: path.dirname(fileOrDir);
	const tsconfig = findNearestTsconfig(startDir);
	if (tsconfig) {
		return { key: normPathKey(tsconfig), root: path.dirname(tsconfig), projectFile: tsconfig };
	}
	const root = path.resolve(startDir);
	return { key: normPathKey(root), root };
}

class Ts7Session {
	readonly compiler: CompilerInfo;
	readonly root: string;
	readonly projectFile?: string;
	private readonly api: API;
	private snapshot: Snapshot | undefined;
	private readonly fileTexts = new Map<string, string>();
	private readonly virtualReads?: (fileName: string) => string | null | undefined;
	private queue: Promise<void> = Promise.resolve();

	constructor(
		compiler: CompilerInfo,
		root: string,
		projectFile?: string,
		virtualFs?: FileSystem,
	) {
		this.compiler = compiler;
		this.root = root;
		this.projectFile = projectFile;
		this.virtualReads = virtualFs?.readFile;
		this.api = new API({
			tsserverPath: compiler.exePath,
			cwd: root,
			...(virtualFs ? { fs: virtualFs } : {}),
		});
	}

	private setProcessRef(active: boolean): void {
		const client = Reflect.get(this.api, "client") as
			| {
					process?: {
						ref?: () => void;
						unref?: () => void;
						stdin?: { ref?: () => void; unref?: () => void };
						stdout?: { ref?: () => void; unref?: () => void };
					};
			  }
			| undefined;
		const child = client?.process;
		if (!child) return;
		const fn = active ? "ref" : "unref";
		child[fn]?.();
		child.stdin?.[fn]?.();
		child.stdout?.[fn]?.();
	}

	run<T>(files: readonly string[], operation: (snapshot: Snapshot) => Promise<T>): Promise<T> {
		const exec = this.queue.then(async () => {
			this.setProcessRef(true);
			try {
				await this.ensureFilesOpen(files);
				return await operation(this.snapshot!);
			} finally {
				this.setProcessRef(false);
			}
		});
		this.queue = exec.then(
			() => undefined,
			() => undefined,
		);
		return exec;
	}

	private readCurrentText(file: string): string | null {
		if (this.virtualReads) {
			const v = this.virtualReads(file);
			if (v !== undefined) return v;
		}
		if (!fs.existsSync(file)) return null;
		return fs.readFileSync(file, "utf8");
	}

	private async ensureFilesOpen(files: readonly string[]): Promise<void> {
		const toOpen: string[] = [];
		const changed: string[] = [];

		for (const file of files) {
			const text = this.readCurrentText(file);
			if (text === null) continue;
			const prev = this.fileTexts.get(file);
			if (prev === undefined) {
				toOpen.push(file);
				this.fileTexts.set(file, text);
			} else if (prev !== text) {
				changed.push(file);
				this.fileTexts.set(file, text);
			}
		}

		if (!this.snapshot || toOpen.length > 0 || changed.length > 0) {
			const prevSnap = this.snapshot;
			this.snapshot = await this.api.updateSnapshot({
				...(toOpen.length > 0 ? { openFiles: toOpen } : {}),
				...(!prevSnap && this.projectFile ? { openProjects: [this.projectFile] } : {}),
				...(changed.length > 0 ? { fileChanges: { changed } } : {}),
			});
			await prevSnap?.dispose();
		}
	}

	async getProjectAndSource(
		snapshot: Snapshot,
		file: string,
	): Promise<{ readonly project: Project; readonly sourceFile: SourceFile }> {
		let project = this.projectFile ? snapshot.getProject(this.projectFile) : undefined;
		let sourceFile = project ? await project.program.getSourceFile(file) : undefined;

		if (!project || !sourceFile) {
			const fallbackProject = await snapshot.getDefaultProjectForFile(file);
			if (fallbackProject) {
				const fallbackSf = await fallbackProject.program.getSourceFile(file);
				if (fallbackSf) {
					project = fallbackProject;
					sourceFile = fallbackSf;
				}
			}
		}

		if (!project || !sourceFile) {
			throw new CompilerError({
				message: `Could not load ${file} into a TypeScript 7 program.`,
				hint: this.projectFile
					? `Verify ${this.projectFile} includes ${file}, or omit -p/--project.`
					: "Verify the file exists and is valid TypeScript.",
			});
		}
		return { project, sourceFile };
	}

	forceKill(): void {
		this.snapshot = undefined;
		this.fileTexts.clear();
		const client = Reflect.get(this.api, "client") as
			| {
					process?: {
						pid?: number;
						kill?: (signal?: NodeJS.Signals | number) => boolean;
						unref?: () => void;
						stdin?: {
							on?: (ev: string, fn: () => void) => void;
							destroy?: () => void;
							unref?: () => void;
						};
						stdout?: {
							on?: (ev: string, fn: () => void) => void;
							destroy?: () => void;
							unref?: () => void;
						};
						stderr?: {
							on?: (ev: string, fn: () => void) => void;
							destroy?: () => void;
							unref?: () => void;
						};
					};
					socket?: {
						on?: (ev: string, fn: () => void) => void;
						destroy?: () => void;
					};
					connection?: {
						dispose?: () => void;
					};
			  }
			| undefined;
		const child = client?.process;
		try {
			child?.stdin?.on?.("error", () => undefined);
			child?.stdout?.on?.("error", () => undefined);
			child?.stderr?.on?.("error", () => undefined);
			client?.socket?.on?.("error", () => undefined);
		} catch {
			// Best-effort
		}
		if (child) {
			try {
				child.kill?.("SIGKILL");
			} catch {
				try {
					child.kill?.();
				} catch {
					// Already exited
				}
			}
			child.unref?.();
		}
		try {
			client?.connection?.dispose?.();
			child?.stdin?.destroy?.();
			child?.stdout?.destroy?.();
			child?.stderr?.destroy?.();
			client?.socket?.destroy?.();
		} catch {
			// Best-effort stream teardown
		}
	}

	async close(): Promise<void> {
		await this.queue;
		const snap = this.snapshot;
		this.snapshot = undefined;
		this.fileTexts.clear();
		try {
			await snap?.dispose();
		} catch {
			// Best-effort
		}
		try {
			await this.api.close();
		} catch {
			// Best-effort
		}
	}
}

interface OperationDeadline {
	readonly operation: string;
	readonly timeoutMs: number;
	readonly expiresAt: number;
	readonly onTimeout: (fn: () => void) => () => void;
	readonly remainingMs: () => number;
	readonly throwIfExpired: () => void;
	readonly race: <T>(promise: Promise<T>) => Promise<T>;
}

function createOperationDeadline(
	operation: string,
	timeoutMs: number | undefined,
): OperationDeadline | undefined {
	if (timeoutMs === undefined || timeoutMs <= 0) return undefined;
	const expiresAt = Date.now() + timeoutMs;
	const cleanups = new Set<() => void>();
	const sec = Math.max(0.1, Math.round((timeoutMs / 1000) * 10) / 10);
	const toError = () =>
		new TimeoutError({
			operation,
			timeoutSeconds: sec,
			message: `Type-check timed out after ${sec}s during ${operation} — likely combinatorial/union explosion in a candidate type.`,
			hint: DEFAULT_TIMEOUT_HINT,
		});
	const fireCleanups = () => {
		for (const fn of cleanups) {
			try {
				fn();
			} catch {
				// Best-effort cleanup
			}
		}
		cleanups.clear();
	};
	return {
		operation,
		timeoutMs,
		expiresAt,
		onTimeout(fn) {
			cleanups.add(fn);
			return () => {
				cleanups.delete(fn);
			};
		},
		remainingMs() {
			return Math.max(1, expiresAt - Date.now());
		},
		throwIfExpired() {
			if (Date.now() >= expiresAt) {
				fireCleanups();
				throw toError();
			}
		},
		race<T>(promise: Promise<T>): Promise<T> {
			const remaining = expiresAt - Date.now();
			if (remaining <= 0) {
				fireCleanups();
				void promise.catch(() => undefined);
				return Promise.reject(toError());
			}
			return new Promise<T>((resolve, reject) => {
				let settled = false;
				const timer = setTimeout(() => {
					if (settled) return;
					settled = true;
					fireCleanups();
					reject(toError());
				}, remaining);
				promise.then(
					(val) => {
						if (settled) return;
						settled = true;
						clearTimeout(timer);
						resolve(val);
					},
					(err) => {
						if (settled) return;
						settled = true;
						clearTimeout(timer);
						reject(err);
					},
				);
			});
		},
	};
}

/**
 * Build an in-memory virtual FS for `eval` / `eval --completions`.
 * When `isolated` is true, creates a virtual single-file tsconfig extending the
 * target `tsconfig.json` (inheriting all `compilerOptions`, `paths`, `customConditions`,
 * `extends`, and `node_modules`) while setting `files: [evalFileName], include: []`
 * so unrelated project files are NOT loaded.
 */
function createEvalVirtualFs(
	ref: ResolvedProjectRef,
	evalFileOrName: string,
	code: string,
	isolated: boolean,
	configFileName = "__typeprobe_eval_tsconfig__.json",
): {
	readonly evalFile: string;
	readonly effectiveProjectFile?: string;
	readonly virtualFs: FileSystem;
} {
	const evalFile = path.isAbsolute(evalFileOrName)
		? path.resolve(evalFileOrName)
		: path.join(ref.root, evalFileOrName);
	const evalKey = normPathKey(evalFile);
	const evalDir = path.dirname(evalFile);
	const evalDirKey = normPathKey(evalDir);
	const evalBaseName = path.basename(evalFile);
	const rootKey = normPathKey(ref.root);

	const relFromRoot = path.relative(ref.root, evalFile).replace(/\\/g, "/");
	const evalConfigSpec = path.isAbsolute(relFromRoot)
		? evalFile.replace(/\\/g, "/")
		: relFromRoot;

	// Track virtual directories (when evalFile is placed inside a directory that does not yet exist on disk)
	const virtualDirs = new Set<string>();
	const virtualChildDirs = new Map<string, Set<string>>();
	let curDir = evalDir;
	while (!fs.existsSync(curDir)) {
		virtualDirs.add(normPathKey(curDir));
		const parentDir = path.dirname(curDir);
		if (parentDir === curDir) break;
		const parentKey = normPathKey(parentDir);
		const children = virtualChildDirs.get(parentKey) ?? new Set<string>();
		children.add(path.basename(curDir));
		virtualChildDirs.set(parentKey, children);
		curDir = parentDir;
	}

	let effectiveProjectFile = ref.projectFile;
	let overlayConfigKey: string | undefined;
	let overlayConfigContent: string | undefined;
	let virtualConfigFileName: string | undefined;

	if (isolated) {
		virtualConfigFileName = configFileName;
		const virtualConfigPath = path.join(ref.root, virtualConfigFileName);
		effectiveProjectFile = virtualConfigPath;
		overlayConfigKey = normPathKey(virtualConfigPath);
		if (ref.projectFile && fs.existsSync(ref.projectFile)) {
			const baseName = path.basename(ref.projectFile);
			overlayConfigContent = JSON.stringify(
				{
					extends: `./${baseName}`,
					compilerOptions: {
						noEmit: true,
						composite: false,
						incremental: false,
						skipLibCheck: true,
					},
					files: [evalConfigSpec],
					include: [],
					exclude: [],
					references: [],
				},
				null,
				2,
			);
		} else {
			overlayConfigContent = JSON.stringify(
				{
					compilerOptions: {
						target: "ESNext",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
						skipLibCheck: true,
						allowImportingTsExtensions: true,
					},
					files: [evalConfigSpec],
				},
				null,
				2,
			);
		}
	} else if (ref.projectFile && fs.existsSync(ref.projectFile)) {
		overlayConfigKey = normPathKey(ref.projectFile);
		overlayConfigContent = patchTsconfigInclude(
			fs.readFileSync(ref.projectFile, "utf8"),
			evalConfigSpec,
		);
	}

	const virtualFs: FileSystem = {
		fileExists: (fileName) => {
			const k = normPathKey(fileName);
			if (k === evalKey) return true;
			if (virtualConfigFileName && overlayConfigKey && k === overlayConfigKey) return true;
			return undefined;
		},
		directoryExists: (dirName) => {
			const k = normPathKey(dirName);
			if (virtualDirs.has(k)) return true;
			return undefined;
		},
		readFile: (fileName) => {
			const k = normPathKey(fileName);
			if (k === evalKey) return code;
			if (overlayConfigKey && k === overlayConfigKey && overlayConfigContent !== undefined) {
				return overlayConfigContent;
			}
			return undefined;
		},
		realpath: (fileName) => {
			const k = normPathKey(fileName);
			if (
				k === evalKey ||
				(overlayConfigKey && k === overlayConfigKey) ||
				virtualDirs.has(k)
			) {
				return path.resolve(fileName);
			}
			return undefined;
		},
		getAccessibleEntries: (dirName) => {
			const k = normPathKey(dirName);
			const extraChildren = virtualChildDirs.get(k);
			const isRoot = k === rootKey;
			const isEvalDir = k === evalDirKey;
			if (!isRoot && !isEvalDir && !extraChildren && !virtualDirs.has(k)) {
				return undefined;
			}
			let files: string[] = [];
			let directories: string[] = [];
			try {
				const entries = fs.readdirSync(dirName, { withFileTypes: true });
				files = entries.filter((e) => e.isFile()).map((e) => e.name);
				directories = entries.filter((e) => e.isDirectory()).map((e) => e.name);
			} catch {
				// Purely virtual directory
			}
			if (isEvalDir && !files.includes(evalBaseName)) {
				files.push(evalBaseName);
			}
			if (isRoot && virtualConfigFileName && !files.includes(virtualConfigFileName)) {
				files.push(virtualConfigFileName);
			}
			if (extraChildren) {
				for (const childDir of extraChildren) {
					if (!directories.includes(childDir)) directories.push(childDir);
				}
			}
			return { files, directories };
		},
	};

	return { evalFile, effectiveProjectFile, virtualFs };
}

// ------------------------------------------------------------------ Type Formatting

async function formatSignature(
	project: Project,
	signature: Awaited<ReturnType<Checker["getSignaturesOfType"]>>[number],
	flags: number,
	enclosingDeclaration?: Node,
): Promise<string> {
	const decl = await project.checker.signatureToSignatureDeclaration(
		signature,
		SyntaxKind.CallSignature,
		enclosingDeclaration,
		flags,
	);
	if (!decl) return "";
	const printed = await project.emitter.printNode(decl);
	return singleLine(printed).replace(/;$/, "");
}

async function formatTypeParams(
	project: Project,
	node: Node,
	flags: number,
	enclosingDeclaration?: Node,
): Promise<string> {
	const params = (
		node as Node & { readonly typeParameters?: readonly TypeParameterDeclaration[] }
	).typeParameters;
	if (!params?.length) return "";
	const scope = enclosingDeclaration ?? node;
	const parts = await Promise.all(
		params.map(async (param) => {
			const name = param.name.text;
			let out = name;
			if (param.constraint) {
				const t = await project.checker.getTypeFromTypeNode(param.constraint);
				if (t && !t.isErrorType()) {
					out += ` extends ${singleLine(await project.checker.typeToString(t, scope, flags))}`;
				}
			}
			if (param.defaultType) {
				const t = await project.checker.getTypeFromTypeNode(param.defaultType);
				if (t && !t.isErrorType()) {
					out += ` = ${singleLine(await project.checker.typeToString(t, scope, flags))}`;
				}
			}
			return out;
		}),
	);
	return `<${parts.join(", ")}>`;
}

async function formatInterfaceBody(
	project: Project,
	declType: Type,
	flags: number,
	enclosingDeclaration?: Node,
	maxProps = 40,
): Promise<string> {
	const { checker } = project;
	const props = await checker.getPropertiesOfType(declType);
	const indexInfos = await checker.getIndexInfosOfType(declType);
	const callSigs = await checker.getSignaturesOfType(declType, SignatureKind.Call);

	const members: string[] = [];
	for (const idx of indexInfos) {
		const ro = idx.isReadonly ? "readonly " : "";
		const k = singleLine(await checker.typeToString(idx.keyType, enclosingDeclaration, flags));
		const v = singleLine(
			await checker.typeToString(idx.valueType, enclosingDeclaration, flags),
		);
		members.push(`${ro}[key: ${k}]: ${v}`);
	}
	for (const sig of callSigs) {
		members.push(await formatSignature(project, sig, flags, enclosingDeclaration));
	}

	const limit =
		(flags & NodeBuilderFlags.NoTruncation) !== 0
			? props.length
			: Math.min(props.length, maxProps);
	for (let i = 0; i < limit; i++) {
		const prop = props[i]!;
		const propType = await checker.getTypeOfSymbol(prop);
		const optional = (prop.flags & SymbolFlags.Optional) !== 0 ? "?" : "";
		let readonlyPrefix = "";
		const decl = await prop.valueDeclaration?.resolve();
		if (decl) {
			const mods = (decl as Node & { readonly modifiers?: readonly Node[] }).modifiers;
			if (mods?.some((m) => m.kind === SyntaxKind.ReadonlyKeyword)) {
				readonlyPrefix = "readonly ";
			}
		}
		const typeStr = propType
			? singleLine(await checker.typeToString(propType, enclosingDeclaration, flags))
			: "unknown";
		const propName = prop.name.replace(/^__@([^@]+)@\d+$/, "[$1]");
		members.push(`${readonlyPrefix}${propName}${optional}: ${typeStr}`);
	}
	if (props.length > limit) {
		members.push(`... ${props.length - limit} more ...`);
	}
	return members.length === 0 ? "{}" : `{ ${members.join("; ")} }`;
}

async function formatClassSummary(
	project: Project,
	name: string,
	typeParamsStr: string,
	declType: Type,
	flags: number,
	enclosingDeclaration?: Node,
): Promise<string> {
	const bases = declType.isClassOrInterface() ? await project.checker.getBaseTypes(declType) : [];
	const baseStrs = await Promise.all(
		bases.map(async (b) =>
			singleLine(await project.checker.typeToString(b, enclosingDeclaration, flags)),
		),
	);
	const extendsClause = baseStrs.length > 0 ? ` extends ${baseStrs.join(", ")}` : "";
	return `class ${name}${typeParamsStr}${extendsClause}`;
}

async function countUnionMembers(type: Type): Promise<number | undefined> {
	if (!(type.flags & TypeFlags.Union) || type.flags & TypeFlags.Boolean) return undefined;
	const members = await (type as UnionType).getTypes();
	let count = members.length;
	const booleans = members.filter((m) => m.flags & TypeFlags.BooleanLiteral);
	if (booleans.length >= 2) count -= 1;
	return count > 1 ? count : undefined;
}

async function hoveredTypeAt(
	project: Project,
	sourceFile: SourceFile,
	file: string,
	position: number,
): Promise<Type | undefined> {
	const { checker } = project;
	const [type, symbol] = await Promise.all([
		checker.getTypeAtPosition(file, position),
		checker.getSymbolAtPosition(file, position),
	]);
	const token = tokenAtPosition(sourceFile, position);
	if (symbol && token && isTypeReferenceName(token)) {
		return checker.getDeclaredTypeOfSymbol(symbol);
	}
	if (
		symbol &&
		(symbol.flags & SymbolFlags.Property) !== 0 &&
		(symbol.flags & SymbolFlags.Optional) !== 0 &&
		token
	) {
		return checker.getTypeOfSymbolAtLocation(symbol, token);
	}
	return type;
}

async function resolveNodeHover(
	project: Project,
	sourceFile: SourceFile,
	file: string,
	position: number,
	line: number,
	column: number,
	options: {
		readonly full: boolean;
		readonly includeDocs: boolean;
		readonly sortUnions: boolean;
		readonly expandInterfaces: boolean;
	},
): Promise<HoverResult> {
	const { checker } = project;
	const flags =
		(options.full ? NodeBuilderFlags.NoTruncation : NodeBuilderFlags.None) |
		NodeBuilderFlags.UseAliasDefinedOutsideCurrentScope;

	const node = findNodeAtPosition(sourceFile, position);
	const enclosingDeclaration = node ?? sourceFile;
	const typeText = async (t: Type, extra = 0) =>
		singleLine(await checker.typeToString(t, enclosingDeclaration, flags | extra));
	const type = await hoveredTypeAt(project, sourceFile, file, position);
	const symbol = await checker.getSymbolAtPosition(file, position);

	if (!type && !symbol) {
		throw new SymbolNotFoundError({
			file,
			line,
			column,
			message: `No symbol found at ${file}:${line}:${column}.`,
			candidates: nearbyCandidates(file, { line }),
			hint: "Move the cursor onto an identifier, declaration name, or call expression.",
		});
	}

	let kind = node ? getSymbolKind(node) : "symbol";
	if (node && (kind === "identifier" || isPropertyAccessExpression(node)) && symbol) {
		let targetSym = symbol;
		if (targetSym.flags & SymbolFlags.Alias) {
			const aliased = await checker.getAliasedSymbol(targetSym);
			if (!(await checker.isUnknownSymbol(aliased))) targetSym = aliased;
		}
		const handle = targetSym.valueDeclaration ?? targetSym.declarations[0];
		const decl = handle ? await handle.resolve() : undefined;
		if (decl) {
			const declKind = getSymbolKind(decl);
			if (declKind !== "symbol" && declKind !== "identifier") kind = declKind;
		}
	}

	const name = nodeNameText(node) ?? symbol?.name;
	let documentation: string | undefined;
	if (options.includeDocs && symbol) {
		const doc = await checker.getDocumentationCommentOfSymbol(symbol);
		if (doc) documentation = doc;
	}

	let signature = "";
	let returnType: string | undefined;
	let overloads: string[] | undefined;
	let unionCount: number | undefined;

	if (node && isTypeAliasDeclaration(node)) {
		const declType = symbol ? await checker.getDeclaredTypeOfSymbol(symbol) : type;
		const params = await formatTypeParams(project, node, flags, enclosingDeclaration);
		const expanded = declType
			? await typeText(declType, NodeBuilderFlags.InTypeAlias)
			: "unknown";
		signature = `type ${node.name.text}${params} = ${expanded}`;
		if (declType) unionCount = await countUnionMembers(declType);
	} else if (node && isInterfaceDeclaration(node)) {
		const declType = symbol ? await checker.getDeclaredTypeOfSymbol(symbol) : type;
		const params = await formatTypeParams(project, node, flags, enclosingDeclaration);
		if (options.expandInterfaces && declType && !declType.isErrorType()) {
			const body = await formatInterfaceBody(project, declType, flags, enclosingDeclaration);
			signature = `interface ${node.name.text}${params} ${body}`;
		} else {
			signature = `interface ${node.name.text}${params}`;
		}
	} else if (node && isClassDeclaration(node) && node.name) {
		const declType = symbol ? await checker.getDeclaredTypeOfSymbol(symbol) : type;
		const params = await formatTypeParams(project, node, flags, enclosingDeclaration);
		if (declType && !declType.isErrorType()) {
			signature = await formatClassSummary(
				project,
				node.name.text,
				params,
				declType,
				flags,
				enclosingDeclaration,
			);
		} else {
			signature = `class ${node.name.text}${params}`;
		}
	} else if (node && isEnumDeclaration(node)) {
		const members = node.members.map((m) => nodeNameText(m) ?? "?").join(", ");
		signature = `enum ${node.name.text} { ${members} }`;
	} else if (node && enclosingCall(node) && kind === "call") {
		const call = enclosingCall(node)!;
		const resolvedSig = await checker.getResolvedSignature(call);
		if (symbol) {
			const calleeType = await checker.getTypeOfSymbol(symbol);
			if (calleeType) {
				const sigs = await checker.getSignaturesOfType(calleeType, SignatureKind.Call);
				if (sigs.length > 1) {
					overloads = await Promise.all(
						sigs.map((s) => formatSignature(project, s, flags, enclosingDeclaration)),
					);
				}
			}
		}
		if (resolvedSig) {
			signature = await formatSignature(
				project,
				resolvedSig,
				flags | NodeBuilderFlags.WriteTypeArgumentsOfSignature,
				enclosingDeclaration,
			);
			const ret = await checker.getReturnTypeOfSignature(resolvedSig);
			if (ret) returnType = await typeText(ret);
		} else if (type) {
			signature = await typeText(type);
		}
	} else if (
		node &&
		(isFunctionDeclaration(node) ||
			isMethodDeclaration(node) ||
			isMethodSignatureDeclaration(node))
	) {
		const sig = await checker.getSignatureFromDeclaration(node);
		if (sig) {
			signature = await formatSignature(project, sig, flags, enclosingDeclaration);
			const ret = await checker.getReturnTypeOfSignature(sig);
			if (ret) returnType = await typeText(ret);
		}
		if (type) {
			const sigs = await checker.getSignaturesOfType(type, SignatureKind.Call);
			if (sigs.length > 1) {
				overloads = await Promise.all(
					sigs.map((s) => formatSignature(project, s, flags, enclosingDeclaration)),
				);
			}
		}
		if (!signature && type) signature = await typeText(type);
	} else if (type) {
		signature = await typeText(type);
		const sigs = await checker.getSignaturesOfType(type, SignatureKind.Call);
		if (sigs.length === 1 && (await checker.getPropertiesOfType(type)).length === 0) {
			const ret = await checker.getReturnTypeOfSignature(sigs[0]!);
			if (ret) returnType = await typeText(ret);
		} else if (sigs.length > 1) {
			overloads = await Promise.all(
				sigs.map((s) => formatSignature(project, s, flags, enclosingDeclaration)),
			);
		}
		unionCount = await countUnionMembers(type);
	} else if (symbol) {
		const symType = await checker.getTypeOfSymbol(symbol);
		signature = symType ? await typeText(symType) : symbol.name;
	}

	if (options.sortUnions) {
		signature = sortUnionMembers(signature);
		if (returnType) returnType = sortUnionMembers(returnType);
		if (overloads) overloads = overloads.map(sortUnionMembers);
	}

	return {
		file,
		signature,
		...(returnType ? { returnType } : {}),
		line,
		column,
		kind,
		...(name ? { name } : {}),
		...(documentation ? { documentation } : {}),
		...(overloads ? { overloads } : {}),
		...(unionCount !== undefined ? { unionMembers: unionCount } : {}),
	};
}

function findSpecifierSuggestions(startDir: string, specifier: string): string[] {
	const parts = specifier.split("/");
	const pkgName =
		specifier.startsWith("@") && parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0];
	if (!pkgName) return [];

	// 1. Check current project's own package.json if its name matches
	const selfPkg = findNearestPackageJson(startDir);
	if (selfPkg) {
		const info = readPackageExportMap(selfPkg);
		if (info.name === pkgName) {
			return suggestPackageExports(selfPkg, specifier, { prefixName: pkgName });
		}
	}

	// 2. Walk ancestors for node_modules/<pkgName>/package.json
	let current = path.resolve(startDir);
	for (;;) {
		const candidate = path.join(current, "node_modules", ...pkgName.split("/"), "package.json");
		if (fs.existsSync(candidate)) {
			return suggestPackageExports(candidate, specifier, { prefixName: pkgName });
		}
		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}
	return [];
}

function flattenNativeDiag(diag: NativeDiagnostic, depth = 0): string {
	const indent = depth > 0 ? `\n${"  ".repeat(depth)}` : "";
	return `${indent}${diag.text}${(diag.messageChain ?? [])
		.map((next) => flattenNativeDiag(next, depth + 1))
		.join("")}`;
}

function mapDiagCategory(category: DiagnosticCategory): EvalDiagnostic["category"] {
	switch (category) {
		case DiagnosticCategory.Error:
			return "error";
		case DiagnosticCategory.Warning:
			return "warning";
		case DiagnosticCategory.Suggestion:
			return "suggestion";
		default:
			return "message";
	}
}

/**
 * Patch a tsconfig.json text in-memory so a virtual root file (`__typeprobe_eval__.ts`)
 * is included in the real configured project (preserving `strict`, `paths`, `customConditions`,
 * `allowImportingTsExtensions`, `types`, etc.) without mutating disk.
 */
function patchTsconfigInclude(rawConfig: string, virtualFileName: string): string {
	try {
		// Strip single-line and block comments safely outside strings before JSON.parse
		const stripped = rawConfig.replace(
			/("(?:\\.|[^"\\])*")|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
			(m, str) => (str ? m : ""),
		);
		const cleaned = stripped.replace(/,\s*([}\]])/g, "$1");
		const parsed = JSON.parse(cleaned) as Record<string, unknown>;
		if (Array.isArray(parsed.files)) {
			if (!parsed.files.includes(virtualFileName)) {
				parsed.files = [...parsed.files, virtualFileName];
			}
		} else if (Array.isArray(parsed.include)) {
			if (!parsed.include.includes(virtualFileName)) {
				parsed.include = [...parsed.include, virtualFileName];
			}
		}
		return JSON.stringify(parsed, null, 2);
	} catch {
		return rawConfig;
	}
}

// ------------------------------------------------------------------ Service Implementation

function assertExistingFile(file: string, cwd: string = process.cwd()): string {
	const abs = path.resolve(cwd, file);
	let stats: fs.Stats;
	try {
		stats = fs.statSync(abs);
	} catch {
		throw new FileNotFoundError({
			file: abs,
			message: `File not found: ${abs}`,
			hint: "Check that the file path exists relative to the current directory.",
		});
	}
	if (!stats.isFile()) {
		throw new FileNotFoundError({
			file: abs,
			message: `Not a file: ${abs} is a ${stats.isDirectory() ? "directory" : "special file"}.`,
			hint: "Pass a TypeScript source file path.",
		});
	}
	return abs;
}

async function runGit(cwd: string, args: readonly string[]): Promise<string> {
	try {
		const { stdout } = await execFileAsync("git", [...args], {
			cwd,
			maxBuffer: 16 * 1024 * 1024,
		});
		return stdout;
	} catch (err: unknown) {
		const e = err as { stderr?: string; message?: string };
		throw new GitError({
			message: `git ${args.join(" ")} failed: ${e.stderr?.trim() || e.message || String(err)}`,
			hint: "Run `typeprobe diff` inside a git repository and ensure the base ref exists.",
			cause: err,
		});
	}
}

async function isValidGitRef(repoRoot: string, ref: string): Promise<boolean> {
	try {
		await execFileAsync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{tree}`], {
			cwd: repoRoot,
			maxBuffer: 1024 * 1024,
		});
		return true;
	} catch {
		return false;
	}
}

async function gitObjectType(
	repoRoot: string,
	ref: string,
	rel: string,
): Promise<"blob" | "tree" | null> {
	try {
		const { stdout } = await execFileAsync("git", ["cat-file", "-t", `${ref}:${rel}`], {
			cwd: repoRoot,
			maxBuffer: 1024 * 1024,
		});
		const kind = stdout.trim();
		return kind === "blob" || kind === "tree" ? kind : null;
	} catch {
		return null;
	}
}

export function makeTypeprobeService(): {
	readonly service: TypeprobeShape;
	readonly close: () => Promise<void>;
} {
	const sessions = new Map<string, Ts7Session>();

	const getSession = (fileOrDir: string, project?: string): Ts7Session => {
		const ref = resolveProjectRef(fileOrDir, project);
		const compiler = resolveTs7Executable(ref.root);
		const key = `${compiler.exePath}\0${ref.key}`;
		let session = sessions.get(key);
		if (!session) {
			session = new Ts7Session(compiler, ref.root, ref.projectFile);
			sessions.set(key, session);
		}
		return session;
	};

	const evictAndKillSession = (target: Ts7Session): void => {
		for (const [k, s] of sessions) {
			if (s === target) {
				sessions.delete(k);
				break;
			}
		}
		target.forceKill();
	};

	const runWithSessionDeadline = async <T>(
		session: Ts7Session,
		files: readonly string[],
		operation: (snapshot: Snapshot) => Promise<T>,
		deadline: OperationDeadline | undefined,
		pooled: boolean,
	): Promise<T> => {
		if (!deadline) {
			return session.run(files, operation);
		}
		deadline.throwIfExpired();
		const removeCleanup = deadline.onTimeout(() => {
			if (pooled) {
				evictAndKillSession(session);
			} else {
				session.forceKill();
			}
		});
		try {
			return await deadline.race(session.run(files, operation));
		} finally {
			removeCleanup();
		}
	};

	const close = async (): Promise<void> => {
		const active = [...sessions.values()];
		sessions.clear();
		await Promise.all(active.map((s) => s.close()));
	};

	const wrapPromise = <A>(fn: () => Promise<A>): Effect.Effect<A, TypeprobeError> =>
		Effect.tryPromise({
			try: fn,
			catch: (err) => {
				if (
					typeof err === "object" &&
					err !== null &&
					"_tag" in err &&
					typeof (err as { _tag: unknown })._tag === "string"
				) {
					return err as TypeprobeError;
				}
				return new CompilerError({
					message: err instanceof Error ? err.message : String(err),
					hint: "Check the TypeScript file and tsconfig.json, or re-run with --format json for details.",
					cause: err,
				});
			},
		});

	const hoverImpl = async (
		rawTargets: readonly (string | ParsedTarget)[],
		options: HoverCommandOptions = {},
	): Promise<HoverOutput> => {
		const deadline = createOperationDeadline("hover", options.timeoutMs);
		const parsedTargets = rawTargets.map((t) =>
			typeof t === "string"
				? { raw: t, parsed: parseTargetArg(t) }
				: { raw: undefined, parsed: t },
		);

		const absFiles = parsedTargets.map((t) => assertExistingFile(t.parsed.file));
		const firstSession = getSession(absFiles[0]!, options.project);

		// Group indices by session so all targets in one project share one snapshot update!
		const bySession = new Map<Ts7Session, number[]>();
		for (let i = 0; i < parsedTargets.length; i++) {
			const session = getSession(absFiles[i]!, options.project);
			const list = bySession.get(session) ?? [];
			list.push(i);
			bySession.set(session, list);
		}

		const results = new Array<HoverResult>(parsedTargets.length);
		const baseReadabilityRules: ReadabilityRules =
			typeof options.readable === "object" ? options.readable : {};
		const mergedAllow =
			options.allow?.length || baseReadabilityRules.allow?.length
				? [...(baseReadabilityRules.allow ?? []), ...(options.allow ?? [])]
				: undefined;
		const readabilityRules: ReadabilityRules = {
			...baseReadabilityRules,
			noAny: baseReadabilityRules.noAny ?? true,
			...(mergedAllow?.length ? { allow: mergedAllow } : {}),
		};

		for (const [session, indices] of bySession) {
			const sessionFiles = [...new Set(indices.map((i) => absFiles[i]!))];
			await runWithSessionDeadline(
				session,
				sessionFiles,
				async (snapshot) => {
					for (const idx of indices) {
						deadline?.throwIfExpired();
						const entry = parsedTargets[idx]!;
						const absFile = absFiles[idx]!;
						const { project, sourceFile } = await session.getProjectAndSource(
							snapshot,
							absFile,
						);
						const cleanText = stripBom(sourceFile.text);
						const starts = lineStarts(cleanText);

						let line: number;
						let column: number;
						let position: number;
						let alternatives: HoverResult["alternatives"];

						if (entry.parsed.kind === "name") {
							const nameTarget = entry.parsed;
							const found = lookupName(
								sourceFile,
								nameTarget.name,
								nameTarget.line,
								nameTarget.file,
								() =>
									nearbyCandidates(absFile, {
										line: nameTarget.line,
										query: nameTarget.name,
										strict: true,
									}),
							);
							const nameNode = getNameNode(found.node);
							position = nameNode.getStart(sourceFile);
							const lc = positionAt(starts, position);
							line = lc.line + 1;
							column = lc.character + 1;
							alternatives = found.alternatives;
						} else if (entry.parsed.kind === "text") {
							line = entry.parsed.line;
							column = resolveTextColumn(
								cleanText,
								{ line, text: entry.parsed.text },
								entry.parsed.file,
							);
							position = offsetForLineColumn(cleanText, line, column, absFile);
						} else {
							line = entry.parsed.line;
							column = entry.parsed.column;
							position = offsetForLineColumn(cleanText, line, column, absFile);
						}

						const res = await resolveNodeHover(
							project,
							sourceFile,
							absFile,
							position,
							line,
							column,
							{
								full: options.full ?? true,
								includeDocs: options.includeDocs ?? false,
								sortUnions: options.sortUnions ?? false,
								expandInterfaces: true,
							},
						);

						const issues = typeReadabilityIssues(res.signature, readabilityRules);
						const metrics = computeTypeMetrics(res.signature, res.unionMembers);

						results[idx] = {
							...res,
							...(alternatives?.length ? { alternatives } : {}),
							issues,
							metrics,
							...(entry.raw ? { target: entry.raw } : {}),
							...(project.configFileName
								? { configFile: project.configFileName }
								: {}),
						};
					}
				},
				deadline,
				true,
			);

			if (options.verbosity !== undefined) {
				deadline?.throwIfExpired();
				const lspResults = await queryTs7LspHover(
					session.compiler,
					session.root,
					indices.map((i) => ({
						file: results[i]!.file,
						line: results[i]!.line,
						column: results[i]!.column,
					})),
					{
						verbosityLevel: options.verbosity,
						timeoutMs: deadline?.remainingMs(),
					},
				);
				for (let k = 0; k < indices.length; k++) {
					const idx = indices[k]!;
					const base = results[idx]!;
					const lsp = lspResults[k];
					if (!lsp?.signature) continue;
					const sig = options.sortUnions
						? sortUnionMembers(lsp.signature)
						: lsp.signature;
					const issues = typeReadabilityIssues(sig, readabilityRules);
					const metrics = computeTypeMetrics(sig);
					results[idx] = {
						...base,
						signature: sig,
						...(options.includeDocs && lsp.documentation
							? { documentation: lsp.documentation }
							: {}),
						issues,
						metrics,
					};
				}
			}
		}

		// Optional lazy TS6 deterministic instantiation cost (grouped by file, sharing one Worker)
		if (options.includeCost) {
			const byFile = new Map<string, number[]>();
			for (let i = 0; i < results.length; i++) {
				const f = results[i]!.file;
				const list = byFile.get(f) ?? [];
				list.push(i);
				byFile.set(f, list);
			}
			const costSession = createTs6CostSession();
			const removeHoverCostCleanup = deadline?.onTimeout(() => {
				costSession.close();
			});
			try {
				for (const [file, idxs] of byFile) {
					deadline?.throwIfExpired();
					const { costs } = await costSession.measure(
						file,
						idxs.map((i) => ({ line: results[i]!.line, column: results[i]!.column })),
						{
							project: options.project,
							timeoutMs: deadline?.remainingMs(),
							totalTimeoutMs: deadline?.timeoutMs,
							timeoutLabel: "hover --cost",
						},
					);
					for (let k = 0; k < idxs.length; k++) {
						const idx = idxs[k]!;
						results[idx] = { ...results[idx]!, cost: costs[k] };
					}
				}
			} finally {
				removeHoverCostCleanup?.();
				costSession.close();
			}
		}

		return { compiler: firstSession.compiler, results };
	};

	const auditFilesInSession = async (
		session: Ts7Session,
		files: readonly string[],
		options: {
			readonly includeAll: boolean;
			readonly full: boolean;
			readonly sortUnions: boolean;
			readonly rules: ReadabilityRules;
			readonly sort?: AuditSortMode;
			readonly needTs6Cost: boolean;
			readonly costSession?: Ts6CostSession;
			readonly project?: string;
			readonly followReExports?: boolean;
			readonly auditedFileSet?: ReadonlySet<string>;
			readonly seenTargetKeys?: Set<string>;
			readonly deadline?: OperationDeadline;
			readonly pooledSession?: boolean;
		},
	): Promise<AuditFile[]> => {
		const auditedFiles: AuditFile[] = [];
		const rawAuditedFileSet = options.auditedFileSet ?? new Set(files.map(normPathKey));
		const auditedFileSet = new Set<string>();
		for (const entry of rawAuditedFileSet) {
			auditedFileSet.add(entry);
			auditedFileSet.add(canonicalPathKey(entry));
		}
		const seenTargetKeys = options.seenTargetKeys ?? new Set<string>();
		const followReExports = options.followReExports ?? false;
		const deadline = options.deadline;

		const isNodeModulesPath = (filePath: string): boolean => {
			let resolved = filePath;
			try {
				resolved = fs.realpathSync(filePath);
			} catch {
				// Keep original path for virtual or unreadable paths
			}
			return /[\\/]node_modules[\\/]/i.test(resolved);
		};

		const removeTs6Cleanup = deadline?.onTimeout(() => {
			if (options.needTs6Cost) {
				if (options.costSession) {
					options.costSession.close();
				} else {
					clearTs6CostCache();
				}
			}
		});
		try {
			await runWithSessionDeadline(
				session,
				files,
				async (snapshot) => {
					const sfCache = new Map<string, SourceFile | undefined>();
					const getCachedSf = async (
						project: Project,
						filePath: string,
						fallbackPath?: string,
					): Promise<SourceFile | undefined> => {
						const k = normPathKey(filePath);
						if (sfCache.has(k)) return sfCache.get(k);
						let sf = await project.program.getSourceFile(filePath);
						if (!sf && fallbackPath && fallbackPath !== filePath) {
							sf = await project.program.getSourceFile(fallbackPath);
						}
						sfCache.set(k, sf);
						if (fallbackPath) sfCache.set(normPathKey(fallbackPath), sf);
						return sf;
					};

					for (const absFile of files) {
						const { project, sourceFile } = await session.getProjectAndSource(
							snapshot,
							absFile,
						);
						sfCache.set(normPathKey(absFile), sourceFile);
						sfCache.set(canonicalPathKey(absFile), sourceFile);

						const decls = collectAuditableDeclarations(sourceFile, options.includeAll);
						const symbols: AuditSymbol[] = [];
						const localExportedNames = new Set<string>();
						const fileKey = canonicalPathKey(absFile);

						for (const decl of decls) {
							if (decl.exported) localExportedNames.add(decl.name);
							seenTargetKeys.add(`${fileKey}:${decl.line}:${decl.column}`);
							const hover = await resolveNodeHover(
								project,
								sourceFile,
								absFile,
								decl.position,
								decl.line,
								decl.column,
								{
									full: options.full,
									includeDocs: false,
									sortUnions: options.sortUnions,
									expandInterfaces: true,
								},
							);
							const issues = typeReadabilityIssues(hover.signature, options.rules);
							const metrics = computeTypeMetrics(hover.signature, hover.unionMembers);
							symbols.push({
								name: decl.name,
								kind: decl.kind,
								exported: decl.exported,
								line: decl.line,
								column: decl.column,
								signature: hover.signature,
								...(hover.returnType ? { returnType: hover.returnType } : {}),
								issues,
								metrics,
							});
						}

						let dedupCountForFile = 0;

						// Follow barrel re-exports (`export { ... } from ...`, `export * from ...`, `export * as Ns from ...`)
						if (followReExports && sourceFile.statements.some(isExportDeclaration)) {
							const modSym = await project.checker.getSymbolAtLocation(sourceFile);
							if (modSym) {
								// Track names that are exclusively re-exported as `export type { ... }` / `export { type ... }`
								const typeOnlyCandidates = new Set<string>();
								const valueReExports = new Set<string>();
								for (const stmt of sourceFile.statements) {
									if (!isExportDeclaration(stmt)) continue;
									const clause = stmt.exportClause;
									if (!clause || !isNamedExports(clause)) continue;
									for (const spec of clause.elements) {
										const expName = nodeNameText(spec.name);
										if (!expName) continue;
										if (stmt.isTypeOnly || spec.isTypeOnly) {
											typeOnlyCandidates.add(expName);
										} else {
											valueReExports.add(expName);
										}
									}
								}
								const typeOnlyExportNames = new Set<string>(
									[...typeOnlyCandidates].filter(
										(name) => !valueReExports.has(name),
									),
								);
								const visitedModules = new Set<string>([fileKey]);
								let deduplicatedReExports = 0;

								const auditModuleReExports = async (
									moduleSymbol: TsSymbol,
									namePrefix: string,
									skipLocalNames: boolean,
								): Promise<void> => {
									const modExports =
										await project.checker.getExportsOfModule(moduleSymbol);
									for (const expSym of modExports) {
										if (skipLocalNames && localExportedNames.has(expSym.name))
											continue;

										// Resolve alias chains with cycle guard
										let resolved = expSym;
										const visitedAliases = new Set<string>();
										let aliasHops = 0;
										while (
											(resolved.flags & SymbolFlags.Alias) !== 0 &&
											aliasHops++ < 16
										) {
											const aliasKey = `${resolved.name}\0${resolved.declarations.map((d) => d.path).join(",")}`;
											if (visitedAliases.has(aliasKey)) break;
											visitedAliases.add(aliasKey);
											const next =
												await project.checker.getAliasedSymbol(resolved);
											if (await project.checker.isUnknownSymbol(next)) break;
											resolved = next;
										}

										const declHandles =
											resolved.declarations.length > 0
												? resolved.declarations
												: resolved.valueDeclaration
													? [resolved.valueDeclaration]
													: [];
										if (declHandles.length === 0) continue;

										// Handle namespace re-export (`export * as Ns from "./ns.ts"`)
										const firstHandle = declHandles[0]!;
										const firstNode = await firstHandle.resolve();
										if (firstNode?.kind === SyntaxKind.SourceFile) {
											let nsFile = path.resolve(firstHandle.path);
											try {
												nsFile =
													typeof fs.realpathSync.native === "function"
														? fs.realpathSync.native(nsFile)
														: fs.realpathSync(nsFile);
											} catch {
												// Keep resolved handle path if virtual or inaccessible
											}
											const nsKey = normPathKey(nsFile);
											if (
												isNodeModulesPath(nsFile) ||
												visitedModules.has(nsKey)
											) {
												continue;
											}
											if (auditedFileSet.has(nsKey)) {
												deduplicatedReExports++;
												continue;
											}
											visitedModules.add(nsKey);
											await auditModuleReExports(
												resolved,
												`${namePrefix}${expSym.name}.`,
												false,
											);
											continue;
										}

										const isTypeOnlyExport =
											skipLocalNames && typeOnlyExportNames.has(expSym.name);

										// Collect unique declaration kinds (preserving merged value+type symbols while deduping overloads)
										const seenKindsForSym = new Set<string>();
										let symDeduped = false;
										for (const handle of declHandles) {
											const rawDeclFile = path.resolve(handle.path);
											let realDeclFile = rawDeclFile;
											try {
												realDeclFile =
													typeof fs.realpathSync.native === "function"
														? fs.realpathSync.native(rawDeclFile)
														: fs.realpathSync(rawDeclFile);
											} catch {
												// Keep resolved handle path if virtual or inaccessible
											}
											const declFileKey = normPathKey(realDeclFile);
											if (isNodeModulesPath(realDeclFile)) continue;
											if (declFileKey === fileKey) continue;
											// Skip symbols whose defining file is already being audited in this run
											if (auditedFileSet.has(declFileKey)) {
												symDeduped = true;
												continue;
											}

											const [declNode, declSf] = await Promise.all([
												handle.resolve(),
												getCachedSf(project, rawDeclFile, realDeclFile),
											]);
											if (!declNode || !declSf) continue;
											const declFile = rawDeclFile;

											const kind = getSymbolKind(declNode);
											if (
												isTypeOnlyExport &&
												(kind === "const" ||
													kind === "let" ||
													kind === "var" ||
													kind === "function")
											) {
												continue;
											}
											if (seenKindsForSym.has(kind)) continue;
											seenKindsForSym.add(kind);

											const nameNode = getNameNode(declNode);
											const pos = nameNode.getStart(declSf);
											const starts = lineStarts(stripBom(declSf.text));
											const lc = positionAt(starts, pos);
											const line = lc.line + 1;
											const column = lc.character + 1;

											const targetKey = `${declFileKey}:${line}:${column}`;
											if (seenTargetKeys.has(targetKey)) continue;
											seenTargetKeys.add(targetKey);

											const hover = await resolveNodeHover(
												project,
												declSf,
												declFile,
												pos,
												line,
												column,
												{
													full: options.full,
													includeDocs: false,
													sortUnions: options.sortUnions,
													expandInterfaces: true,
												},
											);
											const issues = typeReadabilityIssues(
												hover.signature,
												options.rules,
											);
											const metrics = computeTypeMetrics(
												hover.signature,
												hover.unionMembers,
											);
											symbols.push({
												name: `${namePrefix}${expSym.name}`,
												kind,
												exported: true,
												line,
												column,
												definedIn: declFile,
												signature: hover.signature,
												...(hover.returnType
													? { returnType: hover.returnType }
													: {}),
												issues,
												metrics,
											});
										}
										if (symDeduped && seenKindsForSym.size === 0) {
											deduplicatedReExports++;
										}
									}
								};

								await auditModuleReExports(modSym, "", true);
								if (deduplicatedReExports > 0) {
									dedupCountForFile = deduplicatedReExports;
								}
							}
						}

						let combinedCost: TypeCost | undefined;
						let checkCost: TypeCost | undefined;
						let checkBreakdown: CheckCostBreakdown | undefined;
						if (options.needTs6Cost) {
							deadline?.throwIfExpired();
							const measureCost = options.costSession
								? options.costSession.measure
								: measureTs6PositionCosts;
							const measured = await measureCost(
								absFile,
								symbols.map((s) => ({
									line: s.line,
									column: s.column,
									...(s.definedIn ? { file: s.definedIn } : {}),
								})),
								{
									project: options.project,
									includeCombined: symbols.length > 0,
									includeCheck: true,
									includeCheckBreakdown: true,
									timeoutMs: deadline?.remainingMs(),
									totalTimeoutMs: deadline?.timeoutMs,
									timeoutLabel: "audit --cost",
								},
							);
							combinedCost = measured.combined;
							checkCost = measured.checkCost;
							checkBreakdown = measured.checkBreakdown;
							for (let i = 0; i < symbols.length; i++) {
								symbols[i] = { ...symbols[i]!, cost: measured.costs[i] };
							}
						}

						const effectiveSort: AuditSortMode =
							options.sort ?? (options.needTs6Cost ? "cost" : "source");

						const compareByMode = (a: AuditSymbol, b: AuditSymbol): number => {
							if (effectiveSort === "name") {
								return a.name.localeCompare(b.name) || a.line - b.line;
							}
							if (effectiveSort === "cost") {
								return (
									(b.cost?.instantiations ?? 0) - (a.cost?.instantiations ?? 0) ||
									b.metrics.chars - a.metrics.chars ||
									b.metrics.nodes - a.metrics.nodes ||
									a.name.localeCompare(b.name) ||
									a.line - b.line
								);
							}
							if (effectiveSort === "chars" || effectiveSort === "size") {
								return (
									b.metrics.chars - a.metrics.chars ||
									b.metrics.nodes - a.metrics.nodes ||
									a.name.localeCompare(b.name) ||
									a.line - b.line
								);
							}
							return a.line - b.line || a.column - b.column;
						};

						// Always list symbols with issues first, then sort remaining symbols by chosen mode
						symbols.sort((a, b) => {
							const aHas = a.issues.length > 0 ? 0 : 1;
							const bHas = b.issues.length > 0 ? 0 : 1;
							if (aHas !== bHas) return aHas - bHas;
							return compareByMode(a, b);
						});

						const totals = {
							symbols: symbols.length,
							issues: symbols.reduce((sum, s) => sum + s.issues.length, 0),
							chars: symbols.reduce((sum, s) => sum + s.metrics.chars, 0),
							nodes: symbols.reduce((sum, s) => sum + s.metrics.nodes, 0),
							maxDepth: symbols.reduce((max, s) => Math.max(max, s.metrics.depth), 0),
							maxUnion: symbols.reduce(
								(max, s) => Math.max(max, s.metrics.unionMembers),
								0,
							),
						};

						auditedFiles.push({
							file: absFile,
							...(project.configFileName
								? { configFile: project.configFileName }
								: {}),
							symbols,
							totals,
							...(dedupCountForFile > 0
								? { deduplicatedReExports: dedupCountForFile }
								: {}),
							...(combinedCost ? { combinedCost } : {}),
							...(checkCost ? { checkCost } : {}),
							...(checkBreakdown ? { checkBreakdown } : {}),
						});
					}
				},
				deadline,
				options.pooledSession ?? true,
			);
		} finally {
			removeTs6Cleanup?.();
		}

		return auditedFiles;
	};

	const auditImpl = async (
		inputs: readonly string[],
		options: AuditOptions = {},
	): Promise<AuditOutput> => {
		const deadline = createOperationDeadline("audit", options.timeoutMs);
		const absFiles = resolveAuditInputs(inputs);
		const firstSession = getSession(absFiles[0]!, options.project);

		const rules: ReadabilityRules = {
			noAny: true,
			...(options.maxTypeChars !== undefined ? { maxChars: options.maxTypeChars } : {}),
			...(options.allow?.length ? { allow: options.allow } : {}),
		};

		const needTs6Cost =
			Boolean(options.includeCost) ||
			options.maxInstantiations !== undefined ||
			options.maxTypes !== undefined ||
			options.maxTotalInstantiations !== undefined ||
			options.maxCheckInstantiations !== undefined;

		// Group files by session so monorepo packages with different tsconfigs each use their own!
		const bySession = new Map<Ts7Session, string[]>();
		for (const f of absFiles) {
			const s = getSession(f, options.project);
			const list = bySession.get(s) ?? [];
			list.push(f);
			bySession.set(s, list);
		}

		const auditedFileSet = new Set(absFiles.map(normPathKey));
		const seenTargetKeys = new Set<string>();
		const auditedFiles: AuditFile[] = [];
		const costSession = needTs6Cost ? createTs6CostSession() : undefined;
		try {
			for (const [session, groupFiles] of bySession) {
				deadline?.throwIfExpired();
				const batch = await auditFilesInSession(session, groupFiles, {
					includeAll: options.includeAll ?? false,
					full: options.full ?? true,
					sortUnions: options.sortUnions ?? false,
					rules,
					sort: options.sort,
					needTs6Cost,
					costSession,
					project: options.project,
					followReExports: true,
					auditedFileSet,
					seenTargetKeys,
					deadline,
					pooledSession: true,
				});
				auditedFiles.push(...batch);
			}
		} finally {
			costSession?.close();
		}

		let projectCost: ProjectCost | undefined;
		if (options.includeProjectCost) {
			deadline?.throwIfExpired();
			projectCost = await runTs7ExtendedDiagnostics(firstSession.compiler, {
				project: firstSession.projectFile,
				file: firstSession.projectFile ? undefined : absFiles[0],
				cwd: firstSession.root,
				timeoutMs: deadline?.remainingMs(),
				totalTimeoutMs: deadline?.timeoutMs,
			});
		}

		// Evaluate CI / agent gates
		const violations: AuditViolation[] = [];
		for (const f of auditedFiles) {
			for (const sym of f.symbols) {
				const symFile = sym.definedIn ?? f.file;
				if (options.readable || options.noAny || options.maxTypeChars) {
					for (const issue of sym.issues) {
						const gateApplies =
							(options.readable &&
								(issue.rule === "utility-type" ||
									issue.rule === "object-intersection" ||
									issue.rule === "truncation" ||
									issue.rule === "oversized")) ||
							(options.noAny && issue.rule === "any-leak") ||
							(options.maxTypeChars !== undefined &&
								options.maxTypeChars > 0 &&
								issue.rule === "oversized");
						if (gateApplies) {
							violations.push({
								file: symFile,
								symbol: sym.name,
								line: sym.line,
								gate: issue.rule,
								message: issue.message,
							});
						}
					}
				}
				if (options.maxNodes !== undefined && sym.metrics.nodes > options.maxNodes) {
					violations.push({
						file: symFile,
						symbol: sym.name,
						line: sym.line,
						gate: "max-nodes",
						message: `Type complexity ${sym.metrics.nodes} nodes exceeds --max-nodes ${options.maxNodes}.`,
					});
				}
				if (options.maxDepth !== undefined && sym.metrics.depth > options.maxDepth) {
					violations.push({
						file: symFile,
						symbol: sym.name,
						line: sym.line,
						gate: "max-depth",
						message: `Type nesting depth ${sym.metrics.depth} exceeds --max-depth ${options.maxDepth}.`,
					});
				}
				if (
					options.maxInstantiations !== undefined &&
					sym.cost &&
					sym.cost.instantiations > options.maxInstantiations
				) {
					violations.push({
						file: symFile,
						symbol: sym.name,
						line: sym.line,
						gate: "max-instantiations",
						message: `${sym.cost.instantiations} instantiations exceeds --max-instantiations ${options.maxInstantiations}.`,
					});
				}
				if (
					options.maxTypes !== undefined &&
					sym.cost &&
					sym.cost.types > options.maxTypes
				) {
					violations.push({
						file: symFile,
						symbol: sym.name,
						line: sym.line,
						gate: "max-types",
						message: `${sym.cost.types} types exceeds --max-types ${options.maxTypes}.`,
					});
				}
			}

			if (
				options.maxTotalInstantiations !== undefined &&
				f.combinedCost &&
				f.combinedCost.instantiations > options.maxTotalInstantiations
			) {
				violations.push({
					file: f.file,
					gate: "max-total-instantiations",
					message: `Module surface cost ${f.combinedCost.instantiations} instantiations exceeds --max-total-instantiations ${options.maxTotalInstantiations}.`,
				});
			}

			if (
				options.maxCheckInstantiations !== undefined &&
				f.checkCost &&
				f.checkCost.instantiations > options.maxCheckInstantiations
			) {
				violations.push({
					file: f.file,
					gate: "max-check-instantiations",
					message: `Module check cost ${f.checkCost.instantiations} instantiations exceeds --max-check-instantiations ${options.maxCheckInstantiations}.`,
				});
			}
		}

		return {
			compiler: firstSession.compiler,
			files: auditedFiles,
			...(projectCost ? { projectCost } : {}),
			passed: violations.length === 0,
			violations,
		};
	};

	const diffImpl = async (options: DiffOptions = {}): Promise<DiffOutput> => {
		const deadline = createOperationDeadline("diff", options.timeoutMs);
		const cwd = path.resolve(options.cwd ?? process.cwd());
		const repoRoot = (await runGit(cwd, ["rev-parse", "--show-toplevel"])).trim();

		// Discover changed TypeScript files between baseRef and working tree
		const isTsSource = (rel: string) => /\.[cm]?tsx?$/i.test(rel) && !DTS_EXT_RE.test(rel);

		const rawBaseRef = options.baseRef;
		const requestedInputs: string[] = [...(options.files ?? [])];
		let baseRef = rawBaseRef ?? "HEAD";

		if (rawBaseRef !== undefined) {
			const validRef = await isValidGitRef(repoRoot, rawBaseRef);
			if (!validRef) {
				const absCandidate = path.resolve(cwd, rawBaseRef);
				const relCandidate = path
					.relative(repoRoot, absCandidate)
					.replace(/\\/g, "/")
					.replace(/\/+$/, "");
				const insideRepo = !relCandidate.startsWith("..") && !path.isAbsolute(relCandidate);
				const existsOnDisk = fs.existsSync(absCandidate);
				const existsInHead =
					!existsOnDisk && insideRepo && relCandidate.length > 0
						? (await gitObjectType(repoRoot, "HEAD", relCandidate)) !== null
						: false;
				const hasSlash = rawBaseRef.includes("/") || rawBaseRef.includes("\\");
				const firstSegment = hasSlash ? rawBaseRef.split(/[/\\]/)[0] : undefined;
				const parentExistsOnDisk =
					hasSlash &&
					((firstSegment !== undefined &&
						firstSegment.length > 0 &&
						fs.existsSync(path.resolve(cwd, firstSegment))) ||
						fs.existsSync(path.dirname(absCandidate)));
				const looksLikeExplicitPath =
					isTsSource(rawBaseRef) ||
					rawBaseRef === "." ||
					rawBaseRef === ".." ||
					rawBaseRef.startsWith("./") ||
					rawBaseRef.startsWith("../") ||
					rawBaseRef.startsWith(".\\") ||
					rawBaseRef.startsWith("..\\") ||
					rawBaseRef.includes("\\") ||
					parentExistsOnDisk;

				if (existsOnDisk || existsInHead || looksLikeExplicitPath) {
					baseRef = "HEAD";
					requestedInputs.unshift(rawBaseRef);
				} else {
					await runGit(repoRoot, ["rev-parse", "--verify", `${rawBaseRef}^{tree}`]);
				}
			}
		}

		const prefetchedBaseContent = new Map<string, string | null>();
		let relFiles: string[];
		if (requestedInputs.length > 0) {
			const missingPaths: string[] = [];
			const explicitFileRels: string[] = [];
			const seenExplicit = new Set<string>();
			const dirScopeRels: string[] = [];
			const seenDirs = new Set<string>();
			let includeWholeRepo = false;

			for (const raw of requestedInputs) {
				const abs = path.resolve(cwd, raw);
				const rel = path.relative(repoRoot, abs).replace(/\\/g, "/").replace(/\/+$/, "");
				const insideRepo = !rel.startsWith("..") && !path.isAbsolute(rel);
				if (!insideRepo) {
					missingPaths.push(raw);
					continue;
				}
				const stat = fs.existsSync(abs) ? fs.statSync(abs) : undefined;
				const existsFileInWork = stat?.isFile() ?? false;
				const existsDirInWork = stat?.isDirectory() ?? false;

				if (rel === "") {
					includeWholeRepo = true;
					continue;
				}

				const baseGitType = await gitObjectType(repoRoot, baseRef, rel);
				if (existsDirInWork || baseGitType === "tree") {
					if (!seenDirs.has(rel)) {
						seenDirs.add(rel);
						dirScopeRels.push(rel);
					}
					continue;
				}

				if (existsFileInWork || baseGitType === "blob") {
					if (isTsSource(rel) && !seenExplicit.has(rel)) {
						seenExplicit.add(rel);
						explicitFileRels.push(rel);
						if (baseGitType === "blob") {
							try {
								const content = await runGit(repoRoot, [
									"show",
									`${baseRef}:${rel}`,
								]);
								prefetchedBaseContent.set(normPathKey(abs), content);
							} catch {
								prefetchedBaseContent.set(normPathKey(abs), null);
							}
						} else {
							prefetchedBaseContent.set(normPathKey(abs), null);
						}
					}
					continue;
				}

				missingPaths.push(raw);
			}

			if (missingPaths.length > 0) {
				throw new FileNotFoundError({
					file: missingPaths[0]!,
					message:
						missingPaths.length === 1
							? `Path not found in working tree or ${baseRef}: ${missingPaths[0]}`
							: `${missingPaths.length} paths not found in working tree or ${baseRef}: ${missingPaths.join(", ")}`,
					hint: "Verify file/directory paths passed to diff (positional paths like `typeprobe diff HEAD src/types.ts` or `--files a.ts,b.ts`).",
				});
			}

			let dirChangedRels: string[] = [];
			if (includeWholeRepo || dirScopeRels.length > 0) {
				const pathspecArgs = includeWholeRepo ? [] : ["--", ...dirScopeRels];
				const diffOut = await runGit(repoRoot, [
					"diff",
					"--name-only",
					baseRef,
					...pathspecArgs,
				]);
				const tracked = diffOut
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter((l) => l.length > 0 && isTsSource(l));
				let untracked: string[] = [];
				if (baseRef === "HEAD") {
					const lsOut = await runGit(repoRoot, [
						"ls-files",
						"--others",
						"--exclude-standard",
						...pathspecArgs,
					]);
					untracked = lsOut
						.split(/\r?\n/)
						.map((l) => l.trim())
						.filter((l) => l.length > 0 && isTsSource(l));
				}
				dirChangedRels = [...new Set([...tracked, ...untracked])].sort();
			}

			const merged = [...explicitFileRels];
			for (const rel of dirChangedRels) {
				if (!seenExplicit.has(rel)) {
					seenExplicit.add(rel);
					merged.push(rel);
				}
			}
			relFiles = merged;
		} else {
			const diffOut = await runGit(repoRoot, ["diff", "--name-only", baseRef]);
			const tracked = diffOut
				.split(/\r?\n/)
				.map((l) => l.trim())
				.filter((l) => l.length > 0 && isTsSource(l));
			let untracked: string[] = [];
			if (baseRef === "HEAD") {
				const lsOut = await runGit(repoRoot, [
					"ls-files",
					"--others",
					"--exclude-standard",
				]);
				untracked = lsOut
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter((l) => l.length > 0 && isTsSource(l));
			}
			relFiles = [...new Set([...tracked, ...untracked])].sort();
		}

		const compiler = resolveTs7Executable(repoRoot);
		if (relFiles.length === 0) {
			return {
				compiler,
				baseRef,
				filesChecked: [],
				changes: [],
				summary: { added: 0, removed: 0, changed: 0, regressions: 0 },
				passed: true,
			};
		}

		const rules: ReadabilityRules = {
			noAny: true,
			...(options.allow?.length ? { allow: options.allow } : {}),
		};

		// Collect base contents via `git show <baseRef>:<rel>` (reusing prefetched explicit --files)
		const baseOverrides = new Map<string, string | null>();
		const baseExistingAbs: string[] = [];
		const workExistingAbs: string[] = [];

		for (const rel of relFiles) {
			const abs = path.resolve(repoRoot, rel);
			const normKey = normPathKey(abs);
			if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
				workExistingAbs.push(abs);
			}
			if (prefetchedBaseContent.has(normKey)) {
				const content = prefetchedBaseContent.get(normKey) ?? null;
				baseOverrides.set(normKey, content);
				if (content !== null) baseExistingAbs.push(abs);
				continue;
			}
			try {
				const content = await runGit(repoRoot, ["show", `${baseRef}:${rel}`]);
				baseOverrides.set(normKey, content);
				baseExistingAbs.push(abs);
			} catch {
				// File did not exist at baseRef (newly added)
				baseOverrides.set(normKey, null);
			}
		}

		// Audit working tree files (following barrel re-exports with dedup across changed files)
		const afterByFile = new Map<string, AuditFile>();
		if (workExistingAbs.length > 0) {
			const workAuditedFileSet = new Set(workExistingAbs.map(normPathKey));
			const workSeenTargetKeys = new Set<string>();
			const bySession = new Map<Ts7Session, string[]>();
			for (const f of workExistingAbs) {
				const s = getSession(f, options.project);
				const list = bySession.get(s) ?? [];
				list.push(f);
				bySession.set(s, list);
			}
			for (const [session, group] of bySession) {
				deadline?.throwIfExpired();
				const audited = await auditFilesInSession(session, group, {
					includeAll: false,
					full: true,
					sortUnions: true,
					rules,
					sort: "source",
					needTs6Cost: false,
					project: options.project,
					followReExports: true,
					auditedFileSet: workAuditedFileSet,
					seenTargetKeys: workSeenTargetKeys,
					deadline,
					pooledSession: true,
				});
				for (const item of audited) afterByFile.set(normPathKey(item.file), item);
			}
		}

		// Audit baseRef files using isolated virtual-FS TS7 session(s) grouped by project (zero temp files, zero mutation!)
		const beforeByFile = new Map<string, AuditFile>();
		if (baseExistingAbs.length > 0) {
			deadline?.throwIfExpired();
			const baseAuditedFileSet = new Set(baseExistingAbs.map(normPathKey));
			const baseSeenTargetKeys = new Set<string>();
			const virtualFs: FileSystem = {
				fileExists: (fileName) => {
					const k = normPathKey(fileName);
					if (baseOverrides.has(k)) return baseOverrides.get(k) !== null;
					return undefined;
				},
				readFile: (fileName) => {
					const k = normPathKey(fileName);
					if (baseOverrides.has(k)) return baseOverrides.get(k);
					return undefined;
				},
			};
			const baseGroups = new Map<
				string,
				{ readonly ref: ReturnType<typeof resolveProjectRef>; readonly files: string[] }
			>();
			for (const f of baseExistingAbs) {
				const ref = resolveProjectRef(f, options.project);
				const group = baseGroups.get(ref.key);
				if (group) {
					group.files.push(f);
				} else {
					baseGroups.set(ref.key, { ref, files: [f] });
				}
			}
			for (const { ref, files } of baseGroups.values()) {
				deadline?.throwIfExpired();
				const baseSession = new Ts7Session(compiler, ref.root, ref.projectFile, virtualFs);
				let baseTimedOut = false;
				const removeBaseCleanup = deadline?.onTimeout(() => {
					baseTimedOut = true;
				});
				try {
					const audited = await auditFilesInSession(baseSession, files, {
						includeAll: false,
						full: true,
						sortUnions: true,
						rules,
						sort: "source",
						needTs6Cost: false,
						project: options.project,
						followReExports: true,
						auditedFileSet: baseAuditedFileSet,
						seenTargetKeys: baseSeenTargetKeys,
						deadline,
						pooledSession: false,
					});
					for (const item of audited) beforeByFile.set(normPathKey(item.file), item);
				} finally {
					removeBaseCleanup?.();
					if (!baseTimedOut) {
						await baseSession.close();
					}
				}
			}
		}

		const changes: DiffSymbolChange[] = [];
		for (const rel of relFiles) {
			const abs = path.resolve(repoRoot, rel);
			const key = normPathKey(abs);
			const beforeMap = new Map(
				(beforeByFile.get(key)?.symbols ?? []).map((s) => [s.name, s]),
			);
			const afterMap = new Map((afterByFile.get(key)?.symbols ?? []).map((s) => [s.name, s]));
			const allNames = [...new Set([...beforeMap.keys(), ...afterMap.keys()])];

			for (const name of allNames) {
				const before = beforeMap.get(name);
				const after = afterMap.get(name);

				if (!before && after) {
					const introducedAny = after.issues.some((i) => i.rule === "any-leak");
					const regressed = after.issues.length > 0 || introducedAny;
					changes.push({
						file: rel,
						name,
						kind: "added",
						symbolKind: after.kind,
						after: after.signature,
						afterLine: after.line,
						afterMetrics: after.metrics,
						newIssues: [...after.issues],
						resolvedIssues: [],
						introducedAny,
						regressed,
					});
				} else if (before && !after) {
					changes.push({
						file: rel,
						name,
						kind: "removed",
						symbolKind: before.kind,
						before: before.signature,
						beforeLine: before.line,
						beforeMetrics: before.metrics,
						newIssues: [],
						resolvedIssues: [...before.issues],
						introducedAny: false,
						regressed: false,
					});
				} else if (before && after && before.signature !== after.signature) {
					const beforeIssueKeys = new Set(
						before.issues.map((i) => `${i.rule}:${i.text}`),
					);
					const afterIssueKeys = new Set(after.issues.map((i) => `${i.rule}:${i.text}`));
					const newIssues = after.issues.filter(
						(i) => !beforeIssueKeys.has(`${i.rule}:${i.text}`),
					);
					const resolvedIssues = before.issues.filter(
						(i) => !afterIssueKeys.has(`${i.rule}:${i.text}`),
					);
					const introducedAny =
						!before.issues.some((i) => i.rule === "any-leak") &&
						after.issues.some((i) => i.rule === "any-leak");
					const regressed = newIssues.length > 0 || introducedAny;
					changes.push({
						file: rel,
						name,
						kind: "changed",
						symbolKind: after.kind,
						before: before.signature,
						after: after.signature,
						beforeLine: before.line,
						afterLine: after.line,
						beforeMetrics: before.metrics,
						afterMetrics: after.metrics,
						newIssues,
						resolvedIssues,
						introducedAny,
						regressed,
					});
				}
			}
		}

		const summary = {
			added: changes.filter((c) => c.kind === "added").length,
			removed: changes.filter((c) => c.kind === "removed").length,
			changed: changes.filter((c) => c.kind === "changed").length,
			regressions: changes.filter((c) => c.regressed).length,
		};

		return {
			compiler,
			baseRef,
			filesChecked: relFiles,
			changes,
			summary,
			passed: options.failOnRegressions ? summary.regressions === 0 : true,
		};
	};

	const apiImpl = async (
		specifierOrFile: string,
		options: ApiOptions = {},
	): Promise<ApiOutput> => {
		const cwd = path.resolve(options.cwd ?? process.cwd());
		const maybeLocal = path.resolve(cwd, specifierOrFile);
		const requestedSymbols: readonly string[] = options.symbols?.length
			? options.symbols
			: options.symbol
				? [options.symbol]
				: [];

		// Resolve local file, local package directory, or package subpath directly if applicable
		let localTargetFile: string | undefined;
		let localSubpaths: string[] | undefined;

		if (fs.existsSync(maybeLocal)) {
			const stat = fs.statSync(maybeLocal);
			if (stat.isFile() && /\.[cm]?[jt]sx?$/i.test(maybeLocal)) {
				localTargetFile = maybeLocal;
			} else if (stat.isDirectory()) {
				const pkgJson = path.join(maybeLocal, "package.json");
				if (fs.existsSync(pkgJson)) {
					const pkg = readPackageExportMap(pkgJson);
					const rootEntry =
						pkg.entries.find(
							(e) => e.subpath === "." && fs.existsSync(e.resolvedPath),
						) ?? pkg.entries.find((e) => fs.existsSync(e.resolvedPath));
					if (rootEntry) {
						localTargetFile = rootEntry.resolvedPath;
						const others = pkg.entries
							.filter((e) => e.subpath !== rootEntry.subpath)
							.map((e) => `${e.subpath} -> ${e.target}`);
						if (others.length > 0) localSubpaths = others;
					} else {
						throw new FileNotFoundError({
							file: maybeLocal,
							message: `No resolvable TypeScript/JS entrypoint found in ${pkgJson}.`,
							hint: "Pass a source file directly or add `exports`/`main`/`types` in package.json.",
						});
					}
				} else {
					const indexCandidates = [
						"src/index.ts",
						"index.ts",
						"src/index.tsx",
						"index.tsx",
					];
					const hit = indexCandidates
						.map((c) => path.join(maybeLocal, c))
						.find((p) => fs.existsSync(p));
					if (hit) {
						localTargetFile = hit;
					} else {
						throw new FileNotFoundError({
							file: maybeLocal,
							message: `Directory has no package.json or index.ts entrypoint: ${maybeLocal}`,
							hint: "Pass a TypeScript source file or a package directory containing package.json.",
						});
					}
				}
			}
		} else {
			// Check if specifier looks like a local path (drive letter, leading ./ or ../, backslash, or TS/JS ext)
			const looksLocal =
				path.isAbsolute(specifierOrFile) ||
				specifierOrFile.startsWith("./") ||
				specifierOrFile.startsWith("../") ||
				specifierOrFile.includes("\\") ||
				/\.[cm]?[jt]sx?$/i.test(specifierOrFile);
			if (looksLocal) {
				const nearestPkg = findNearestPackageJson(maybeLocal);
				if (nearestPkg) {
					const pkg = readPackageExportMap(nearestPkg);
					const relFromPkg = path.relative(pkg.dir, maybeLocal).replace(/\\/g, "/");
					const asSubpath = `./${relFromPkg.replace(/^\.\//, "")}`;
					const exactSubpath = pkg.entries.find(
						(e) =>
							(e.subpath === asSubpath ||
								e.subpath.toLowerCase() === asSubpath.toLowerCase()) &&
							fs.existsSync(e.resolvedPath),
					);
					if (exactSubpath) {
						localTargetFile = exactSubpath.resolvedPath;
						const others = pkg.entries
							.filter((e) => e.subpath !== exactSubpath.subpath)
							.map((e) => `${e.subpath} -> ${e.target}`);
						if (others.length > 0) localSubpaths = others;
					} else {
						const suggestions = suggestPackageExports(nearestPkg, relFromPkg);
						throw new SymbolNotFoundError({
							file: specifierOrFile,
							query: specifierOrFile,
							message: `Path not found: ${maybeLocal}`,
							...(suggestions.length > 0 ? { candidates: suggestions } : {}),
							hint:
								suggestions.length > 0
									? `Package ${pkg.name ?? pkg.dir} declares exports in package.json; pass one of its entrypoints or subpath targets.`
									: "Verify the file path exists or pass a package specifier.",
						});
					}
				} else {
					throw new FileNotFoundError({
						file: maybeLocal,
						message: `File not found: ${maybeLocal}`,
						hint: "Check the file path or pass an installed package specifier (e.g. effect/Schema).",
					});
				}
			}
		}

		const resolveDrillTarget = async (
			project: Project,
			allExports: readonly TsSymbol[],
			query: string,
			baseSpecifier: string,
		): Promise<
			| {
					readonly kind: "symbol";
					readonly sym: TsSymbol;
					readonly displayName: string;
					readonly drilled: boolean;
			  }
			| {
					readonly kind: "namespace";
					readonly exports: readonly TsSymbol[];
					readonly scopeName: string;
			  }
		> => {
			const segments = query.split(".").filter((s) => s.length > 0);
			let scopeExports = [...allExports];
			let scopeLabel = baseSpecifier;

			for (let idx = 0; idx < segments.length; idx++) {
				const seg = segments[idx]!;
				const match =
					scopeExports.find((s) => s.name === seg) ??
					scopeExports.find((s) => s.name.toLowerCase() === seg.toLowerCase());
				if (!match) {
					const q = seg.toLowerCase();
					const candidates = scopeExports
						.filter((s) => s.name.toLowerCase().includes(q))
						.slice(0, 8)
						.map((s) => s.name);
					throw new SymbolNotFoundError({
						file: scopeLabel,
						query,
						message: `Export "${seg}" not found in "${scopeLabel}".`,
						...(candidates.length > 0 ? { candidates } : {}),
						hint: `Run \`typeprobe api ${specifierOrFile} --grep ${seg}\` to search exports.`,
					});
				}

				let resolvedMatch = match;
				if (resolvedMatch.flags & SymbolFlags.Alias) {
					const aliased = await project.checker.getAliasedSymbol(resolvedMatch);
					if (!(await project.checker.isUnknownSymbol(aliased))) resolvedMatch = aliased;
				}

				const isLast = idx === segments.length - 1;
				// Pure namespace ONLY (never swallow merged interface/function/class/type symbols!)
				const isPureNamespace =
					(resolvedMatch.flags & SymbolFlags.Module) !== 0 &&
					(resolvedMatch.flags &
						(SymbolFlags.Function |
							SymbolFlags.Class |
							SymbolFlags.Interface |
							SymbolFlags.TypeAlias |
							SymbolFlags.Variable)) ===
						0;

				if (isLast) {
					if (isPureNamespace && requestedSymbols.length === 1) {
						const nested = await project.checker.getExportsOfModule(resolvedMatch);
						if (nested.length > 0) {
							return {
								kind: "namespace",
								exports: nested,
								scopeName: `${scopeLabel} -> ${match.name}`,
							};
						}
					}
					return {
						kind: "symbol",
						sym: match,
						displayName: segments.length > 1 ? query : match.name,
						drilled: segments.length > 1,
					};
				}

				// Intermediate segment: try module exports first, then interface/class/type members!
				const nextSeg = segments[idx + 1]!;
				const nsExports = await project.checker.getExportsOfModule(resolvedMatch);
				const hasInNs = nsExports.some(
					(e) => e.name === nextSeg || e.name.toLowerCase() === nextSeg.toLowerCase(),
				);
				if (hasInNs) {
					scopeExports = [...nsExports];
					scopeLabel = `${scopeLabel} -> ${match.name}`;
					continue;
				}

				// Try drilling into interface/class/value type properties (e.g. `Codec.pipe`)
				const memberPool: TsSymbol[] = [];
				if (resolvedMatch.flags & SymbolFlags.Type) {
					const declType = await project.checker.getDeclaredTypeOfSymbol(resolvedMatch);
					if (!declType.isErrorType()) {
						memberPool.push(...(await project.checker.getPropertiesOfType(declType)));
					}
				}
				if (memberPool.length === 0 && (resolvedMatch.flags & SymbolFlags.Value) !== 0) {
					const valType = await project.checker.getTypeOfSymbol(resolvedMatch);
					if (valType && !valType.isErrorType()) {
						memberPool.push(...(await project.checker.getPropertiesOfType(valType)));
					}
				}
				const hasInMembers = memberPool.some(
					(m) => m.name === nextSeg || m.name.toLowerCase() === nextSeg.toLowerCase(),
				);
				if (hasInMembers) {
					scopeExports = memberPool;
					scopeLabel = `${scopeLabel} -> ${match.name}`;
					continue;
				}

				// Combine both pools for helpful error candidates on the next iteration
				scopeExports = [...nsExports, ...memberPool];
				scopeLabel = `${scopeLabel} -> ${match.name}`;
			}

			throw new SymbolNotFoundError({
				file: specifierOrFile,
				query,
				message: `Export "${query}" not found in "${specifierOrFile}".`,
				hint: `Run \`typeprobe api ${specifierOrFile} --grep ${query}\` to search exports.`,
			});
		};

		const filterAndFormat = async (
			project: Project,
			allExports: readonly TsSymbol[],
			compiler: CompilerInfo,
			resolvedFrom: string,
			baseDir: string,
		): Promise<ApiOutput> => {
			const sourceFileCache = new Map<string, SourceFile | undefined>();
			let effectiveSpecifier = specifierOrFile;
			let totalExports = allExports.length;

			const targets: Array<{
				readonly sym: TsSymbol;
				readonly displayName?: string;
				readonly drilled: boolean;
			}> = [];

			let expandedPureNamespace = false;
			if (requestedSymbols.length > 0) {
				for (const req of requestedSymbols) {
					const res = await resolveDrillTarget(project, allExports, req, specifierOrFile);
					if (res.kind === "namespace") {
						expandedPureNamespace = true;
						effectiveSpecifier = res.scopeName;
						totalExports = res.exports.length;
						for (const s of [...res.exports].sort((a, b) =>
							a.name.localeCompare(b.name),
						)) {
							targets.push({ sym: s, drilled: false });
						}
					} else {
						targets.push({
							sym: res.sym,
							displayName: res.displayName,
							drilled: res.drilled,
						});
					}
				}
			} else {
				for (const s of [...allExports].sort((a, b) => a.name.localeCompare(b.name))) {
					targets.push({ sym: s, drilled: false });
				}
			}

			const isTargeted = requestedSymbols.length > 0;
			const filterMembers = Boolean(options.grep && isTargeted && !expandedPureNamespace);

			let selected = targets;
			if (options.grep && !filterMembers) {
				let matcher: (name: string) => boolean;
				try {
					const re = new RegExp(options.grep, "i");
					matcher = (name) => re.test(name);
				} catch {
					const lower = options.grep.toLowerCase();
					matcher = (name) => name.toLowerCase().includes(lower);
				}
				selected = selected.filter((t) => matcher(t.displayName ?? t.sym.name));
			}

			const matchedExports = selected.length;
			const limit = options.limit ?? (requestedSymbols.length > 0 ? 50 : 40);
			const sliced = limit > 0 ? selected.slice(0, limit) : selected;

			const formatted: ApiExport[] = [];
			for (const item of sliced) {
				formatted.push(
					await formatApiExport(project, item.sym, {
						displayName: item.displayName,
						full: Boolean(options.full),
						targeted: isTargeted && !expandedPureNamespace,
						includeDocs: options.includeDocs ?? false,
						inherited: options.inherited ?? false,
						expandAllOverloads: Boolean(
							options.full &&
								(item.drilled || (isTargeted && !expandedPureNamespace)),
						),
						...(filterMembers ? { memberGrep: options.grep } : {}),
						sourceFileCache,
						baseDir,
					}),
				);
			}

			return {
				compiler,
				specifier: effectiveSpecifier,
				resolvedFrom,
				totalExports,
				matchedExports,
				truncated: sliced.length < matchedExports,
				...(localSubpaths?.length ? { subpaths: localSubpaths } : {}),
				exports: formatted,
			};
		};

		const deadline = createOperationDeadline("api", options.timeoutMs);
		if (localTargetFile) {
			const session = getSession(localTargetFile, options.project);
			return runWithSessionDeadline(
				session,
				[localTargetFile],
				async (snapshot) => {
					const { project, sourceFile } = await session.getProjectAndSource(
						snapshot,
						localTargetFile!,
					);
					const modSym = await project.checker.getSymbolAtLocation(sourceFile);
					const allExports = modSym
						? await project.checker.getExportsOfModule(modSym)
						: [];
					return filterAndFormat(
						project,
						allExports,
						session.compiler,
						localTargetFile!,
						session.root,
					);
				},
				deadline,
				true,
			);
		}

		// Package / subpath specifier: resolve via isolated single-file virtual tsconfig in TS7 overlay!
		const ref = resolveProjectRef(cwd, options.project);
		const compiler = resolveTs7Executable(ref.root);

		const probeFileName = "__typeprobe_api_probe__.ts";
		const probeCode = `import type * as __typeprobe_mod from ${JSON.stringify(specifierOrFile)};\nexport type __Probe = typeof __typeprobe_mod;\n`;
		const {
			evalFile: probeFile,
			effectiveProjectFile,
			virtualFs,
		} = createEvalVirtualFs(
			ref,
			probeFileName,
			probeCode,
			true,
			"__typeprobe_api_tsconfig__.json",
		);

		const session = new Ts7Session(compiler, ref.root, effectiveProjectFile, virtualFs);
		let apiTimedOut = false;
		const removeApiCleanup = deadline?.onTimeout(() => {
			apiTimedOut = true;
		});
		try {
			return await runWithSessionDeadline(
				session,
				[probeFile],
				async (snapshot) => {
					const { project } = await session.getProjectAndSource(snapshot, probeFile);
					const idx = probeCode.indexOf("__typeprobe_mod");
					const sym = await project.checker.getSymbolAtPosition(probeFile, idx);
					const aliased = sym ? await project.checker.getAliasedSymbol(sym) : undefined;
					if (!aliased || (await project.checker.isUnknownSymbol(aliased))) {
						// Look for the base package's `package.json` to suggest valid subpaths!
						const candidates = findSpecifierSuggestions(ref.root, specifierOrFile);
						throw new SymbolNotFoundError({
							file: specifierOrFile,
							query: specifierOrFile,
							message: `Could not resolve module "${specifierOrFile}" from ${ref.projectFile ?? ref.root}.`,
							...(candidates.length > 0 ? { candidates } : {}),
							hint:
								candidates.length > 0
									? "Pass one of the valid package exports above, or check -p/--project."
									: "Pass -p/--project pointing to the tsconfig.json of a project where the package is installed.",
						});
					}
					const allExports = await project.checker.getExportsOfModule(aliased);
					return filterAndFormat(
						project,
						allExports,
						compiler,
						ref.projectFile ?? ref.root,
						ref.root,
					);
				},
				deadline,
				false,
			);
		} finally {
			removeApiCleanup?.();
			if (!apiTimedOut) {
				await session.close();
			}
		}
	};

	const evalImpl = async (code: string, options: EvalOptions = {}): Promise<EvalOutput> => {
		const deadline = createOperationDeadline("eval", options.timeoutMs);
		const cwd = path.resolve(options.cwd ?? process.cwd());
		const requestedFile = options.file ? path.resolve(cwd, options.file) : undefined;
		const ref = resolveProjectRef(requestedFile ?? cwd, options.project);
		const compiler = resolveTs7Executable(ref.root);

		const isolated = options.isolated ?? true;
		const evalTarget = requestedFile ?? "__typeprobe_eval__.ts";
		const { evalFile, effectiveProjectFile, virtualFs } = createEvalVirtualFs(
			ref,
			evalTarget,
			code,
			isolated,
		);

		const session = new Ts7Session(compiler, ref.root, effectiveProjectFile, virtualFs);
		let evalTimedOut = false;
		const removeEvalCleanup = deadline?.onTimeout(() => {
			evalTimedOut = true;
			if (options.includeCost) clearTs6CostCache();
		});
		try {
			return await runWithSessionDeadline(
				session,
				[evalFile],
				async (snapshot) => {
					const { project, sourceFile } = await session.getProjectAndSource(
						snapshot,
						evalFile,
					);

					const [syntactic, semantic] = await Promise.all([
						project.program.getSyntacticDiagnostics(evalFile),
						project.program.getSemanticDiagnostics(evalFile),
					]);
					const starts = lineStarts(stripBom(sourceFile.text));
					const diagnostics: EvalDiagnostic[] = [...syntactic, ...semantic]
						.map((d) => {
							const lc = positionAt(starts, d.pos);
							return {
								line: lc.line + 1,
								column: lc.character + 1,
								code: d.code,
								category: mapDiagCategory(d.category),
								message: flattenNativeDiag(d),
							};
						})
						.sort((a, b) => a.line - b.line || a.column - b.column || a.code - b.code);

					const errorCount = diagnostics.filter((d) => d.category === "error").length;

					// Inspect exported declarations; if none are exported, inspect all top-level declarations
					let decls = collectAuditableDeclarations(sourceFile, false);
					if (decls.length === 0) {
						decls = collectAuditableDeclarations(sourceFile, true);
					}

					const symbols: AuditSymbol[] = [];
					for (const decl of decls) {
						deadline?.throwIfExpired();
						const hover = await resolveNodeHover(
							project,
							sourceFile,
							evalFile,
							decl.position,
							decl.line,
							decl.column,
							{
								full: options.full ?? true,
								includeDocs: false,
								sortUnions: options.sortUnions ?? false,
								expandInterfaces: true,
							},
						);
						const issues = typeReadabilityIssues(hover.signature, {
							noAny: true,
							...(options.allow?.length ? { allow: options.allow } : {}),
						});
						const metrics = computeTypeMetrics(hover.signature, hover.unionMembers);
						symbols.push({
							name: decl.name,
							kind: decl.kind,
							exported: decl.exported,
							line: decl.line,
							column: decl.column,
							signature: hover.signature,
							...(hover.returnType ? { returnType: hover.returnType } : {}),
							issues,
							metrics,
						});
					}

					let surfaceCost: TypeCost | undefined;
					let checkCost: TypeCost | undefined;
					if (options.includeCost) {
						deadline?.throwIfExpired();
						const measured = await measureTs6PositionCosts(
							evalFile,
							symbols.map((s) => ({ line: s.line, column: s.column })),
							{
								project: ref.projectFile,
								includeCombined: symbols.length > 0,
								includeCheck: true,
								virtualFiles: { [evalFile]: code },
								isolated,
								timeoutMs: deadline?.remainingMs(),
								totalTimeoutMs: deadline?.timeoutMs,
								timeoutLabel: "eval --cost",
							},
						);
						surfaceCost = measured.combined;
						checkCost = measured.checkCost;
						for (let i = 0; i < symbols.length; i++) {
							symbols[i] = { ...symbols[i]!, cost: measured.costs[i] };
						}
					}

					const readabilityFailed =
						Boolean(options.readable) &&
						symbols.some((s) =>
							s.issues.some(
								(i) =>
									i.rule === "utility-type" ||
									i.rule === "object-intersection" ||
									i.rule === "truncation" ||
									i.rule === "oversized",
							),
						);
					const anyFailed =
						Boolean(options.noAny) &&
						symbols.some((s) => s.issues.some((i) => i.rule === "any-leak"));

					return {
						compiler,
						resolvedFrom: ref.projectFile ?? ref.root,
						diagnostics,
						errorCount,
						symbols,
						...(surfaceCost ? { surfaceCost } : {}),
						...(checkCost ? { checkCost } : {}),
						passed: errorCount === 0 && !readabilityFailed && !anyFailed,
					};
				},
				deadline,
				false,
			);
		} finally {
			removeEvalCleanup?.();
			if (!evalTimedOut) {
				await session.close();
			}
		}
	};

	const completionsImpl = async (query: CompletionQuery): Promise<readonly CompletionEntry[]> => {
		const deadline = createOperationDeadline("completions", query.timeoutMs);
		const absFile = assertExistingFile(query.file);
		const session = getSession(absFile, query.project);
		return runWithSessionDeadline(
			session,
			[absFile],
			async (snapshot) => {
				const { project, sourceFile } = await session.getProjectAndSource(
					snapshot,
					absFile,
				);
				const position = offsetForLineColumn(
					sourceFile.text,
					query.line,
					query.column,
					absFile,
				);
				const info = await project.checker.getCompletionsAtPosition(absFile, position);
				return (info?.entries ?? []).map((e) => ({
					name: e.name,
					...(e.kind !== undefined ? { kind: e.kind } : {}),
					...(e.sortText !== undefined ? { sortText: e.sortText } : {}),
					...(e.insertText !== undefined ? { insertText: e.insertText } : {}),
					...(e.detail !== undefined ? { detail: e.detail } : {}),
				}));
			},
			deadline,
			true,
		);
	};

	const completionsAtTargetsImpl = async (
		rawTargets: readonly (string | ParsedTarget)[],
		options: TargetCompletionsOptions = {},
	): Promise<CompletionsOutput> => {
		const deadline = createOperationDeadline("hover --completions", options.timeoutMs);
		const parsedTargets = rawTargets.map((t) =>
			typeof t === "string"
				? { raw: t, parsed: parseTargetArg(t) }
				: { raw: undefined, parsed: t },
		);
		const absFiles = parsedTargets.map((t) => assertExistingFile(t.parsed.file));
		const firstSession = getSession(absFiles[0]!, options.project);

		const bySession = new Map<Ts7Session, number[]>();
		for (let i = 0; i < parsedTargets.length; i++) {
			const session = getSession(absFiles[i]!, options.project);
			const list = bySession.get(session) ?? [];
			list.push(i);
			bySession.set(session, list);
		}

		const expected = options.contains?.filter((s) => s.length > 0) ?? [];
		const results = new Array<CompletionsTargetResult>(parsedTargets.length);

		for (const [session, indices] of bySession) {
			const sessionFiles = [...new Set(indices.map((i) => absFiles[i]!))];
			await runWithSessionDeadline(
				session,
				sessionFiles,
				async (snapshot) => {
					for (const idx of indices) {
						deadline?.throwIfExpired();
						const entry = parsedTargets[idx]!;
						const absFile = absFiles[idx]!;
						const { project, sourceFile } = await session.getProjectAndSource(
							snapshot,
							absFile,
						);
						const cleanText = stripBom(sourceFile.text);
						const starts = lineStarts(cleanText);

						let line: number;
						let column: number;
						let position: number;

						if (entry.parsed.kind === "name") {
							const nameTarget = entry.parsed;
							const found = lookupName(
								sourceFile,
								nameTarget.name,
								nameTarget.line,
								nameTarget.file,
								() =>
									nearbyCandidates(absFile, {
										line: nameTarget.line,
										query: nameTarget.name,
										strict: true,
									}),
							);
							const nameNode = getNameNode(found.node);
							const startPos = nameNode.getStart(sourceFile);
							const endPos = nameNode.getEnd();
							position =
								options.cursor === "end"
									? endPos
									: typeof options.cursor === "number"
										? Math.min(endPos, startPos + Math.max(0, options.cursor))
										: startPos;
							const lc = positionAt(starts, position);
							line = lc.line + 1;
							column = lc.character + 1;
						} else if (entry.parsed.kind === "text") {
							line = entry.parsed.line;
							const startCol = resolveTextColumn(
								cleanText,
								{ line, text: entry.parsed.text },
								entry.parsed.file,
							);
							const cursor = options.cursor ?? "end";
							if (cursor === "start") {
								column = startCol;
							} else if (cursor === "end") {
								column = startCol + entry.parsed.text.length;
							} else {
								column = startCol + Math.max(0, cursor);
							}
							position = offsetForLineColumn(cleanText, line, column, absFile);
						} else {
							line = entry.parsed.line;
							column =
								typeof options.cursor === "number"
									? entry.parsed.column + Math.max(0, options.cursor)
									: entry.parsed.column;
							position = offsetForLineColumn(cleanText, line, column, absFile);
						}

						const info = await project.checker.getCompletionsAtPosition(
							absFile,
							position,
						);
						const entries: CompletionEntry[] = (info?.entries ?? []).map((e) => ({
							name: e.name,
							...(e.kind !== undefined ? { kind: e.kind } : {}),
							...(e.sortText !== undefined ? { sortText: e.sortText } : {}),
							...(e.insertText !== undefined ? { insertText: e.insertText } : {}),
							...(e.detail !== undefined ? { detail: e.detail } : {}),
						}));
						const completions = entries.map((e) => e.name);
						const nameSet = new Set(completions);
						const missing = expected.filter((item) => !nameSet.has(item));

						results[idx] = {
							file: absFile,
							line,
							column,
							...(entry.raw ? { target: entry.raw } : {}),
							completions,
							entries,
							...(missing.length > 0 ? { missing } : {}),
						};
					}
				},
				deadline,
				true,
			);
		}

		const passed = results.every((r) => (r.missing?.length ?? 0) === 0);
		return { compiler: firstSession.compiler, results, passed };
	};

	const evalCompletionsImpl = async (
		rawCode: string,
		options: EvalCompletionsOptions = {},
	): Promise<CompletionsOutput> => {
		const deadline = createOperationDeadline("eval --completions", options.timeoutMs);
		const MARKER = "/*|*/";
		const markerIdx = rawCode.indexOf(MARKER);
		let cleanCode = rawCode;
		let line = options.line;
		let column = options.column;
		let markerPos: number | undefined;

		if (markerIdx >= 0) {
			cleanCode = rawCode.slice(0, markerIdx) + rawCode.slice(markerIdx + MARKER.length);
			markerPos = markerIdx;
			const lc = positionAt(lineStarts(stripBom(cleanCode)), markerPos);
			line = lc.line + 1;
			column = lc.character + 1;
		} else if (line === undefined || column === undefined) {
			throw new TargetParseError({
				input: "eval --completions",
				message: "No cursor position specified for `typeprobe eval --completions`.",
				hint: 'Place /*|*/ at the cursor in the snippet (e.g. `const x: State = "/*|*/";`) or pass --cursor <line>:<col>.',
			});
		}

		const cwd = path.resolve(options.cwd ?? process.cwd());
		const requestedFile = options.file ? path.resolve(cwd, options.file) : undefined;
		const ref = resolveProjectRef(requestedFile ?? cwd, options.project);
		const compiler = resolveTs7Executable(ref.root);

		const evalTarget = requestedFile ?? "__typeprobe_eval__.ts";
		const { evalFile, effectiveProjectFile, virtualFs } = createEvalVirtualFs(
			ref,
			evalTarget,
			cleanCode,
			options.isolated ?? true,
		);

		const expected = options.contains?.filter((s) => s.length > 0) ?? [];
		const session = new Ts7Session(compiler, ref.root, effectiveProjectFile, virtualFs);
		let compTimedOut = false;
		const removeCompCleanup = deadline?.onTimeout(() => {
			compTimedOut = true;
		});
		try {
			return await runWithSessionDeadline(
				session,
				[evalFile],
				async (snapshot) => {
					const { project, sourceFile } = await session.getProjectAndSource(
						snapshot,
						evalFile,
					);
					const position =
						markerPos ?? offsetForLineColumn(sourceFile.text, line!, column!, evalFile);
					const info = await project.checker.getCompletionsAtPosition(evalFile, position);
					const entries: CompletionEntry[] = (info?.entries ?? []).map((e) => ({
						name: e.name,
						...(e.kind !== undefined ? { kind: e.kind } : {}),
						...(e.sortText !== undefined ? { sortText: e.sortText } : {}),
						...(e.insertText !== undefined ? { insertText: e.insertText } : {}),
						...(e.detail !== undefined ? { detail: e.detail } : {}),
					}));
					const completions = entries.map((e) => e.name);
					const nameSet = new Set(completions);
					const missing = expected.filter((item) => !nameSet.has(item));
					return {
						compiler,
						results: [
							{
								file: evalFile,
								line: line!,
								column: column!,
								completions,
								entries,
								...(missing.length > 0 ? { missing } : {}),
							},
						],
						passed: missing.length === 0,
					};
				},
				deadline,
				false,
			);
		} finally {
			removeCompCleanup?.();
			if (!compTimedOut) {
				await session.close();
			}
		}
	};

	const projectCostImpl = async (options?: {
		readonly project?: string;
		readonly file?: string;
		readonly cwd?: string;
		readonly timeoutMs?: number;
	}): Promise<ProjectCost> => {
		const cwd = path.resolve(options?.cwd ?? process.cwd());
		const ref = resolveProjectRef(options?.file ?? cwd, options?.project);
		const compiler = resolveTs7Executable(ref.root);
		return runTs7ExtendedDiagnostics(compiler, {
			project: ref.projectFile,
			file: options?.file ? path.resolve(cwd, options.file) : undefined,
			cwd: ref.root,
			timeoutMs: options?.timeoutMs,
		});
	};

	const traceImpl = async (options: TraceOptions = {}): Promise<TraceOutput> => {
		const cwd = path.resolve(options.cwd ?? process.cwd());
		const ref = resolveProjectRef(cwd, options.project);
		const compiler = resolveTs7Executable(ref.root);
		return runTs7Trace(compiler, {
			projectFile: ref.projectFile,
			rootDir: ref.root,
			groupDepth: options.groupDepth ?? 3,
			top: options.top ?? 15,
			minMs: options.minMs ?? 1,
			maxCheckMs: options.maxCheckMs,
			timeoutMs: options.timeoutMs,
		});
	};

	return {
		service: {
			hover: (targets, options) => wrapPromise(() => hoverImpl(targets, options)),
			audit: (inputs, options) => wrapPromise(() => auditImpl(inputs, options)),
			diff: (options) => wrapPromise(() => diffImpl(options)),
			api: (specifierOrFile, options) => wrapPromise(() => apiImpl(specifierOrFile, options)),
			evalCode: (code, options) => wrapPromise(() => evalImpl(code, options)),
			completions: (query) => wrapPromise(() => completionsImpl(query)),
			completionsAtTargets: (targets, options) =>
				wrapPromise(() => completionsAtTargetsImpl(targets, options)),
			evalCompletions: (code, options) =>
				wrapPromise(() => evalCompletionsImpl(code, options)),
			projectCost: (options) => wrapPromise(() => projectCostImpl(options)),
			trace: (options) => wrapPromise(() => traceImpl(options)),
		},
		close,
	};
}

/**
 * Effect v4 scoped `Layer` providing `Typeprobe`.
 * Lazily opens TS7 sessions on demand and closes all child processes when the scope exits.
 */
export const TypeprobeLive: Layer.Layer<Typeprobe> = Layer.effect(
	Typeprobe,
	Effect.acquireRelease(
		Effect.sync(() => makeTypeprobeService()),
		(handle) => Effect.promise(() => handle.close()),
	).pipe(Effect.map((h) => h.service)),
);
