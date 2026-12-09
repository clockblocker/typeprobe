import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type * as TS6 from "typescript6";
import { CompilerError } from "../errors.ts";
import type { CheckCostBreakdown, ImportedCostItem, TypeCost } from "../schema.ts";

/**
 * Core TypeScript 6 deterministic fresh-checker instantiation counter.
 * Shared by in-process `typeprobe/testing` calls and the interruptible
 * `cost-ts6-worker.ts` Worker used when a `--timeout` watchdog is active.
 */

export interface CostPosition {
	readonly line: number;
	readonly column: number;
	/** Optional defining file when measuring re-exported barrel symbols in the same TS6 program. */
	readonly file?: string;
}

export interface CostMeasureCoreOptions {
	readonly cwd?: string;
	readonly project?: string;
	readonly includeCombined?: boolean;
	readonly includeCheck?: boolean;
	readonly includeCheckBreakdown?: boolean;
	readonly virtualFiles?: Readonly<Record<string, string>>;
	readonly isolated?: boolean;
}

export interface CostMeasureResult {
	readonly costs: TypeCost[];
	readonly combined?: TypeCost;
	readonly checkCost?: TypeCost;
	readonly checkBreakdown?: CheckCostBreakdown;
}

type Ts6Module = typeof TS6;
type CountingChecker = TS6.TypeChecker &
	Pick<TS6.Program, "getInstantiationCount" | "getTypeCount"> & {
		readonly getDiagnostics?: (sourceFile?: TS6.SourceFile) => readonly TS6.Diagnostic[];
	};
type CreateTypeChecker = (host: TS6.Program) => CountingChecker;

const VIRTUAL_LIB_DIR = "/__typeprobe_ts6_lib__";

let ts6Promise: Promise<Ts6Module> | undefined;
let embeddedLibsCache: Map<string, string> | null | undefined;
let diskLibDirCache: string | null | undefined;

async function loadTs6(): Promise<Ts6Module> {
	if (!ts6Promise) {
		ts6Promise = import("typescript6").then((mod) => {
			const m = mod as Ts6Module & { default?: Ts6Module };
			return typeof m.createProgram === "function" ? m : (m.default ?? m);
		});
	}
	return ts6Promise;
}

async function getEmbeddedLibs(): Promise<Map<string, string> | null> {
	if (embeddedLibsCache !== undefined) return embeddedLibsCache;
	const { EMBEDDED_TS6_LIBS_GZ_BASE64 } = await import("./ts6-libs.ts");
	if (!EMBEDDED_TS6_LIBS_GZ_BASE64) {
		embeddedLibsCache = null;
		return null;
	}
	const gz = Buffer.from(EMBEDDED_TS6_LIBS_GZ_BASE64, "base64");
	const json = Buffer.from(Bun.gunzipSync(gz)).toString("utf8");
	const parsed = JSON.parse(json) as Record<string, string>;
	embeddedLibsCache = new Map(Object.entries(parsed));
	return embeddedLibsCache;
}

function getDiskLibDir(): string | null {
	if (diskLibDirCache !== undefined) return diskLibDirCache;
	try {
		if (!import.meta.url.includes("/$bunfs") && !import.meta.url.includes("/~BUN/")) {
			const req = createRequire(import.meta.url);
			const pkg = req.resolve("typescript6/package.json");
			const libDir = path.join(path.dirname(pkg), "lib");
			if (fs.existsSync(path.join(libDir, "lib.d.ts"))) {
				diskLibDirCache = libDir;
				return diskLibDirCache;
			}
		}
	} catch {
		// Fall back to embedded libs
	}
	diskLibDirCache = null;
	return null;
}

interface CachedProgram {
	readonly program: TS6.Program;
	readonly files: Map<string, string>;
	readonly sourceFilesByNormPath: ReadonlyMap<string, TS6.SourceFile>;
	readonly costs: WeakMap<TS6.Node, TypeCost>;
}

export interface Ts6ProgramCacheStats {
	readonly size: number;
	readonly created: number;
}

const programCache = new Map<string, CachedProgram>();
const diskLibTextCache = new Map<string, string | null>();
const MAX_CACHED_PROGRAMS = 16;
let programCreateCount = 0;

