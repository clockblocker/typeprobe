import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	CompilerError,
	CompilerNotFoundError,
	DEFAULT_TIMEOUT_HINT,
	TimeoutError,
} from "../errors.ts";
import type { CompilerInfo, ProjectCost } from "../schema.ts";

const execFileAsync = promisify(execFile);

declare const __TYPEPROBE_DEFAULT_TS_EXE__: string | undefined;

const platformPkgName = () => `@typescript/typescript-${process.platform}-${process.arch}`;
const previewPkgName = () => `@typescript/native-preview-${process.platform}-${process.arch}`;
const effectTsgoPlatformPkgName = () => `@effect/tsgo-${process.platform}-${process.arch}`;
const exeSuffix = () => (process.platform === "win32" ? ".exe" : "");

function normalizeWinLongPath(p: string): string {
	if (process.platform === "win32" && p.length >= 248 && !p.startsWith("\\\\?\\")) {
		return `\\\\?\\${p}`;
	}
	return p;
}

function readPackageVersionNear(exePath: string): string {
	try {
		const pkgPath = path.resolve(path.dirname(exePath), "..", "package.json");
		if (fs.existsSync(pkgPath)) {
			const json = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
			if (typeof json.version === "string") return json.version;
		}
	} catch {
		// Fall through
	}
	return "7.x";
}

function resolveEffectTsgoBinary(
	platformDir: string,
	projectDir: string,
	suffix: string,
): string | undefined {
	// Match installed typescript / @typescript/native gitHead via lib/upstream.json when available
	try {
		const upstreamPath = path.join(platformDir, "lib", "upstream.json");
		if (fs.existsSync(upstreamPath)) {
			const upstream = JSON.parse(fs.readFileSync(upstreamPath, "utf8")) as {
				readonly schemaVersion?: number;
				readonly tags?: { readonly typescript?: { readonly latest?: string } };
				readonly components?: {
					readonly typescript?: Record<string, { readonly gitHead?: string }>;
				};
			};
			const latest = upstream.tags?.typescript?.latest;
			const tsComponents = upstream.components?.typescript;
			if (upstream.schemaVersion === 5 && typeof latest === "string" && tsComponents) {
				const req = createRequire(path.join(projectDir, "package.json"));
				let targetGitHead: string | undefined;
				for (const pkgName of ["typescript", "@typescript/native"]) {
					try {
						const directPkgPath = path.join(
							projectDir,
							"node_modules",
							...pkgName.split("/"),
							"package.json",
						);
						const pkgPath = fs.existsSync(directPkgPath)
							? directPkgPath
							: req.resolve(`${pkgName}/package.json`);
						const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
							readonly version?: string;
							readonly gitHead?: string;
						};
						const major = Number((pkg.version ?? "").split(".")[0]);
						if (major >= 7 && typeof pkg.gitHead === "string") {
							targetGitHead = pkg.gitHead;
							break;
						}
					} catch {
						// Not installed at this level
					}
				}
				if (targetGitHead) {
					for (const [ver, comp] of Object.entries(tsComponents)) {
						if (comp?.gitHead !== targetGitHead) continue;
						const candidate =
							ver === latest
								? path.join(platformDir, "lib", `tsc${suffix}`)
								: path.join(
										platformDir,
										"artifacts",
										"typescript",
										ver,
										`tsc${suffix}`,
									);
						if (fs.existsSync(candidate)) return candidate;
					}
				}
			}
		}
	} catch {
		// Fall through to default lib/tsc
	}
	const defaultExe = path.join(platformDir, "lib", `tsc${suffix}`);
	return fs.existsSync(defaultExe) ? defaultExe : undefined;
}

