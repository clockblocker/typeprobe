# Testing Library (`typeprobe/testing`)

`typeprobe/testing` provides `async` type-surface assertions for `bun:test`, Vitest, and Effect tests. There are no synchronous worker-thread (`Atomics.wait`) hacks — calls share one idle-`unref()`'d TS7 session per test process.

## Choosing CLI vs. `typeprobe/testing`

- **Standalone CLI (zero repo dependencies)**: run `typeprobe audit --readable --no-any --cost`, `typeprobe diff origin/main --fail-on-regressions`, or `typeprobe eval --completions --contains ...` directly from `PATH` when you want CI or local checks without adding a package to `package.json`.
- **In-suite assertions (`typeprobe/testing`)**: install `typeprobe` as a devDependency when you want type snapshots, readability assertions, instantiation budgets, and autocomplete locks directly inside your test files. Inspect its exact exported signatures anytime with `typeprobe api typeprobe/testing` or `typeprobe api typeprobe`.

## Quick Example (`bun:test`)

```ts
import { expect, test } from "bun:test";
import {
	expectType,
	expectTypes,
	inferredCompletions,
	inferredTypeCost,
} from "typeprobe/testing";

const mod = new URL("../src/api.ts", import.meta.url);

test("public types stay readable, autocomplete-safe, and cheap", async () => {
	await expectType(mod, {
		name: "User",
		readable: true,
		noAny: true,
		maxChars: 400,
		maxInstantiations: 500,
	});

	await expectTypes(mod, {
		types: [
			{ name: "createUser", readable: true, noAny: true },
			{ name: "User", printed: "{ readonly id: string; readonly name: string; }" },
		],
		maxInstantiations: 2_000,
	});

	const items = await inferredCompletions(mod, { line: 12, text: 'status = "' });
	expect(items).toContain("open");
	expect(items).toContain("closed");

	const costs = await inferredTypeCost(mod, { names: ["User", "createUser"] });
	expect(costs.User.instantiations).toBeLessThan(500);
});
```

## Target Selectors

Every helper takes `file: TestingFile` (`string | URL` — prefer `import.meta.url` or `new URL("./fixture.ts", import.meta.url)` so tests work from any working directory) and a `TypeTarget`:

```ts
type TypeTarget =
	| { readonly name: string; readonly line?: number }
	| { readonly line: number; readonly text: string; readonly occurrence?: number }
	| { readonly line: number; readonly column: number }; // 1-based
```

Common selector options (`BaseSelectorOptions`):

| Option | Default | Description |
| --- | --- | --- |
| `project` | nearest `tsconfig.json` | Explicit `tsconfig.json` path or directory. |
| `timeoutMs` | `undefined` | Optional per-call timeout in milliseconds (leave unset to keep in-process TS6 cost cache warm across tests). |
| `full` | `true` | Untruncated types by default so snapshots catch nested drift. |
| `includeDocs` | `false` | Include JSDoc/TSDoc documentation in `inferredTypeInfo` and `expectTypes`. |
| `sortUnions` | `false` | Sort union members deterministically (`null`, `undefined` last). |

---

## Core Helpers

### `expectType(file, selector)`

Asserts one or more checks on a single target and resolves to `Promise<ExpectedType>` (`{ printed, metrics, cost? }`). Throws `TypeExpectationError` listing every failed check; on a single `printed` mismatch, sets `actual`, `expected`, and `showDiff: true` so test runners render a diff automatically.

| Check Option | Description |
| --- | --- |
| `printed` | Exact expected printed type string. |
| `readable` | `true` (default rules) or a custom `ReadabilityRules` object. |
| `noAny` | Fail if the printed type leaks `any` anywhere. |
| `maxChars` | Maximum printed character length. |
| `maxNodes` | Maximum structural AST/token node count. |
| `maxDepth` | Maximum bracket/generic nesting depth. |
| `maxInstantiations` | Maximum TS6 fresh-checker instantiations for this symbol. |
| `maxTypes` | Maximum TS6 fresh-checker created types for this symbol. |

### `expectTypes(file, selector)`

Batch-hovers an array of targets in one TS7 pass. Supports shared defaults (`project`, `timeoutMs`, `full`, `includeDocs`, `sortUnions`, `readable`, `noAny`) that individual rows can override, plus an optional **combined single-checker group budget** (`maxInstantiations`, `maxTypes`) across all rows. Throws `TargetParseError` if neither group nor per-row checks are provided.

```ts
const result = await expectTypes(mod, {
	readable: true,
	noAny: true,
	maxInstantiations: 3_000,
	types: [
		{ name: "CreateOrderInput", maxChars: 600 },
		{ name: "OrderResult", maxDepth: 4 },
		{ line: 48, text: "parsed", printed: "OrderResult" },
	],
});
```

### `inferredType` & `inferredTypeInfo`

- `await inferredType(file, selector): Promise<string>` — returns the printed inferred signature.
- `await inferredTypeInfo(file, selector): Promise<HoverResult>` — returns full metadata (`file`, `signature`, `returnType`, `line`, `column`, `kind`, `name`, `documentation`, `overloads`, `unionMembers`).

