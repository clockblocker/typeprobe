import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectIdentifiers, nearbyCandidates } from "../core/candidates.ts";
import { resolveAuditInputs } from "../core/entrypoints.ts";
import { parseTargetArg } from "../core/target.ts";
import { resolveTextColumn } from "../core/text-target.ts";
import { parseTs7TraceEvents, type RawTraceEvent } from "../core/ts7-trace.ts";
import {
	computeTypeMetrics,
	DEFAULT_MAX_READABLE_CHARS,
	DEFAULT_UTILITY_TYPES,
	hasAnyLeak,
	PRINTER_CAP_MIN_CHARS,
	singleLine,
	sortUnionMembers,
	typeReadabilityIssues,
} from "../core/type-analysis.ts";
import { renderAuditCompact, renderDiffCompact, renderTraceCompact } from "../format/render.ts";
import type { AuditOutput, DiffOutput, ReadabilityIssue, TraceOutput } from "../schema.ts";

describe("typeReadabilityIssues", () => {
	test("flags unresolved utility types, catches generic Omit/Pick in return positions, and keeps parameter/alias exemptions", () => {
		const issues = typeReadabilityIssues('Omit<User, "id">');
		expect(issues).toHaveLength(1);
		expect(issues[0]!.rule).toBe("utility-type");
		expect(issues[0]!.text).toBe('Omit<User, "id">');

		// String literal spelling a utility type -> not flagged
		expect(typeReadabilityIssues('"Omit<User, id>"')).toEqual([]);

		// Generic Omit/Pick in function & method return positions ARE flagged (leak onto call sites)
		const syncretismSig =
			'<S extends { syncretized?: unknown; }>(syncretism: S): Omit<S, "syncretized">';
		const synIssues = typeReadabilityIssues(syncretismSig);
		expect(synIssues).toHaveLength(1);
		expect(synIssues[0]!.rule).toBe("utility-type");
		expect(synIssues[0]!.text).toBe('Omit<S, "syncretized">');

		// Opt-out via allow works for intentional generic utilities
		expect(typeReadabilityIssues(syncretismSig, { allow: ['Omit<S, "syncretized">'] })).toEqual(
			[],
		);

		// Arrow return, wrapped Promise return, Pick return, and interface/object method returns
		expect(typeReadabilityIssues('<T>(value: T) => Pick<T, "id">')).toHaveLength(1);
		expect(
			typeReadabilityIssues('<S extends Base>(x: S): Promise<Omit<S, "secret"> | null>'),
		).toHaveLength(1);
		expect(
			typeReadabilityIssues(
				'interface Svc { view<S extends Base>(s: S): Omit<S, "syncretized">; take<S>(x: Pick<S, "id">): void; }',
			),
		).toHaveLength(1);
		expect(
			typeReadabilityIssues(
				'{ readonly view: <S extends Base>(s: S) => Omit<S, "syncretized">; }',
			),
		).toHaveLength(1);

		// Parameter positions stay exempt (including callbacks inside parameter lists)
		expect(typeReadabilityIssues("<T>(input: Partial<T>): T")).toEqual([]);
		expect(typeReadabilityIssues('<T>(x: Pick<T, "id">): string')).toEqual([]);
		expect(typeReadabilityIssues('<T>(cb: (x: T) => Omit<T, "id">): void')).toEqual([]);
		expect(typeReadabilityIssues('<T>(x: Omit<T, "id">): number')).toEqual([]);

		// Generic type alias definitions stay exempt
		expect(typeReadabilityIssues('type WithoutId<T> = Omit<T, "id">')).toEqual([]);
		expect(typeReadabilityIssues('type Picked<T> = Pick<T, "id">')).toEqual([]);
		expect(typeReadabilityIssues('type Mapper<T> = (x: T) => Omit<T, "id">')).toEqual([]);

		// Concise Pick<NamedType, "a" | "b"> in function parameter positions is exempt
		expect(
			typeReadabilityIssues('(state: Pick<AppState, "threads" | "activeThreadId">): number'),
		).toEqual([]);
		expect(
			typeReadabilityIssues(
				'interface Store { select(state: Pick<Ns.AppState, "id">): string; }',
			),
		).toEqual([]);
		// Return-side Pick, standalone Pick, and anonymous-object param Pick are STILL flagged
		expect(
			typeReadabilityIssues('(state: Pick<AppState, "threads">): Pick<AppState, "threads">'),
		).toHaveLength(1);
		expect(
			typeReadabilityIssues('(state: Pick<{ a: number; b: string }, "a">): void'),
		).toHaveLength(1);
		expect(typeReadabilityIssues('Pick<User, "id">')).toHaveLength(1);
		expect(typeReadabilityIssues('type Foo = Pick<User, "id">')).toHaveLength(1);

		// Generic Partial/Required/Readonly/Record in return positions stay exempt
		expect(typeReadabilityIssues("<T>(x: T): Partial<T>")).toEqual([]);
		expect(typeReadabilityIssues("<T>(x: T): Required<T>")).toEqual([]);
		expect(typeReadabilityIssues("<T>(x: T): Readonly<T>")).toEqual([]);
		expect(
			typeReadabilityIssues("<K extends string, V>(k: K, v: V): Readonly<Record<K, V>>"),
		).toEqual([]);
	});

	test("exempts Readonly<Record<K, V>> for broad and closed literal keys while still flagging Readonly<User> and nested leaks", () => {
		expect(typeReadabilityIssues("Readonly<Record<string, string>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<number, unknown>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<symbol, boolean>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<PropertyKey, string>>")).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<string | number, string>>")).toEqual([]);
		expect(typeReadabilityIssues('Readonly<Record<"a" | "b", string>>')).toEqual([]);
		expect(typeReadabilityIssues("Readonly<Record<1 | 2, boolean>>")).toEqual([]);

		// Still flag Readonly<User> and other unresolved utility types
		const readonlyUser = typeReadabilityIssues("Readonly<User>");
		expect(readonlyUser).toHaveLength(1);
		expect(readonlyUser[0]!.rule).toBe("utility-type");
		expect(readonlyUser[0]!.text).toBe("Readonly<User>");

		// Nested unresolved utility types inside the value position are still flagged
		const nestedUtility = typeReadabilityIssues('Readonly<Record<string, Omit<User, "id">>>');
		expect(nestedUtility).toHaveLength(1);
		expect(nestedUtility[0]!.rule).toBe("utility-type");
		expect(nestedUtility[0]!.text).toBe('Omit<User, "id">');

		const nestedLiteralUtility = typeReadabilityIssues(
			'Readonly<Record<"a" | "b", Omit<User, "id">>>',
		);
		expect(nestedLiteralUtility).toHaveLength(1);
		expect(nestedLiteralUtility[0]!.rule).toBe("utility-type");
		expect(nestedLiteralUtility[0]!.text).toBe('Omit<User, "id">');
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

		// Effect Data.Error<{ ... }> (YieldableError & Readonly<...> without _tag) is also exempt
		expect(
			typeReadabilityIssues(
				"class PlainDataError extends YieldableError & Readonly<{ readonly msg: string; }>",
			),
		).toEqual([]);

		// Extra object intersection tacked onto a TaggedError heritage is STILL caught
		const extraIntersection = typeReadabilityIssues(
			'class ExtraError extends YieldableError & { readonly _tag: "ExtraError"; } & Readonly<{ readonly x: number; }> & { readonly extra: string; }',
		);
		expect(extraIntersection.some((i) => i.rule === "object-intersection")).toBe(true);

		// Nested Readonly<User> inside a Data.TaggedError payload is STILL caught
		const nestedReadonly = typeReadabilityIssues(
			'class NestedRoError extends YieldableError & { readonly _tag: "NestedRoError"; } & Readonly<{ readonly user: Readonly<User>; }>',
		);
		expect(nestedReadonly).toHaveLength(1);
		expect(nestedReadonly[0]!.rule).toBe("utility-type");
		expect(nestedReadonly[0]!.text).toBe("Readonly<User>");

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

	test("exempts Effect v4 ~effect/ nominal marker intersections while still flagging real fields and nested leaks", () => {
		expect(
			typeReadabilityIssues(
				'class RpcScopeAuthorization extends ServiceClass.Shape<"t3/contracts/RpcScopeAuthorization", RpcMiddleware.RpcMiddleware<never, EnvironmentAuthorizationError, never>> & { readonly "~effect/rpc/RpcMiddleware": { readonly error: typeof EnvironmentAuthorizationError; readonly provides: never; readonly requires: never; }; }',
			),
		).toEqual([]);
		expect(
			typeReadabilityIssues(
				'class EnvironmentAuthenticatedAuth extends Context.ServiceClass.Shape<"EnvironmentAuthenticatedAuth", HttpApiMiddleware.HttpApiMiddleware<EnvironmentAuthenticatedPrincipal, readonly [typeof Err], never>> & { readonly "~effect/http-api/HttpApiMiddleware": { readonly error: typeof Err; }; }',
			),
		).toEqual([]);

		// Mixing a non-marker user property into the object literal is STILL flagged
		const mixed = typeReadabilityIssues(
			'ServiceClass.Shape<"X", Svc> & { readonly "~effect/rpc/RpcMiddleware": { readonly error: never; }; readonly extra: string; }',
		);
		expect(mixed.some((i) => i.rule === "object-intersection")).toBe(true);

		// Nested readability leaks inside the marker payload are STILL caught
		const nested = typeReadabilityIssues(
			'ServiceClass.Shape<"X", Svc> & { readonly "~effect/rpc/RpcMiddleware": { readonly bad: Omit<User, "id">; }; }',
		);
		expect(nested).toHaveLength(1);
		expect(nested[0]!.rule).toBe("utility-type");
	});

	test("flags object intersections while allowing string & {}, branded primitives, and allowlist", () => {
		const issues = typeReadabilityIssues("User & { id: string; }");
		expect(issues).toHaveLength(1);
		expect(issues[0]!.rule).toBe("object-intersection");
		expect(issues[0]!.text).toBe("User & { id: string; }");

		// Empty object literal keeps literal autocomplete hints -> allowed
		expect(typeReadabilityIssues("string & {}")).toEqual([]);
		expect(typeReadabilityIssues("number & {}")).toEqual([]);

		// Branded primitives (nominal tags on primitive types) -> allowed
		expect(
			typeReadabilityIssues(
				"string & { readonly __pendingEntryIdBrand?: unique symbol; readonly __language?: L; }",
			),
		).toEqual([]);
		expect(typeReadabilityIssues('string & { readonly __brand: "UserId"; }')).toEqual([]);
		expect(typeReadabilityIssues('number & { readonly __brand: "Meters"; }')).toEqual([]);
		expect(typeReadabilityIssues('bigint & { readonly __brand: "NanoId"; }')).toEqual([]);
		expect(typeReadabilityIssues('symbol & { readonly __brand: "Tag"; }')).toEqual([]);
		expect(typeReadabilityIssues('boolean & { readonly __brand: "Flag"; }')).toEqual([]);
		expect(
			typeReadabilityIssues("string & { readonly __a: 1; } & { readonly __b: 2; }"),
		).toEqual([]);
		expect(typeReadabilityIssues('(string & { readonly __brand: "Id"; }) | null')).toEqual([]);

		// Non-primitive intersections & nested leaks inside brand property values are STILL flagged
		expect(typeReadabilityIssues("{ a: string; } & { b: number; }")[0]!.rule).toBe(
			"object-intersection",
		);
		expect(typeReadabilityIssues("string & User & { extra: number; }")[0]!.rule).toBe(
			"object-intersection",
		);
		const nestedInter = typeReadabilityIssues(
			"string & { readonly __meta: User & { extra: number; }; }",
		);
		expect(nestedInter).toHaveLength(1);
		expect(nestedInter[0]!.rule).toBe("object-intersection");
		expect(nestedInter[0]!.text).toBe("User & { extra: number; }");

		const nestedUtility = typeReadabilityIssues(
			'string & { readonly __meta: Omit<User, "id">; }',
		);
		expect(nestedUtility).toHaveLength(1);
		expect(nestedUtility[0]!.rule).toBe("utility-type");
		expect(nestedUtility[0]!.text).toBe('Omit<User, "id">');

		// Allowlist suppresses exact fragment on object intersections
		expect(
			typeReadabilityIssues("User & { readonly __extra: string; }", {
				allow: ["User & { readonly __extra: string; }"],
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

	test("flags any leaks with compact context excerpts when noAny is enabled and oversized hover walls", () => {
		expect(typeReadabilityIssues("Record<string, any>")).toEqual([]);
		const anyIssues = typeReadabilityIssues("Record<string, any>", { noAny: true });
		expect(anyIssues).toHaveLength(1);
		expect(anyIssues[0]!.rule).toBe("any-leak");
		expect(anyIssues[0]!.text).toBe("any");
		expect(anyIssues[0]!.message).toContain("Record<string, any>");
		expect(
			typeReadabilityIssues("Record<string, any>", { noAny: true, allow: ["any"] }),
		).toEqual([]);

		const propAny = typeReadabilityIssues(
			"{ readonly id: string; readonly payload: any; readonly ok: boolean }",
			{ noAny: true },
		);
		expect(propAny).toHaveLength(1);
		expect(propAny[0]!.message).toContain("readonly payload: any");

		const paramAny = typeReadabilityIssues("(x: string, data: any) => void", { noAny: true });
		expect(paramAny).toHaveLength(1);
		expect(paramAny[0]!.message).toContain("data: any");

		const bareAny = typeReadabilityIssues("any", { noAny: true });
		expect(bareAny).toHaveLength(1);
		expect(bareAny[0]!.message).toBe("Printed type leaks `any`, weakening type safety.");

		expect(hasAnyLeak("Record<string, any>")).toBe(true);
		expect(hasAnyLeak('"any"')).toBe(false);

		const bigIssues = typeReadabilityIssues("{ a: string; b: number; c: boolean }", {
			maxChars: 10,
		});
		expect(bigIssues.some((i) => i.rule === "oversized")).toBe(true);
		expect(bigIssues.find((i) => i.rule === "oversized")?.message).toContain(
			"exceeding maxChars limit 10",
		);

		// Extreme hover walls (> DEFAULT_MAX_READABLE_CHARS) are flagged by default unless maxChars: 0
		const hoverWall = `{ ${Array.from({ length: 800 }, (_, i) => `readonly field${i}: string`).join("; ")} }`;
		expect(hoverWall.length).toBeGreaterThan(DEFAULT_MAX_READABLE_CHARS);
		const wallIssues = typeReadabilityIssues(hoverWall);
		expect(wallIssues.some((i) => i.rule === "oversized")).toBe(true);
		expect(wallIssues.find((i) => i.rule === "oversized")?.message).toContain("hover wall");
		expect(typeReadabilityIssues(hoverWall, { maxChars: 0 })).toEqual([]);

		// Tail `any` inside a >=100 KB printed type is tagged as a likely TS7 printer-cap placeholder,
		// while an early source-level `any` in the same huge type stays a normal `any-leak`
		const padding = Array.from({ length: 4500 }, (_, i) => `readonly f${i}: string`).join("; ");
		const printerCapType = `{ readonly earlyLeak: any; ${padding}; readonly tail: Schema.Struct<any>; }`;
		expect(printerCapType.length).toBeGreaterThanOrEqual(PRINTER_CAP_MIN_CHARS);
		const capAnyIssues = typeReadabilityIssues(printerCapType, {
			noAny: true,
			maxChars: 0,
		}).filter((i) => i.rule === "any-leak");
		expect(capAnyIssues).toHaveLength(2);
		expect(capAnyIssues[0]!.printerCap).toBeUndefined();
		expect(capAnyIssues[0]!.message).toContain("Printed type leaks `any`");
		expect(capAnyIssues[1]!.printerCap).toBe(true);
		expect(capAnyIssues[1]!.message).toContain("Likely TS7 printer-cap `any` placeholder");
		expect(capAnyIssues[1]!.message).toContain("Schema.Struct<any>");
		expect(DEFAULT_UTILITY_TYPES).toContain("Omit");
	});

	test("truncates huge type excerpts in issue messages while keeping full issue.text intact", () => {
		const bigBody = Array.from({ length: 40 }, (_, i) => `readonly field${i}: string`).join(
			"; ",
		);
		const hugeUtility = `Omit<{ ${bigBody} }, "field0">`;
		const uIssues = typeReadabilityIssues(hugeUtility);
		expect(uIssues).toHaveLength(1);
		expect(uIssues[0]!.text).toBe(hugeUtility);
		expect(uIssues[0]!.message.length).toBeLessThan(260);
		expect(uIssues[0]!.message).toContain("…");

		const hugeInter = `BaseModel & { ${bigBody} }`;
		const iIssues = typeReadabilityIssues(hugeInter);
		expect(iIssues).toHaveLength(1);
		expect(iIssues[0]!.text).toBe(hugeInter);
		expect(iIssues[0]!.message.length).toBeLessThan(260);
		expect(iIssues[0]!.message).toContain("…");
	});

	test("renderAuditCompact collapses repeated issues and caps huge violation walls", () => {
		const repeatedIssues: ReadabilityIssue[] = [
			...Array.from({ length: 50 }, (_, i) => ({
				rule: "utility-type" as const,
				text: 'Pick<User, "id">',
				offset: i * 10,
				message:
					'Pick<User, "id"> is unresolved: TypeScript printed Pick<...> instead of the type it produces.',
			})),
			...Array.from({ length: 20 }, (_, i) => ({
				rule: "object-intersection" as const,
				text: `Type${i} & { x: number }`,
				offset: 1000 + i * 10,
				message: `Type${i} & { x: number } intersects an object type; a single flattened object type reads better.`,
			})),
		];
		const auditOut: AuditOutput = {
			compiler: { name: "typescript", version: "7.0.2", exePath: "tsc", source: "project" },
			files: [
				{
					file: "src/noisy.ts",
					symbols: [
						{
							name: "GiantType",
							kind: "type",
							exported: true,
							line: 1,
							column: 13,
							signature: "type GiantType = unknown",
							issues: repeatedIssues,
							metrics: {
								chars: 24,
								nodes: 4,
								depth: 1,
								unionMembers: 0,
								intersections: 0,
							},
						},
					],
					totals: {
						symbols: 1,
						issues: repeatedIssues.length,
						chars: 24,
						nodes: 4,
						maxDepth: 1,
						maxUnion: 0,
					},
				},
			],
			passed: false,
			violations: repeatedIssues.map((i) => ({
				file: "src/noisy.ts",
				symbol: "GiantType",
				line: 1,
				gate: i.rule,
				message: i.message,
			})),
		};

		const rendered = renderAuditCompact(auditOut);
		expect(rendered).toContain("(×50)");
		expect(rendered).toContain("more issues on GiantType");
		expect(rendered).toContain("Gate Violations (70: 50 utility-type, 20 object-intersection)");
		expect(rendered).toContain("(×20)");
		expect(rendered.split("\n").length).toBeLessThan(20);
	});

	test("renderAuditCompact collapses >5-file clean files worst-first and expands under --full or --top 0", () => {
		const makeFile = (name: string, issues: number, chars: number) => ({
			file: `src/${name}.ts`,
			symbols: [
				{
					name: `${name}Sym`,
					kind: "type",
					exported: true,
					line: 1,
					column: 13,
					signature: `type ${name}Sym = string`,
					issues: Array.from({ length: issues }, (_, i) => ({
						rule: "any-leak" as const,
						text: "any",
						offset: i,
						message: "Printed type leaks `any`, weakening type safety.",
					})),
					metrics: { chars, nodes: 4, depth: 1, unionMembers: 0, intersections: 0 },
				},
			],
			totals: { symbols: 1, issues, chars, nodes: 4, maxDepth: 1, maxUnion: 0 },
		});

		const auditOut: AuditOutput = {
			compiler: { name: "typescript", version: "7.0.2", exePath: "tsc", source: "project" },
			files: [
				makeFile("cleanA", 0, 20),
				makeFile("cleanB", 0, 40),
				makeFile("dirty", 2, 15),
				makeFile("cleanC", 0, 100),
				makeFile("cleanD", 0, 10),
				makeFile("cleanE", 0, 30),
				makeFile("cleanF", 0, 50),
			],
			passed: true,
			violations: [],
		};

		const collapsed = renderAuditCompact(auditOut);
		// Worst file (`dirty`) floats first with full symbol line; 6 clean files collapse to 1-line headers
		expect(collapsed.indexOf("src/dirty.ts")).toBeLessThan(collapsed.indexOf("src/cleanC.ts"));
		expect(collapsed).toContain("- dirtySym (type, L1)");
		expect(collapsed).not.toContain("- cleanASym");
		expect(collapsed).toContain(
			"6 clean files collapsed to 1-line summaries (pass --full or --top 0 to expand all files)",
		);

		const expandedFull = renderAuditCompact(auditOut, { full: true });
		expect(expandedFull).toContain("- cleanASym");
		expect(expandedFull).not.toContain("clean files collapsed");

		const expandedTop0 = renderAuditCompact(auditOut, { top: 0 });
		expect(expandedTop0).toContain("- cleanASym");
		expect(expandedTop0).not.toContain("clean files collapsed");
	});

	test("renderDiffCompact marks truncated diffs, caps issues, and prints HEAD empty-diff tip", () => {
		const compiler = {
			name: "typescript",
			version: "7.0.2",
			exePath: "tsc",
			source: "project" as const,
		};
		const emptyHead: DiffOutput = {
			compiler,
			baseRef: "HEAD",
			filesChecked: [],
			changes: [],
			summary: { added: 0, removed: 0, changed: 0, regressions: 0 },
			passed: true,
		};
		expect(renderDiffCompact(emptyHead)).toContain("typeprobe diff main");

		const sharedPrefix = `{ ${Array.from({ length: 40 }, (_, i) => `field${i}: string`).join("; ")}`;
		const before = `${sharedPrefix}; tail: string }`;
		const after = `${sharedPrefix}; tail: number }`;
		const manyIssues: ReadabilityIssue[] = Array.from({ length: 8 }, (_, i) => ({
			rule: "object-intersection",
			text: `Foo${i} & { x: number }`,
			offset: i,
			message: `Foo${i} & { x: number } intersects an object type.`,
		}));
		const diffOut: DiffOutput = {
			compiler,
			baseRef: "HEAD",
			filesChecked: ["src/a.ts"],
			changes: [
				{
					file: "src/a.ts",
					name: "Wide",
					kind: "changed",
					symbolKind: "type",
					before,
					after,
					beforeLine: 1,
					afterLine: 1,
					newIssues: manyIssues,
					resolvedIssues: manyIssues,
					introducedAny: false,
					regressed: true,
				},
			],
			summary: { added: 0, removed: 0, changed: 1, regressions: 1 },
			passed: false,
		};

		const compact = renderDiffCompact(diffOut);
		expect(compact).toContain("[REGRESSION: intersection]");
		expect(compact).toContain("chars; pass --full)");
		expect(compact).toContain("more issues on Wide (pass --format json for all)");
		expect(compact).toContain("✓ resolved [object-intersection]");

		const fullDiff = renderDiffCompact(diffOut, { maxChars: 0 });
		expect(fullDiff).not.toContain("pass --full)");
		expect(fullDiff).toContain("tail: string");
		expect(fullDiff).toContain("tail: number");
	});

	test("renderDiffCompact tags inline regression reasons (any, utility wrapper, intersection, truncation, size jump)", () => {
		const compiler = {
			name: "typescript",
			version: "7.0.2",
			exePath: "tsc",
			source: "project" as const,
		};
		const metrics = (chars: number) => ({
			chars,
			nodes: 4,
			depth: 1,
			unionMembers: 0,
			intersections: 0,
		});
		const diffOut: DiffOutput = {
			compiler,
			baseRef: "HEAD",
			filesChecked: ["src/types.ts"],
			changes: [
				{
					file: "src/types.ts",
					name: "LanguageParadigm",
					kind: "changed",
					symbolKind: "type",
					before: "string",
					after: "any",
					beforeLine: 1,
					afterLine: 1,
					beforeMetrics: metrics(6),
					afterMetrics: metrics(3),
					newIssues: [
						{
							rule: "any-leak",
							text: "any",
							offset: 0,
							message: "Type leaks `any`.",
						},
					],
					resolvedIssues: [],
					introducedAny: true,
					regressed: true,
				},
				{
					file: "src/types.ts",
					name: "SharedLanguageAdapter",
					kind: "changed",
					symbolKind: "type",
					before: "Adapter",
					after: 'Omit<Adapter, "a"> & Pick<Adapter, "b"> & { extra: string }',
					beforeLine: 10,
					afterLine: 10,
					beforeMetrics: metrics(100),
					afterMetrics: metrics(4200),
					newIssues: [
						{
							rule: "utility-type",
							text: 'Omit<Adapter, "a">',
							offset: 0,
							message: "Unresolved Omit",
						},
						{
							rule: "utility-type",
							text: 'Pick<Adapter, "b">',
							offset: 21,
							message: "Unresolved Pick",
						},
						{
							rule: "utility-type",
							text: 'Omit<Adapter, "c">',
							offset: 40,
							message: "Duplicate Omit",
						},
						{
							rule: "object-intersection",
							text: "Adapter & { extra: string }",
							offset: 45,
							message: "Object intersection",
						},
					],
					resolvedIssues: [],
					introducedAny: false,
					regressed: true,
				},
				{
					file: "src/types.ts",
					name: "resolveLanguageBlockMap",
					kind: "changed",
					symbolKind: "function",
					before: "() => Map<string, Block>",
					after: "() => any | ... 12 more ...",
					beforeLine: 20,
					afterLine: 20,
					beforeMetrics: metrics(24),
					afterMetrics: metrics(40),
					newIssues: [
						{
							rule: "truncation",
							text: "... 12 more ...",
							offset: 12,
							message: "Truncated type",
						},
					],
					resolvedIssues: [],
					introducedAny: true,
					regressed: true,
				},
				{
					file: "src/types.ts",
					name: "addedLeak",
					kind: "added",
					symbolKind: "const",
					after: "any",
					afterLine: 30,
					afterMetrics: metrics(3),
					newIssues: [
						{
							rule: "any-leak",
							text: "any",
							offset: 0,
							message: "Type leaks `any`.",
						},
					],
					resolvedIssues: [],
					introducedAny: true,
					regressed: true,
				},
			],
			summary: { added: 1, removed: 0, changed: 3, regressions: 4 },
			passed: false,
		};

		const compact = renderDiffCompact(diffOut);
		expect(compact).toContain("~ src/types.ts:1 LanguageParadigm (type) [REGRESSION: any]");
		expect(compact).toContain(
			"~ src/types.ts:10 SharedLanguageAdapter (type) [REGRESSION: Omit, Pick, intersection, +4,100c]",
		);
		expect(compact).toContain(
			"~ src/types.ts:20 resolveLanguageBlockMap (function) [REGRESSION: any, truncation]",
		);
		expect(compact).toContain("+ src/types.ts:30 addedLeak (const) [REGRESSION: any]: any");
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

	test("collectIdentifiers and scanTypeTokens terminate cleanly on # inside regex literals", () => {
		const trickySource = [
			"const r1 = /^[^\\s\\p{Cc}\\\\#]+$/u;",
			"const r2 = /[#]/g;",
			"export type OrchestrationV2ThreadStreamItem = { id: string };",
			"// trailing hash #",
		].join("\n");
		const ids = collectIdentifiers(trickySource);
		expect(ids.some((id) => id.name === "OrchestrationV2ThreadStreamItem")).toBe(true);
		expect(ids.some((id) => id.name === "")).toBe(false);

		// Trailing bare `#` at EOF and `#]` inside type text must never hang scanTypeTokens
		expect(collectIdentifiers("const a = 1; #")).toHaveLength(1);
		expect(typeReadabilityIssues("typeof /[#]/u; #")).toEqual([]);
	});

	test("renderAuditCompact explains deduplicated barrel re-exports and defaults compact sort to chars desc", () => {
		const auditOut: AuditOutput = {
			compiler: { name: "typescript", version: "7.0.2", exePath: "tsc", source: "project" },
			files: [
				{
					file: "src/barrel.ts",
					symbols: [],
					deduplicatedReExports: 4,
					totals: { symbols: 0, issues: 0, chars: 0, nodes: 0, maxDepth: 0, maxUnion: 0 },
				},
				{
					file: "src/defs.ts",
					symbols: [
						{
							name: "Small",
							kind: "type",
							exported: true,
							line: 1,
							column: 13,
							signature: "type Small = string",
							issues: [],
							metrics: {
								chars: 19,
								nodes: 2,
								depth: 0,
								unionMembers: 0,
								intersections: 0,
							},
						},
						{
							name: "Larger",
							kind: "type",
							exported: true,
							line: 2,
							column: 13,
							signature: "type Larger = { a: string; b: number; c: boolean }",
							issues: [],
							metrics: {
								chars: 50,
								nodes: 8,
								depth: 1,
								unionMembers: 0,
								intersections: 0,
							},
						},
					],
					totals: {
						symbols: 2,
						issues: 0,
						chars: 69,
						nodes: 10,
						maxDepth: 1,
						maxUnion: 0,
					},
				},
			],
			passed: true,
			violations: [],
		};
		const compact = renderAuditCompact(auditOut);
		expect(compact).toContain("0 symbols (4 re-exports deduped)");
		expect(compact).toContain("(barrel file: 4 re-exports already audited in defining files)");
		expect(compact).not.toContain("no exported declarations");
		// Compact mode defaults to chars desc even when symbols.length <= top
		expect(compact.indexOf("- Larger")).toBeLessThan(compact.indexOf("- Small"));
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

	test("resolveAuditInputs picks one source .ts entrypoint per subpath over dist/*.d.ts and falls back to types-only .d.ts", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-pkg-"));
		try {
			fs.mkdirSync(path.join(dir, "src"), { recursive: true });
			fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
			fs.writeFileSync(path.join(dir, "src", "index.ts"), "export const a = 1;\n");
			fs.writeFileSync(
				path.join(dir, "dist", "index.d.ts"),
				"export declare const a: number;\n",
			);
			fs.writeFileSync(
				path.join(dir, "src", "types.ts"),
				"export interface Foo { id: string }\n",
			);
			fs.writeFileSync(
				path.join(dir, "dist", "types.d.ts"),
				"export interface Foo { id: string }\n",
			);
			fs.writeFileSync(
				path.join(dir, "dist", "only-dts.d.ts"),
				"export declare const z: string;\n",
			);
			fs.writeFileSync(
				path.join(dir, "package.json"),
				JSON.stringify({
					name: "@battery/demo",
					exports: {
						".": {
							bun: "./src/index.ts",
							convex: "./src/index.ts",
							types: "./dist/index.d.ts",
							import: "./dist/index.js",
							default: "./dist/index.js",
						},
						"./types": {
							types: "./dist/types.d.ts",
							bun: "./src/types.ts",
							convex: "./src/types.ts",
						},
						"./only-dts": {
							types: "./dist/only-dts.d.ts",
							import: "./dist/only-dts.js",
						},
						"./package.json": "./package.json",
					},
				}),
			);
			const fromDir = resolveAuditInputs([dir]);
			expect(fromDir.map((f) => path.relative(dir, f).replace(/\\/g, "/")).sort()).toEqual([
				"dist/only-dts.d.ts",
				"src/index.ts",
				"src/types.ts",
			]);

			const fromPkg = resolveAuditInputs([path.join(dir, "package.json")]);
			expect(fromPkg.map((f) => path.relative(dir, f).replace(/\\/g, "/")).sort()).toEqual([
				"dist/only-dts.d.ts",
				"src/index.ts",
				"src/types.ts",
			]);

			// Directory & glob scans ignore .d.ts, .d.mts, and .d.cts declaration files
			fs.writeFileSync(
				path.join(dir, "src", "ambient.d.mts"),
				"export declare const m: number;\n",
			);
			fs.writeFileSync(
				path.join(dir, "src", "ambient.d.cts"),
				"export declare const c: number;\n",
			);
			const fromGlob = resolveAuditInputs(["src/**/*"], dir);
			expect(fromGlob.map((f) => path.relative(dir, f).replace(/\\/g, "/")).sort()).toEqual([
				"src/index.ts",
				"src/types.ts",
			]);
			const fromSrcDir = resolveAuditInputs([path.join(dir, "src")]);
			expect(fromSrcDir.map((f) => path.relative(dir, f).replace(/\\/g, "/")).sort()).toEqual(
				["src/index.ts", "src/types.ts"],
			);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("parseTs7TraceEvents & renderTraceCompact", () => {
	test("pairs multi-checker checkSourceFile events, rolls up directories, maps hotspots with same-line dedup, and renders compact output", () => {
		const baseDir = path.resolve("/repo");
		const slowFile = path.join(baseDir, "packages", "a", "src", "slow.ts");
		const fastFile = path.join(baseDir, "packages", "a", "src", "fast.ts");
		const otherFile = path.join(baseDir, "packages", "b", "src", "other.ts");
		const slowSource = [
			"export const a = 1;",
			"export const heavy = computeBigUnion(input);",
			"export const b = 2;",
		].join("\n");
		const line2Start = slowSource.indexOf("export const heavy");
		const exprStart = slowSource.indexOf("computeBigUnion");

		const events: RawTraceEvent[] = [
			{ pid: 1, tid: 1, ph: "B", name: "checkSourceFiles", ts: 1_000 },
			// Checker 1 checks slow.ts (90ms) and fast.ts (30ms)
			{
				pid: 1,
				tid: 1,
				ph: "B",
				name: "checkSourceFile",
				ts: 2_000,
				args: { path: slowFile },
			},
			// Nested declaration (wider span) + inner expression (tighter span, >=95% dur) on line 2
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkVariableDeclaration",
				ts: 3_000,
				dur: 50_000,
				args: { path: slowFile, pos: line2Start, end: line2Start + 44 },
			},
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkExpression",
				ts: 3_100,
				dur: 49_000,
				args: { path: slowFile, pos: exprStart, end: exprStart + 22 },
			},
			// Below minMs threshold -> filtered out
			{
				pid: 1,
				tid: 1,
				ph: "X",
				name: "checkExpression",
				ts: 55_000,
				dur: 500,
				args: { path: slowFile, pos: 0, end: 18 },
			},
			{
				pid: 1,
				tid: 1,
				ph: "I",
				name: "typeRelatedToDiscriminatedType_DepthLimit",
				ts: 60_000,
			},
			{
				pid: 1,
				tid: 1,
				ph: "I",
				name: "typeRelatedToDiscriminatedType_DepthLimit",
				ts: 61_000,
			},
			{
				pid: 1,
				tid: 1,
				ph: "E",
				name: "checkSourceFile",
				ts: 92_000,
				args: { path: slowFile },
			},
			// Checker 2 runs in parallel on other.ts (60ms)
			{
				pid: 1,
				tid: 2,
				ph: "B",
				name: "checkSourceFile",
				ts: 10_000,
				args: { path: otherFile },
			},
			{
				pid: 1,
				tid: 2,
				ph: "E",
				name: "checkSourceFile",
				ts: 70_000,
				args: { path: otherFile },
			},
			// Checker 1 checks fast.ts (30ms)
			{
				pid: 1,
				tid: 1,
				ph: "B",
				name: "checkSourceFile",
				ts: 92_000,
				args: { path: fastFile },
			},
			{
				pid: 1,
				tid: 1,
				ph: "E",
				name: "checkSourceFile",
				ts: 122_000,
				args: { path: fastFile },
			},
			{ pid: 1, tid: 1, ph: "E", name: "checkSourceFiles", ts: 121_000 },
		];

		const parsed = parseTs7TraceEvents(events, {
			baseDir,
			groupDepth: 2,
			top: 10,
			minMs: 1,
			readFile: (p) => (p === slowFile ? slowSource : undefined),
		});

		expect(parsed.wallCheckMs).toBe(120);
		expect(parsed.cpuCheckMs).toBe(180);
		expect(parsed.totalFiles).toBe(3);
		expect(parsed.directories).toEqual([
			{ directory: "packages/a", ms: 120, percent: 66.7, fileCount: 2 },
			{ directory: "packages/b", ms: 60, percent: 33.3, fileCount: 1 },
		]);
		expect(parsed.files.map((f) => f.file)).toEqual([
			"packages/a/src/slow.ts",
			"packages/b/src/other.ts",
			"packages/a/src/fast.ts",
		]);
		// Same-line dedup prefers tighter checkExpression span at >=95% duration
		expect(parsed.hotspots).toHaveLength(1);
		expect(parsed.hotspots[0]).toEqual({
			file: "packages/a/src/slow.ts",
			line: 2,
			column: exprStart - line2Start + 1,
			event: "checkExpression",
			ms: 49,
			snippet: "export const heavy = computeBigUnion(input);",
		});
		expect(parsed.limitEvents).toEqual([
			{ name: "typeRelatedToDiscriminatedType_DepthLimit", count: 2 },
		]);

		// Depth 3 groups by packages/a/src and packages/b/src
		const depth3 = parseTs7TraceEvents(events, {
			baseDir,
			groupDepth: 3,
			top: 10,
			minMs: 1,
			readFile: () => undefined,
		});
		expect(depth3.directories.map((d) => d.directory)).toEqual([
			"packages/a/src",
			"packages/b/src",
		]);

		// Compact rendering includes limits, rollups, hotspots, hint, and --max-check-ms failure line
		const traceOut: TraceOutput = {
			compiler: { name: "typescript", version: "7.0.2", exePath: "tsc", source: "project" },
			project: path.join(baseDir, "tsconfig.json"),
			groupDepth: 2,
			wallCheckMs: parsed.wallCheckMs,
			cpuCheckMs: parsed.cpuCheckMs,
			totalFiles: parsed.totalFiles,
			totalHotspots: parsed.totalHotspots,
			directories: parsed.directories,
			files: parsed.files,
			hotspots: parsed.hotspots,
			limitEvents: parsed.limitEvents,
			hint: "Solution-style hint example",
			passed: false,
		};
		const compact = renderTraceCompact(traceOut, { maxCheckMs: 50 });
		expect(compact).toContain("wall 120ms | cpu 180ms | 3 files");
		expect(compact).toContain("! limit events: typeRelatedToDiscriminatedType_DepthLimit ×2");
		expect(compact).toContain("Hint: Solution-style hint example");
		expect(compact).toContain("packages/a: 120ms (66.7%, 2 files)");
		expect(compact).toContain(
			"packages/a/src/slow.ts:2:22 [checkExpression, 49ms]: export const heavy = computeBigUnion(input);",
		);
		expect(compact).toContain("FAILED: --max-check-ms gate (wall 120ms > 50ms)");
		const compactWithTotal = renderTraceCompact({ ...traceOut, totalWallMs: 420.5 });
		expect(compactWithTotal).toContain(
			"check wall 120ms | total 420.5ms | cpu 180ms | 3 files",
		);
	});
});