function tryResolveEffectTsgoInDir(dir: string, suffix: string): CompilerInfo | undefined {
	const effectPlatPkg = effectTsgoPlatformPkgName();

	// 1. Direct hoisted platform package in node_modules/@effect/tsgo-<platform>-<arch>
	const directPlatDir = path.join(dir, "node_modules", ...effectPlatPkg.split("/"));
	if (fs.existsSync(directPlatDir)) {
		const exe = resolveEffectTsgoBinary(directPlatDir, dir, suffix);
		if (exe) {
			return {
				name: "@effect/tsgo",
				version: readPackageVersionNear(path.join(directPlatDir, "lib", `tsc${suffix}`)),
				exePath: normalizeWinLongPath(fs.realpathSync(exe)),
				source: "project",
			};
		}
	}

	// 2. pnpm / workspace layout via @effect/tsgo/package.json -> optional platform dep
	try {
		const req = createRequire(path.join(dir, "package.json"));
		const effectPkgPath = req.resolve("@effect/tsgo/package.json");
		const effectPkg = JSON.parse(fs.readFileSync(effectPkgPath, "utf8")) as {
			readonly version?: string;
		};
		const effectReq = createRequire(effectPkgPath);
		const platPkgPath = effectReq.resolve(`${effectPlatPkg}/package.json`);
		const platDir = path.dirname(platPkgPath);
		const exe = resolveEffectTsgoBinary(platDir, dir, suffix);
		if (exe) {
			return {
				name: "@effect/tsgo",
				version: effectPkg.version ?? readPackageVersionNear(exe),
				exePath: normalizeWinLongPath(fs.realpathSync(exe)),
				source: "project",
			};
		}
	} catch {
		// Not installed at this level
	}
	return undefined;
}

function tryResolveInDir(dir: string): CompilerInfo | undefined {
	if (!fs.existsSync(path.join(dir, "node_modules"))) return undefined;
	const suffix = exeSuffix();

	// Prefer @effect/tsgo when installed in the target project so Effect-patched TS7 matches `effect-tsgo`
	const effectTsgo = tryResolveEffectTsgoInDir(dir, suffix);
	if (effectTsgo) return effectTsgo;

	const directCandidates = [
		{
			name: "typescript",
			exe: path.join(
				dir,
				"node_modules",
				...platformPkgName().split("/"),
				"lib",
				`tsc${suffix}`,
			),
		},
		{
			name: "@typescript/native-preview",
			exe: path.join(
				dir,
				"node_modules",
				...previewPkgName().split("/"),
				"lib",
				`tsgo${suffix}`,
			),
		},
	];
	for (const c of directCandidates) {
		if (fs.existsSync(c.exe)) {
			return {
				name: c.name,
				version: readPackageVersionNear(c.exe),
				exePath: normalizeWinLongPath(fs.realpathSync(c.exe)),
				source: "project",
			};
		}
	}

	// Fallback via Node module resolution (handles workspace hoisting / pnpm symlinks)
	try {
		const req = createRequire(path.join(dir, "package.json"));
		const tsPkgPath = req.resolve("typescript/package.json");
		const tsPkg = JSON.parse(fs.readFileSync(tsPkgPath, "utf8")) as { version?: string };
		const major = Number((tsPkg.version ?? "").split(".")[0]);
		if (major >= 7) {
			const tsReq = createRequire(tsPkgPath);
			const platPkg = tsReq.resolve(`${platformPkgName()}/package.json`);
			const exe = path.join(path.dirname(platPkg), "lib", `tsc${suffix}`);
			if (fs.existsSync(exe)) {
				return {
					name: "typescript",
					version: tsPkg.version ?? readPackageVersionNear(exe),
					exePath: normalizeWinLongPath(fs.realpathSync(exe)),
					source: "project",
				};
			}
		}
	} catch {
		// Not installed at this level
	}
	return undefined;
}

const resolvedCache = new Map<string, CompilerInfo>();

/**
 * Resolve the TypeScript 7+ native executable (`tsc.exe` / `tsgo`).
 *
 * Resolution order:
 * 1. `TYPEPROBE_TS_EXE` environment variable override
 * 2. Nearest target project's `node_modules` walking up from `searchDir`
 * 3. Co-located binary next to `process.execPath` (`typeprobe-tsgo`, `tsgo`, `tsc`)
 * 4. Running-from-source `import.meta.url` node_modules (non-compiled Bun execution)
 * 5. `tsgo` found on `PATH`
 * 6. Build-time fallback (`__TYPEPROBE_DEFAULT_TS_EXE__`) or `process.cwd()` node_modules
 */
