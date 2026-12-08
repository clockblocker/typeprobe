import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nearbyCandidates } from "../core/candidates.ts";
import { resolveAuditInputs } from "../core/entrypoints.ts";
import { parseTargetArg } from "../core/target.ts";
import { resolveTextColumn } from "../core/text-target.ts";
import {
	computeTypeMetrics,
	DEFAULT_UTILITY_TYPES,
	hasAnyLeak,
	singleLine,
	sortUnionMembers,
	typeReadabilityIssues,
} from "../core/type-analysis.ts";

describe("typeReadabilityIssues", () => {
	test("flags unresolved utility types but ignores type parameters and string literals", () => {
		const issues = typeReadabilityIssues('Omit<User, "id">');
		expect(issues).toHaveLength(1);
		expect(issues[0]!.rule).toBe("utility-type");
		expect(issues[0]!.text).toBe('Omit<User, "id">');

		// Generic referencing in-scope type parameter T is not resolvable yet -> allowed
		expect(typeReadabilityIssues('<T>(value: T): Omit<T, "id">')).toEqual([]);
		// String literal spelling a utility type -> not flagged
		expect(typeReadabilityIssues('"Omit<User, id>"')).toEqual([]);
	});

	test("exempts Readonly<Record<K, V>> for broad index keys while still flagging Readonly<User> and narrow Records", () => {
		expect(typeReadabilityIssues("Readonly<Record<string, string>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<number, unknown>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<symbol, boolean>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<PropertyKey, string>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<string | number, string>>")).toEqual([]);

		// Still flag Readonly<User> and other unresolved utility types
		const readonlyUser = typeReadabilityIssues("Readonly<User>");
		expect(readonlyUser).toHaveLength(1);
		expect(readonlyUser[0]!.rule).toBe("utility-type");
		expect(readonlyUser[0]!.text).toBe("Readonly<User>");

		// Narrow finite-key Records wrapped in Readonly<...> are still flagged
		const readonlyLiteralRecord = typeReadabilityIssues('Readonly<Record<"a" | "b", string>>');
		expect(readonlyLiteralRecord).toHaveLength(1);
		expect(readonlyLiteralRecord[0]!.rule).toBe("utility-type");

		// Nested unresolved utility types inside the value position are still flagged
		const nestedUtility = typeReadabilityIssues('Readonly<Record<string, Omit<User, "id">>>');
		expect(nestedUtility).toHaveLength(1);
		expect(nestedUtility[0]!.rule).toBe("utility-type");
		expect(nestedUtility[0]!.text).toBe('Omit<User, "id">');
	});

	test("exempts Effect Data.TaggedError printed shapes while still catching real leaks inside or outside", () => {
		// Exact TS7 printed form for `class FileNotFoundError extends Data.TaggedError("FileNotFoundError")<{ ... }>`
		expect(
			typeReadabilityIssues(
				'class FileNotFoundError extends YieldableError & { readonly _tag: "FileNotFoundError"; } & Readonly<{ readonly file: string; readonly message: string; readonly hint: string; }>',
			),
		).toEqual([]);

		// Qualified namespace form (e.g. Cause.YieldableError) and empty payload
		expect(
			typeReadabilityIssues(
				'class EmptyError extends Cause.YieldableError & { readonly _tag: "EmptyError"; } & Readonly<{}>',
			),
		).toEqual([]);

		// Nested unresolved utility type inside a Data.TaggedError field is STILL caught
		const nestedUtility = typeReadabilityIssues(
			'class BadError extends YieldableError & { readonly _tag: "BadError"; } & Readonly<{ readonly user: Omit<User, "id">; }>',
		);
		expect(nestedUtility).toHaveLength(1);
		expect(nestedUtility[0]!.rule).toBe("utility-type");
		expect(nestedUtility[0]!.text).toBe('Omit<User, "id">');

		// Nested object intersection inside a Data.TaggedError field is STILL caught
		const nestedIntersection = typeReadabilityIssues(
			'class MessyError extends YieldableError & { readonly _tag: "MessyError"; } & Readonly<{ readonly user: User & { extra: string }; }>',
		);
		expect(nestedIntersection).toHaveLength(1);
		expect(nestedIntersection[0]!.rule).toBe("object-intersection");

		// Regular User & { extra: string } and Readonly<User> outside Data.TaggedError are STILL flagged
		expect(typeReadabilityIssues("User & { extra: string }")[0]!.rule).toBe(
			"object-intersection",
		);
		expect(typeReadabilityIssues("Readonly<User>")[0]!.rule).toBe("utility-type");
	});

	test("flags object intersections while allowing string & {} and allowlist", () => {
		const issues = typeReadabilityIssues("User & { id: string; }");
		expect(issues).toHaveLength(1);
		expect(issues[0]!.rule).toBe("object-intersection");
		expect(issues[0]!.text).toBe("User & { id: string; }");

		// Empty object literal keeps literal autocomplete hints -> allowed
		expect(typeReadabilityIssues("string & {}")).toEqual([]);
		expect(typeReadabilityIssues("number & {}")).toEqual([]);

		// Allowlist suppresses exact fragment
		expect(
			typeReadabilityIssues('string & { readonly __brand: "UserId"; }', {
				allow: ['string & { readonly __brand: "UserId"; }'],
			}),
		).toEqual([]);
	});

	test("flags truncation markers but ignores rest parameters and tuple spreads", () => {
		const elided = typeReadabilityIssues('"a" | "b" | ... 12 more ... | "z"');
		expect(elided).toHaveLength(1);
		expect(elided[0]!.rule).toBe("truncation");
		expect(elided[0]!.text).toBe("... 12 more ...");

		const objTrunc = typeReadabilityIssues("{ a: string; ...; }");
		expect(objTrunc).toHaveLength(1);
		expect(objTrunc[0]!.rule).toBe("truncation");

		const cutEnd = typeReadabilityIssues("{ a: string; b: ...");
		expect(cutEnd).toHaveLength(1);
		expect(cutEnd[0]!.rule).toBe("truncation");

		// Rest params and tuple spreads are NOT truncation
		expect(typeReadabilityIssues("(...args: string[]): [...number[], boolean]")).toEqual([]);
		expect(typeReadabilityIssues('"... 3 more ..."')).toEqual([]);
	});

	test("flags any leaks when noAny is enabled and oversized types when maxChars is set", () => {
		expect(typeReadabilityIssues("Record<string, any>")).toEqual([]);
		const anyIssues = typeReadabilityIssues("Record<string, any>", { noAny: true });
		expect(anyIssues).toHaveLength(1);
		expect(anyIssues[0]!.rule).toBe("any-leak");
		expect(hasAnyLeak("Record<string, any>")).toBe(true);
		expect(hasAnyLeak('"any"')).toBe(false);

		const bigIssues = typeReadabilityIssues("{ a: string; b: number; c: boolean }", {
			maxChars: 10,
		});
		expect(bigIssues.some((i) => i.rule === "oversized")).toBe(true);
		expect(DEFAULT_UTILITY_TYPES).toContain("Omit");
	});
});

