import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTs6CostSession, measureTs6PositionCosts } from "../core/cost-ts6.ts";
import { TimeoutError } from "../errors.ts";

const repoRoot = path.resolve(import.meta.dir, "..", "..");
const binEntry = path.join(repoRoot, "src", "bin.ts");
const fixturesDir = path.join(repoRoot, "src", "__tests__", "fixtures");
const sampleFile = path.join(fixturesDir, "sample.ts");
const expectTypesDir = path.join(fixturesDir, "expect-type");
const expectTypesFile = path.join(expectTypesDir, "types.ts");

function runCli(
	args: readonly string[],
	options?: { readonly cwd?: string; readonly stdin?: string },
): { readonly exitCode: number; readonly stdout: string; readonly stderr: string } {
	const proc = Bun.spawnSync(["bun", "run", binEntry, ...args], {
		cwd: options?.cwd ?? repoRoot,
		stdin: options?.stdin !== undefined ? new TextEncoder().encode(options.stdin) : undefined,
		stdout: "pipe",
		stderr: "pipe",
	});
	return {
		exitCode: proc.exitCode,
		stdout: proc.stdout.toString(),
		stderr: proc.stderr.toString(),
	};
}

describe("typeprobe v5 Effect CLI", () => {
	test("guide prints intent-driven recipes, --testing reference, and --agents-md snippet", () => {
		const res = runCli(["guide"]);
		expect(res.exitCode).toBe(0);
		expect(res.stdout).toContain("typeprobe audit");
		expect(res.stdout).toContain("typeprobe diff");
		expect(res.stdout).toContain("typeprobe hover");
		expect(res.stdout).toContain("typeprobe api");
		expect(res.stdout).toContain("typeprobe eval");
		expect(res.stdout).toContain("typeprobe trace");
		expect(res.stdout).toContain("--full-project");
		expect(res.stdout).toContain("--timeout");
		expect(res.stdout).toContain("Data.TaggedError");
		expect(res.stdout).toContain("--completions");
		expect(res.stdout).toContain("Type-Craft & Stopping Rules");
		expect(res.stdout).toContain("TS2590");
		expect(res.stdout).toContain("sentinel");
		expect(res.stdout).toContain("typeprobe/testing");

		const testing = runCli(["guide", "--testing"]);
		expect(testing.exitCode).toBe(0);
		expect(testing.stdout).toContain("expectType");
		expect(testing.stdout).toContain("ReadabilityRules");
		expect(testing.stdout).toContain("Portability Rule");
		expect(testing.stdout).toContain("combinedCost");
		expect(testing.stdout).toContain("checkCost");
		expect(testing.stdout).toContain("checkBreakdown");
		expect(testing.stdout).toContain("Typeprobe.trace");
		expect(testing.stdout).toContain("typeprobe api typeprobe");

		const agentsMd = runCli(["guide", "--agents-md"]);
		expect(agentsMd.exitCode).toBe(0);
		expect(agentsMd.stdout).toContain("typeprobe api");
	});

	test("hover supports multiple targets, always reports metrics & issues, --cost, and --format json", () => {
		const res = runCli([
			"hover",
			`${sampleFile}:fetchUser`,
			`${sampleFile}:greet`,
			"--cost",
			"--format",
			"json",
		]);
		expect(res.exitCode).toBe(0);
		const json = JSON.parse(res.stdout) as {
			compiler: { version: string };
			results: Array<{
				name?: string;
				signature: string;
				issues?: unknown[];
				cost?: { instantiations: number; types: number };
				metrics?: { chars: number; nodes: number };
			}>;
		};
		expect(json.compiler.version).toMatch(/^7\./);
		expect(json.results).toHaveLength(2);
		expect(json.results[0]!.name).toBe("fetchUser");
		expect(json.results[0]!.cost?.types).toBeGreaterThan(0);
		expect(json.results[0]!.metrics?.nodes).toBeGreaterThan(0);
		expect(json.results[0]!.issues).toEqual([]);
		expect(json.results[1]!.name).toBe("greet");

		// --readable gates exit 1 on unreadable types
		const unreadable = runCli([
			"hover",
			`${expectTypesFile}:withoutId`,
			"-p",
			path.join(expectTypesDir, "tsconfig.json"),
			"--readable",
		]);
		expect(unreadable.exitCode).toBe(1);
		expect(unreadable.stdout).toContain("utility-type");
	}, 15_000);

	test("hover reports SymbolNotFoundError with candidates on bad symbol", () => {
		const res = runCli(["hover", `${sampleFile}:greeet`, "--format", "json"]);
		expect(res.exitCode).toBe(1);
		const err = JSON.parse(res.stderr) as {
			error: string;
			candidates?: string[];
		};
		expect(err.error).toBe("SymbolNotFoundError");
		expect(err.candidates).toContain("greet");
	});

	test("audit gates readability, supports --sort chars/size and --top <N> progressive disclosure", () => {
		const proj = path.join(expectTypesDir, "tsconfig.json");
		// Fails --readable because `withoutId` prints an unresolved Omit<...>
		const failRes = runCli([
			"audit",
			expectTypesFile,
			"-p",
			proj,
			"--readable",
			"--cost",
			"--sort",
			"cost",
			"--format",
			"json",
		]);
		expect(failRes.exitCode).toBe(1);
		const failJson = JSON.parse(failRes.stdout) as {
			passed: boolean;
			violations: Array<{ symbol?: string; gate: string }>;
			files: Array<{
				symbols: Array<{ name: string; issues: unknown[] }>;
				combinedCost?: { instantiations: number; types: number };
			}>;
		};
		expect(failJson.passed).toBe(false);
		expect(failJson.violations.some((v) => v.gate === "utility-type")).toBe(true);
		expect(failJson.files[0]!.combinedCost).toBeDefined();
		// Symbols with readability issues float first!
		expect(failJson.files[0]!.symbols[0]!.issues.length).toBeGreaterThan(0);

		// --sort chars + --top 2 caps compact output with trailer while reporting full totals
		const topCompact = runCli(["audit", sampleFile, "--sort", "chars", "--top", "2"]);
		expect(topCompact.exitCode).toBe(0);
		expect(topCompact.stdout).toContain("more symbols (pass --top 0 for all)");
		// Inline compact chars & depth metrics: `[Nc, dD]`
		expect(topCompact.stdout).toMatch(/\[\d[\d,]*c, d\d+\]/);

		// JSON always emits ALL symbols even with --top 2
		const topJson = runCli([
			"audit",
			sampleFile,
			"--sort",
			"size",
			"--top",
			"2",
			"--format",
			"json",
		]);
		expect(topJson.exitCode).toBe(0);
		const parsedTop = JSON.parse(topJson.stdout) as {
			files: Array<{ symbols: unknown[]; totals: { symbols: number } }>;
		};
		expect(parsedTop.files[0]!.symbols.length).toBe(parsedTop.files[0]!.totals.symbols);
		expect(parsedTop.files[0]!.totals.symbols).toBeGreaterThan(2);
	}, 15_000);

	test("api handles multi-symbol drill-down, AST headers, merged symbols, overload collapse, and package hints", () => {
		// Multi-symbol in ONE invocation: headers + extends + merged facets + zero Pipeable.pipe vomit!
		const multi = runCli([
			"api",
			"effect/Schema",
			"Codec",
			"Decoder",
			"Opaque",
			"Struct",
			"Struct.Fields",
		]);
		expect(multi.exitCode).toBe(0);
		expect(multi.stdout).toContain("interface Codec<");
		expect(multi.stdout).toContain("extends Schema<T>");
		expect(multi.stdout).toContain("interface Decoder<");
		expect(multi.stdout).toContain("Opaque (function + interface");
		expect(multi.stdout).toContain("Struct (function + interface + namespace");
		expect(multi.stdout).toContain("namespace Struct {");
		expect(multi.stdout).toContain("Struct.Fields (type");
		expect(multi.stdout).not.toContain("<A, B = never, C = never, D = never>");

		// Explicit member drill-down collapses >3 overloads by default, expands with --full
		const pipeCollapsed = runCli(["api", "effect/Schema", "Codec.pipe"]);
		expect(pipeCollapsed.exitCode).toBe(0);
		expect(pipeCollapsed.stdout).toContain("more overloads; pass Codec.pipe --full");

		const pipeFull = runCli(["api", "effect/Schema", "Codec.pipe", "--full"]);
		expect(pipeFull.exitCode).toBe(0);
		expect(pipeFull.stdout).not.toContain("more overloads");

		// Namespace drill-down: effect/cli Command.make
		const cliRes = runCli(["api", "effect/cli", "Command.make"]);
		expect(cliRes.exitCode).toBe(0);
		expect(cliRes.stdout).toContain("make");
		expect(cliRes.stdout).toContain("Command<");

		// Package directory resolves root entrypoint + lists subpaths
		const pkgDirRes = runCli(["api", repoRoot, "--limit", "5"]);
		expect(pkgDirRes.exitCode).toBe(0);
		expect(pkgDirRes.stdout).toContain("subpaths: ./testing -> ./src/testing.ts");

		// Package subpath directory shortcut resolves `./testing` directly
		const subpathRes = runCli(["api", path.join(repoRoot, "testing"), "expectType"]);
		expect(subpathRes.exitCode).toBe(0);
		expect(subpathRes.stdout).toContain("expectType");

		// Missing subpath under package yields actionable `package.json` export candidate
		const missRes = runCli(["api", path.join(repoRoot, "src", "testing", "index.ts")]);
		expect(missRes.exitCode).toBe(1);
		expect(missRes.stderr).toContain("Did you mean: ./testing -> ./src/testing.ts");

		// Member --grep on a targeted large interface (e.g. TS7 Checker) filters members instead of filtering out the symbol
		const checkerGrep = runCli([
			"api",
			"typescript/unstable/async",
			"Checker",
			"--grep",
			"ExportsOfModule|AliasedSymbol",
		]);
		expect(checkerGrep.exitCode).toBe(0);
		expect(checkerGrep.stdout).toContain("class Checker");
		expect(checkerGrep.stdout).toContain("getExportsOfModule");
		expect(checkerGrep.stdout).toContain("getAliasedSymbol");
		expect(checkerGrep.stdout).toContain("members matching /ExportsOfModule|AliasedSymbol/");
	}, 15_000);

	test("eval checks snippets with package & relative imports, stdin, diagnostics, --readable, and --cost", () => {
		// Piped stdin (auto-detected) with both package (`effect/Schema`) and relative (`./src/...`) imports
		const ok = runCli(["eval", "--cost", "--format", "json"], {
			stdin: [
				'import * as S from "effect/Schema";',
				'import { DEFAULT_UTILITY_TYPES } from "./src/core/type-analysis.ts";',
				"export const User = S.Struct({ id: S.String, count: S.Number });",
				"export type UserType = S.Schema.Type<typeof User>;",
				"export const utilCount = DEFAULT_UTILITY_TYPES.length;",
			].join("\n"),
		});
		expect(ok.exitCode).toBe(0);
		const okJson = JSON.parse(ok.stdout) as {
			passed: boolean;
			errorCount: number;
			symbols: Array<{
				name: string;
				signature: string;
				cost?: { instantiations: number; types: number };
			}>;
		};
		expect(okJson.passed).toBe(true);
		expect(okJson.errorCount).toBe(0);
		const userType = okJson.symbols.find((s) => s.name === "UserType");
		expect(userType?.signature).toContain("id: string");
		expect(userType?.cost?.instantiations).toBeGreaterThan(0);

		// Type error in snippet -> exits 1 with diagnostic
		const bad = runCli(["eval", "--stdin"], {
			stdin: "export const bad: number = 'not a number';\n",
		});
		expect(bad.exitCode).toBe(1);
		expect(bad.stdout).toContain("TS2322");

		// Readability gate failure -> exits 1 with --readable
		const unreadable = runCli(["eval", "--readable", "--stdin"], {
			stdin: "interface A { id: string; x: number } export type Bad = A & { y: string };\n",
		});
		expect(unreadable.exitCode).toBe(1);
		expect(unreadable.stdout).toContain("object-intersection");

		// --no-any gate failure -> exits 1 on `any` leak
		const anyLeak = runCli(["eval", "--no-any", "--stdin"], {
			stdin: "export const leaky = (x: any): any => x;\n",
		});
		expect(anyLeak.exitCode).toBe(1);
		expect(anyLeak.stdout).toContain("any-leak");
	}, 15_000);

	test("eval --cost reports low surface cost and high check cost for hidden expensive initializer", () => {
		const snippet = [
			'type Tuple<N extends number, T extends unknown[] = []> = T["length"] extends N ? T : Tuple<N, [...T, N]>;',
			"export const hidden: unknown = null as unknown as Tuple<25>;",
			"",
		].join("\n");

		const evalRes = runCli(["eval", "--cost", "--format", "json"], { stdin: snippet });
		expect(evalRes.exitCode).toBe(0);
		const evalJson = JSON.parse(evalRes.stdout) as {
			surfaceCost?: { instantiations: number; types: number };
			checkCost?: { instantiations: number; types: number };
		};
		expect(evalJson.surfaceCost!.instantiations).toBeLessThan(10);
		expect(evalJson.checkCost!.instantiations).toBeGreaterThan(200);

		const evalCompact = runCli(["eval", "--cost"], { stdin: snippet });
		expect(evalCompact.exitCode).toBe(0);
		expect(evalCompact.stdout).toContain("surface:");
		expect(evalCompact.stdout).toContain("check:");
	}, 15_000);

	test("audit --cost and --max-check-instantiations gate hidden initializer cost", () => {
		const snippet = [
			'type Tuple<N extends number, T extends unknown[] = []> = T["length"] extends N ? T : Tuple<N, [...T, N]>;',
			"export const hidden: unknown = null as unknown as Tuple<25>;",
			"",
		].join("\n");
		const tmpFile = path.join(os.tmpdir(), `tp-check-cost-${Date.now()}.ts`);
		fs.writeFileSync(tmpFile, snippet);
		try {
			const auditCompact = runCli(["audit", tmpFile, "--cost"]);
			expect(auditCompact.exitCode).toBe(0);
			expect(auditCompact.stdout).toContain("surface:");
			expect(auditCompact.stdout).toContain("check:");

			const auditGate = runCli([
				"audit",
				tmpFile,
				"--max-check-instantiations",
				"50",
				"--format",
				"json",
			]);
			expect(auditGate.exitCode).toBe(1);
			const auditJson = JSON.parse(auditGate.stdout) as {
				passed: boolean;
				files: Array<{
					combinedCost?: { instantiations: number };
					checkCost?: { instantiations: number };
				}>;
				violations: Array<{ gate: string }>;
			};
			expect(auditJson.passed).toBe(false);
			expect(auditJson.files[0]!.combinedCost!.instantiations).toBeLessThan(10);
			expect(auditJson.files[0]!.checkCost!.instantiations).toBeGreaterThan(200);
			expect(auditJson.violations.some((v) => v.gate === "max-check-instantiations")).toBe(
				true,
			);
		} finally {
			fs.rmSync(tmpFile, { force: true });
		}
	}, 15_000);

	test("hover --completions and eval --completions inspect TS7 cursor autocomplete with --contains gating", () => {
		const completionsFile = path.join(fixturesDir, "completions.ts");

		// File position target + --contains passing
		const okCol = runCli([
			"hover",
			`${completionsFile}:3:33`,
			"--completions",
			"--contains",
			"coffee,tea",
			"--format",
			"json",
		]);
		expect(okCol.exitCode).toBe(0);
		const colJson = JSON.parse(okCol.stdout) as {
			passed: boolean;
			results: Array<{ completions: string[]; missing?: string[] }>;
		};
		expect(colJson.passed).toBe(true);
		expect(colJson.results[0]!.completions).toContain("coffee");
		expect(colJson.results[0]!.completions).toContain("tea");

		// Text target with --cursor start + missing expected completion -> exit 1
		const missText = runCli([
			"hover",
			`${completionsFile}:3:coffee`,
			"--completions",
			"--cursor",
			"start",
			"--contains",
			"coffee,notADrink",
		]);
		expect(missText.exitCode).toBe(1);
		expect(missText.stdout).toContain("missing completions: notADrink");

		// eval --completions with inline /*|*/ cursor marker verifying open literal union autocomplete
		const evalComp = runCli(["eval", "--completions", "--contains", "OPEN,CLOSED"], {
			stdin: 'type State = "OPEN" | "CLOSED" | (string & {});\nconst s: State = "/*|*/";\n',
		});
		expect(evalComp.exitCode).toBe(0);
		expect(evalComp.stdout).toContain("OPEN");
		expect(evalComp.stdout).toContain("CLOSED");
		expect(evalComp.stdout).toContain("contains: ok (OPEN, CLOSED)");
	}, 15_000);

	test("audit follows barrel re-exports with cycle protection, deduplication, and cost tie-breaking", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-barrel-"));
		try {
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
						allowImportingTsExtensions: true,
					},
					include: ["src/**/*.ts"],
				}),
			);
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "src", "leaf.ts"),
				[
					"export interface Tiny { readonly a: number; }",
					"export interface MuchLargerTypeName { readonly alpha: string; readonly beta: number; readonly gamma: boolean; readonly delta: readonly string[]; }",
					'export * from "./cycle.ts";',
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "cycle.ts"),
				["export const cycValue = 42 as const;", 'export * from "./leaf.ts";', ""].join(
					"\n",
				),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "ns.ts"),
				'export type NsMode = "fast" | "safe";\n',
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "dual.ts"),
				[
					"export const Dual = { value: 1 } as const;",
					"export interface Dual { readonly value: number; }",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "index.ts"),
				[
					'export { Tiny, MuchLargerTypeName } from "./leaf.ts";',
					'export type { Dual } from "./dual.ts";',
					'export * from "./cycle.ts";',
					'export * as Modes from "./ns.ts";',
					"",
				].join("\n"),
			);

			// Auditing barrel alone discovers all re-exported symbols (named, star, namespace) without infinite loop
			const barrelRes = runCli(
				[
					"audit",
					path.join(tmpDir, "src", "index.ts"),
					"-p",
					path.join(tmpDir, "tsconfig.json"),
					"--cost",
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(barrelRes.exitCode).toBe(0);
			const barrelJson = JSON.parse(barrelRes.stdout) as {
				files: Array<{
					symbols: Array<{
						name: string;
						definedIn?: string;
						metrics: { chars: number };
						cost?: { instantiations: number };
					}>;
				}>;
			};
			const syms = barrelJson.files[0]!.symbols;
			const names = syms.map((s) => s.name);
			expect(names).toContain("Tiny");
			expect(names).toContain("MuchLargerTypeName");
			expect(names).toContain("cycValue");
			expect(names).toContain("Modes.NsMode");
			// `export type { Dual }` audits ONLY the interface side, not the unexported `const Dual` value
			const dualSyms = syms.filter((s) => s.name === "Dual");
			expect(dualSyms).toHaveLength(1);
			expect((dualSyms[0] as { kind?: string }).kind).toBe("interface");
			// On 0-inst ties under --sort cost, larger chars sorts before smaller chars!
			const largeIdx = names.indexOf("MuchLargerTypeName");
			const tinyIdx = names.indexOf("Tiny");
			expect(largeIdx).toBeLessThan(tinyIdx);

			// Auditing barrel + leaf together deduplicates leaf symbols (reported once in leaf.ts, not duplicated in index.ts)
			const dedupRes = runCli(
				[
					"audit",
					path.join(tmpDir, "src", "index.ts"),
					path.join(tmpDir, "src", "leaf.ts"),
					"-p",
					path.join(tmpDir, "tsconfig.json"),
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(dedupRes.exitCode).toBe(0);
			const dedupJson = JSON.parse(dedupRes.stdout) as {
				files: Array<{ file: string; symbols: Array<{ name: string }> }>;
			};
			const indexFile = dedupJson.files.find((f) => f.file.endsWith("index.ts"))!;
			const leafFile = dedupJson.files.find((f) => f.file.endsWith("leaf.ts"))!;
			expect(leafFile.symbols.map((s) => s.name)).toContain("Tiny");
			expect(indexFile.symbols.map((s) => s.name)).not.toContain("Tiny");
			expect(indexFile.symbols.map((s) => s.name)).toContain("cycValue");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 15_000);

	test("diff compares HEAD vs working tree without mutating repo and catches regressions", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-diff-"));
		const git = (...gitArgs: string[]) =>
			execFileSync("git", gitArgs, { cwd: tmpDir, stdio: "pipe" }).toString();

		try {
			git("init");
			git("config", "user.email", "test@example.com");
			git("config", "user.name", "Test");

			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
					},
					include: ["src/**/*.ts"],
				}),
			);
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			const modPath = path.join(tmpDir, "src", "api.ts");
			fs.writeFileSync(
				modPath,
				[
					'export type Status = "open" | "closed";',
					"export interface User { id: string; name: string; secret: string; }",
					"export const getStatus = (): Status => 'open';",
					"export const removedFn = (x: number): number => x + 1;",
					"",
				].join("\n"),
			);

			git("add", ".");
			git("commit", "-m", "initial");

			// Mutate working tree:
			// 1. Widen `getStatus` return to `any` (regression!)
			// 2. Add `publicUser` with unresolved utility type via generic alias / intersection (regression!)
			// 3. Remove `removedFn`
			// 4. Add clean `addedConst`
			fs.writeFileSync(
				modPath,
				[
					'export type Status = "open" | "closed";',
					"export interface User { id: string; name: string; secret: string; }",
					"export const getStatus = (): any => 'open';",
					"export type PublicUser = User & { extra: number };",
					"export const addedConst = 42 as const;",
					"",
				].join("\n"),
			);

			const res = runCli(["diff", "HEAD", "--fail-on-regressions", "--format", "json"], {
				cwd: tmpDir,
			});
			expect(res.exitCode).toBe(1);
			const diff = JSON.parse(res.stdout) as {
				passed: boolean;
				summary: { added: number; removed: number; changed: number; regressions: number };
				changes: Array<{
					name: string;
					kind: string;
					introducedAny: boolean;
					regressed: boolean;
					newIssues: Array<{ rule: string }>;
				}>;
			};
			expect(diff.passed).toBe(false);
			expect(diff.summary.removed).toBe(1);
			expect(diff.summary.changed).toBe(1);
			expect(diff.summary.added).toBe(2);
			expect(diff.summary.regressions).toBeGreaterThanOrEqual(2);

			const statusChange = diff.changes.find((c) => c.name === "getStatus");
			expect(statusChange?.kind).toBe("changed");
			expect(statusChange?.introducedAny).toBe(true);
			expect(statusChange?.newIssues.some((i) => i.rule === "any-leak")).toBe(true);
			expect(statusChange?.regressed).toBe(true);

			const pubUser = diff.changes.find((c) => c.name === "PublicUser");
			expect(pubUser?.kind).toBe("added");
			expect(pubUser?.newIssues.some((i) => i.rule === "object-intersection")).toBe(true);
			expect(pubUser?.regressed).toBe(true);

			// Verify working tree was NOT mutated by `typeprobe diff`
			expect(fs.readFileSync(modPath, "utf8")).toContain("addedConst");
			expect(git("status", "--porcelain")).toContain("M src/api.ts");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 15_000);

	test("eval defaults to isolated single-file mode and supports --full-project / --no-isolated opt-out", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-isolated-"));
		try {
			fs.mkdirSync(path.join(tmpDir, "src", "lib"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.base.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
						allowImportingTsExtensions: true,
					},
				}),
			);
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					extends: "./tsconfig.base.json",
					compilerOptions: {
						paths: {
							"@lib/*": ["./src/lib/*"],
						},
					},
					include: ["src/**/*.ts"],
				}),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "lib", "widget.ts"),
				'export type Status = "OPEN" | "CLOSED" | (string & {});\nexport interface Widget { readonly id: string; readonly status: Status; }\n',
			);
			// Unimported project-local ambient declaration — excluded by default isolated mode, included by --full-project / --no-isolated
			fs.writeFileSync(
				path.join(tmpDir, "src", "ambient.d.ts"),
				"declare const __PROJECT_AMBIENT__: number;\n",
			);
			// Unrelated broken/heavy file included in tsconfig.json — must NOT be loaded in default isolated mode
			fs.writeFileSync(
				path.join(tmpDir, "src", "unrelated-broken.ts"),
				"export const nope: number = 'broken';\nexport type BadGlobal = NonExistentSymbol;\n",
			);

			// 1. Default eval runs isolated without passing --isolated
			const res = runCli(
				[
					"eval",
					"--cost",
					"--no-any",
					"-p",
					path.join(tmpDir, "tsconfig.json"),
					"--format",
					"json",
				],
				{
					cwd: tmpDir,
					stdin: 'import type { Widget } from "@lib/widget.ts";\nexport type WidgetId = Widget["id"];\n',
				},
			);
			expect(res.exitCode).toBe(0);
			const json = JSON.parse(res.stdout) as {
				passed: boolean;
				errorCount: number;
				symbols: Array<{ name: string; signature: string }>;
				surfaceCost?: { instantiations: number; types: number };
				checkCost?: { instantiations: number; types: number };
			};
			expect(json.passed).toBe(true);
			expect(json.errorCount).toBe(0);
			expect(json.symbols.find((s) => s.name === "WidgetId")?.signature).toBe(
				"type WidgetId = string",
			);
			expect(json.surfaceCost).toBeDefined();
			expect(json.checkCost).toBeDefined();

			// 2. Backwards-compatible --isolated alias still works as a no-op
			const isoAlias = runCli(
				["eval", "--isolated", "-p", path.join(tmpDir, "tsconfig.json")],
				{
					cwd: tmpDir,
					stdin: 'import type { Widget } from "@lib/widget.ts";\nexport type W = Widget["id"];\n',
				},
			);
			expect(isoAlias.exitCode).toBe(0);

			// 3. Default isolated mode works with --completions
			const compRes = runCli(
				[
					"eval",
					"--completions",
					"--contains",
					"OPEN,CLOSED",
					"-p",
					path.join(tmpDir, "tsconfig.json"),
				],
				{
					cwd: tmpDir,
					stdin: 'import type { Status } from "@lib/widget.ts";\nconst s: Status = "/*|*/";\n',
				},
			);
			expect(compRes.exitCode).toBe(0);
			expect(compRes.stdout).toContain("contains: ok (OPEN, CLOSED)");

			// 4. Unimported ambient .d.ts fails in default isolated mode, succeeds with --full-project and --no-isolated
			const ambientIsolated = runCli(["eval", "-p", path.join(tmpDir, "tsconfig.json")], {
				cwd: tmpDir,
				stdin: "export const n = __PROJECT_AMBIENT__;\n",
			});
			expect(ambientIsolated.exitCode).toBe(1);
			expect(ambientIsolated.stdout).toContain("TS2304");

			const ambientFull = runCli(
				[
					"eval",
					"--full-project",
					"-p",
					path.join(tmpDir, "tsconfig.json"),
					"--format",
					"json",
				],
				{
					cwd: tmpDir,
					stdin: "export const n = __PROJECT_AMBIENT__;\n",
				},
			);
			expect(ambientFull.exitCode).toBe(0);
			const ambientFullJson = JSON.parse(ambientFull.stdout) as {
				symbols: Array<{ name: string; signature: string }>;
			};
			expect(ambientFullJson.symbols.find((s) => s.name === "n")?.signature).toBe("number");

			const ambientNoIso = runCli(
				["eval", "--no-isolated", "-p", path.join(tmpDir, "tsconfig.json")],
				{
					cwd: tmpDir,
					stdin: "export const n = __PROJECT_AMBIENT__;\n",
				},
			);
			expect(ambientNoIso.exitCode).toBe(0);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 25_000);

	test("--timeout kills hung combinatorial TS7 eval and TS6 Worker cleanly with TimeoutError", async () => {
		const dRef = "$" + "{D}";
		const aRef = "$" + "{A}";
		const bRef = "$" + "{B}";
		const bomb = [
			'type D = "0"|"1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9";',
			`type N3 = \`${dRef}${dRef}${dRef}\`;`,
			`type Cross<A extends string, B extends string> = A extends any ? B extends any ? \`${aRef}:${bRef}\` : never : never;`,
			"export type Boom = Cross<N3, N3>;",
			"",
		].join("\n");

		// 1. CLI TS7 timeout kills child cleanly and exits 1 with structured TimeoutError JSON
		const t0 = Date.now();
		const res = runCli(["eval", "--timeout", "1", "--format", "json"], {
			stdin: bomb,
		});
		const elapsed = Date.now() - t0;
		expect(res.exitCode).toBe(1);
		expect(elapsed).toBeLessThan(10_000);
		const errJson = JSON.parse(res.stderr) as {
			error: string;
			hint?: string;
			details?: { timeoutSeconds: number };
		};
		expect(errJson.error).toBe("TimeoutError");
		expect(errJson.hint).toContain("sentinel generic constraints");
		expect(errJson.details?.timeoutSeconds).toBe(1);

		// 2. TS6 Worker timeout hard-kills synchronous checker loop and recovers on next call
		const t1 = Date.now();
		let caught: unknown;
		try {
			await measureTs6PositionCosts("__typeprobe_ts6_bomb__.ts", [{ line: 4, column: 13 }], {
				isolated: true,
				includeCombined: true,
				includeCheck: true,
				virtualFiles: { "__typeprobe_ts6_bomb__.ts": bomb },
				timeoutMs: 600,
				timeoutLabel: "ts6 timeout test",
			});
		} catch (err) {
			caught = err;
		}
		expect(Date.now() - t1).toBeLessThan(5_000);
		expect(caught).toBeInstanceOf(TimeoutError);
		expect((caught as TimeoutError).hint).toContain("sentinel generic constraints");

		// Next TS6 Worker call succeeds cleanly on a fresh worker
		const recovered = await measureTs6PositionCosts(
			"__typeprobe_ts6_ok__.ts",
			[{ line: 1, column: 14 }],
			{
				isolated: true,
				includeCombined: true,
				virtualFiles: { "__typeprobe_ts6_ok__.ts": "export const ok = 42 as const;\n" },
				timeoutMs: 10_000,
			},
		);
		expect(recovered.costs[0]!.types).toBeGreaterThan(0);
	}, 20_000);

	test("api isolates package probes, expands top-level overloads with --full, and caps targeted members/chars", () => {
		// 1. Isolated <pkg> probe ignores unrelated broken tsconfig.include files & works when include excludes src/
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-api-iso-"));
		try {
			fs.mkdirSync(path.join(tmpDir, "only-here"), { recursive: true });
			fs.mkdirSync(path.join(tmpDir, "node_modules", "fake-demo-pkg"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
					},
					include: ["only-here/**/*.ts"],
				}),
			);
			fs.writeFileSync(
				path.join(tmpDir, "only-here", "broken.ts"),
				"export const bad: number = 'oops';\n",
			);
			fs.writeFileSync(
				path.join(tmpDir, "node_modules", "fake-demo-pkg", "package.json"),
				JSON.stringify({ name: "fake-demo-pkg", types: "./index.d.ts" }),
			);
			const manyProps = Array.from(
				{ length: 210 },
				(_, i) => `  readonly p${i}: string;`,
			).join("\n");
			fs.writeFileSync(
				path.join(tmpDir, "node_modules", "fake-demo-pkg", "index.d.ts"),
				`export interface BaseLarge {\n${manyProps}\n}\nexport interface SubLarge extends BaseLarge { readonly ownA: number; }\n`,
			);

			const isolatedApi = runCli(
				["api", "fake-demo-pkg", "SubLarge", "-p", path.join(tmpDir, "tsconfig.json")],
				{ cwd: tmpDir },
			);
			expect(isolatedApi.exitCode).toBe(0);
			expect(isolatedApi.stdout).toContain("interface SubLarge extends BaseLarge");
			expect(isolatedApi.stdout).toContain("ownA: number");

			// Under --full --inherited, inherited props are NOT capped at 200
			const fullInherited = runCli(
				[
					"api",
					"fake-demo-pkg",
					"SubLarge",
					"--inherited",
					"--full",
					"-p",
					path.join(tmpDir, "tsconfig.json"),
				],
				{ cwd: tmpDir },
			);
			expect(fullInherited.exitCode).toBe(0);
			expect(fullInherited.stdout).toContain("p209: string");
			expect(fullInherited.stdout).not.toContain("pass --grep <re> or --full");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}

		// 2. Top-level function overload expansion: `api effect/Function pipe --full` expands instead of repeating hint
		const pipeCollapsed = runCli(["api", "effect/Function", "pipe"]);
		expect(pipeCollapsed.exitCode).toBe(0);
		expect(pipeCollapsed.stdout).toContain("more overloads; pass pipe --full");

		const pipeFull = runCli(["api", "effect/Function", "pipe", "--full"]);
		expect(pipeFull.exitCode).toBe(0);
		expect(pipeFull.stdout).not.toContain("more overloads");

		// 3. Large targeted symbol without --full is capped at 40 own members + 4000 chars (never dumps 30KB+)
		const checkerCapped = runCli(["api", "typescript/unstable/async", "Checker"]);
		expect(checkerCapped.exitCode).toBe(0);
		expect(checkerCapped.stdout).toContain("pass --grep <re> or --full");
		expect(checkerCapped.stdout.length).toBeLessThan(6_000);

		const checkerTiny = runCli([
			"api",
			"typescript/unstable/async",
			"Checker",
			"--max-chars",
			"120",
		]);
		expect(checkerTiny.exitCode).toBe(0);
		expect(checkerTiny.stdout).toContain("chars; pass --full)");
	}, 20_000);

	test("any-leak inline visibility, separate --readable/--no-any gates, --allow, --full, and --cursor completions", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-gates-"));
		try {
			const modPath = path.join(tmpDir, "mod.ts");
			const longFields = Array.from({ length: 120 }, (_, i) => `readonly f${i}: string`).join(
				"; ",
			);
			fs.writeFileSync(
				modPath,
				[
					"export const leaky = (x: any): any => x;",
					"export interface Base { readonly id: string; readonly name: string }",
					"export type Inter = Base & { extra: string };",
					`export type VeryWide = { ${longFields} };`,
					"",
				].join("\n"),
			);

			// 1. audit reports any-leak inline without --no-any (exit 0), passes --readable on any-only, fails --no-any
			const anyOnlyFile = path.join(tmpDir, "any-only.ts");
			fs.writeFileSync(anyOnlyFile, "export const leaky = (x: any): any => x;\n");
			const auditDefault = runCli(["audit", anyOnlyFile, "--format", "json"]);
			expect(auditDefault.exitCode).toBe(0);
			const auditJson = JSON.parse(auditDefault.stdout) as {
				files: Array<{
					totals: { issues: number };
					symbols: Array<{ issues: Array<{ rule: string }> }>;
				}>;
			};
			expect(auditJson.files[0]!.totals.issues).toBeGreaterThan(0);
			expect(auditJson.files[0]!.symbols[0]!.issues.some((i) => i.rule === "any-leak")).toBe(
				true,
			);
			// --readable does NOT fail on any-only!
			expect(runCli(["audit", anyOnlyFile, "--readable"]).exitCode).toBe(0);
			// --no-any DOES fail on any-only!
			expect(runCli(["audit", anyOnlyFile, "--no-any"]).exitCode).toBe(1);

			// 2. hover: default untruncated JSON + inline any-leak + separate --readable / --no-any + --allow + --full + FAILED cue
			const hoverWideJson = runCli(["hover", `${modPath}:VeryWide`, "--format", "json"]);
			expect(hoverWideJson.exitCode).toBe(0);
			const hoverWideParsed = JSON.parse(hoverWideJson.stdout) as {
				results: Array<{ signature: string }>;
			};
			expect(hoverWideParsed.results[0]!.signature).toContain("f119: string");

			const hoverWideCapped = runCli(["hover", `${modPath}:VeryWide`, "--max-chars", "80"]);
			expect(hoverWideCapped.exitCode).toBe(0);
			expect(hoverWideCapped.stdout).toContain("pass --full or --max-chars 0 for all");

			const hoverWideFull = runCli(["hover", `${modPath}:VeryWide`, "--full"]);
			expect(hoverWideFull.exitCode).toBe(0);
			expect(hoverWideFull.stdout).toContain("f119: string");
			expect(hoverWideFull.stdout).not.toContain("truncated");

			const hoverAnyReadable = runCli(["hover", `${modPath}:leaky`, "--readable"]);
			expect(hoverAnyReadable.exitCode).toBe(0);
			expect(hoverAnyReadable.stdout).toContain("[any-leak]");

			const hoverAnyFail = runCli(["hover", `${modPath}:leaky`, "--no-any"]);
			expect(hoverAnyFail.exitCode).toBe(1);
			expect(hoverAnyFail.stdout).toContain("FAILED: --no-any gate");

			const hoverInterFail = runCli(["hover", `${modPath}:Inter`, "--readable"]);
			expect(hoverInterFail.exitCode).toBe(1);
			expect(hoverInterFail.stdout).toContain("FAILED: readability gate");

			const hoverAllow = runCli([
				"hover",
				`${modPath}:Inter`,
				"--readable",
				"--allow",
				"Base & { extra: string; }",
			]);
			expect(hoverAllow.exitCode).toBe(0);

			// 3. eval: inline any-leak without --no-any, separate --readable vs --no-any, --allow, --full, FAILED cue
			const evalAnyReadable = runCli(["eval", "--readable"], {
				stdin: "export const leaky = (x: any): any => x;\n",
			});
			expect(evalAnyReadable.exitCode).toBe(0);
			expect(evalAnyReadable.stdout).toContain("[any-leak]");

			const evalAnyNoAny = runCli(["eval", "--no-any"], {
				stdin: "export const leaky = (x: any): any => x;\n",
			});
			expect(evalAnyNoAny.exitCode).toBe(1);
			expect(evalAnyNoAny.stdout).toContain("FAILED: --no-any gate");

			const evalReadFail = runCli(["eval", "--readable"], {
				stdin: "interface A { a: string; b: number } export type X = A & { c: string };\n",
			});
			expect(evalReadFail.exitCode).toBe(1);
			expect(evalReadFail.stdout).toContain("FAILED: readability gate");

			const evalReadAllow = runCli(["eval", "--readable", "--allow", "A & { c: string; }"], {
				stdin: "interface A { a: string; b: number } export type X = A & { c: string };\n",
			});
			expect(evalReadAllow.exitCode).toBe(0);

			const evalFullLift = runCli(["eval", "--full"], {
				stdin: `export type Wide = { ${longFields} };\n`,
			});
			expect(evalFullLift.exitCode).toBe(0);
			expect(evalFullLift.stdout).toContain("f119: string");
			expect(evalFullLift.stdout).not.toContain("pass --full");

			// 4. --cursor implies --completions on both hover and eval
			const completionsFile = path.join(fixturesDir, "completions.ts");
			const hoverCursor = runCli([
				"hover",
				`${completionsFile}:3:coffee`,
				"--cursor",
				"start",
			]);
			expect(hoverCursor.exitCode).toBe(0);
			expect(hoverCursor.stdout).toContain("coffee");
			expect(hoverCursor.stdout).toContain("tea");

			const evalCursor = runCli(["eval", "--cursor", "2:15"], {
				stdin: 'type S = "OPEN" | "CLOSED" | (string & {});\nconst s: S = "";\n',
			});
			expect(evalCursor.exitCode).toBe(0);
			expect(evalCursor.stdout).toContain("OPEN");
			expect(evalCursor.stdout).toContain("CLOSED");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 25_000);

	test("diff follows barrel re-exports without double-counting and audit JSON preserves source order past 30 symbols", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-barrel-diff-"));
		const git = (...args: string[]) =>
			execFileSync("git", args, { cwd: tmpDir, encoding: "utf8" });
		try {
			git("init");
			git("config", "user.email", "test@example.com");
			git("config", "user.name", "Test User");
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
						allowImportingTsExtensions: true,
					},
					include: ["src/**/*.ts"],
				}),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "internal.ts"),
				"export type Foo = string;\nexport type Bar = number;\n",
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "index.ts"),
				'export { type Foo } from "./internal.ts";\n',
			);
			git("add", ".");
			git("commit", "-m", "init");

			// 1. Editing ONLY barrel src/index.ts to re-export Bar reports Bar as added
			fs.writeFileSync(
				path.join(tmpDir, "src", "index.ts"),
				'export { type Foo, type Bar } from "./internal.ts";\n',
			);
			const barrelOnly = runCli(["diff", "HEAD", "--format", "json"], { cwd: tmpDir });
			expect(barrelOnly.exitCode).toBe(0);
			const barrelJson = JSON.parse(barrelOnly.stdout) as {
				changes: Array<{ file: string; name: string; kind: string }>;
			};
			expect(barrelJson.changes.some((c) => c.name === "Bar" && c.kind === "added")).toBe(
				true,
			);

			// 2. Editing BOTH internal.ts and index.ts reports Foo once on internal.ts (no double-count on index.ts)
			fs.writeFileSync(
				path.join(tmpDir, "src", "internal.ts"),
				"export type Foo = any;\nexport type Bar = number;\n",
			);
			const bothDiff = runCli(["diff", "HEAD", "--format", "json"], { cwd: tmpDir });
			expect(bothDiff.exitCode).toBe(0);
			const bothJson = JSON.parse(bothDiff.stdout) as {
				changes: Array<{ file: string; name: string; kind: string }>;
			};
			const fooChanges = bothJson.changes.filter((c) => c.name === "Foo");
			expect(fooChanges).toHaveLength(1);
			expect(fooChanges[0]!.file).toBe("src/internal.ts");

			// 3. Audit with 35 symbols keeps "source" order in JSON (does NOT flip to "chars" at 31+ symbols)
			const manyFile = path.join(tmpDir, "src", "many.ts");
			const lines = Array.from({ length: 35 }, (_, i) => {
				const pad = Array.from({ length: i + 1 }, (__, j) => `p${j}: string`).join("; ");
				return `export type T${String(i).padStart(2, "0")} = { ${pad} };`;
			});
			fs.writeFileSync(manyFile, `${lines.join("\n")}\n`);
			const auditJsonRes = runCli(["audit", manyFile, "--format", "json"], { cwd: tmpDir });
			expect(auditJsonRes.exitCode).toBe(0);
			const auditParsed = JSON.parse(auditJsonRes.stdout) as {
				files: Array<{ symbols: Array<{ name: string }> }>;
			};
			expect(auditParsed.files[0]!.symbols[0]!.name).toBe("T00");
			expect(auditParsed.files[0]!.symbols[34]!.name).toBe("T34");

			// Compact mode with --top 5 still sorts largest-first for progressive disclosure
			const auditCompactRes = runCli(["audit", manyFile, "--top", "5"], { cwd: tmpDir });
			expect(auditCompactRes.exitCode).toBe(0);
			expect(auditCompactRes.stdout).toContain("- T34 ");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);

	test("createTs6CostSession reuses one Worker across multiple files and terminates on close", async () => {
		const costFile = path.join(fixturesDir, "type-cost.ts");
		const session = createTs6CostSession();
		try {
			const r1 = await session.measure(costFile, [{ line: 7, column: 13 }], {
				includeCombined: true,
				timeoutMs: 10_000,
			});
			const r2 = await session.measure(expectTypesFile, [{ line: 13, column: 14 }], {
				project: path.join(expectTypesDir, "tsconfig.json"),
				includeCombined: true,
				timeoutMs: 10_000,
			});
			expect(r1.costs[0]!.instantiations).toBeGreaterThan(0);
			expect(r1.costs[0]!.types).toBeGreaterThan(0);
			expect(r2.costs[0]!.types).toBeGreaterThan(0);
			expect(session.workerSpawns()).toBe(1);
		} finally {
			session.close();
		}
	}, 20_000);

	test("audit --readable catches generic Omit/Pick return types while exempting params/aliases, and diff --files splits commas and rejects missing paths", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-ret-files-"));
		const git = (...args: string[]) =>
			execFileSync("git", args, { cwd: tmpDir, encoding: "utf8" });
		try {
			git("init");
			git("config", "user.email", "test@example.com");
			git("config", "user.name", "Test User");
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
						allowImportingTsExtensions: true,
					},
					include: ["src/**/*.ts"],
				}),
			);

			// 1. Generic Omit<S, ...> return type fails `audit --readable`, while param & alias stay clean
			const badFnFile = path.join(tmpDir, "src", "syncretism.ts");
			fs.writeFileSync(
				badFnFile,
				[
					"export function syncretismView<S extends { syncretized?: unknown }>(",
					"\tsyncretism: S,",
					'): Omit<S, "syncretized"> {',
					"\tconst { syncretized: _, ...rest } = syncretism;",
					"\treturn rest;",
					"}",
					"",
				].join("\n"),
			);
			const cleanGenericFile = path.join(tmpDir, "src", "clean-generic.ts");
			fs.writeFileSync(
				cleanGenericFile,
				[
					'export type WithoutId<T> = Omit<T, "id">;',
					'export function takePicked<T extends { id: string }>(x: Pick<T, "id">): string {',
					"\treturn x.id;",
					"}",
					"export function asPartial<T>(x: T): Partial<T> {",
					"\treturn x;",
					"}",
					"",
				].join("\n"),
			);

			const badAudit = runCli(["audit", badFnFile, "--readable", "--format", "json"], {
				cwd: tmpDir,
			});
			expect(badAudit.exitCode).toBe(1);
			const badJson = JSON.parse(badAudit.stdout) as {
				passed: boolean;
				violations: Array<{ symbol?: string; gate: string }>;
			};
			expect(badJson.passed).toBe(false);
			expect(
				badJson.violations.some(
					(v) => v.symbol === "syncretismView" && v.gate === "utility-type",
				),
			).toBe(true);

			// Allowlist opt-out passes
			const allowedAudit = runCli(
				["audit", badFnFile, "--readable", "--allow", 'Omit<S, "syncretized">'],
				{ cwd: tmpDir },
			);
			expect(allowedAudit.exitCode).toBe(0);

			// Generic alias + parameter + Partial<T> return stay clean
			const cleanAudit = runCli(["audit", cleanGenericFile, "--readable"], { cwd: tmpDir });
			expect(cleanAudit.exitCode).toBe(0);

			// 2. diff --files supports comma-separated & repeatable lists, deleted files, and fails loudly on missing files
			const fileA = path.join(tmpDir, "src", "a.ts");
			const fileB = path.join(tmpDir, "src", "b.ts");
			const fileDel = path.join(tmpDir, "src", "deleted.ts");
			fs.writeFileSync(fileA, "export type Alpha = string;\n");
			fs.writeFileSync(fileB, "export type Beta = number;\n");
			fs.writeFileSync(fileDel, "export type Gone = boolean;\n");
			git("add", ".");
			git("commit", "-m", "init");

			fs.writeFileSync(fileA, "export type Alpha = number;\n");
			fs.writeFileSync(fileB, "export type Beta = boolean;\n");
			fs.rmSync(fileDel);

			// Comma-separated --files diffs BOTH a.ts and b.ts
			const commaDiff = runCli(
				["diff", "HEAD", "--files", "src/a.ts,src/b.ts", "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(commaDiff.exitCode).toBe(0);
			const commaJson = JSON.parse(commaDiff.stdout) as {
				filesChecked: string[];
				changes: Array<{ name: string; kind: string }>;
			};
			expect(commaJson.filesChecked).toEqual(["src/a.ts", "src/b.ts"]);
			expect(commaJson.changes.some((c) => c.name === "Alpha" && c.kind === "changed")).toBe(
				true,
			);
			expect(commaJson.changes.some((c) => c.name === "Beta" && c.kind === "changed")).toBe(
				true,
			);

			// Deleted file (exists only in HEAD) is valid and reports removed export
			const delDiff = runCli(
				["diff", "HEAD", "--files", "src/deleted.ts", "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(delDiff.exitCode).toBe(0);
			const delJson = JSON.parse(delDiff.stdout) as {
				changes: Array<{ name: string; kind: string }>;
			};
			expect(delJson.changes.some((c) => c.name === "Gone" && c.kind === "removed")).toBe(
				true,
			);

			// Nonexistent path fails loudly with FileNotFoundError (single and inside comma list)
			const missingSingle = runCli(
				["diff", "HEAD", "--files", "src/does-not-exist.ts", "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(missingSingle.exitCode).toBe(1);
			const missingSingleErr = JSON.parse(missingSingle.stderr) as {
				error: string;
				message: string;
			};
			expect(missingSingleErr.error).toBe("FileNotFoundError");
			expect(missingSingleErr.message).toContain("src/does-not-exist.ts");

			const missingInComma = runCli(
				["diff", "HEAD", "--files", "src/a.ts,src/nope.ts", "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(missingInComma.exitCode).toBe(1);
			const missingCommaErr = JSON.parse(missingInComma.stderr) as {
				error: string;
				message: string;
			};
			expect(missingCommaErr.error).toBe("FileNotFoundError");
			expect(missingCommaErr.message).toContain("src/nope.ts");

			// Empty --files fails loudly with TargetParseError
			const emptyFiles = runCli(["diff", "HEAD", "--files", " , ", "--format", "json"], {
				cwd: tmpDir,
			});
			expect(emptyFiles.exitCode).toBe(1);
			expect(JSON.parse(emptyFiles.stderr).error).toBe("TargetParseError");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);

	test("enclosingDeclaration preserves in-scope aliases, hover --verbosity queries TS7 LSP 0/1/2, and eval --file places virtual files without touching disk", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-enc-file-"));
		try {
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
						allowImportingTsExtensions: true,
					},
					include: ["src/**/*.ts"],
				}),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "types.ts"),
				[
					'interface AReading { readonly unitKind: "Reading"; readonly lang: "a"; readonly x: number }',
					'interface BReading { readonly unitKind: "Reading"; readonly lang: "b"; readonly y: string }',
					'interface CReading { readonly unitKind: "Reading"; readonly lang: "c"; readonly z: boolean }',
					"type UnitMap = { a: { Reading: AReading }; b: { Reading: BReading }; c: { Reading: CReading } };",
					'export type Reading = UnitMap[keyof UnitMap]["Reading"];',
					'export type Mode = "OPEN" | "CLOSED" | (string & {});',
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "identity.ts"),
				[
					'import type { Reading } from "./types.ts";',
					"export function sameReading(left: Reading, right: Reading): boolean {",
					"\treturn left.lang === right.lang;",
					"}",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "index.ts"),
				'export { sameReading } from "./identity.ts";\nexport type { Mode, Reading } from "./types.ts";\n',
			);

			// 1. enclosingDeclaration preserves `Reading` on `sameReading` (hover + barrel audit) while `Reading` alias itself still expands
			const hoverFn = runCli(
				[
					"hover",
					`${path.join(tmpDir, "src", "identity.ts")}:sameReading`,
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(hoverFn.exitCode).toBe(0);
			const hoverFnJson = JSON.parse(hoverFn.stdout) as {
				results: Array<{ signature: string }>;
			};
			expect(hoverFnJson.results[0]!.signature).toBe(
				"(left: Reading, right: Reading): boolean",
			);

			const auditBarrel = runCli(
				["audit", path.join(tmpDir, "src", "index.ts"), "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(auditBarrel.exitCode).toBe(0);
			const barrelJson = JSON.parse(auditBarrel.stdout) as {
				files: Array<{ symbols: Array<{ name: string; signature: string }> }>;
			};
			const barrelSame = barrelJson.files[0]!.symbols.find((s) => s.name === "sameReading");
			expect(barrelSame?.signature).toBe("(left: Reading, right: Reading): boolean");

			const hoverAlias = runCli(
				["hover", `${path.join(tmpDir, "src", "types.ts")}:Reading`, "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(hoverAlias.exitCode).toBe(0);
			const hoverAliasJson = JSON.parse(hoverAlias.stdout) as {
				results: Array<{ signature: string }>;
			};
			expect(hoverAliasJson.results[0]!.signature).toContain("AReading");
			expect(hoverAliasJson.results[0]!.signature).toContain("BReading");
			expect(hoverAliasJson.results[0]!.signature).toContain("CReading");

			// 2. hover --verbosity 0 vs 1 queries exact TS7 LSP expandable hover tooltips
			const v0 = runCli([
				"hover",
				`${expectTypesFile}:withoutId`,
				"-p",
				path.join(expectTypesDir, "tsconfig.json"),
				"--verbosity",
				"0",
				"--format",
				"json",
			]);
			expect(v0.exitCode).toBe(0);
			const v0Sig = (JSON.parse(v0.stdout) as { results: Array<{ signature: string }> })
				.results[0]!.signature;
			expect(v0Sig).toContain('Omit<User, "id">');

			const v1 = runCli([
				"hover",
				`${expectTypesFile}:withoutId`,
				"-p",
				path.join(expectTypesDir, "tsconfig.json"),
				"--verbosity",
				"1",
				"--format",
				"json",
			]);
			expect(v1.exitCode).toBe(0);
			const v1Sig = (JSON.parse(v1.stdout) as { results: Array<{ signature: string }> })
				.results[0]!.signature;
			expect(v1Sig).toContain("id: string");
			expect(v1Sig).toContain("name: string");

			// Invalid --verbosity rejected cleanly
			const badVerb = runCli([
				"hover",
				`${sampleFile}:add`,
				"--verbosity",
				"5",
				"--format",
				"json",
			]);
			expect(badVerb.exitCode).toBe(1);
			expect(JSON.parse(badVerb.stderr).error).toBe("TargetParseError");

			// 3. eval --file places virtual file at nested nonexistent path with relative imports + --cost + --readable + --completions (zero disk writes)
			const virtualNestedRel = "tests/types/probe.ts";
			const virtualNestedAbs = path.join(tmpDir, "tests", "types", "probe.ts");
			const evalVirtual = runCli(
				[
					"eval",
					"--file",
					virtualNestedRel,
					"-p",
					path.join(tmpDir, "tsconfig.json"),
					"--cost",
					"--readable",
					"--format",
					"json",
				],
				{
					cwd: tmpDir,
					stdin: [
						'import { sameReading, type Reading } from "../../src/index.ts";',
						"export declare const r: Reading;",
						"export const same = sameReading(r, r);",
						"",
					].join("\n"),
				},
			);
			expect(evalVirtual.exitCode).toBe(0);
			const evalVirtualJson = JSON.parse(evalVirtual.stdout) as {
				passed: boolean;
				symbols: Array<{ name: string; signature: string }>;
				surfaceCost?: { instantiations: number; types: number };
				checkCost?: { instantiations: number; types: number };
			};
			expect(evalVirtualJson.passed).toBe(true);
			expect(evalVirtualJson.symbols.find((s) => s.name === "same")?.signature).toBe(
				"boolean",
			);
			expect(evalVirtualJson.surfaceCost).toBeDefined();
			expect(evalVirtualJson.checkCost).toBeDefined();
			expect(fs.existsSync(virtualNestedAbs)).toBe(false);

			// eval --file + --completions resolves relative imports at virtual path
			const evalVirtualComp = runCli(
				[
					"eval",
					"--file",
					virtualNestedRel,
					"-p",
					path.join(tmpDir, "tsconfig.json"),
					"--completions",
					"--contains",
					"OPEN,CLOSED",
				],
				{
					cwd: tmpDir,
					stdin: 'import type { Mode } from "../../src/index.ts";\nconst m: Mode = "/*|*/";\n',
				},
			);
			expect(evalVirtualComp.exitCode).toBe(0);
			expect(evalVirtualComp.stdout).toContain("contains: ok (OPEN, CLOSED)");
			expect(fs.existsSync(virtualNestedAbs)).toBe(false);

			// eval --file can overlay an existing file in memory without mutating disk
			const existingPath = path.join(tmpDir, "src", "overlay-target.ts");
			const originalDisk = "export const diskOnly: number = 1;\n";
			fs.writeFileSync(existingPath, originalDisk);
			const evalOverlay = runCli(
				["eval", "--file", "src/overlay-target.ts", "--format", "json"],
				{
					cwd: tmpDir,
					stdin: 'import type { Mode } from "./types.ts";\nexport const overlaid: Mode = "OPEN";\n',
				},
			);
			expect(evalOverlay.exitCode).toBe(0);
			const overlayJson = JSON.parse(evalOverlay.stdout) as {
				symbols: Array<{ name: string; signature: string }>;
			};
			expect(overlayJson.symbols.some((s) => s.name === "overlaid")).toBe(true);
			expect(fs.readFileSync(existingPath, "utf8")).toBe(originalDisk);

			// eval --file with empty stdin falls back to reading existing disk file
			const evalFromDisk = runCli(
				["eval", "--file", "src/overlay-target.ts", "--format", "json"],
				{ cwd: tmpDir, stdin: "" },
			);
			expect(evalFromDisk.exitCode).toBe(0);
			expect(
				(
					JSON.parse(evalFromDisk.stdout) as { symbols: Array<{ name: string }> }
				).symbols.some((s) => s.name === "diskOnly"),
			).toBe(true);

			// eval --file with empty stdin and missing path fails with FileNotFoundError
			const evalMissing = runCli(
				["eval", "--file", "src/no-such-file.ts", "--format", "json"],
				{ cwd: tmpDir, stdin: "" },
			);
			expect(evalMissing.exitCode).toBe(1);
			expect(JSON.parse(evalMissing.stderr).error).toBe("FileNotFoundError");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 25_000);

	test("branded primitives exempt, trace profiles TS7 check time, audit --cost splits own vs imported, and solution tsconfig surfaces configFile + diff", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-trace-sol-"));
		const git = (...args: string[]) => {
			const p = Bun.spawnSync(["git", ...args], {
				cwd: tmpDir,
				stdout: "pipe",
				stderr: "pipe",
			});
			if (p.exitCode !== 0) {
				throw new Error(`git ${args.join(" ")} failed: ${p.stderr.toString()}`);
			}
		};
		try {
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.mkdirSync(path.join(tmpDir, "test"), { recursive: true });
			git("init");
			git("config", "user.name", "Test");
			git("config", "user.email", "test@example.com");

			// Solution-style root tsconfig referencing tsconfig.src.json and tsconfig.test.json
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					files: [],
					references: [{ path: "./tsconfig.src.json" }, { path: "./tsconfig.test.json" }],
				}),
			);
			const baseOpts = {
				target: "ES2024",
				module: "ESNext",
				moduleResolution: "Bundler",
				strict: true,
				noEmit: true,
				allowImportingTsExtensions: true,
			};
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.src.json"),
				JSON.stringify({ compilerOptions: baseOpts, include: ["src/**/*.ts"] }),
			);
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.test.json"),
				JSON.stringify({ compilerOptions: baseOpts, include: ["test/**/*.ts"] }),
			);

			// Branded primitives file + expensive dependency + consumer + test file
			fs.writeFileSync(
				path.join(tmpDir, "src", "brands.ts"),
				[
					"export type PendingEntryId<L extends string> = string & {",
					"\treadonly __pendingEntryIdBrand?: unique symbol;",
					"\treadonly __language?: L;",
					"};",
					'export type Meters = number & { readonly __unit: "m"; };',
					"export interface User { readonly id: string; }",
					"export type BadObjectIntersection = User & { readonly extra: number; };",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "heavy-dep.ts"),
				[
					"type BuildTuple<N extends number, Acc extends unknown[] = []> =",
					"\tAcc['length'] extends N ? Acc : BuildTuple<N, [...Acc, Acc['length']]>;",
					"type DeepBox<T, D extends unknown[]> =",
					"\tD extends [unknown, ...infer Rest] ? { readonly inner: DeepBox<T, Rest> } : { readonly leaf: T };",
					"export function makeHeavy<T>(value: T): DeepBox<T, BuildTuple<18>> {",
					"\treturn value as never;",
					"}",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "src", "consumer.ts"),
				[
					'import { makeHeavy } from "./heavy-dep.ts";',
					"export function runConsumer(): unknown {",
					'\tconst box = makeHeavy("hello");',
					"\treturn box.inner.inner;",
					"}",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "test", "spec.ts"),
				"export const specVersion: number = 1;\n",
			);

			git("add", ".");
			git("commit", "-m", "initial");

			// 1. Branded primitives are exempt while object intersections are still flagged
			const brandsAudit = runCli(
				[
					"audit",
					path.join(tmpDir, "src", "brands.ts"),
					"-p",
					path.join(tmpDir, "tsconfig.src.json"),
					"--readable",
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(brandsAudit.exitCode).toBe(1);
			const brandsJson = JSON.parse(brandsAudit.stdout) as {
				files: Array<{
					configFile?: string;
					symbols: Array<{ name: string; issues: Array<{ rule: string }> }>;
				}>;
			};
			expect(brandsJson.files[0]!.configFile?.replace(/\\/g, "/")).toContain(
				"tsconfig.src.json",
			);
			const byName = new Map(brandsJson.files[0]!.symbols.map((s) => [s.name, s.issues]));
			expect(byName.get("PendingEntryId")).toEqual([]);
			expect(byName.get("Meters")).toEqual([]);
			expect(byName.get("BadObjectIntersection")?.[0]?.rule).toBe("object-intersection");

			// 2. audit --cost breaks check cost into own + imported (with topImported naming heavy-dep.ts)
			const consumerAuditJsonRes = runCli(
				[
					"audit",
					path.join(tmpDir, "src", "consumer.ts"),
					"-p",
					path.join(tmpDir, "tsconfig.src.json"),
					"--cost",
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(consumerAuditJsonRes.exitCode).toBe(0);
			const consumerJson = JSON.parse(consumerAuditJsonRes.stdout) as {
				files: Array<{
					checkCost?: { instantiations: number; types: number };
					checkBreakdown?: {
						own: { instantiations: number; types: number };
						imported: { instantiations: number; types: number };
						topImported: Array<{ file: string; instantiations: number; types: number }>;
					};
				}>;
			};
			const cFile = consumerJson.files[0]!;
			expect(cFile.checkCost).toBeDefined();
			expect(cFile.checkBreakdown).toBeDefined();
			expect(cFile.checkBreakdown!.imported.instantiations).toBeGreaterThan(0);
			expect(
				cFile.checkBreakdown!.own.instantiations +
					cFile.checkBreakdown!.imported.instantiations,
			).toBe(cFile.checkCost!.instantiations);
			expect(
				cFile.checkBreakdown!.topImported.some((t) =>
					t.file.replace(/\\/g, "/").endsWith("heavy-dep.ts"),
				),
			).toBe(true);

			const consumerAuditCompact = runCli(
				[
					"audit",
					path.join(tmpDir, "src", "consumer.ts"),
					"-p",
					path.join(tmpDir, "tsconfig.src.json"),
					"--cost",
				],
				{ cwd: tmpDir },
			);
			expect(consumerAuditCompact.exitCode).toBe(0);
			expect(consumerAuditCompact.stdout).toContain("own +");
			expect(consumerAuditCompact.stdout).toContain("imported; top:");
			expect(consumerAuditCompact.stdout).toContain("heavy-dep.ts");

			// 3. typeprobe trace profiles tsconfig.src.json (JSON + compact + --max-check-ms gate) and prints hint on solution tsconfig
			const traceJsonRes = runCli(
				[
					"trace",
					"-p",
					path.join(tmpDir, "tsconfig.src.json"),
					"--top",
					"0",
					"--min-ms",
					"0",
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(traceJsonRes.exitCode).toBe(0);
			const traceJson = JSON.parse(traceJsonRes.stdout) as {
				wallCheckMs: number;
				cpuCheckMs: number;
				totalFiles: number;
				directories: Array<{ directory: string; fileCount: number }>;
				files: Array<{ file: string; ms: number }>;
				passed: boolean;
			};
			expect(traceJson.passed).toBe(true);
			expect(traceJson.totalFiles).toBeGreaterThanOrEqual(3);
			expect(traceJson.directories.some((d) => d.directory === "src")).toBe(true);
			expect(traceJson.files.some((f) => f.file.endsWith("consumer.ts"))).toBe(true);

			const traceCompact = runCli(
				["trace", "-p", path.join(tmpDir, "tsconfig.src.json"), "--top", "5"],
				{ cwd: tmpDir },
			);
			expect(traceCompact.exitCode).toBe(0);
			expect(traceCompact.stdout).toContain("# TS7 Typecheck Trace");
			expect(traceCompact.stdout).toContain("## Directories");
			expect(traceCompact.stdout).toContain("## Slowest Files");

			// --max-check-ms 0 fails when wallCheckMs > 0
			if (traceJson.wallCheckMs > 0) {
				const traceFail = runCli(
					["trace", "-p", path.join(tmpDir, "tsconfig.src.json"), "--max-check-ms", "0"],
					{ cwd: tmpDir },
				);
				expect(traceFail.exitCode).toBe(1);
				expect(traceFail.stdout).toContain("FAILED: --max-check-ms gate");
			}

			// Root solution-style tsconfig ("files": [], "references": [...]) emits actionable hint
			const solTrace = runCli(
				["trace", "-p", path.join(tmpDir, "tsconfig.json"), "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(solTrace.exitCode).toBe(0);
			const solTraceJson = JSON.parse(solTrace.stdout) as {
				totalFiles: number;
				hint?: string;
			};
			expect(solTraceJson.totalFiles).toBe(0);
			expect(solTraceJson.hint).toContain("solution-style");
			expect(solTraceJson.hint).toContain("tsconfig.src.json");

			// 4. Solution-style tsconfig surfaces matched sub-tsconfig configFile on hover & works seamlessly in diff
			const hoverSol = runCli(
				[
					"hover",
					`${path.join(tmpDir, "src", "consumer.ts")}:runConsumer`,
					`${path.join(tmpDir, "test", "spec.ts")}:specVersion`,
					"-p",
					path.join(tmpDir, "tsconfig.json"),
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(hoverSol.exitCode).toBe(0);
			const hoverSolJson = JSON.parse(hoverSol.stdout) as {
				results: Array<{ name?: string; configFile?: string }>;
			};
			expect(hoverSolJson.results[0]!.configFile?.replace(/\\/g, "/")).toContain(
				"tsconfig.src.json",
			);
			expect(hoverSolJson.results[1]!.configFile?.replace(/\\/g, "/")).toContain(
				"tsconfig.test.json",
			);

			// Modify files across both referenced sub-tsconfigs and verify diff HEAD works cleanly
			fs.writeFileSync(
				path.join(tmpDir, "src", "consumer.ts"),
				[
					'import { makeHeavy } from "./heavy-dep.ts";',
					"export function runConsumer(): string {",
					'\tconst box = makeHeavy("hello");',
					"\treturn String(box.inner.inner);",
					"}",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				path.join(tmpDir, "test", "spec.ts"),
				'export const specVersion: string = "2";\n',
			);
			const solDiff = runCli(
				["diff", "HEAD", "-p", path.join(tmpDir, "tsconfig.json"), "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(solDiff.exitCode).toBe(0);
			const solDiffJson = JSON.parse(solDiff.stdout) as {
				changes: Array<{ file: string; name: string; kind: string }>;
			};
			expect(
				solDiffJson.changes.some((c) => c.name === "runConsumer" && c.kind === "changed"),
			).toBe(true);
			expect(
				solDiffJson.changes.some((c) => c.name === "specVersion" && c.kind === "changed"),
			).toBe(true);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 30_000);

	test("diff supports positional file/dir scoping, -- separator, omitted HEAD, strict missing-path errors, and inline regression reasons", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-diff-pos-"));
		const git = (...args: string[]) => {
			const p = Bun.spawnSync(["git", ...args], {
				cwd: tmpDir,
				stdout: "pipe",
				stderr: "pipe",
			});
			if (p.exitCode !== 0) {
				throw new Error(`git ${args.join(" ")} failed: ${p.stderr.toString()}`);
			}
		};
		try {
			fs.mkdirSync(path.join(tmpDir, "packages", "a", "src"), { recursive: true });
			fs.mkdirSync(path.join(tmpDir, "packages", "b", "src"), { recursive: true });
			fs.mkdirSync(path.join(tmpDir, "packages", "c", "src"), { recursive: true });
			git("init");
			git("config", "user.name", "Test");
			git("config", "user.email", "test@example.com");

			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
					},
					include: ["packages/**/*.ts"],
				}),
			);
			const aTypes = path.join(tmpDir, "packages", "a", "src", "types.ts");
			const aHelper = path.join(tmpDir, "packages", "a", "src", "helper.ts");
			const bTypes = path.join(tmpDir, "packages", "b", "src", "types.ts");
			const cClean = path.join(tmpDir, "packages", "c", "src", "clean.ts");

			fs.writeFileSync(
				aTypes,
				[
					"export interface Paradigm { readonly id: string; readonly lang: string; }",
					"export type LanguageParadigm = Paradigm;",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				aHelper,
				"export function resolveBlock(): { readonly ok: boolean } { return { ok: true }; }\n",
			);
			fs.writeFileSync(
				bTypes,
				"export interface Adapter { readonly name: string; readonly tag: string; }\nexport type SharedAdapter = Adapter;\n",
			);
			fs.writeFileSync(cClean, "export const stable: number = 1;\n");

			git("add", ".");
			git("commit", "-m", "init");

			// Introduce regressions across packages/a and packages/b; keep packages/c clean
			fs.writeFileSync(
				aTypes,
				[
					"export interface Paradigm { readonly id: string; readonly lang: string; }",
					"export type LanguageParadigm = any;",
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				aHelper,
				[
					"export interface Block { readonly id: string; readonly secret: string; }",
					'export function resolveBlock<B extends Block>(b: B): Omit<B, "secret"> { return b as never; }',
					"",
				].join("\n"),
			);
			fs.writeFileSync(
				bTypes,
				[
					"export interface Adapter { readonly name: string; readonly tag: string; }",
					"export type SharedAdapter = Adapter & { readonly extra: number; };",
					"",
				].join("\n"),
			);

			// 1. Positional single file: `typeprobe diff HEAD packages/a/src/types.ts`
			const posSingle = runCli(
				["diff", "HEAD", "packages/a/src/types.ts", "--fail-on-regressions"],
				{ cwd: tmpDir },
			);
			expect(posSingle.exitCode).toBe(1);
			expect(posSingle.stdout).toContain("1 files");
			expect(posSingle.stdout).toContain("LanguageParadigm");
			expect(posSingle.stdout).toContain("[REGRESSION: any]");
			expect(posSingle.stdout).not.toContain("SharedAdapter");
			expect(posSingle.stdout).not.toContain("resolveBlock");

			// 2. `--` separator: `typeprobe diff HEAD -- packages/b/src/types.ts`
			const withDashDash = runCli(
				["diff", "HEAD", "--", "packages/b/src/types.ts", "--fail-on-regressions"],
				{ cwd: tmpDir },
			);
			// Note: flags after `--` are treated as paths, so put flags before `--` like git diff
			expect(withDashDash.exitCode).toBe(1); // `--fail-on-regressions` after `--` rejected as missing path
			const withDashDashProper = runCli(
				["diff", "--fail-on-regressions", "HEAD", "--", "packages/b/src/types.ts"],
				{ cwd: tmpDir },
			);
			expect(withDashDashProper.exitCode).toBe(1);
			expect(withDashDashProper.stdout).toContain("SharedAdapter");
			expect(withDashDashProper.stdout).toContain("[REGRESSION: intersection]");
			expect(withDashDashProper.stdout).not.toContain("LanguageParadigm");

			// 3. Positional directory prefix + explicit file: scopes to changed files under dir + explicit file
			const dirAndFile = runCli(
				[
					"diff",
					"HEAD",
					"packages/a/src",
					"packages/b/src/types.ts",
					"--fail-on-regressions",
				],
				{ cwd: tmpDir },
			);
			expect(dirAndFile.exitCode).toBe(1);
			expect(dirAndFile.stdout).toContain("3 files");
			expect(dirAndFile.stdout).toContain("[REGRESSION: any]");
			expect(dirAndFile.stdout).toContain("[REGRESSION: Omit]");
			expect(dirAndFile.stdout).toContain("[REGRESSION: intersection]");

			// 4. Merging positional path + `--files`
			const mergedFlags = runCli(
				[
					"diff",
					"HEAD",
					"packages/a/src/types.ts",
					"--files",
					"packages/b/src/types.ts",
					"--format",
					"json",
				],
				{ cwd: tmpDir },
			);
			expect(mergedFlags.exitCode).toBe(0);
			const mergedJson = JSON.parse(mergedFlags.stdout) as { filesChecked: string[] };
			expect(mergedJson.filesChecked).toEqual([
				"packages/a/src/types.ts",
				"packages/b/src/types.ts",
			]);

			// 5. Omitting `HEAD` when passing file/dir paths directly: defaults to HEAD
			const omitRefSingle = runCli(["diff", "packages/a/src/types.ts", "--format", "json"], {
				cwd: tmpDir,
			});
			expect(omitRefSingle.exitCode).toBe(0);
			const omitRefSingleJson = JSON.parse(omitRefSingle.stdout) as {
				baseRef: string;
				filesChecked: string[];
			};
			expect(omitRefSingleJson.baseRef).toBe("HEAD");
			expect(omitRefSingleJson.filesChecked).toEqual(["packages/a/src/types.ts"]);

			const omitRefMulti = runCli(
				["diff", "packages/a/src", "packages/b/src/types.ts", "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(omitRefMulti.exitCode).toBe(0);
			const omitRefMultiJson = JSON.parse(omitRefMulti.stdout) as {
				baseRef: string;
				filesChecked: string[];
			};
			expect(omitRefMultiJson.baseRef).toBe("HEAD");
			expect(omitRefMultiJson.filesChecked.sort()).toEqual([
				"packages/a/src/helper.ts",
				"packages/a/src/types.ts",
				"packages/b/src/types.ts",
			]);

			// 6. Valid clean directory returns 0 changed files cleanly (exit 0)
			const cleanDir = runCli(["diff", "HEAD", "packages/c/src", "--format", "json"], {
				cwd: tmpDir,
			});
			expect(cleanDir.exitCode).toBe(0);
			expect(
				(JSON.parse(cleanDir.stdout) as { filesChecked: string[] }).filesChecked,
			).toEqual([]);

			// 7. Strict validation: nonexistent positional paths (with or without HEAD) fail with FileNotFoundError
			const typoWithHead = runCli(
				["diff", "HEAD", "packages/a/src/typo.ts", "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(typoWithHead.exitCode).toBe(1);
			expect(JSON.parse(typoWithHead.stderr).error).toBe("FileNotFoundError");

			const typoDirWithHead = runCli(
				["diff", "HEAD", "packages/no-such-dir", "--format", "json"],
				{ cwd: tmpDir },
			);
			expect(typoDirWithHead.exitCode).toBe(1);
			expect(JSON.parse(typoDirWithHead.stderr).error).toBe("FileNotFoundError");

			const typoNoHead = runCli(["diff", "packages/a/src/typo.ts", "--format", "json"], {
				cwd: tmpDir,
			});
			expect(typoNoHead.exitCode).toBe(1);
			expect(JSON.parse(typoNoHead.stderr).error).toBe("FileNotFoundError");

			// 8. Invalid git ref still surfaces GitError instead of being misread as a file path
			const badRef = runCli(["diff", "origin/no-such-branch", "--format", "json"], {
				cwd: tmpDir,
			});
			expect(badRef.exitCode).toBe(1);
			expect(JSON.parse(badRef.stderr).error).toBe("GitError");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 25_000);

	test("hover does not hang on # inside regex literals, audit --strict gates readability/any, and barrels report deduped re-exports", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-regex-barrel-"));
		try {
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						target: "ES2024",
						module: "ESNext",
						moduleResolution: "Bundler",
						strict: true,
						noEmit: true,
					},
					include: ["src"],
				}),
			);
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			const defsFile = path.join(tmpDir, "src", "defs.ts");
			fs.writeFileSync(
				defsFile,
				[
					"export const SAFE_ID_RE = /^[^\\s\\p{Cc}\\\\#]+$/u;",
					"export const HASH_CLASS_RE = /[#]/g;",
					"export type StreamItem = { readonly id: string; readonly payload: any };",
					"export type CleanMap = Readonly<Record<'a' | 'b', number>>;",
					"export function selectId(state: Pick<StreamItem, 'id'>): string { return state.id; }",
				].join("\n"),
			);
			const barrelFile = path.join(tmpDir, "src", "index.ts");
			fs.writeFileSync(
				barrelFile,
				'export { SAFE_ID_RE, HASH_CLASS_RE, selectId, type StreamItem, type CleanMap } from "./defs.ts";\n',
			);

			// 1. hover by symbol name on a file with `#` inside a regex literal finishes fast & shows any-leak excerpt
			const hoverRes = runCli([
				"hover",
				`${defsFile}:StreamItem`,
				"-p",
				path.join(tmpDir, "tsconfig.json"),
				"--no-any",
				"--timeout",
				"10",
			]);
			expect(hoverRes.exitCode).toBe(1);
			expect(hoverRes.stdout).toContain("readonly payload: any");

			// 2. hover miss still computes nearbyCandidates safely without hanging on `#]`
			const missRes = runCli([
				"hover",
				`${defsFile}:StreamItm`,
				"-p",
				path.join(tmpDir, "tsconfig.json"),
				"--timeout",
				"10",
			]);
			expect(missRes.exitCode).toBe(1);
			expect(missRes.stderr).toContain("StreamItem");

			// 3. directory audit reports barrel dedup count, exempts literal Readonly<Record> & param Pick, and --strict fails on any-leak
			const auditRes = runCli([
				"audit",
				path.join(tmpDir, "src"),
				"-p",
				path.join(tmpDir, "tsconfig.json"),
				"--strict",
				"--full",
			]);
			expect(auditRes.exitCode).toBe(1);
			expect(auditRes.stdout).toContain("re-exports deduped");
			expect(auditRes.stdout).toContain("barrel file:");
			expect(auditRes.stdout).toContain("readonly payload: any");
			expect(auditRes.stdout).not.toContain("[utility-type]");
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);

	test("compiled dist/typeprobe executable runs standalone from temp dir with --cost", () => {
		const ext = process.platform === "win32" ? ".exe" : "";
		const compiled = path.join(repoRoot, "dist", `typeprobe${ext}`);
		if (!fs.existsSync(compiled)) return;

		const tmpFile = path.join(os.tmpdir(), `tp-bin-test-${Date.now()}.ts`);
		fs.writeFileSync(
			tmpFile,
			"export type Box<T> = { value: T };\nexport const boxed = { value: 123 } satisfies Box<number>;\n",
		);
		try {
			const proc = Bun.spawnSync(
				[compiled, "hover", `${tmpFile}:boxed`, "--cost", "--readable", "--format", "json"],
				{ cwd: os.tmpdir(), stdout: "pipe", stderr: "pipe" },
			);
			expect(proc.exitCode).toBe(0);
			const json = JSON.parse(proc.stdout.toString()) as {
				results: Array<{
					signature: string;
					issues?: unknown[];
					cost?: { instantiations: number; types: number };
				}>;
			};
			expect(json.results[0]!.signature).toContain("value: number");
			expect(json.results[0]!.issues).toEqual([]);
			expect(json.results[0]!.cost?.instantiations).toBeGreaterThan(0);
		} finally {
			fs.rmSync(tmpFile, { force: true });
		}
	});
});