function normalizePathKey(filePath: string): string {
	const resolved = path.resolve(filePath).replace(/\\/g, "/");
	return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function findSourceFile(cached: CachedProgram, fileAbs: string): TS6.SourceFile | undefined {
	return (
		cached.program.getSourceFile(fileAbs) ??
		cached.sourceFilesByNormPath.get(normalizePathKey(fileAbs))
	);
}

function fileStatSig(filePath: string): string | undefined {
	try {
		const s = fs.statSync(filePath);
		return `${s.mtimeMs}:${s.size}`;
	} catch {
		return undefined;
	}
}

function isCacheFresh(entry: CachedProgram): boolean {
	for (const [file, sig] of entry.files) {
		if (fileStatSig(file) !== sig) return false;
	}
	return true;
}

function createLibAwareHost(
	ts: Ts6Module,
	options: TS6.CompilerOptions,
	embeddedLibs: Map<string, string> | null,
	diskLibDir: string | null,
	virtualFiles?: ReadonlyMap<string, string>,
): TS6.CompilerHost {
	const host = ts.createCompilerHost(options);
	const origFileExists = host.fileExists.bind(host);
	const origReadFile = host.readFile.bind(host);
	const origGetSourceFile = host.getSourceFile.bind(host);
	const origDirectoryExists = host.directoryExists?.bind(host);
	const origRealpath = host.realpath?.bind(host);

	const normKey = (p: string): string => {
		const resolved = path.resolve(p).replace(/\\/g, "/");
		return process.platform === "win32" ? resolved.toLowerCase() : resolved;
	};

	const virtualDirs = new Set<string>();
	if (virtualFiles && virtualFiles.size > 0) {
		for (const vKey of virtualFiles.keys()) {
			let dir = path.dirname(path.resolve(vKey));
			while (!fs.existsSync(dir)) {
				virtualDirs.add(normKey(dir));
				const parent = path.dirname(dir);
				if (parent === dir) break;
				dir = parent;
			}
		}
	}

	const resolveVirtual = (fileName: string): string | undefined => {
		if (!virtualFiles || virtualFiles.size === 0) return undefined;
		return virtualFiles.get(normKey(fileName));
	};

	const resolveLibContent = (fileName: string): string | undefined => {
		const normalized = fileName.replace(/\\/g, "/");
		const base = path.posix.basename(normalized);
		if (!/^lib(\..+)?\.d\.ts$/i.test(base)) return undefined;
		if (
			normalized.startsWith(`${VIRTUAL_LIB_DIR}/`) ||
			normalized.includes("/$bunfs/") ||
			normalized.includes("/~BUN/") ||
			!origFileExists(fileName)
		) {
			if (diskLibDir) {
				let cachedText = diskLibTextCache.get(base);
				if (cachedText === undefined) {
					const diskFile = path.join(diskLibDir, base);
					cachedText = fs.existsSync(diskFile) ? fs.readFileSync(diskFile, "utf8") : null;
					diskLibTextCache.set(base, cachedText);
				}
				if (cachedText !== null) return cachedText;
			}
			return embeddedLibs?.get(base);
		}
		return undefined;
	};

	const origDefaultLibPath = host.getDefaultLibFileName.bind(host);
	host.getDefaultLibLocation = () => diskLibDir ?? VIRTUAL_LIB_DIR;
	host.getDefaultLibFileName = (opts) => {
		const base = path.basename(origDefaultLibPath(opts));
		return diskLibDir ? path.join(diskLibDir, base) : `${VIRTUAL_LIB_DIR}/${base}`;
	};
	host.fileExists = (fileName) => {
		if (resolveVirtual(fileName) !== undefined) return true;
		if (resolveLibContent(fileName) !== undefined) return true;
		return origFileExists(fileName);
	};
	if (origDirectoryExists) {
		host.directoryExists = (dirName) => {
			if (virtualDirs.has(normKey(dirName))) return true;
			return origDirectoryExists(dirName);
		};
	}
	if (origRealpath) {
		host.realpath = (fileName) => {
			if (resolveVirtual(fileName) !== undefined || virtualDirs.has(normKey(fileName))) {
				return path.resolve(fileName);
			}
			return origRealpath(fileName);
		};
	}
	host.readFile = (fileName) => {
		const vText = resolveVirtual(fileName);
		if (vText !== undefined) return vText;
		const libText = resolveLibContent(fileName);
		if (libText !== undefined) return libText;
		return origReadFile(fileName);
	};
	host.getSourceFile = (fileName, languageVersionOrOptions, onError, shouldCreateNew) => {
		const vText = resolveVirtual(fileName);
		if (vText !== undefined) {
			return ts.createSourceFile(fileName, vText, languageVersionOrOptions, true);
		}
		const libText = resolveLibContent(fileName);
		if (libText !== undefined) {
			return ts.createSourceFile(fileName, libText, languageVersionOrOptions, true);
		}
		return origGetSourceFile(fileName, languageVersionOrOptions, onError, shouldCreateNew);
	};
	return host;
}

function getCachedProgram(
	ts: Ts6Module,
	cwd: string,
	entryFileAbs: string,
	project: string | undefined,
	embeddedLibs: Map<string, string> | null,
	diskLibDir: string | null,
	virtualFiles?: ReadonlyMap<string, string>,
	isolated?: boolean,
): CachedProgram {
	let searchDir = path.dirname(entryFileAbs);
	while (!fs.existsSync(searchDir)) {
		const parent = path.dirname(searchDir);
		if (parent === searchDir) break;
		searchDir = parent;
	}
	let tsconfigPath = project
		? path.resolve(cwd, project)
		: (ts.findConfigFile(searchDir, ts.sys.fileExists, "tsconfig.json") ?? undefined);
	if (tsconfigPath && fs.existsSync(tsconfigPath) && fs.statSync(tsconfigPath).isDirectory()) {
		tsconfigPath = path.join(tsconfigPath, "tsconfig.json");
	}
	const hasTsconfig = Boolean(tsconfigPath && fs.existsSync(tsconfigPath));
	const hasVirtual = Boolean(virtualFiles && virtualFiles.size > 0);
	const normTsconfig = tsconfigPath ? normalizePathKey(tsconfigPath) : "";
	const tsconfigFullKey = !isolated && hasTsconfig ? `${normTsconfig}\0full` : undefined;
	const entryKey = `${normTsconfig}\0${normalizePathKey(entryFileAbs)}\0${isolated ? "iso" : "full"}`;

	let staleOldProgram: TS6.Program | undefined;
	if (!hasVirtual) {
		if (tsconfigFullKey) {
			const shared = programCache.get(tsconfigFullKey);
			if (shared) {
				if (isCacheFresh(shared)) {
					if (findSourceFile(shared, entryFileAbs)) {
						programCache.delete(tsconfigFullKey);
						programCache.set(tsconfigFullKey, shared);
						return shared;
					}
					staleOldProgram = shared.program;
				} else {
					staleOldProgram = shared.program;
					programCache.delete(tsconfigFullKey);
				}
			}
		}
		const existing = programCache.get(entryKey);
		if (existing) {
			if (isCacheFresh(existing)) {
				programCache.delete(entryKey);
				programCache.set(entryKey, existing);
				return existing;
			}
			staleOldProgram = existing.program;
			programCache.delete(entryKey);
		}
	}

	let rootNames: string[];
	let options: TS6.CompilerOptions;
	let storeKey = entryKey;
	if (!hasTsconfig || !tsconfigPath) {
		options = {
			target: ts.ScriptTarget.ES2024,
			module: ts.ModuleKind.ESNext,
			moduleResolution: ts.ModuleResolutionKind.Bundler,
			strict: true,
			allowJs: true,
			skipLibCheck: true,
			noEmit: true,
		};
		rootNames = [entryFileAbs];
	} else {
		const cfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
		if (cfg.error) {
			throw new CompilerError({
				message: `TS6 cost counter failed reading ${tsconfigPath}: ${ts.flattenDiagnosticMessageText(cfg.error.messageText, "\n")}`,
				hint: "Verify the tsconfig.json is valid JSON.",
			});
		}
		const baseConfig = (cfg.config ?? {}) as Record<string, unknown>;
		const relEntry = path
			.relative(path.dirname(tsconfigPath), entryFileAbs)
			.replace(/\\/g, "/");
		const entrySpec = path.isAbsolute(relEntry) ? entryFileAbs.replace(/\\/g, "/") : relEntry;
		const effectiveConfig = isolated
			? {
					...baseConfig,
					compilerOptions: {
						...((baseConfig.compilerOptions as Record<string, unknown> | undefined) ??
							{}),
						noEmit: true,
						composite: false,
						incremental: false,
						skipLibCheck: true,
					},
					files: [entrySpec],
					include: [],
					exclude: [],
				}
			: baseConfig;
		const parsed = ts.parseJsonConfigFileContent(
			effectiveConfig,
			ts.sys,
			path.dirname(tsconfigPath),
		);
		options = { ...parsed.options, skipLibCheck: true, noEmit: true };
		if (isolated) {
			rootNames = [entryFileAbs];
		} else {
			const normEntry = normalizePathKey(entryFileAbs);
			const hasEntry = parsed.fileNames.some((f) => normalizePathKey(f) === normEntry);
			rootNames = hasEntry ? parsed.fileNames : [...parsed.fileNames, entryFileAbs];
			if (hasEntry && tsconfigFullKey) {
				storeKey = tsconfigFullKey;
			}
		}
	}

	const host = createLibAwareHost(ts, options, embeddedLibs, diskLibDir, virtualFiles);
	programCreateCount += 1;
	const program = ts.createProgram({
		rootNames,
		options,
		host,
		oldProgram: staleOldProgram,
	});
	program.getTypeChecker();

	const files = new Map<string, string>();
	const sourceFilesByNormPath = new Map<string, TS6.SourceFile>();
	for (const sf of program.getSourceFiles()) {
		sourceFilesByNormPath.set(normalizePathKey(sf.fileName), sf);
		if (!sf.fileName.startsWith(VIRTUAL_LIB_DIR)) {
			const sig = fileStatSig(sf.fileName);
			if (sig) files.set(sf.fileName, sig);
		}
	}
	if (tsconfigPath) {
		const sig = fileStatSig(tsconfigPath);
		if (sig) files.set(tsconfigPath, sig);
	}

	const entry: CachedProgram = {
		program,
		files,
		sourceFilesByNormPath,
		costs: new WeakMap(),
	};
	if (!hasVirtual) {
		programCache.delete(storeKey);
		programCache.set(storeKey, entry);
		if (programCache.size > MAX_CACHED_PROGRAMS) {
			const oldest = programCache.keys().next().value;
			if (oldest) programCache.delete(oldest);
		}
	}
	return entry;
}

function createFreshChecker(
	ts: Ts6Module,
	program: TS6.Program,
	embeddedLibs: Map<string, string> | null,
	diskLibDir: string | null,
): CountingChecker {
	const exported = ts as unknown as { createTypeChecker?: CreateTypeChecker };
	if (typeof exported.createTypeChecker === "function") {
		return exported.createTypeChecker(program);
	}
	const options = program.getCompilerOptions();
	const host = createLibAwareHost(ts, options, embeddedLibs, diskLibDir);
	const origGet = host.getSourceFile.bind(host);
	host.getSourceFile = (fileName, ...rest) =>
		program.getSourceFile(fileName) ?? origGet(fileName, ...rest);
	const fresh = ts.createProgram({
		rootNames: program.getRootFileNames(),
		options,
		host,
		oldProgram: program,
		projectReferences: program.getProjectReferences(),
	});
	return fresh.getTypeChecker() as CountingChecker;
}

function findTs6NodeAt(
	ts: Ts6Module,
	sourceFile: TS6.SourceFile,
	line: number,
	column: number,
): TS6.Node | undefined {
	const pos = sourceFile.getPositionOfLineAndCharacter(line - 1, column - 1);
	let innermost: TS6.Node | undefined;
	const visit = (node: TS6.Node): void => {
		if (pos < node.getStart(sourceFile) || pos >= node.getEnd()) return;
		innermost = node;
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	if (!innermost) return undefined;

	for (let cur: TS6.Node | undefined = innermost; cur && cur !== sourceFile; cur = cur.parent) {
		if (
			ts.isVariableDeclaration(cur) ||
			ts.isFunctionDeclaration(cur) ||
			ts.isMethodDeclaration(cur) ||
			ts.isMethodSignature(cur) ||
			ts.isPropertyDeclaration(cur) ||
			ts.isPropertySignature(cur) ||
			ts.isPropertyAssignment(cur) ||
			ts.isParameter(cur) ||
			ts.isTypeAliasDeclaration(cur) ||
			ts.isInterfaceDeclaration(cur) ||
			ts.isClassDeclaration(cur) ||
			ts.isEnumDeclaration(cur)
		) {
			const name = (cur as { name?: TS6.Node }).name;
			if (name && pos >= name.getStart(sourceFile) && pos < name.getEnd()) {
				return cur;
			}
		}
		if (ts.isCallExpression(cur)) {
			const expr = ts.isPropertyAccessExpression(cur.expression)
				? cur.expression.name
				: cur.expression;
			if (pos >= expr.getStart(sourceFile) && pos < expr.getEnd()) {
				return cur;
			}
		}
	}
	return innermost;
}

function forceEvaluateNodeType(ts: Ts6Module, checker: CountingChecker, node: TS6.Node): void {
	const flags = ts.TypeFormatFlags.NoTruncation;
	if (ts.isCallExpression(node)) {
		const sig = checker.getResolvedSignature(node);
		if (sig) {
			checker.signatureToString(sig, node, flags);
			checker.typeToString(checker.getReturnTypeOfSignature(sig), node, flags);
			return;
		}
	}
	if (
		ts.isFunctionDeclaration(node) ||
		ts.isMethodDeclaration(node) ||
		ts.isMethodSignature(node)
	) {
		const sig = checker.getSignatureFromDeclaration(node);
		if (sig) {
			checker.signatureToString(sig, node, flags);
			checker.typeToString(checker.getReturnTypeOfSignature(sig), node, flags);
			return;
		}
	}
	if (ts.isTypeAliasDeclaration(node)) {
		const sym = checker.getSymbolAtLocation(node.name);
		const type = sym ? checker.getDeclaredTypeOfSymbol(sym) : checker.getTypeAtLocation(node);
		checker.typeToString(type, node, flags | ts.TypeFormatFlags.InTypeAlias);
		return;
	}
	if (ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) {
		const name = node.name;
		const sym = name ? checker.getSymbolAtLocation(name) : undefined;
		const type = sym ? checker.getDeclaredTypeOfSymbol(sym) : checker.getTypeAtLocation(node);
		checker.typeToString(type, node, flags);
		for (const prop of checker.getPropertiesOfType(type)) {
			const propType = checker.getTypeOfSymbolAtLocation(prop, node);
			checker.typeToString(propType, node, flags);
		}
		return;
	}
	const type = checker.getTypeAtLocation(node);
	checker.typeToString(type, node, flags);
}

export async function measureTs6PositionCostsDirect(
	file: string,
	positions: readonly CostPosition[],
	options?: CostMeasureCoreOptions,
): Promise<CostMeasureResult> {
	const ts = await loadTs6();
	const embeddedLibs = await getEmbeddedLibs();
	const diskLibDir = getDiskLibDir();
	const cwd = options?.cwd ?? process.cwd();
	const entryFileAbs = path.resolve(cwd, file);
	const virtualMap = options?.virtualFiles
		? new Map(
				Object.entries(options.virtualFiles).map(([k, v]) => {
					const abs = path.resolve(k).replace(/\\/g, "/");
					return [process.platform === "win32" ? abs.toLowerCase() : abs, v] as const;
				}),
			)
		: undefined;
	const cached = getCachedProgram(
		ts,
		cwd,
		entryFileAbs,
		options?.project,
		embeddedLibs,
		diskLibDir,
		virtualMap,
		options?.isolated,
	);
	const sourceFile = findSourceFile(cached, entryFileAbs);
	if (!sourceFile) {
		throw new CompilerError({
			message: `TS6 cost counter could not load source file: ${entryFileAbs}`,
			hint: "Check that the file exists and is included in the tsconfig.",
		});
	}

	const compilerLabel = `typescript ${ts.version}`;
	const safeRealNorm = (p: string): string => {
		let resolved = path.resolve(p);
		try {
			resolved =
				typeof fs.realpathSync.native === "function"
					? fs.realpathSync.native(resolved)
					: fs.realpathSync(resolved);
		} catch {
			// Keep resolved path for virtual files
		}
		return resolved.replace(/\\/g, "/").toLowerCase();
	};
	const resolvePosSourceFile = (posFile?: string): TS6.SourceFile | undefined => {
		if (!posFile) return sourceFile;
		const abs = path.resolve(cwd, posFile);
		const fast = findSourceFile(cached, abs);
		if (fast) return fast;
		const realNorm = safeRealNorm(abs);
		return cached.program.getSourceFiles().find((sf) => safeRealNorm(sf.fileName) === realNorm);
	};

	const resolvedSourceFiles: Array<TS6.SourceFile | undefined> = positions.map((p) =>
		resolvePosSourceFile(p.file),
	);
	const nodes = positions.map((p, i) => {
		const sf = resolvedSourceFiles[i];
		return sf ? findTs6NodeAt(ts, sf, p.line, p.column) : undefined;
	});

	const costs: TypeCost[] = nodes.map((node) => {
		if (!node) return { instantiations: 0, types: 0, compiler: compilerLabel };
		const hit = cached.costs.get(node);
		if (hit) return { ...hit };

		const checker = createFreshChecker(ts, cached.program, embeddedLibs, diskLibDir);
		const startInst = checker.getInstantiationCount();
		const startTypes = checker.getTypeCount();
		forceEvaluateNodeType(ts, checker, node);
		const measured: TypeCost = {
			instantiations: checker.getInstantiationCount() - startInst,
			types: checker.getTypeCount() - startTypes,
			compiler: compilerLabel,
		};
		cached.costs.set(node, measured);
		return { ...measured };
	});

	let combined: TypeCost | undefined;
	if (options?.includeCombined) {
		const uniqueNodes = [...new Set(nodes.filter((n): n is TS6.Node => n !== undefined))].sort(
			(a, b) => a.pos - b.pos || a.end - b.end || a.kind - b.kind,
		);
		if (uniqueNodes.length === 0) {
			combined = { instantiations: 0, types: 0, compiler: compilerLabel };
		} else if (uniqueNodes.length === 1) {
			const single = cached.costs.get(uniqueNodes[0]!);
			if (single) combined = { ...single };
		}
		if (!combined) {
			const checker = createFreshChecker(ts, cached.program, embeddedLibs, diskLibDir);
			const startInst = checker.getInstantiationCount();
			const startTypes = checker.getTypeCount();
			for (const node of uniqueNodes) {
				forceEvaluateNodeType(ts, checker, node);
			}
			combined = {
				instantiations: checker.getInstantiationCount() - startInst,
				types: checker.getTypeCount() - startTypes,
				compiler: compilerLabel,
			};
		}
	}

	let checkCost: TypeCost | undefined;
	let checkBreakdown: CheckCostBreakdown | undefined;
	if (options?.includeCheck) {
		const checkFiles = [
			...new Set([
				sourceFile,
				...resolvedSourceFiles.filter((sf): sf is TS6.SourceFile => sf !== undefined),
			]),
		];
		const checker = createFreshChecker(ts, cached.program, embeddedLibs, diskLibDir);
		const startInst = checker.getInstantiationCount();
		const startTypes = checker.getTypeCount();
		for (const sf of checkFiles) {
			if (typeof checker.getDiagnostics === "function") {
				checker.getDiagnostics(sf);
			} else {
				cached.program.getSemanticDiagnostics(sf);
			}
		}
		checkCost = {
			instantiations: checker.getInstantiationCount() - startInst,
			types: checker.getTypeCount() - startTypes,
			compiler: compilerLabel,
		};

		if (options.includeCheckBreakdown && checkCost.instantiations > 0) {
			const checkFileSet = new Set(checkFiles.map((sf) => normalizePathKey(sf.fileName)));
			const warmChecker = createFreshChecker(ts, cached.program, embeddedLibs, diskLibDir);

			// Collect referenced identifiers and `Ns.Member` accesses outside import declarations
			// so unused imports and unreferenced namespace members are not warmed.
			const referencedIdentifiers = new Set<string>();
			const referencedNsMembers = new Map<string, Set<string>>();
			const collectRefs = (node: TS6.Node): void => {
				if (ts.isImportDeclaration(node)) return;
				if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
					const set = referencedNsMembers.get(node.expression.text) ?? new Set<string>();
					set.add(node.name.text);
					referencedNsMembers.set(node.expression.text, set);
				} else if (ts.isQualifiedName(node) && ts.isIdentifier(node.left)) {
					const set = referencedNsMembers.get(node.left.text) ?? new Set<string>();
					set.add(node.right.text);
					referencedNsMembers.set(node.left.text, set);
				}
				if (ts.isIdentifier(node)) {
					referencedIdentifiers.add(node.text);
				}
				ts.forEachChild(node, collectRefs);
			};
			for (const sf of checkFiles) collectRefs(sf);

			interface WarmTask {
				readonly sym: TS6.Symbol;
				readonly loc: TS6.Node;
			}

			const tasksByDepFile = new Map<string, WarmTask[]>();
			const seenSymbolsByDepFile = new Map<string, Set<TS6.Symbol>>();
			const isLibOrSelf = (fileName: string): boolean =>
				fileName.startsWith(VIRTUAL_LIB_DIR) ||
				/[/\\]lib(\.[^/\\]+)?\.d\.ts$/i.test(fileName) ||
				checkFileSet.has(normalizePathKey(fileName));

			const resolveTargetFile = (
				sym: TS6.Symbol,
			): { readonly resolved: TS6.Symbol; readonly depFile?: string } => {
				let resolved = sym;
				if (resolved.flags & ts.SymbolFlags.Alias) {
					try {
						resolved = warmChecker.getAliasedSymbol(resolved);
					} catch {
						// Unresolved alias
					}
				}
				const decls =
					resolved.declarations ??
					(resolved.valueDeclaration ? [resolved.valueDeclaration] : []);
				const depFile = decls[0]?.getSourceFile()?.fileName;
				return { resolved, depFile };
			};

			const addTask = (depFile: string | undefined, task: WarmTask): void => {
				if (!depFile || isLibOrSelf(depFile)) return;
				let seen = seenSymbolsByDepFile.get(depFile);
				if (!seen) {
					seen = new Set<TS6.Symbol>();
					seenSymbolsByDepFile.set(depFile, seen);
				}
				if (seen.has(task.sym)) return;
				seen.add(task.sym);
				const list = tasksByDepFile.get(depFile) ?? [];
				list.push(task);
				tasksByDepFile.set(depFile, list);
			};

			for (const sf of checkFiles) {
				for (const stmt of sf.statements) {
					if (ts.isImportDeclaration(stmt) && stmt.importClause) {
						if (
							stmt.importClause.name &&
							referencedIdentifiers.has(stmt.importClause.name.text)
						) {
							const sym = warmChecker.getSymbolAtLocation(stmt.importClause.name);
							if (sym) {
								const target = resolveTargetFile(sym);
								addTask(target.depFile, {
									sym: target.resolved,
									loc: stmt.importClause.name,
								});
							}
						}
						const nb = stmt.importClause.namedBindings;
						if (nb) {
							if (ts.isNamespaceImport(nb)) {
								const sym = warmChecker.getSymbolAtLocation(nb.name);
								const usedNames = referencedNsMembers.get(nb.name.text);
								if (sym && usedNames && usedNames.size > 0) {
									const { resolved } = resolveTargetFile(sym);
									const modExports = warmChecker.getExportsOfModule(resolved);
									for (const exp of modExports) {
										if (!usedNames.has(exp.name)) continue;
										const target = resolveTargetFile(exp);
										addTask(target.depFile, {
											sym: target.resolved,
											loc: nb.name,
										});
									}
								}
							} else if (ts.isNamedImports(nb)) {
								for (const el of nb.elements) {
									if (!referencedIdentifiers.has(el.name.text)) continue;
									const sym = warmChecker.getSymbolAtLocation(el.name);
									if (sym) {
										const target = resolveTargetFile(sym);
										addTask(target.depFile, {
											sym: target.resolved,
											loc: el.name,
										});
									}
								}
							}
						}
					} else if (
						ts.isExportDeclaration(stmt) &&
						stmt.moduleSpecifier &&
						stmt.exportClause &&
						ts.isNamedExports(stmt.exportClause)
					) {
						for (const el of stmt.exportClause.elements) {
							const sym = warmChecker.getSymbolAtLocation(el.name);
							if (sym) {
								const target = resolveTargetFile(sym);
								addTask(target.depFile, {
									sym: target.resolved,
									loc: el.name,
								});
							}
						}
					}
				}
			}

			// Warm each referenced imported symbol lazily without NoTruncation printing,
			// so unused members/deep prints do not inflate attribution or burn TS6 CPU.
			const warmImportedSymbol = (sym: TS6.Symbol, loc: TS6.Node): void => {
				if (sym.flags & ts.SymbolFlags.Value) {
					const t = warmChecker.getTypeOfSymbolAtLocation(sym, loc);
					for (const sig of warmChecker.getSignaturesOfType(t, ts.SignatureKind.Call)) {
						warmChecker.getReturnTypeOfSignature(sig);
					}
					for (const sig of warmChecker.getSignaturesOfType(
						t,
						ts.SignatureKind.Construct,
					)) {
						warmChecker.getReturnTypeOfSignature(sig);
					}
				}
				if (sym.flags & ts.SymbolFlags.Type) {
					warmChecker.getDeclaredTypeOfSymbol(sym);
				}
			};

			const rawDepCosts: ImportedCostItem[] = [];
			for (const [depFile, tasks] of tasksByDepFile) {
				const dInstStart = warmChecker.getInstantiationCount();
				const dTypesStart = warmChecker.getTypeCount();
				for (const task of tasks) {
					warmImportedSymbol(task.sym, task.loc);
				}
				const dInst = warmChecker.getInstantiationCount() - dInstStart;
				const dTypes = warmChecker.getTypeCount() - dTypesStart;
				if (dInst > 0 || dTypes > 0) {
					rawDepCosts.push({ file: depFile, instantiations: dInst, types: dTypes });
				}
			}

			const ownInstStart = warmChecker.getInstantiationCount();
			const ownTypesStart = warmChecker.getTypeCount();
			for (const sf of checkFiles) {
				if (typeof warmChecker.getDiagnostics === "function") {
					warmChecker.getDiagnostics(sf);
				} else {
					cached.program.getSemanticDiagnostics(sf);
				}
			}
			const ownInst = Math.min(
				checkCost.instantiations,
				warmChecker.getInstantiationCount() - ownInstStart,
			);
			const ownTypes = Math.min(checkCost.types, warmChecker.getTypeCount() - ownTypesStart);
			const importedInst = Math.max(0, checkCost.instantiations - ownInst);
			const importedTypes = Math.max(0, checkCost.types - ownTypes);

			checkBreakdown = {
				own: { instantiations: ownInst, types: ownTypes, compiler: compilerLabel },
				imported: {
					instantiations: importedInst,
					types: importedTypes,
					compiler: compilerLabel,
				},
				topImported: reconcileDepCosts(rawDepCosts, importedInst, importedTypes),
			};
		}
	}

	return {
		costs,
		...(combined ? { combined } : {}),
		...(checkCost ? { checkCost } : {}),
		...(checkBreakdown ? { checkBreakdown } : {}),
	};
}

function reconcileDepCosts(
	rawDepCosts: readonly ImportedCostItem[],
	importedInst: number,
	importedTypes: number,
): ImportedCostItem[] {
	if (importedInst <= 0 || rawDepCosts.length === 0) return [];

	const positiveInst = rawDepCosts.filter((d) => d.instantiations > 0);
	if (positiveInst.length === 0) return [];

	const totalRawInst = positiveInst.reduce((sum, d) => sum + d.instantiations, 0);
	const totalRawTypes = positiveInst.reduce((sum, d) => sum + d.types, 0);

	const scaleInst = totalRawInst > importedInst ? importedInst / totalRawInst : 1;
	const scaleTypes =
		importedTypes <= 0 ? 0 : totalRawTypes > importedTypes ? importedTypes / totalRawTypes : 1;

	const items = positiveInst.map((d) => {
		const exactInst = d.instantiations * scaleInst;
		const floorInst = Math.min(importedInst, Math.floor(exactInst));
		const exactTypes = d.types * scaleTypes;
		const floorTypes = Math.min(importedTypes, Math.floor(exactTypes));
		return {
			file: d.file,
			instantiations: floorInst,
			types: floorTypes,
			instRem: exactInst - floorInst,
			typesRem: exactTypes - floorTypes,
			rawInst: d.instantiations,
		};
	});

	if (scaleInst < 1) {
		let instRemainder = importedInst - items.reduce((sum, i) => sum + i.instantiations, 0);
		if (instRemainder > 0) {
			const byInstRem = [...items].sort(
				(a, b) =>
					b.instRem - a.instRem || b.rawInst - a.rawInst || a.file.localeCompare(b.file),
			);
			for (const item of byInstRem) {
				if (instRemainder <= 0) break;
				if (item.instantiations < importedInst) {
					item.instantiations += 1;
					instRemainder -= 1;
				}
			}
		}
	}

	if (scaleTypes < 1 && importedTypes > 0) {
		let typesRemainder = importedTypes - items.reduce((sum, i) => sum + i.types, 0);
		if (typesRemainder > 0) {
			const byTypesRem = [...items].sort(
				(a, b) =>
					b.typesRem - a.typesRem ||
					b.rawInst - a.rawInst ||
					a.file.localeCompare(b.file),
			);
			for (const item of byTypesRem) {
				if (typesRemainder <= 0) break;
				if (item.types < importedTypes) {
					item.types += 1;
					typesRemainder -= 1;
				}
			}
		}
	}

	return items
		.filter((d) => d.instantiations > 0)
		.sort(
			(a, b) =>
				b.instantiations - a.instantiations ||
				b.types - a.types ||
				a.file.localeCompare(b.file),
		)
		.slice(0, 5)
		.map(({ file, instantiations, types }) => ({ file, instantiations, types }));
}

export function getTs6ProgramCacheStats(): Ts6ProgramCacheStats {
	return { size: programCache.size, created: programCreateCount };
}

export function clearDirectTs6CostCache(): void {
	programCache.clear();
	programCreateCount = 0;
}
