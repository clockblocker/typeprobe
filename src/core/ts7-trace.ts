import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { CompilerError, DEFAULT_TIMEOUT_HINT, TimeoutError } from "../errors.ts";
import type {
	CompilerInfo,
	TraceDirectoryRollup,
	TraceFileHotspot,
	TraceHotspot,
	TraceLimitSummary,
	TraceOutput,
} from "../schema.ts";
import { lineStarts, positionAt, stripBom } from "./lines.ts";

const execFileAsync = promisify(execFile);

export interface RawTraceEvent {
	readonly pid?: number;
	readonly tid?: number;
	readonly ph?: string;
	readonly cat?: string;
	readonly name?: string;
	readonly ts?: number;
	readonly dur?: number;
	readonly args?: Record<string, unknown>;
}

export interface ParseTs7TraceOptions {
	readonly baseDir: string;
	readonly groupDepth: number;
	readonly top: number;
	readonly minMs: number;
	readonly readFile?: (filePath: string) => string | undefined;
}

export interface ParsedTs7Trace {
	readonly wallCheckMs: number;
	readonly cpuCheckMs: number;
	readonly totalFiles: number;
	readonly totalHotspots: number;
	readonly directories: TraceDirectoryRollup[];
	readonly files: TraceFileHotspot[];
	readonly hotspots: TraceHotspot[];
	readonly limitEvents: TraceLimitSummary[];
}

function roundMs(us: number): number {
	return Math.round((us / 1000) * 10) / 10;
}

function roundPct(part: number, total: number): number {
	if (total <= 0) return 0;
	return Math.round((part / total) * 1000) / 10;
}

function normKey(p: string): string {
	const resolved = path.resolve(p).replace(/\\/g, "/");
	return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function relDisplay(filePath: string, baseDir: string): string {
	const rel = path.relative(baseDir, filePath).replace(/\\/g, "/");
	if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
	return filePath.replace(/\\/g, "/");
}

function directoryGroupKey(filePath: string, baseDir: string, depth: number): string {
	const rel = path.relative(baseDir, filePath).replace(/\\/g, "/");
	const effectiveDepth = Math.max(1, depth);
	if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
		const dir = path.posix.dirname(rel);
		if (dir === "." || dir === "") return ".";
		return dir.split("/").filter(Boolean).slice(0, effectiveDepth).join("/");
	}
	const norm = filePath.replace(/\\/g, "/");
	const dir = path.posix.dirname(norm);
	const parts = dir.split("/").filter(Boolean);
	return parts.slice(0, effectiveDepth).join("/") || ".";
}

function findGitRoot(startDir: string): string | undefined {
	let current = path.resolve(startDir);
	for (;;) {
		if (fs.existsSync(path.join(current, ".git"))) return current;
		const parent = path.dirname(current);
		if (parent === current) return undefined;
		current = parent;
	}
}

function readSolutionConfigHint(projectFile: string | undefined): string | undefined {
	if (!projectFile || !fs.existsSync(projectFile)) return undefined;
	try {
		const raw = fs
			.readFileSync(projectFile, "utf8")
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/^\s*\/\/.*$/gm, "");
		const parsed = JSON.parse(raw) as {
			readonly files?: unknown;
			readonly references?: readonly { readonly path?: string }[];
		};
		if (
			Array.isArray(parsed.files) &&
			parsed.files.length === 0 &&
			Array.isArray(parsed.references) &&
			parsed.references.length > 0
		) {
			const refs = parsed.references
				.map((r) => r.path)
				.filter((p): p is string => typeof p === "string")
				.slice(0, 4);
			const example = refs.length > 0 ? ` (e.g. -p ${refs.join(", ")})` : "";
			return `This tsconfig is a solution-style config ("files": [] with project references); pass -p <sub-tsconfig>${example} to trace a referenced project.`;
		}
	} catch {
		// Non-JSONC or unreadable config
	}
	return undefined;
}

/**
 * Parse raw TS7 `--generateTrace` `trace.json` events into directory rollups,
 * per-file check durations (pairing `B`/`E` `checkSourceFile` events),
 * `file:line`-mapped expression/declaration hotspots, and depth-limit warnings.
 */