export function resolveTs7Executable(searchDir: string): CompilerInfo {
	const absSearch = path.resolve(searchDir);

	// 1. Explicit env override
	const envExe = process.env.TYPEPROBE_TS_EXE?.trim();
	if (envExe) {
		const resolved = path.resolve(envExe);
		if (!fs.existsSync(resolved)) {
			throw new CompilerNotFoundError({
				searchDir: absSearch,
				message: `TYPEPROBE_TS_EXE points to a missing file: ${resolved}`,
				hint: "Point TYPEPROBE_TS_EXE at a TypeScript 7+ native executable (tsc / tsgo), or unset it.",
			});
		}
		return {
			name: "typescript",
			version: readPackageVersionNear(resolved),
			exePath: normalizeWinLongPath(resolved),
			source: "env",
		};
	}

	const cached = resolvedCache.get(absSearch);
	if (cached && fs.existsSync(cached.exePath)) return cached;

	// 2. Walk ancestors of the target file/project for TS 7+
	let current = absSearch;
	for (;;) {
		const found = tryResolveInDir(current);
		if (found) {
			resolvedCache.set(absSearch, found);
			return found;
		}
		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}

	// 3. Co-located next to the compiled executable
	const suffix = exeSuffix();
	const execDir = path.dirname(process.execPath);
	const colocated = [
		path.join(execDir, `typeprobe-tsgo${suffix}`),
		path.join(execDir, `tsgo${suffix}`),
		path.join(execDir, `tsc${suffix}`),
		path.join(execDir, "lib", `tsc${suffix}`),
	];
	for (const candidate of colocated) {
		if (fs.existsSync(candidate)) {
			const info: CompilerInfo = {
				name: "typescript",
				version: readPackageVersionNear(candidate),
				exePath: normalizeWinLongPath(fs.realpathSync(candidate)),
				source: "colocated",
			};
			resolvedCache.set(absSearch, info);
			return info;
		}
	}

	// 4. Running from source (outside /$bunfs)
	if (!import.meta.url.includes("/$bunfs")) {
		try {
			const selfDir = path.dirname(fileURLToPath(import.meta.url));
			let dir = selfDir;
			for (;;) {
				const found = tryResolveInDir(dir);
				if (found) {
					const info: CompilerInfo = { ...found, source: "bundled" };
					resolvedCache.set(absSearch, info);
					return info;
				}
				const parent = path.dirname(dir);
				if (parent === dir) break;
				dir = parent;
			}
		} catch {
			// Ignore
		}
	}

	// 5. `tsgo` on PATH
	const whichTsgo = typeof Bun !== "undefined" ? Bun.which("tsgo") : null;
	if (whichTsgo && fs.existsSync(whichTsgo)) {
		const info: CompilerInfo = {
			name: "tsgo",
			version: readPackageVersionNear(whichTsgo),
			exePath: normalizeWinLongPath(whichTsgo),
			source: "path",
		};
		resolvedCache.set(absSearch, info);
		return info;
	}

	// 6. Build-time fallback or cwd node_modules
	const buildDefault =
		typeof __TYPEPROBE_DEFAULT_TS_EXE__ === "string" && __TYPEPROBE_DEFAULT_TS_EXE__.length > 0
			? __TYPEPROBE_DEFAULT_TS_EXE__
			: undefined;
	if (buildDefault && fs.existsSync(buildDefault)) {
		const info: CompilerInfo = {
			name: "typescript",
			version: readPackageVersionNear(buildDefault),
			exePath: normalizeWinLongPath(buildDefault),
			source: "bundled",
		};
		resolvedCache.set(absSearch, info);
		return info;
	}

	const fromCwd = tryResolveInDir(process.cwd());
	if (fromCwd) {
		const info: CompilerInfo = { ...fromCwd, source: "bundled" };
		resolvedCache.set(absSearch, info);
		return info;
	}

	throw new CompilerNotFoundError({
		searchDir: absSearch,
		message: `Could not locate a TypeScript 7+ native executable (${platformPkgName()}) from ${absSearch}.`,
		hint: "Install `typescript@^7.0.2` in the project, place `typeprobe-tsgo` next to `typeprobe`, or set TYPEPROBE_TS_EXE.",
	});
}