describe("computeTypeMetrics & sortUnionMembers", () => {
	test("computes deterministic metrics", () => {
		const simple = computeTypeMetrics("string");
		expect(simple.chars).toBe(6);
		expect(simple.depth).toBe(0);
		expect(simple.unionMembers).toBe(0);

		const complex = computeTypeMetrics(
			"{ a: Map<string, ('b' | 'a' | null)>; } & { c: number }",
		);
		expect(complex.depth).toBe(3);
		expect(complex.intersections).toBe(1);
		expect(complex.nodes).toBeGreaterThan(8);
	});

	test("sorts unions deterministically at every depth with null and undefined last", () => {
		expect(sortUnionMembers("undefined | string | null | number")).toBe(
			"number | string | null | undefined",
		);
		expect(sortUnionMembers("type Status = 'pending' | 'active' | null | 'closed'")).toBe(
			"type Status = 'active' | 'closed' | 'pending' | null",
		);
		expect(sortUnionMembers("{ a: undefined | 'b' | 'a'; b: Array<number | string> }")).toBe(
			"{ a: 'a' | 'b' | undefined; b: Array<number | string> }",
		);
		// Truncated union stays untouched
		const truncated = '"z" | "a" | ... 5 more ...';
		expect(sortUnionMembers(truncated)).toBe(truncated);
	});

	test("singleLine preserves string literals while collapsing newlines", () => {
		expect(singleLine('{\n  a: "hello   world";\n  b: number;\n}')).toBe(
			'{ a: "hello   world"; b: number; }',
		);
	});
});