export function parseTs7TraceEvents(
	events: readonly RawTraceEvent[],
	options: ParseTs7TraceOptions,
): ParsedTs7Trace {
	const { baseDir, groupDepth, top, minMs } = options;
	const readSource =
		options.readFile ??
		((filePath: string) => {
			try {
				return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : undefined;
			} catch {
				return undefined;
			}
		});

	// 1. Pair `ph: "B"` / `ph: "E"` events per (pid, tid, name) for checkSourceFile & checkSourceFiles
	const openStacks = new Map<string, Array<{ readonly ts: number; readonly path?: string }>>();
	const fileUsByKey = new Map<string, { readonly path: string; us: number }>();
	let wallCheckUs = 0;
	const limitCounts = new Map<string, number>();

	interface RawHotspot {
		readonly filePath: string;
		readonly event: string;
		readonly pos: number;
		readonly end: number;
		readonly durUs: number;
	}
	const rawHotspots: RawHotspot[] = [];
	const minUs = Math.max(0, minMs) * 1000;

	const addFileUs = (filePath: string, us: number): void => {
		if (!filePath || us < 0) return;
		const key = normKey(filePath);
		const existing = fileUsByKey.get(key);
		if (existing) {
			existing.us += us;
		} else {
			fileUsByKey.set(key, { path: filePath, us });
		}
	};

	for (const ev of events) {
		const name = ev.name ?? "";
		const ph = ev.ph ?? "";
		const stackKey = `${ev.pid ?? 0}:${ev.tid ?? 0}:${name}`;

		if (name === "checkSourceFile") {
			if (ph === "B" && typeof ev.ts === "number") {
				const stack = openStacks.get(stackKey) ?? [];
				const evPath = typeof ev.args?.path === "string" ? ev.args.path : undefined;
				stack.push({ ts: ev.ts, path: evPath });
				openStacks.set(stackKey, stack);
			} else if (ph === "E" && typeof ev.ts === "number") {
				const stack = openStacks.get(stackKey);
				const opened = stack?.pop();
				const evPath = typeof ev.args?.path === "string" ? ev.args.path : opened?.path;
				if (opened && evPath) {
					addFileUs(evPath, Math.max(0, ev.ts - opened.ts));
				}
			} else if (
				ph === "X" &&
				typeof ev.dur === "number" &&
				typeof ev.args?.path === "string"
			) {
				addFileUs(ev.args.path, Math.max(0, ev.dur));
			}
			continue;
		}

		if (name === "checkSourceFiles") {
			if (ph === "B" && typeof ev.ts === "number") {
				const stack = openStacks.get(stackKey) ?? [];
				stack.push({ ts: ev.ts });
				openStacks.set(stackKey, stack);
			} else if (ph === "E" && typeof ev.ts === "number") {
				const opened = openStacks.get(stackKey)?.pop();
				if (opened) {
					wallCheckUs += Math.max(0, ev.ts - opened.ts);
				}
			} else if (ph === "X" && typeof ev.dur === "number") {
				wallCheckUs += Math.max(0, ev.dur);
			}
			continue;
		}

		if (ph === "I" && (name.includes("Limit") || name.includes("Recursion"))) {
			limitCounts.set(name, (limitCounts.get(name) ?? 0) + 1);
			continue;
		}

		if (
			ph === "X" &&
			typeof ev.dur === "number" &&
			ev.dur >= minUs &&
			typeof ev.args?.path === "string" &&
			typeof ev.args?.pos === "number"
		) {
			const end = typeof ev.args.end === "number" ? ev.args.end : ev.args.pos;
			rawHotspots.push({
				filePath: ev.args.path,
				event: name,
				pos: ev.args.pos,
				end,
				durUs: ev.dur,
			});
		}
	}

	// 2. Compute file check totals and directory/package rollups
	const allFiles = [...fileUsByKey.values()].sort(
		(a, b) => b.us - a.us || a.path.localeCompare(b.path),
	);
	const cpuCheckUs = allFiles.reduce((sum, f) => sum + f.us, 0);
	if (wallCheckUs <= 0 && cpuCheckUs > 0) wallCheckUs = cpuCheckUs;

	const dirMap = new Map<string, { us: number; fileCount: number }>();
	for (const f of allFiles) {
		const dir = directoryGroupKey(f.path, baseDir, groupDepth);
		const cur = dirMap.get(dir);
		if (cur) {
			cur.us += f.us;
			cur.fileCount++;
		} else {
			dirMap.set(dir, { us: f.us, fileCount: 1 });
		}
	}

	const directories: TraceDirectoryRollup[] = [...dirMap.entries()]
		.sort((a, b) => b[1].us - a[1].us || a[0].localeCompare(b[0]))
		.map(([directory, info]) => ({
			directory,
			ms: roundMs(info.us),
			percent: roundPct(info.us, cpuCheckUs),
			fileCount: info.fileCount,
		}));

	const mappedFiles: TraceFileHotspot[] = allFiles.map((f) => ({
		file: relDisplay(f.path, baseDir),
		ms: roundMs(f.us),
		percent: roundPct(f.us, cpuCheckUs),
	}));
	const files = top > 0 && mappedFiles.length > top ? mappedFiles.slice(0, top) : mappedFiles;

	// 3. Map byte offsets (`pos`/`end`) to 1-based `file:line:col` + line snippet, deduplicating nested AST chains on the same line
	const sourceCache = new Map<
		string,
		{
			readonly text: string;
			readonly starts: readonly number[];
			readonly lines: readonly string[];
		} | null
	>();
	const getCachedSource = (filePath: string) => {
		const k = normKey(filePath);
		if (sourceCache.has(k)) return sourceCache.get(k) ?? undefined;
		const raw = readSource(filePath);
		if (raw === undefined) {
			sourceCache.set(k, null);
			return undefined;
		}
		const clean = stripBom(raw);
		const entry = {
			text: clean,
			starts: lineStarts(clean),
			lines: clean.split(/\r?\n/),
		};
		sourceCache.set(k, entry);
		return entry;
	};

	const bestByFileLine = new Map<
		string,
		{ readonly hotspot: TraceHotspot; readonly span: number }
	>();
	for (const h of rawHotspots) {
		const src = getCachedSource(h.filePath);
		let line = 1;
		let column = 1;
		let snippet: string | undefined;
		if (src) {
			const clampedPos = Math.max(0, Math.min(h.pos, src.text.length));
			const lc = positionAt(src.starts, clampedPos);
			line = lc.line + 1;
			column = lc.character + 1;
			const rawLine = (src.lines[lc.line] ?? "").trim();
			if (rawLine.length > 0) {
				snippet = rawLine.length > 100 ? `${rawLine.slice(0, 99).trimEnd()}…` : rawLine;
			}
		}
		const ms = roundMs(h.durUs);
		const span = Math.max(0, h.end - h.pos);
		const relFile = relDisplay(h.filePath, baseDir);
		const lineKey = `${normKey(h.filePath)}:${line}`;
		const candidate: TraceHotspot = {
			file: relFile,
			line,
			column,
			event: h.event,
			ms,
			...(snippet ? { snippet } : {}),
		};
		const prev = bestByFileLine.get(lineKey);
		if (!prev || ms > prev.hotspot.ms || (ms >= prev.hotspot.ms * 0.95 && span < prev.span)) {
			bestByFileLine.set(lineKey, { hotspot: candidate, span });
		}
	}

	const allHotspots = [...bestByFileLine.values()]
		.map((v) => v.hotspot)
		.sort((a, b) => b.ms - a.ms || a.file.localeCompare(b.file) || a.line - b.line);
	const hotspots = top > 0 && allHotspots.length > top ? allHotspots.slice(0, top) : allHotspots;

	const limitEvents: TraceLimitSummary[] = [...limitCounts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([name, count]) => ({ name, count }));

	return {
		wallCheckMs: roundMs(wallCheckUs),
		cpuCheckMs: roundMs(cpuCheckUs),
		totalFiles: allFiles.length,
		totalHotspots: allHotspots.length,
		directories,
		files,
		hotspots,
		limitEvents,
	};
}

