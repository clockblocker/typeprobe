import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveTs7Executable } from "../core/ts7-exe.ts";
import { parseTs7TraceEvents, type RawTraceEvent, runTs7Trace } from "../core/ts7-trace.ts";
import { TimeoutError, TRACE_TIMEOUT_HINT } from "../errors.ts";
import { renderTraceCompact } from "../format/render.ts";

const repoRoot = path.resolve(import.meta.dir, "..", "..");

describe("parseTs7TraceEvents large-trace optimizations", () => {
	test("with top: 2 and hotspots across 5 files only invokes readFile for top files", () => {
		const baseDir = path.resolve("/repo");
		const files = [1, 2, 3, 4, 5].map((n) => path.join(baseDir, "src", `f${n}.ts`));
		const sources = new Map<string, string>(
			files.map((file, idx) => [
				file,
				`export const header${idx + 1} = 1;\nexport const hot${idx + 1} = compute${idx + 1}(input);\n`,
			]),
		);

		const posOf = (file: string, needle: string) => {
			const text = sources.get(file)!;
			return text.indexOf(needle);
		};

		// Intentionally unordered trace events across 5 files:
		// f1: 100ms, f2: 80ms, f3: 50ms, f4: 20ms (with overlapping nested AST event), f5: 10ms
		const events: RawTraceEvent[] = [
			{ pid: 1, tid: 1, ph: "X", name: "checkSourceFiles", ts: 0, dur: 260_000 },
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkExpression",
				ts: 1_000,
				dur: 10_000,
				args: {
					path: files[4]!,
					pos: posOf(files[4]!, "compute5"),
					end: posOf(files[4]!, "compute5") + 15,
				},
			},
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkExpression",
				ts: 12_000,
				dur: 50_000,
				args: {
					path: files[2]!,
					pos: posOf(files[2]!, "compute3"),
					end: posOf(files[2]!, "compute3") + 15,
				},
			},
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkExpression",
				ts: 65_000,
				dur: 100_000,
				args: {
					path: files[0]!,
					pos: posOf(files[0]!, "compute1"),
					end: posOf(files[0]!, "compute1") + 15,
				},
			},
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkVariableDeclaration",
				ts: 170_000,
				dur: 20_000,
				args: {
					path: files[3]!,
					pos: posOf(files[3]!, "export const hot4"),
					end: posOf(files[3]!, "export const hot4") + 36,
				},
			},
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkExpression",
				ts: 170_500,
				dur: 19_500,
				args: {
					path: files[3]!,
					pos: posOf(files[3]!, "compute4"),
					end: posOf(files[3]!, "compute4") + 15,
				},
			},
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkExpression",
				ts: 195_000,
				dur: 80_000,
				args: {
					path: files[1]!,
					pos: posOf(files[1]!, "compute2"),
					end: posOf(files[1]!, "compute2") + 15,
				},
			},
		];

		const readCalls: string[] = [];
		const parsed = parseTs7TraceEvents(events, {
			baseDir,
			groupDepth: 2,
			top: 2,
			minMs: 1,
			readFile: (p) => {
				readCalls.push(p);
				return sources.get(p);
			},
		});

		expect(readCalls).toEqual([files[0]!, files[1]!]);
		expect(parsed.hotspots).toHaveLength(2);
		expect(parsed.hotspots[0]).toMatchObject({
			file: "src/f1.ts",
			line: 2,
			event: "checkExpression",
			ms: 100,
			snippet: "export const hot1 = compute1(input);",
		});
		expect(parsed.hotspots[1]).toMatchObject({
			file: "src/f2.ts",
			line: 2,
			event: "checkExpression",
			ms: 80,
			snippet: "export const hot2 = compute2(input);",
		});
		// 2 resolved hotspots + 3 span-deduped unread hotspots (f4's overlapping spans collapse to 1)
		expect(parsed.totalHotspots).toBe(5);

		// top: 0 reads all 5 files and returns all 5 deduplicated hotspots
		const allReadCalls: string[] = [];
		const unlimited = parseTs7TraceEvents(events, {
			baseDir,
			groupDepth: 2,
			top: 0,
			minMs: 1,
			readFile: (p) => {
				allReadCalls.push(p);
				return sources.get(p);
			},
		});
		expect(allReadCalls).toHaveLength(5);
		expect(unlimited.hotspots).toHaveLength(5);
		expect(unlimited.totalHotspots).toBe(5);
	});

	test("stops after 1 file when top 2 hotspots are both in the hottest file, and handles equal-ms tie-breaking", () => {
		const baseDir = path.resolve("/repo");
		const f1 = path.join(baseDir, "src", "a.ts");
		const f2 = path.join(baseDir, "src", "b.ts");
		const f3 = path.join(baseDir, "src", "c.ts");
		const f1Text = "const x = heavyA();\nconst y = heavyB();\n";
		const f2Text = "const z = mid();\n";
		const f3Text = "const w = low();\n";

		const readCalls: string[] = [];
		const parsed = parseTs7TraceEvents(
			[
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 0,
					dur: 120_000,
					args: {
						path: f1,
						pos: f1Text.indexOf("heavyA"),
						end: f1Text.indexOf("heavyA") + 8,
					},
				},
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 120_000,
					dur: 90_000,
					args: {
						path: f1,
						pos: f1Text.indexOf("heavyB"),
						end: f1Text.indexOf("heavyB") + 8,
					},
				},
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 210_000,
					dur: 50_000,
					args: { path: f2, pos: 10, end: 15 },
				},
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 260_000,
					dur: 10_000,
					args: { path: f3, pos: 10, end: 15 },
				},
			],
			{
				baseDir,
				groupDepth: 2,
				top: 2,
				minMs: 1,
				readFile: (p) => {
					readCalls.push(p);
					if (p === f1) return f1Text;
					if (p === f2) return f2Text;
					return f3Text;
				},
			},
		);

		expect(readCalls).toEqual([f1]);
		expect(parsed.hotspots.map((h) => [h.file, h.line, h.ms])).toEqual([
			["src/a.ts", 1, 120],
			["src/a.ts", 2, 90],
		]);
		expect(parsed.totalHotspots).toBe(4);

		// Equal duration across 3 files: only a.ts and b.ts are read when top: 2
		const tieReads: string[] = [];
		const tied = parseTs7TraceEvents(
			[
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 0,
					dur: 50_000,
					args: { path: f3, pos: 0, end: 5 },
				},
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 0,
					dur: 50_000,
					args: { path: f1, pos: 0, end: 5 },
				},
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 0,
					dur: 50_000,
					args: { path: f2, pos: 0, end: 5 },
				},
			],
			{
				baseDir,
				groupDepth: 2,
				top: 2,
				minMs: 1,
				readFile: (p) => {
					tieReads.push(p);
					return "const v = 1;\n";
				},
			},
		);
		expect(tieReads).toEqual([f1, f2]);
		expect(tied.hotspots.map((h) => h.file)).toEqual(["src/a.ts", "src/b.ts"]);
		expect(tied.totalHotspots).toBe(3);
	});

	test("line snippet extraction works identically with LF and CRLF line endings", () => {
		const baseDir = path.resolve("/repo");
		const targetFile = path.join(baseDir, "src", "endings.ts");
		const longExpr = `export const veryLongLine = computeSomething(${"x".repeat(90)});`;
		const lines = [
			"export const first = 1;",
			"   export const target = heavyCall(arg1, arg2);   ",
			longExpr,
			"export const last = 4;",
		];

		const lfSource = `\uFEFF${lines.join("\n")}\n`;
		const crlfSource = `\uFEFF${lines.join("\r\n")}\r\n`;

		const runWithSource = (source: string) => {
			const clean = source.startsWith("\uFEFF") ? source.slice(1) : source;
			const targetPos = clean.indexOf("heavyCall");
			const longPos = clean.indexOf("computeSomething");
			const lastPos = clean.indexOf("last");
			const events: RawTraceEvent[] = [
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 0,
					dur: 60_000,
					args: { path: targetFile, pos: targetPos, end: targetPos + 21 },
				},
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 60_000,
					dur: 40_000,
					args: { path: targetFile, pos: longPos, end: longPos + 30 },
				},
				{
					pid: 1,
					tid: 1,
					ph: "X",
					name: "checkExpression",
					ts: 100_000,
					dur: 20_000,
					args: { path: targetFile, pos: lastPos, end: lastPos + 4 },
				},
			];
			return parseTs7TraceEvents(events, {
				baseDir,
				groupDepth: 2,
				top: 10,
				minMs: 1,
				readFile: (p) => (p === targetFile ? source : undefined),
			});
		};

		const lfParsed = runWithSource(lfSource);
		const crlfParsed = runWithSource(crlfSource);

		expect(crlfParsed.hotspots).toEqual(lfParsed.hotspots);
		expect(lfParsed.hotspots).toEqual([
			{
				file: "src/endings.ts",
				line: 2,
				column: 26,
				event: "checkExpression",
				ms: 60,
				snippet: "export const target = heavyCall(arg1, arg2);",
			},
			{
				file: "src/endings.ts",
				line: 3,
				column: 29,
				event: "checkExpression",
				ms: 40,
				snippet: `${longExpr.slice(0, 99).trimEnd()}…`,
			},
			{
				file: "src/endings.ts",
				line: 4,
				column: 14,
				event: "checkExpression",
				ms: 20,
				snippet: "export const last = 4;",
			},
		]);
		for (const h of crlfParsed.hotspots) {
			expect(h.snippet).not.toContain("\r");
			expect(h.snippet).not.toContain("\n");
		}
	});
});

