import { describe, expect, test } from "bun:test";
import path from "node:path";
import { TargetParseError } from "../errors.ts";
import {
	close,
	expectType,
	expectTypes,
	inferredCompletions,
	inferredType,
	inferredTypeCost,
	inferredTypeInfo,
	inferredTypeIssues,
	TypeExpectationError,
} from "../testing.ts";

const fixturesDir = path.resolve(import.meta.dir, "fixtures");
const sampleFile = path.join(fixturesDir, "sample.ts");
const expectTypesDir = path.join(fixturesDir, "expect-type");
const expectTypesFile = path.join(expectTypesDir, "types.ts");
const completionsFile = path.join(fixturesDir, "completions.ts");
const jsdocFile = path.join(fixturesDir, "with-jsdoc.ts");
const costFile = path.join(fixturesDir, "type-cost.ts");

describe("typeprobe/testing (async TS7 + lazy TS6 cost)", () => {
	test("inferredType and inferredTypeInfo resolve by name, text, and position", async () => {
		const sig = await inferredType(sampleFile, { name: "add" });
		expect(sig).toContain("number");

		const info = await inferredTypeInfo(jsdocFile, {
			name: "formatCurrency",
			includeDocs: true,
		});
		expect(info.kind).toBe("function");
		expect(info.returnType).toBe("string");
		expect(info.documentation).toContain("currency");
	}, 20_000);

	test("inferredCompletions returns TS7 string-literal completion names at cursor", async () => {
		const entries = await inferredCompletions(completionsFile, {
			line: 3,
			text: 'selected: Drink = "',
		});
		expect(entries).toContain("coffee");
		expect(entries).toContain("tea");
	}, 20_000);

	test("inferredTypeIssues detects readability problems on real inferred types", async () => {
		const proj = path.join(expectTypesDir, "tsconfig.json");
		const clean = await inferredTypeIssues(expectTypesFile, {
			name: "plain",
			project: proj,
		});
		expect(clean).toEqual([]);

		// String literals spelling Omit<...> / & { x } / ... are NOT flagged
		const quoted = await inferredTypeIssues(expectTypesFile, {
			name: "quoted",
			project: proj,
		});
		expect(quoted).toEqual([]);

		const omitted = await inferredTypeIssues(expectTypesFile, {
			name: "withoutId",
			project: proj,
		});
		expect(omitted.some((i) => i.rule === "utility-type")).toBe(true);

		const intersected = await inferredTypeIssues(expectTypesFile, {
			name: "extended",
			project: proj,
		});
		expect(intersected.some((i) => i.rule === "object-intersection")).toBe(true);
	}, 20_000);

	test("inferredTypeCost measures deterministic single and batched TS6 costs", async () => {
		const single1 = await inferredTypeCost(costFile, { name: "Ten" });
		const single2 = await inferredTypeCost(costFile, { name: "Ten" });
		expect(single1.instantiations).toBeGreaterThan(0);
		expect(single1.types).toBeGreaterThan(0);
		expect(single1.instantiations).toBe(single2.instantiations);
		expect(single1.types).toBe(single2.types);

		const batched = await inferredTypeCost(costFile, {
			names: ["light", "Ten", "PartialConfig"],
		});
		expect(batched.Ten!.instantiations).toBe(single1.instantiations);
		expect(batched.Ten!.instantiations).toBeGreaterThan(batched.light!.instantiations);
		expect(batched.PartialConfig!.instantiations).toBeGreaterThan(0);
	}, 20_000);

	test("expectType passes valid assertions and reports structured failures with diff", async () => {
		const proj = path.join(expectTypesDir, "tsconfig.json");
		const ok = await expectType(expectTypesFile, {
			name: "plain",
			project: proj,
			readable: true,
			noAny: true,
			maxInstantiations: 500,
			maxDepth: 5,
		});
		expect(ok.printed).toContain("id: string");
		expect(ok.cost?.instantiations).toBeLessThanOrEqual(500);

		let caught: unknown;
		try {
			await expectType(expectTypesFile, {
				name: "plain",
				project: proj,
				printed: "string",
			});
		} catch (e) {
			caught = e;
		}
		expect(caught).toBeInstanceOf(TypeExpectationError);
		const err = caught as TypeExpectationError;
		expect(err.showDiff).toBe(true);
		expect(err.expected).toBe("string");
		expect(err.actual).toContain("id: string");
		expect(err.failures[0]!.check).toBe("printed");
	}, 20_000);

	test("expectTypes checks multiple targets and combined fresh-checker budget", async () => {
		const ok = await expectTypes(costFile, {
			types: [
				{ name: "light", readable: true, maxInstantiations: 500 },
				{ name: "Ten", readable: true },
				{ name: "PartialConfig", readable: true },
			],
			maxInstantiations: 50_000,
		});
		expect(ok.types).toHaveLength(3);
		expect(ok.cost).toBeDefined();
		expect(ok.cost!.instantiations).toBeGreaterThan(0);

		await expect(
			expectTypes(costFile, {
				types: [{ name: "Ten" }],
				maxInstantiations: 1,
			}),
		).rejects.toBeInstanceOf(TypeExpectationError);

		// Zero-check guard on expectTypes matches expectType
		await expect(
			expectTypes(costFile, {
				types: [{ name: "light" }],
			}),
		).rejects.toBeInstanceOf(TargetParseError);

		// includeDocs + timeoutMs + close() work cleanly and allow subsequent lazy recreation
		const withDocsAndTimeout = await expectTypes(jsdocFile, {
			includeDocs: true,
			timeoutMs: 15_000,
			types: [{ name: "formatCurrency", readable: true, includeDocs: true }],
		});
		expect(withDocsAndTimeout.types).toHaveLength(1);
		await close();
		const afterClose = await inferredType(sampleFile, { name: "add" });
		expect(afterClose).toContain("number");
	}, 20_000);
});