/**
 * Execute `<tsExe> --noEmit --generateTrace <tmpDir>` and return structured
 * check-time directory rollups, slowest files, and `file:line` hotspots.
 */
export async function runTs7Trace(
	compiler: CompilerInfo,
	options: {
		readonly projectFile?: string;
		readonly rootDir: string;
		readonly groupDepth: number;
		readonly top: number;
		readonly minMs: number;
		readonly maxCheckMs?: number;
		readonly timeoutMs?: number;
	},
): Promise<TraceOutput> {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "typeprobe-trace-"));
	const args = ["--noEmit"];
	if (options.projectFile) {
		args.push("-p", options.projectFile);
	}
	args.push("--generateTrace", tmpDir);

	try {
		try {
			await execFileAsync(compiler.exePath, args, {
				cwd: options.rootDir,
				maxBuffer: 16 * 1024 * 1024,
				...(options.timeoutMs && options.timeoutMs > 0
					? { timeout: options.timeoutMs, killSignal: "SIGKILL" as const }
					: {}),
			});
		} catch (err: unknown) {
			// Type diagnostics exit 1 or 2 while still writing trace.json cleanly
			const e = err as {
				stderr?: string;
				message?: string;
				killed?: boolean;
				signal?: string | null;
			};
			if (
				options.timeoutMs &&
				options.timeoutMs > 0 &&
				(e.killed || e.signal === "SIGKILL" || e.signal === "SIGTERM")
			) {
				const sec = Math.max(0.1, Math.round((options.timeoutMs / 1000) * 10) / 10);
				throw new TimeoutError({
					operation: "TS7 --generateTrace",
					timeoutSeconds: sec,
					message: `Type-check timed out after ${sec}s during trace — likely combinatorial/union explosion or very large project.`,
					hint: DEFAULT_TIMEOUT_HINT,
				});
			}
			const tracePathCheck = path.join(tmpDir, "trace.json");
			if (!fs.existsSync(tracePathCheck)) {
				throw new CompilerError({
					message: `TS7 --generateTrace failed: ${e.stderr?.trim() || e.message || String(err)}`,
					hint: "Verify -p/--project points to a valid tsconfig.json and the TS7 binary supports --generateTrace.",
					cause: err,
				});
			}
		}

		const traceFile = path.join(tmpDir, "trace.json");
		if (!fs.existsSync(traceFile)) {
			throw new CompilerError({
				message: "TS7 finished without writing trace.json.",
				hint: "Verify -p/--project points to a tsconfig.json with source files.",
			});
		}

		let rawEvents: RawTraceEvent[];
		try {
			rawEvents = JSON.parse(fs.readFileSync(traceFile, "utf8")) as RawTraceEvent[];
		} catch (err: unknown) {
			throw new CompilerError({
				message: `Failed parsing TS7 trace.json: ${err instanceof Error ? err.message : String(err)}`,
				hint: "Re-run with a larger --timeout if TS7 was interrupted while writing trace.json.",
				cause: err,
			});
		}

		const baseDir = findGitRoot(options.rootDir) ?? options.rootDir;
		const parsed = parseTs7TraceEvents(rawEvents, {
			baseDir,
			groupDepth: options.groupDepth,
			top: options.top,
			minMs: options.minMs,
		});

		const hint =
			parsed.totalFiles === 0 ? readSolutionConfigHint(options.projectFile) : undefined;
		const passed =
			options.maxCheckMs !== undefined ? parsed.wallCheckMs <= options.maxCheckMs : true;

		return {
			compiler,
			project: options.projectFile ?? options.rootDir,
			groupDepth: options.groupDepth,
			wallCheckMs: parsed.wallCheckMs,
			cpuCheckMs: parsed.cpuCheckMs,
			totalFiles: parsed.totalFiles,
			totalHotspots: parsed.totalHotspots,
			directories: parsed.directories,
			files: parsed.files,
			hotspots: parsed.hotspots,
			limitEvents: parsed.limitEvents,
			...(hint ? { hint } : {}),
			passed,
		};
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}