/**
 * Run TypeScript 7's native `--noEmit --extendedDiagnostics --checkers 1`
 * for deterministic project-level `Instantiations` and `Types` counts.
 */
export async function runTs7ExtendedDiagnostics(
	compiler: CompilerInfo,
	target: {
		readonly project?: string;
		readonly file?: string;
		readonly cwd: string;
		readonly timeoutMs?: number;
		readonly totalTimeoutMs?: number;
	},
): Promise<ProjectCost> {
	const args = ["--noEmit", "--extendedDiagnostics", "--checkers", "1"];
	if (target.project) {
		args.push("--composite", "false", "--incremental", "false", "-p", target.project);
	} else if (target.file) {
		args.push(
			target.file,
			"--target",
			"ES2024",
			"--module",
			"ESNext",
			"--moduleResolution",
			"Bundler",
			"--skipLibCheck",
		);
	}

	let stdout = "";
	let stderr = "";
	try {
		const result = await execFileAsync(compiler.exePath, args, {
			cwd: target.cwd,
			maxBuffer: 16 * 1024 * 1024,
			...(target.timeoutMs && target.timeoutMs > 0
				? { timeout: target.timeoutMs, killSignal: "SIGKILL" as const }
				: {}),
		});
		stdout = result.stdout;
		stderr = result.stderr;
	} catch (err: unknown) {
		// Type errors cause exit code 1 or 2 while still printing extendedDiagnostics to stdout!
		const e = err as {
			stdout?: string;
			stderr?: string;
			message?: string;
			killed?: boolean;
			signal?: string | null;
		};
		if (
			target.timeoutMs &&
			target.timeoutMs > 0 &&
			(e.killed || e.signal === "SIGKILL" || e.signal === "SIGTERM")
		) {
			const phaseSec = Math.max(0.1, Math.round((target.timeoutMs / 1000) * 10) / 10);
			const totalSec =
				target.totalTimeoutMs !== undefined && target.totalTimeoutMs > 0
					? Math.max(phaseSec, Math.round((target.totalTimeoutMs / 1000) * 10) / 10)
					: undefined;
			const hasSharedBudget = totalSec !== undefined && totalSec > phaseSec + 0.5;
			const reportedSec = hasSharedBudget ? totalSec : phaseSec;
			const budgetNote = hasSharedBudget
				? `${totalSec}s budget (${phaseSec}s left in --project-cost phase)`
				: `${phaseSec}s during --project-cost`;
			throw new TimeoutError({
				operation: "TS7 --extendedDiagnostics",
				timeoutSeconds: reportedSec,
				message: `Type-check timed out after ${budgetNote} — likely combinatorial/union explosion in project types.`,
				hint: DEFAULT_TIMEOUT_HINT,
			});
		}
		stdout = e.stdout ?? "";
		stderr = e.stderr ?? "";
		if (!stdout.includes("Instantiations:")) {
			throw new CompilerError({
				message: `TS7 extendedDiagnostics failed: ${stderr.trim() || e.message || String(err)}`,
				hint: "Verify the tsconfig.json path is valid and the TS7 binary is executable.",
				cause: err,
			});
		}
	}

	const combined = `${stdout}\n${stderr}`;
	const intOf = (label: string): number => {
		const m = new RegExp(`^${label}:\\s+(\\d+)`, "m").exec(combined);
		return m ? Number(m[1]) : 0;
	};
	const msOf = (label: string): number => {
		const m = new RegExp(`^${label}:\\s+([\\d.]+)s`, "m").exec(combined);
		return m ? Math.round(Number(m[1]) * 1000) : 0;
	};

	return {
		files: intOf("Files"),
		lines: intOf("Lines"),
		identifiers: intOf("Identifiers"),
		symbols: intOf("Symbols"),
		types: intOf("Types"),
		instantiations: intOf("Instantiations"),
		checkTimeMs: msOf("Check time"),
		totalTimeMs: msOf("Total time"),
	};
}
