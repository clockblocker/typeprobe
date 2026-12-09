# Testing Library (`typeprobe/testing`)

`typeprobe/testing` provides `async` type-surface assertions for `bun:test` and Vitest over a single shared TS7 session that lets the test process exit cleanly without manual teardown. Use the standalone CLI when you want zero `package.json` dependencies; add `typeprobe` as a devDependency (`bun add -d typeprobe`) for in-suite assertions.

## Quick Example

```ts
import { expect, test } from "bun:test";
import { expectType, expectTypes, inferredCompletions, inferredTypeCost } from "typeprobe/testing";

const mod = new URL("../src/api.ts", import.meta.url);

test("public types stay readable, autocomplete-safe, and cheap", async () => {
	await expectType(mod, { name: "User", readable: true, noAny: true, maxChars: 400 });
	await expectTypes(mod, {
		maxInstantiations: 2_000,
		types: [
			{ name: "createUser", readable: true, noAny: true },
			{ name: "User", printed: "interface User { readonly id: string; readonly name: string }" },
		],
	});
	expect(await inferredCompletions(mod, { line: 12, text: 'status = "' })).toContain("open");
	const costs = await inferredTypeCost(mod, { names: ["User", "createUser"] });
	expect(costs.User.instantiations).toBeLessThan(500);
});
```

## Target Selectors

Every helper takes `file: TestingFile` (prefer `import.meta.url` or `new URL("./fixture.ts", import.meta.url)`) and a `TypeTarget`:

```ts
type TestingFile = string | URL;
type TypeTarget =
	| { readonly name: string; readonly line?: number }
	| { readonly line: number; readonly text: string; readonly occurrence?: number }
	| { readonly line: number; readonly column: number }; // 1-based
```

| `BaseSelectorOptions` | Default | Description |
| --- | --- | --- |
| `project` | nearest `tsconfig.json` | Explicit `tsconfig.json` path or directory. |
| `timeoutMs` | `undefined` | Per-call timeout in ms (leave unset to keep TS6 cost cache warm). |
| `full` | `true` | Untruncated types so snapshots catch nested drift. |
| `includeDocs` | `false` | Include JSDoc/TSDoc in `inferredTypeInfo`. |
| `sortUnions` | `false` | Alphabetical union order, `null`/`undefined` last. |

## Core Helpers

### `expectType(file, selector)`

Asserts checks on one target and resolves to `Promise<ExpectedType>` (`{ printed, metrics, cost? }`). Throws `TypeExpectationError` with `failures`; on a single `printed` mismatch it also sets `actual`, `expected`, and `showDiff: true` so test runners render a diff.

| Check | Description |
| --- | --- |
| `printed` | Exact expected printed type string. |
| `readable` | `true` (default rules) or a custom `ReadabilityRules` object. |
| `noAny` | Fail if the printed type leaks `any`. |
| `maxChars` | Maximum printed character length. |
| `maxNodes` | Maximum structural AST/token node count. |
| `maxDepth` | Maximum bracket/generic nesting depth. |
| `maxInstantiations` | Maximum TS6 fresh-checker instantiations. |
| `maxTypes` | Maximum TS6 fresh-checker created types. |

### `expectTypes(file, selector)`

Batch-hovers multiple targets in one TS7 pass with shared defaults (`readable`, `noAny`, `BaseSelectorOptions`) and an optional combined `maxInstantiations` / `maxTypes` group budget:

```ts
await expectTypes(mod, {
	readable: true,
	noAny: true,
	maxInstantiations: 3_000,
	types: [
		{ name: "CreateOrderInput", maxChars: 600 },
		{ line: 48, text: "parsed", printed: "OrderResult", maxDepth: 4 },
	],
});
```

### `inferredType` & `inferredTypeInfo`

- `inferredType(file, selector): Promise<string>` — printed inferred signature.
- `inferredTypeInfo(file, selector): Promise<HoverResult>` — full hover metadata (`file`, `signature`, `returnType?`, `line`, `column`, `kind`, `name?`, `documentation?`, `overloads?`, `unionMembers?`, `issues?`, `metrics?`).

### `inferredCompletions(file, selector)`

Returns `Promise<string[]>` of TS7 completion names at a cursor relative to `text` (`cursor: "end"` default, or `"start"`) or at `{ line, column }`:

```ts
const byText = await inferredCompletions(fixture, { line: 7, text: 'mode = "', cursor: "end" });
const byPos = await inferredCompletions(fixture, { line: 7, column: 21 });
```

### `inferredTypeCost(file, selector)`