describe("runTs7Trace timing and timeout hint", () => {
	test("returns totalWallMs >= wallCheckMs on a small temp project", async () => {
		const compiler = resolveTs7Executable(repoRoot);
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-trace-timing-"));
		try {
			const tsconfigPath = path.join(tmpDir, "tsconfig.json");
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				tsconfigPath,
				JSON.stringify(
					{
						compilerOptions: {
							target: "ES2022",
							module: "ESNext",
							moduleResolution: "Bundler",
							strict: true,
							skipLibCheck: true,
							noEmit: true,
						},
						include: ["src"],
					},
					null,
					2,
				),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "index.ts"),
				'export interface User { readonly id: string; readonly name: string }\nexport const greet = (u: User): string => "hi " + u.name;\n',
			);

			const result = await runTs7Trace(compiler, {
				projectFile: tsconfigPath,
				rootDir: tmpDir,
				groupDepth: 2,
				top: 10,
				minMs: 0,
			});

			expect(typeof result.totalWallMs).toBe("number");
			expect(result.totalWallMs).toBeGreaterThanOrEqual(0);
			expect(result.totalWallMs!).toBeGreaterThanOrEqual(result.wallCheckMs);
			expect(result.wallCheckMs).toBeGreaterThanOrEqual(0);
			expect(result.totalFiles).toBeGreaterThanOrEqual(1);
			expect(result.passed).toBe(true);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);

	test("throws TimeoutError with TRACE_TIMEOUT_HINT when TS7 --generateTrace times out", async () => {
		const compiler = resolveTs7Executable(repoRoot);
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-trace-timeout-"));
		try {
			const tsconfigPath = path.join(tmpDir, "tsconfig.json");
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				tsconfigPath,
				JSON.stringify(
					{
						compilerOptions: {
							target: "ES2022",
							module: "ESNext",
							moduleResolution: "Bundler",
							strict: true,
							skipLibCheck: true,
							noEmit: true,
						},
						include: ["src"],
					},
					null,
					2,
				),
			);
			const dRef = "$" + "{D}";
			const aRef = "$" + "{A}";
			const bRef = "$" + "{B}";
			fs.writeFileSync(
				path.join(tmpDir, "src", "bomb.ts"),
				[
					'type D = "0"|"1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9";',
					`type N3 = \`${dRef}${dRef}${dRef}\`;`,
					`type Cross<A extends string, B extends string> = A extends any ? B extends any ? \`${aRef}:${bRef}\` : never : never;`,
					"export type Boom = Cross<N3, N3>;",
					'export const trigger: Boom = "000:000" as Boom;',
					"",
				].join("\n"),
			);

			let caught: unknown;
			try {
				await runTs7Trace(compiler, {
					projectFile: tsconfigPath,
					rootDir: tmpDir,
					groupDepth: 2,
					top: 10,
					minMs: 0,
					timeoutMs: 300,
				});
			} catch (err) {
				caught = err;
			}

			expect(caught).toBeInstanceOf(TimeoutError);
			const timeoutErr = caught as TimeoutError;
			expect(timeoutErr.operation).toBe("TS7 --generateTrace");
			expect(timeoutErr.hint).toBe(TRACE_TIMEOUT_HINT);
			expect(timeoutErr.message).toContain("TS7 --generateTrace");
			expect(timeoutErr.message).not.toContain("candidate type");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);

	test("forces full check on composite/incremental tsconfigs even with a warm .tsbuildinfo and hints on 0-file configs", async () => {
		const compiler = resolveTs7Executable(repoRoot);
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-trace-comp-"));
		try {
			const tsconfigPath = path.join(tmpDir, "tsconfig.json");
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				tsconfigPath,
				JSON.stringify(
					{
						compilerOptions: {
							composite: true,
							incremental: true,
							target: "ES2022",
							module: "ESNext",
							moduleResolution: "Bundler",
							strict: true,
							skipLibCheck: true,
							outDir: "./dist",
						},
						include: ["src"],
					},
					null,
					2,
				),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "mod.ts"),
				"export const answer: number = 42;\nexport function greet(name: string): string { return name; }\n",
			);

			// Warm up .tsbuildinfo so default incremental `tsc --noEmit` would skip checking
			const warmup = Bun.spawnSync([compiler.exePath, "-p", tsconfigPath], {
				cwd: tmpDir,
				stdout: "pipe",
				stderr: "pipe",
			});
			expect(warmup.exitCode).toBe(0);

			const result = await runTs7Trace(compiler, {
				projectFile: tsconfigPath,
				rootDir: tmpDir,
				groupDepth: 2,
				top: 10,
				minMs: 0,
				timeoutMs: 15_000,
			});
			expect(result.totalFiles).toBeGreaterThanOrEqual(1);
			expect(result.files.some((f) => f.file.endsWith("mod.ts"))).toBe(true);

			// Non-solution empty tsconfig reports a helpful 0-file hint
			const emptyConfig = path.join(tmpDir, "tsconfig.empty.json");
			fs.writeFileSync(emptyConfig, JSON.stringify({ files: [] }, null, 2));
			const emptyResult = await runTs7Trace(compiler, {
				projectFile: emptyConfig,
				rootDir: tmpDir,
				groupDepth: 2,
				top: 10,
				minMs: 0,
				timeoutMs: 15_000,
			});
			expect(emptyResult.totalFiles).toBe(0);
			expect(emptyResult.hint).toContain("checked 0 source files");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);

	test("surfaces critical-path straggler checker thread on multi-thread traces and omits it on single-thread traces", () => {
		const baseDir = path.resolve("/repo");
		const fA = path.join(baseDir, "src", "a.ts");
		const fB = path.join(baseDir, "src", "b.ts");
		const fC = path.join(baseDir, "src", "c.ts");
		const fD = path.join(baseDir, "src", "d.ts");

		// Multi-thread: tid 1 = 90ms (a.ts 60ms + b.ts 30ms), tid 2 = 200ms (c.ts 150ms + d.ts 50ms)
		const multiEvents: RawTraceEvent[] = [
			{ pid: 1, tid: 1, ph: "B", name: "checkSourceFiles", ts: 0 },
			{ pid: 1, tid: 1, ph: "B", name: "checkSourceFile", ts: 0, args: { path: fA } },
			{ pid: 1, tid: 1, ph: "E", name: "checkSourceFile", ts: 60_000, args: { path: fA } },
			{ pid: 1, tid: 1, ph: "B", name: "checkSourceFile", ts: 60_000, args: { path: fB } },
			{ pid: 1, tid: 1, ph: "E", name: "checkSourceFile", ts: 90_000, args: { path: fB } },
			{ pid: 1, tid: 2, ph: "B", name: "checkSourceFile", ts: 0, args: { path: fC } },
			{ pid: 1, tid: 2, ph: "E", name: "checkSourceFile", ts: 150_000, args: { path: fC } },
			{ pid: 1, tid: 2, ph: "B", name: "checkSourceFile", ts: 150_000, args: { path: fD } },
			{ pid: 1, tid: 2, ph: "E", name: "checkSourceFile", ts: 200_000, args: { path: fD } },
			{ pid: 1, tid: 1, ph: "E", name: "checkSourceFiles", ts: 200_000 },
		];

		const multi = parseTs7TraceEvents(multiEvents, {
			baseDir,
			groupDepth: 2,
			top: 10,
			minMs: 1,
			readFile: () => undefined,
		});
		expect(multi.checkerThreads).toBe(2);
		expect(multi.stragglerThread).toEqual({
			tid: 2,
			ms: 200,
			fileCount: 2,
			topFiles: [
				{ file: "src/c.ts", ms: 150, percent: 75 },
				{ file: "src/d.ts", ms: 50, percent: 25 },
			],
		});

		const compact = renderTraceCompact({
			compiler: {
				name: "@effect/tsgo",
				version: "0.67.1",
				exePath: "tsc",
				source: "project",
			},
			project: path.join(baseDir, "tsconfig.json"),
			groupDepth: 2,
			wallCheckMs: multi.wallCheckMs,
			totalWallMs: 500,
			cpuCheckMs: multi.cpuCheckMs,
			checkerThreads: multi.checkerThreads,
			stragglerThread: multi.stragglerThread,
			totalFiles: multi.totalFiles,
			totalHotspots: multi.totalHotspots,
			directories: multi.directories,
			files: multi.files,
			hotspots: multi.hotspots,
			limitEvents: multi.limitEvents,
			passed: true,
		});
		expect(compact).toContain(
			"## Critical-Path Checker Thread (tid 2: 200ms across 2 files | 2 checker threads)",
		);
		expect(compact).toContain("- src/c.ts: 150ms (75.0% of thread)");
		expect(compact).toContain("--generateTrace adds ~2–4× instrumentation overhead");
		expect(compact).toContain("tsc --noEmit --extendedDiagnostics");

		// Single-thread: stragglerThread is omitted
		const single = parseTs7TraceEvents(
			[
				{ pid: 1, tid: 1, ph: "B", name: "checkSourceFile", ts: 0, args: { path: fA } },
				{
					pid: 1,
					tid: 1,
					ph: "E",
					name: "checkSourceFile",
					ts: 40_000,
					args: { path: fA },
				},
			],
			{ baseDir, groupDepth: 2, top: 10, minMs: 1, readFile: () => undefined },
		);
		expect(single.checkerThreads).toBe(1);
		expect(single.stragglerThread).toBeUndefined();
	});

	test("resolveTs7Executable resolves @effect/tsgo platform binary (matching upstream.json gitHead when present)", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-effect-tsgo-"));
		const suffix = process.platform === "win32" ? ".exe" : "";
		const platPkg = `@effect/tsgo-${process.platform}-${process.arch}`;
		const prevEnv = process.env.TYPEPROBE_TS_EXE;
		delete process.env.TYPEPROBE_TS_EXE;
		try {
			const platDir = path.join(tmpDir, "node_modules", ...platPkg.split("/"));
			fs.mkdirSync(path.join(platDir, "lib"), { recursive: true });
			fs.mkdirSync(path.join(platDir, "artifacts", "typescript", "7.1.0-beta"), {
				recursive: true,
			});
			fs.writeFileSync(
				path.join(platDir, "package.json"),
				JSON.stringify({ name: platPkg, version: "0.67.1" }),
			);
			const latestExe = path.join(platDir, "lib", `tsc${suffix}`);
			const betaExe = path.join(
				platDir,
				"artifacts",
				"typescript",
				"7.1.0-beta",
				`tsc${suffix}`,
			);
			fs.writeFileSync(latestExe, "stub-latest");
			fs.writeFileSync(betaExe, "stub-beta");
			fs.writeFileSync(
				path.join(platDir, "lib", "upstream.json"),
				JSON.stringify({
					schemaVersion: 5,
					tags: { typescript: { latest: "7.0.2", beta: "7.1.0-beta" } },
					components: {
						typescript: {
							"7.0.2": { gitHead: "aaa111" },
							"7.1.0-beta": { gitHead: "bbb222" },
						},
					},
				}),
			);

			// 1. Without a sibling typescript package, resolves lib/tsc(.exe)
			const subA = path.join(tmpDir, "subA");
			fs.mkdirSync(subA, { recursive: true });
			const resolvedDefault = resolveTs7Executable(subA);
			expect(resolvedDefault.name).toBe("@effect/tsgo");
			expect(resolvedDefault.version).toBe("0.67.1");
			expect(resolvedDefault.source).toBe("project");
			expect(resolvedDefault.exePath).toBe(fs.realpathSync(latestExe));

			// 2. With a sibling typescript@7.1.0-beta matching gitHead bbb222, resolves artifacts/typescript/7.1.0-beta/tsc(.exe)
			const tsDir = path.join(tmpDir, "node_modules", "typescript");
			fs.mkdirSync(tsDir, { recursive: true });
			fs.writeFileSync(
				path.join(tsDir, "package.json"),
				JSON.stringify({ name: "typescript", version: "7.1.0-beta", gitHead: "bbb222" }),
			);
			const subB = path.join(tmpDir, "subB");
			fs.mkdirSync(subB, { recursive: true });
			const resolvedBeta = resolveTs7Executable(subB);
			expect(resolvedBeta.name).toBe("@effect/tsgo");
			expect(resolvedBeta.exePath).toBe(fs.realpathSync(betaExe));
		} finally {
			if (prevEnv !== undefined) process.env.TYPEPROBE_TS_EXE = prevEnv;
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});
});