### `inferredCompletions(file, selector)`

Returns `Promise<string[]>` with every completion name TS7 suggests at a cursor. Use it to lock autocomplete on open literal unions like `"open" | "closed" | (string & {})`.

```ts
// Cursor placed right after `text` by default (`cursor: "end"`)
const names = await inferredCompletions(fixture, {
	line: 7,
	text: 'const mode: Mode = "',
	cursor: "end", // or "start"
});

// Or by exact 1-based line + column
const atPos = await inferredCompletions(fixture, { line: 7, column: 21 });
```

### `inferredTypeCost(file, selector)`

Lazily loads the isolated TS6 fresh-checker module and returns deterministic `{ instantiations, types }`:

```ts
const one = await inferredTypeCost(mod, { name: "User" });
// => { instantiations: 42, types: 120, compiler: "ts6" }

const byName = await inferredTypeCost(mod, { names: ["User", "Order"] });
// => { User: { ... }, Order: { ... } }

const byTarget = await inferredTypeCost(mod, {
	targets: [{ name: "User" }, { line: 20, text: "result" }],
});
// => [TypeCost, TypeCost]
```

### `inferredTypeIssues`, `typeReadabilityIssues`, `computeTypeMetrics`

- `await inferredTypeIssues(file, { ...target, rules? })` — hovers the target and returns `ReadabilityIssue[]`.
- `typeReadabilityIssues(printed, rules?)` — pure synchronous analyzer over a printed type string (uses TS7's scanner so string literals are never misread as type syntax).
- `computeTypeMetrics(printed)` — returns deterministic `{ chars, nodes, depth, unionMembers, intersections }`.
- `DEFAULT_UTILITY_TYPES` — default list of flagged unresolved utility types (`Omit`, `Pick`, `Partial`, `Required`, `Readonly`, `Exclude`, `Extract`, `NonNullable`, `ReturnType`, `Parameters`, `ConstructorParameters`, `InstanceType`, `Awaited`, `ThisParameterType`, `OmitThisParameter`).
- `await close()` — explicitly close the shared TS7 session and clear cached TS6 cost programs/workers (optional; idle child processes are auto-`unref()`'d).

---

## Readability Rules & Built-in Exemptions

Customize readability checks via `ReadabilityRules`:

```ts
export interface ReadabilityRules {
	readonly utilityTypes?: readonly string[] | false;
	readonly objectIntersections?: boolean; // default true
	readonly truncation?: boolean;          // default true
	readonly noAny?: boolean;               // default false
	readonly maxChars?: number;
	readonly allow?: readonly string[];     // exact printed fragments to ignore
}
```

Built-in exemptions avoid common false positives:

- **Autocomplete-preserving empty intersections**: `string & {}` and `number & {}` are never flagged as `object-intersection`.
- **Branded primitives**: primitive intersections with object brand tags (`string & { readonly __brand?: unique symbol; ... }`, `number & { ... }`, `bigint & { ... }`, `symbol & { ... }`, `boolean & { ... }`, including chained brand literals) are exempt from `object-intersection`. Leaks nested inside brand property values (e.g. `string & { readonly meta: User & { extra: number } }`) and object intersections (`User & { extra: number }`, `{ a: string } & { b: number }`) are still flagged.
- **Readonly broad-key dictionaries**: `Readonly<Record<K, V>>` where `K` is `string`, `number`, `symbol`, `PropertyKey`, or a union thereof (e.g. `Readonly<Record<string, string>>`) is exempt from `utility-type`. `Readonly<User>`, `Readonly<Record<"a" | "b", string>>`, and nested `Readonly<Record<string, Omit<User, "id">>>` are still flagged.
- **Effect v4 `Data.TaggedError` & `Data.Error` wrappers**: `YieldableError & { readonly _tag: "..."; } & Readonly<{ ... }>` and `YieldableError & Readonly<{ ... }>` are exempt only on their validated outer wrapper, while leaks nested inside payload fields (`Omit<User, "id">`, `User & { extra: string }`) or outside the error wrapper are still flagged.
- **Deferred generic parameters**: utility types referencing in-scope type parameters are exempt in function parameters (`<T>(x: Partial<T>)`, `<T>(x: Pick<T, "id">)`), generic type alias definitions (`type WithoutId<T> = Omit<T, "id">`), and non-`Omit`/`Pick` return wrappers (`<T>(x: T) => Partial<T>`, `<K, V>(...) => Readonly<Record<K, V>>`). Generic `Omit<S, ...>` and `Pick<S, ...>` in **function / method return positions** (`<S>(s: S): Omit<S, "syncretized">`) *are* flagged because they leak unresolved `Omit`/`Pick` onto concrete call-site hovers unless flattened (opt out intentional generic pickers via `allow` / `--allow`).
- **Allowlist**: pass `allow: ['User & { readonly __extra: string; }']` for intentional object intersections or unresolved utility types.

---

## Upgrading from `typeprobe@4` (Alias Preservation & Union Order)

Starting in v5, `typeprobe` passes each declaration's real `enclosingDeclaration` (with `UseAliasDefinedOutsideCurrentScope`) to TS7's type printer, matching what developers see in VS Code:

- **In-scope type aliases stay preserved** instead of silently expanding into giant structural literals (use `typeprobe hover --verbosity 1` / `2` when you want to inspect expanded IDE tooltips).
- **Source union order is preserved by default** instead of rewriting unions alphabetically. If you have v4 `printed` snapshots that expect deterministic alphabetical union ordering (`null` and `undefined` last), pass `sortUnions: true` in `typeprobe/testing` (or `--sort-unions` in CLI `audit` / `hover` / `eval`).

---

## Fixture File Pattern (`declare const`)

Keep type-surface tests free of runtime side effects by putting type and cursor probes in a `.ts` fixture file using `declare const`:

```ts
// test/fixtures/status.fixture.ts
import type { Status } from "../../src/status.ts";

export declare const statusValue: Status;
declare const probe: Status;
// Cursor after the opening quote for inferredCompletions:
const _completionProbe: Status = "";
```

Nothing in the fixture runs at runtime — your test runner never imports it, and `typeprobe/testing` reads it statically through TS7. For quick or zero-dependency autocomplete checks, you do not need a fixture file at all — run `typeprobe eval --completions --contains OPEN,CLOSED` with an inline `/*|*/` marker.

---

## Consuming `Typeprobe` Directly in Effect v4

Both `"typeprobe"` and `"typeprobe/testing"` export `Typeprobe` (an Effect v4 `Context.Service`) and `TypeprobeLive`:

```ts
import { Effect } from "effect";
import { Typeprobe, TypeprobeLive } from "typeprobe";

const program = Effect.gen(function* () {
	const tp = yield* Typeprobe;
	const audit = yield* tp.audit(["src/api.ts"], {
		readable: true,
		noAny: true,
		includeCost: true,
	});
	return audit.passed;
});

const passed = await Effect.runPromise(program.pipe(Effect.provide(TypeprobeLive)));
```

Key fields on `AuditOutput` (inspect full schemas via `typeprobe api typeprobe AuditOutput AuditFile AuditSymbol`):

| Path | Type / Shape | Notes |
| --- | --- | --- |
| `output.passed` | `boolean` | `true` when every requested gate passed. |
| `output.violations` | `readonly AuditViolation[]` | Failed gate checks across all audited files. |
| `output.files` | `readonly AuditFile[]` | Per-file audit reports. |
| `output.projectCost?` | whole-project diagnostics | Present when `--project-cost` is enabled. |
| `file.file` | `string` | Audited source file path. |
| `file.configFile?` | `string` | Matched `tsconfig.json` (useful in solution-style projects with `"references"`). |
| `file.totals` | `{ symbols, issues, chars, nodes, maxDepth, maxUnion }` | Aggregated structural metrics for the file. |
| `file.combinedCost?` | `{ instantiations, types }` | Combined exported `surface` instantiation cost. |
| `file.checkCost?` | `{ instantiations, types }` | Fresh-checker implementation body `check` cost. |
| `file.checkBreakdown?` | `{ own, imported, topImported }` | Splits `checkCost` into own-file work vs. transitive imported symbol work (top 5 imported files). |
| `file.symbols` | `readonly AuditSymbol[]` | Audited declarations for the file. |
| `symbol.*` | `name`, `kind`, `exported`, `line`, `column`, `definedIn?`, `signature`, `issues`, `metrics`, `cost?` | Per-symbol hover signature, readability issues, metrics (`{ chars, nodes, depth, unionMembers, intersections }`), and optional `{ instantiations, types }`. |
| `tp.evalCode(code, opts)` | `{ passed, errorCount, diagnostics, symbols, surfaceCost?, checkCost? }` | In-memory snippet evaluation with diagnostics, inferred symbols, and optional `surface` / `check` costs. |
| `tp.trace(opts)` | `{ wallCheckMs, cpuCheckMs, totalFiles, totalHotspots, directories, files, hotspots, limitEvents, passed }` | Whole-project TS7 `--generateTrace` profiler with directory rollups, slowest files, hot `file:line:col` expressions, and depth-limit counts. |
| `tp.completionsAtTargets` / `evalCompletions` | `{ passed, results: { file, line, column, completions: string[], entries, missing?: string[] }[] }` | TS7 LSP completion entries and optional `--contains` missing-item check. |

---

## CI Integration Tips

- **Use `typeprobe/testing` in test suites**: every `expectType` and `inferredCompletions` call in a run shares one warm TS7 session (auto-`unref()`'d on exit) and an mtime-checked TS6 program cache per `tsconfig.json`.
- **Batch CLI invocations in shell gates**: pass multiple packages or files to one `typeprobe audit pkgA pkgB --readable --cost` call instead of spawning a subprocess per file.