describe("target parsing, text targets, candidates, and package entrypoints", () => {
	test("parses all target forms including Windows paths", () => {
		expect(parseTargetArg("src/app.ts:handler")).toEqual({
			kind: "name",
			file: "src/app.ts",
			name: "handler",
		});
		expect(parseTargetArg("src/app.ts:handler:42")).toEqual({
			kind: "name",
			file: "src/app.ts",
			name: "handler",
			line: 42,
		});
		expect(parseTargetArg("src/app.ts:42:10")).toEqual({
			kind: "position",
			file: "src/app.ts",
			line: 42,
			column: 10,
		});
		expect(parseTargetArg("C:\\root\\app.ts:12:user.name")).toEqual({
			kind: "text",
			file: "C:\\root\\app.ts",
			line: 12,
			text: "user.name",
		});
	});

	test("resolveTextColumn prefers whole-identifier matches and quotes line on miss", () => {
		const src = "const users = [user];\nconst other = user;\n";
		expect(resolveTextColumn(src, { line: 1, text: "user" })).toBe(16);
		expect(() => resolveTextColumn(src, { line: 1, text: "missing" })).toThrow(
			/not found on line 1/,
		);
	});

	test("nearbyCandidates uses TS7 scanner and skips comments and strings", () => {
		const tmp = path.join(os.tmpdir(), `tp-cand-${Date.now()}.ts`);
		fs.writeFileSync(
			tmp,
			'// notAnIdent\nconst userName = "alsoNotAnIdent";\nconst userId = 1;\n',
		);
		try {
			const cands = nearbyCandidates(tmp, { query: "userNam", strict: true });
			expect(cands).toContain("userName");
			expect(cands).not.toContain("notAnIdent");
			expect(cands).not.toContain("alsoNotAnIdent");
		} finally {
			fs.rmSync(tmp, { force: true });
		}
	});

	test("resolveAuditInputs resolves conditional package.json exports (convex/bun/types)", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-pkg-"));
		try {
			fs.mkdirSync(path.join(dir, "src"), { recursive: true });
			fs.writeFileSync(path.join(dir, "src", "index.ts"), "export const a = 1;\n");
			fs.writeFileSync(path.join(dir, "src", "convex.ts"), "export const b = 2;\n");
			fs.writeFileSync(
				path.join(dir, "package.json"),
				JSON.stringify({
					name: "@battery/demo",
					exports: {
						".": {
							convex: "./src/convex.ts",
							bun: "./src/index.ts",
							default: "./src/index.ts",
						},
					},
				}),
			);
			const fromDir = resolveAuditInputs([dir]);
			expect(fromDir.map((f) => path.basename(f)).sort()).toEqual(["convex.ts", "index.ts"]);

			const fromPkg = resolveAuditInputs([path.join(dir, "package.json")]);
			expect(fromPkg.map((f) => path.basename(f)).sort()).toEqual(["convex.ts", "index.ts"]);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