Measures deterministic TS6 `{ instantiations, types, compiler? }` cost for a single target, symbol names, or arbitrary targets:

```ts
const one = await inferredTypeCost(mod, { name: "User" }); // TypeCost
const byName = await inferredTypeCost(mod, { names: ["User", "Order"] }); // Record<string, TypeCost>
const byTarget = await inferredTypeCost(mod, { targets: [{ name: "User" }, { line: 20, text: "result" }] }); // TypeCost[]
```

### Utilities

- `inferredTypeIssues(file, { ...target, rules? })` — hovers a target and returns `Promise<ReadabilityIssue[]>`.
- `typeReadabilityIssues(printed, rules?)` — pure synchronous readability check over a printed type string.
- `computeTypeMetrics(printed)` — returns `{ chars, nodes, depth, unionMembers, intersections }`.
- `DEFAULT_UTILITY_TYPES` — default flagged unresolved utility types (`Omit`, `Pick`, `Partial`, `Required`, `Readonly`, `Exclude`, `Extract`, `NonNullable`, `ReturnType`, `Parameters`, `ConstructorParameters`, `InstanceType`, `Awaited`, `ThisParameterType`, `OmitThisParameter`).
- `close()` — closes the shared TS7 session and clears cached TS6 cost programs/workers.

## Readability Rules

```ts
export interface ReadabilityRules {
	readonly utilityTypes?: readonly string[] | false; // default: DEFAULT_UTILITY_TYPES
	readonly objectIntersections?: boolean;            // default: true
	readonly truncation?: boolean;                     // default: true
	readonly noAny?: boolean;                          // default: false
	readonly maxChars?: number;
	readonly allow?: readonly string[];                // exact printed fragments to ignore
}
```

Built-in exemptions:
- **Empty intersections**: `string & {}` and `T & {}` are never flagged.
- **Branded primitives**: `string | number | bigint | symbol | boolean` intersected with `{ ... }` is exempt (nested property values are still checked).
- **Broad-key readonly records**: `Readonly<Record<K, V>>` where `K` is `string`, `number`, `symbol`, `PropertyKey`, or their union is exempt.
- **Effect `Data.TaggedError` / `Data.Error` wrappers**: outer `YieldableError` + `_tag` / `Readonly<...>` wrappers are exempt (nested payload leaks are still checked).
- **Deferred generic parameters**: utility types over in-scope type parameters (e.g. `Partial<T>` in parameters or generic aliases) are exempt, except `Omit`/`Pick` in function or method return positions which leak onto call sites.
- **Allowlist**: exempt exact printed fragments via `allow`.

## Fixture Pattern

Keep type tests side-effect-free with a `.ts` fixture file using `declare const` — your test runner never imports it and TS7 reads it statically:

```ts
// test/fixtures/status.fixture.ts
import type { Status } from "../../src/status.ts";

export declare const statusValue: Status;
// Cursor after the opening quote for inferredCompletions:
const _completionProbe: Status = "";
```

For zero-fixture checks, run `typeprobe eval --completions --contains OPEN,CLOSED` with an inline `/*|*/` marker.

## Effect v4 Service

Both `"typeprobe"` and `"typeprobe/testing"` export `Typeprobe` (`Context.Service`) and `TypeprobeLive`:

```ts
import { Effect } from "effect";
import { Typeprobe, TypeprobeLive } from "typeprobe";

const passed = await Effect.runPromise(
	Effect.gen(function* () {
		const tp = yield* Typeprobe;
		return (yield* tp.audit(["src/api.ts"], { readable: true, noAny: true, includeCost: true })).passed;
	}).pipe(Effect.provide(TypeprobeLive)),
);
```

`Typeprobe` exposes `audit`, `diff`, `hover`, `api`, `evalCode`, `completions`, `completionsAtTargets`, `evalCompletions`, `projectCost`, and `trace`. Run `typeprobe api typeprobe` for full method signatures and output schemas.

Key `audit` shapes:

| Schema | Key Fields |
| --- | --- |
| `AuditOutput` | `compiler`, `passed`, `violations`, `files`, `projectCost?` |
| `AuditFile` | `file`, `configFile?`, `symbols`, `totals` (`{ symbols, issues, chars, nodes, maxDepth, maxUnion }`), `combinedCost?`, `checkCost?`, `checkBreakdown?` (`{ own, imported, topImported }`) |
| `AuditSymbol` | `name`, `kind`, `exported`, `line`, `column`, `definedIn?`, `signature`, `returnType?`, `issues`, `metrics`, `cost?` |
