import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearTs6CostCache, measureTs6PositionCosts } from "../core/cost-ts6.ts";
import {
	clearDirectTs6CostCache,
	getTs6ProgramCacheStats,
	measureTs6PositionCostsDirect,
} from "../core/cost-ts6-core.ts";
import { COST_TIMEOUT_HINT, DEFAULT_TIMEOUT_HINT, TimeoutError } from "../errors.ts";

function makeTempProject(): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), "tp-cost-ts6-"));
}

function makeTypeBomb(): string {
	const dRef = "$" + "{D}";
	const aRef = "$" + "{A}";
	const bRef = "$" + "{B}";
	return [
		'type D = "0"|"1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9";',
		`type N3 = \`${dRef}${dRef}${dRef}\`;`,
		`type Cross<A extends string, B extends string> = A extends any ? B extends any ? \`${aRef}:${bRef}\` : never : never;`,
		"export type Boom = Cross<N3, N3>;",
		"",
	].join("\n");
}

afterEach(() => {
	clearDirectTs6CostCache();
	clearTs6CostCache();
});

describe("TS6 cost engine (cache reuse, timeout hints, checkBreakdown)", () => {
	test("reuses a single warm TS6 Program across sibling files in the same tsconfig", async () => {
		const tmpDir = makeTempProject();
		try {
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.mkdirSync(path.join(tmpDir, "outside"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify(
					{
						compilerOptions: {
							target: "ES2024",
							module: "ESNext",
							moduleResolution: "Bundler",
							strict: true,
							noEmit: true,
						},
						include: ["src/**/*.ts"],
					},
					null,
					2,
				),
			);

			const fileA = path.join(tmpDir, "src", "a.ts");
			const fileB = path.join(tmpDir, "src", "b.ts");
			const fileC = path.join(tmpDir, "src", "c.ts");
			const fileOutside = path.join(tmpDir, "outside", "extra.ts");

			fs.writeFileSync(
				fileA,
				"export type Alpha<T> = { readonly a: T };\nexport const a: Alpha<string> = { a: 'x' };\n",
			);
			fs.writeFileSync(
				fileB,
				"import type { Alpha } from './a.ts';\nexport const b: Alpha<number> = { a: 1 };\n",
			);
			fs.writeFileSync(fileC, "import { b } from './b.ts';\nexport const c = b.a + 1;\n");
			fs.writeFileSync(fileOutside, "export const outsideVal = 'outside' as const;\n");

			clearDirectTs6CostCache();
			expect(getTs6ProgramCacheStats()).toEqual({ size: 0, created: 0 });

			const resA = await measureTs6PositionCostsDirect(fileA, [{ line: 2, column: 14 }], {
				cwd: tmpDir,
				includeCombined: true,
			});
			expect(resA.costs[0]!.types).toBeGreaterThan(0);
			expect(resA.combined).toEqual(resA.costs[0]);
			expect(getTs6ProgramCacheStats()).toEqual({ size: 1, created: 1 });

			const resB = await measureTs6PositionCostsDirect(fileB, [{ line: 2, column: 14 }], {
				cwd: tmpDir,
			});
			expect(resB.costs[0]!.types).toBeGreaterThan(0);
			expect(getTs6ProgramCacheStats()).toEqual({ size: 1, created: 1 });

			const resC = await measureTs6PositionCostsDirect(fileC, [{ line: 2, column: 14 }], {
				cwd: tmpDir,
			});
			expect(resC.costs[0]!.types).toBeGreaterThan(0);
			expect(getTs6ProgramCacheStats()).toEqual({ size: 1, created: 1 });

			// Entry outside tsconfig `include` uses an entry-specific cache key without clobbering the shared tsconfig program
			const resOut = await measureTs6PositionCostsDirect(
				fileOutside,
				[{ line: 1, column: 14 }],
				{
					cwd: tmpDir,
					project: path.join(tmpDir, "tsconfig.json"),
				},
			);
			expect(resOut.costs[0]!.types).toBeGreaterThan(0);
			expect(getTs6ProgramCacheStats()).toEqual({ size: 2, created: 2 });

			// Re-measuring sibling fileB still hits the shared warm tsconfig program
			await measureTs6PositionCostsDirect(fileB, [{ line: 2, column: 14 }], { cwd: tmpDir });
			expect(getTs6ProgramCacheStats()).toEqual({ size: 2, created: 2 });

			// Modifying a source file on disk invalidates the cached program cleanly
			fs.writeFileSync(
				fileC,
				"import { b } from './b.ts';\nexport const c = b.a + 2;\nexport const d = c;\n",
			);
			await measureTs6PositionCostsDirect(fileC, [{ line: 3, column: 14 }], { cwd: tmpDir });
			expect(getTs6ProgramCacheStats().created).toBe(3);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);

	test("uses COST_TIMEOUT_HINT for audit/hover --cost timeouts and DEFAULT_TIMEOUT_HINT for eval/generic timeouts", async () => {
		const bomb = makeTypeBomb();

		const expectTimeout = async (
			timeoutLabel: string | undefined,
			timeoutHint?: string,
		): Promise<TimeoutError> => {
			let caught: unknown;
			try {
				await measureTs6PositionCosts("__tp_timeout_bomb__.ts", [{ line: 4, column: 13 }], {
					isolated: true,
					includeCombined: true,
					includeCheck: true,
					virtualFiles: { "__tp_timeout_bomb__.ts": bomb },
					timeoutMs: 400,
					timeoutLabel,
					timeoutHint,
				});
			} catch (err) {
				caught = err;
			}
			expect(caught).toBeInstanceOf(TimeoutError);
			return caught as TimeoutError;
		};

		const auditErr = await expectTimeout("audit --cost");
		expect(auditErr.operation).toBe("audit --cost");
		expect(auditErr.hint).toBe(COST_TIMEOUT_HINT);
		expect(auditErr.hint).toContain("TS6 --cost");
		expect(auditErr.hint).toContain("Drop --cost");
		expect(auditErr.hint).toContain("--project-cost");
		expect(auditErr.message).toContain("audit --cost");
		expect(auditErr.message).toContain("single-threaded TS6 cost engine");

		const hoverErr = await expectTimeout("hover --cost");
		expect(hoverErr.operation).toBe("hover --cost");
		expect(hoverErr.hint).toBe(COST_TIMEOUT_HINT);
		expect(hoverErr.message).toContain("hover --cost");
		expect(hoverErr.message).toContain("single-threaded TS6 cost engine");

		const evalErr = await expectTimeout("eval --cost");
		expect(evalErr.operation).toBe("eval --cost");
		expect(evalErr.hint).toBe(DEFAULT_TIMEOUT_HINT);
		expect(evalErr.hint).toContain("sentinel generic constraints");
		expect(evalErr.message).toContain("combinatorial/union explosion");

		const genericErr = await expectTimeout("ts6 generic timeout");
		expect(genericErr.hint).toBe(DEFAULT_TIMEOUT_HINT);
		expect(genericErr.hint).toContain("sentinel generic constraints");

		const customErr = await expectTimeout("audit --cost", "Custom caller timeout hint.");
		expect(customErr.hint).toBe("Custom caller timeout hint.");

		// Shared budget: when totalTimeoutMs exceeds remaining phase timeoutMs, report total budget + phase time left
		let sharedCaught: unknown;
		try {
			await measureTs6PositionCosts("__tp_timeout_shared__.ts", [{ line: 4, column: 13 }], {
				isolated: true,
				includeCombined: true,
				includeCheck: true,
				virtualFiles: { "__tp_timeout_shared__.ts": bomb },
				timeoutMs: 400,
				totalTimeoutMs: 180_000,
				timeoutLabel: "audit --cost",
			});
		} catch (err) {
			sharedCaught = err;
		}
		expect(sharedCaught).toBeInstanceOf(TimeoutError);
		const sharedErr = sharedCaught as TimeoutError;
		expect(sharedErr.timeoutSeconds).toBe(180);
		expect(sharedErr.message).toContain("180s budget");
		expect(sharedErr.message).toContain("0.4s left in audit --cost phase");
		expect(sharedErr.hint).toBe(COST_TIMEOUT_HINT);

		// Verify a subsequent worker request still succeeds cleanly
		const ok = await measureTs6PositionCosts("__tp_ok__.ts", [{ line: 1, column: 14 }], {
			isolated: true,
			virtualFiles: { "__tp_ok__.ts": "export const ok = 123 as const;\n" },
			timeoutMs: 10_000,
		});
		expect(ok.costs[0]!.types).toBeGreaterThan(0);
	}, 25_000);

	test("checkBreakdown invariants hold and heavy unused/partially-used imports never inflate topImported", async () => {
		const tmpDir = makeTempProject();
		try {
			fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.json"),
				JSON.stringify(
					{
						compilerOptions: {
							target: "ES2024",
							module: "ESNext",
							moduleResolution: "Bundler",
							strict: true,
							noEmit: true,
						},
						include: ["src/**/*.ts"],
					},
					null,
					2,
				),
			);

			const heavyDep = path.join(tmpDir, "src", "heavy-dep.ts");
			const lightDep = path.join(tmpDir, "src", "light-dep.ts");
			const consumerUsed = path.join(tmpDir, "src", "consumer-used.ts");
			const consumerPartial = path.join(tmpDir, "src", "consumer-partial.ts");
			const consumerRefOnly = path.join(tmpDir, "src", "consumer-ref-only.ts");

			fs.writeFileSync(
				heavyDep,
				[
					"type BuildTuple<N extends number, Acc extends unknown[] = []> =",
					"\tAcc['length'] extends N ? Acc : BuildTuple<N, [...Acc, Acc['length']]>;",
					"type DeepBox<T, D extends unknown[]> =",
					"\tD extends [unknown, ...infer Rest] ? { readonly inner: DeepBox<T, Rest> } : { readonly leaf: T };",
					"export function makeHeavy<T>(value: T): DeepBox<T, BuildTuple<18>> {",
					"\treturn value as never;",
					"}",
					"export type HugeUnused = DeepBox<string, BuildTuple<30>>;",
					"export interface HeavySurface {",
					"\treadonly hugeA: DeepBox<string, BuildTuple<25>>;",
					"\treadonly hugeB: DeepBox<number, BuildTuple<25>>;",
					"\treadonly light: string;",
					"}",
					"",
				].join("\n"),
			);

			fs.writeFileSync(
				lightDep,
				[
					"type Pair<N extends number, Acc extends unknown[] = []> =",
					"\tAcc['length'] extends N ? Acc : Pair<N, [...Acc, Acc['length']]>;",
					"export function makeLight(): Pair<6> {",
					"\treturn [] as never;",
					"}",
					"",
				].join("\n"),
			);

			fs.writeFileSync(
				consumerUsed,
				[
					'import { makeHeavy, type HugeUnused } from "./heavy-dep.ts";',
					"export function runConsumer(): unknown {",
					'\tconst box = makeHeavy("hello");',
					"\treturn box.inner.inner;",
					"}",
					"",
				].join("\n"),
			);

			fs.writeFileSync(
				consumerPartial,
				[
					'import { type HeavySurface, type HugeUnused } from "./heavy-dep.ts";',
					'import { makeLight } from "./light-dep.ts";',
					"export function readLight(surface: HeavySurface): [string, number] {",
					"\tconst arr = makeLight();",
					"\treturn [surface.light, arr.length];",
					"}",
					"",
				].join("\n"),
			);

			fs.writeFileSync(
				consumerRefOnly,
				[
					'import { makeHeavy } from "./heavy-dep.ts";',
					'import { makeLight } from "./light-dep.ts";',
					"export const refOnly = makeHeavy;",
					"export const lightLen = makeLight().length;",
					"",
				].join("\n"),
			);

			const assertBreakdownInvariants = (
				res: Awaited<ReturnType<typeof measureTs6PositionCostsDirect>>,
			) => {
				expect(res.checkCost).toBeDefined();
				expect(res.checkBreakdown).toBeDefined();
				const check = res.checkCost!;
				const bd = res.checkBreakdown!;
				expect(bd.own.instantiations + bd.imported.instantiations).toBe(
					check.instantiations,
				);
				expect(bd.own.types + bd.imported.types).toBe(check.types);
				expect(bd.imported.instantiations).toBeLessThanOrEqual(check.instantiations);
				let topSumInst = 0;
				let topSumTypes = 0;
				for (const item of bd.topImported) {
					expect(item.instantiations).toBeGreaterThan(0);
					expect(item.instantiations).toBeLessThanOrEqual(bd.imported.instantiations);
					expect(item.instantiations).toBeLessThanOrEqual(check.instantiations);
					expect(item.types).toBeLessThanOrEqual(bd.imported.types);
					expect(item.types).toBeLessThanOrEqual(check.types);
					topSumInst += item.instantiations;
					topSumTypes += item.types;
				}
				expect(topSumInst).toBeLessThanOrEqual(bd.imported.instantiations);
				expect(topSumTypes).toBeLessThanOrEqual(bd.imported.types);
			};

			// 1. Heavy dependency actually called (with an unused heavy import alongside it)
			const usedRes = await measureTs6PositionCostsDirect(
				consumerUsed,
				[{ line: 2, column: 17 }],
				{
					cwd: tmpDir,
					includeCheck: true,
					includeCheckBreakdown: true,
				},
			);
			assertBreakdownInvariants(usedRes);
			expect(usedRes.checkBreakdown!.imported.instantiations).toBeGreaterThan(0);
			expect(
				usedRes.checkBreakdown!.topImported.some((t) =>
					t.file.replace(/\\/g, "/").endsWith("heavy-dep.ts"),
				),
			).toBe(true);

			// 2. Heavy interface where only a trivial `light: string` property is accessed + unused type import
			const partialRes = await measureTs6PositionCostsDirect(
				consumerPartial,
				[{ line: 3, column: 17 }],
				{
					cwd: tmpDir,
					includeCheck: true,
					includeCheckBreakdown: true,
				},
			);
			assertBreakdownInvariants(partialRes);
			expect(
				partialRes.checkBreakdown!.topImported.some((t) =>
					t.file.replace(/\\/g, "/").endsWith("light-dep.ts"),
				),
			).toBe(true);
			// HeavySurface.hugeA/hugeB and HugeUnused must NOT cause heavy-dep.ts to appear with inflated instantiations
			expect(
				partialRes.checkBreakdown!.topImported.some((t) =>
					t.file.replace(/\\/g, "/").endsWith("heavy-dep.ts"),
				),
			).toBe(false);

			// 3. Heavy function passed by reference (not called) alongside light-dep.ts:
			// reconciliation must keep every topImported item <= imported <= check
			const refOnlyRes = await measureTs6PositionCostsDirect(
				consumerRefOnly,
				[{ line: 3, column: 14 }],
				{
					cwd: tmpDir,
					includeCheck: true,
					includeCheckBreakdown: true,
				},
			);
			assertBreakdownInvariants(refOnlyRes);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}, 20_000);
});
