import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dir, "..", "..");
const binEntry = path.join(repoRoot, "src", "bin.ts");
const fixturesDir = path.join(repoRoot, "src", "__tests__", "fixtures");
const sampleFile = path.join(fixturesDir, "sample.ts");
const expectTypesDir = path.join(fixturesDir, "expect-type");
const expectTypesFile = path.join(expectTypesDir, "types.ts");

function runCli(
	args: readonly string[],
	options?: { readonly cwd?: string },
): { readonly exitCode: number; readonly stdout: string; readonly stderr: string } {
	const proc = Bun.spawnSync(["bun", "run", binEntry, ...args], {
		cwd: options?.cwd ?? repoRoot,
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
	test("guide prints concise 5-command cheat sheet", () => {
		const res = runCli(["guide"]);
		expect(res.exitCode).toBe(0);
		expect(res.stdout).toContain("typeprobe audit");
		expect(res.stdout).toContain("typeprobe diff");
		expect(res.stdout).toContain("typeprobe hover");
		expect(res.stdout).toContain("typeprobe api");
		expect(res.stdout).toContain("typeprobe guide");
		expect(res.stdout.trim().split("\n").length).toBeLessThanOrEqual(25);
	});

	test("hover supports multiple targets, --readable, --cost, and --format json", () => {
		const res = runCli([
			"hover",
			`${sampleFile}:fetchUser`,
			`${sampleFile}:greet`,
			"--readable",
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
		expect(json.results[0]!.issues).toEqual([]);
		expect(json.results[1]!.name).toBe("greet");
	});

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

	test("audit gates readability, --no-any, --allow, --cost, and --sort cost", () => {
		const proj = path.join(expectTypesDir, "tsconfig.json");
		// Fails --readable because `omitted` prints an unresolved Omit<...>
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
			files: Array<{ combinedCost?: { instantiations: number; types: number } }>;
		};
		expect(failJson.passed).toBe(false);
		expect(failJson.violations.some((v) => v.gate === "utility-type")).toBe(true);
		expect(failJson.files[0]!.combinedCost).toBeDefined();

		// Passes on a clean file with --readable --no-any
		const cleanRes = runCli(["audit", sampleFile, "--readable", "--no-any"]);
		expect(cleanRes.exitCode).toBe(0);
		expect(cleanRes.stdout).toContain("0 issues");
	});

	test("api explores effect/Schema, effect/cli namespaces, and local modules", () => {
		const schemaRes = runCli([
			"api",
			"effect/Schema",
			"--grep",
			"^Struct$",
			"--format",
			"json",
		]);
		expect(schemaRes.exitCode).toBe(0);
		const schemaJson = JSON.parse(schemaRes.stdout) as {
			totalExports: number;
			exports: Array<{ name: string; signature: string }>;
		};
		expect(schemaJson.totalExports).toBeGreaterThan(100);
		expect(schemaJson.exports.some((e) => e.name === "Struct")).toBe(true);

		// Namespace drill-down: effect/cli Command.make
		const cliRes = runCli(["api", "effect/cli", "Command.make"]);
		expect(cliRes.exitCode).toBe(0);
		expect(cliRes.stdout).toContain("make");
		expect(cliRes.stdout).toContain("Command<");

		// Local .ts file
		const localRes = runCli(["api", sampleFile]);
		expect(localRes.exitCode).toBe(0);
		expect(localRes.stdout).toContain("add");
	});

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
	});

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
