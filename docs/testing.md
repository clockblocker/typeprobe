# Testing Library (`typeprobe/testing`)

`typeprobe/testing` ships clean `async` type-surface assertions for `bun:test` and Effect tests — no synchronous worker-thread (`Atomics.wait`) hacks, backed by a single shared idle-unref'd TS7 session per test process.

> **Portability Rule:** If the target repository does **not** already depend on `typeprobe` in `package.json`, do **not** add a local `file:` or path dependency just to write tests (it breaks `bun install` on CI and other machines). Instead, run the `typeprobe` CLI (`audit --readable --no-any --cost`, `hover --completions --contains ...`, `eval --completions --contains ...`) or `tsc --noEmit` in tests (guarding CLI tests on `typeprobe` being on `PATH`). When a repo *does* depend on `typeprobe`, inspect its exact exports with `typeprobe api typeprobe/testing` or `typeprobe api typeprobe`.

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

Every helper accepts `file: TestingFile` (`string | URL` — prefer `import.meta.url` or `new URL("./fixture.ts", import.meta.url)` so paths work regardless of working directory) and a `TypeTarget`:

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
| `full` | `true` | Untruncated types by default so snapshots catch nested drift. |
| `includeDocs` | `false` | Include JSDoc/TSDoc documentation in `inferredTypeInfo`. |
| `sortUnions` | `false` | Sort union members deterministically (`null`, `undefined` last). |

---

## Core Helpers

### `expectType(file, selector)`

Asserts one or more checks on a single target and returns `Promise<ExpectedType>` (`{ printed, metrics, cost? }`). Throws `TypeExpectationError` listing every failed check; on a single `printed` mismatch, sets `actual`, `expected`, and `showDiff: true` so test runners render a diff automatically.

| Check Option | Description |
| --- | --- |
| `printed` | Exact expected printed type string. |
| `readable` | `true` (default rules) or a custom `ReadabilityRules` object. |
| `noAny` | Fails if the printed type leaks `any` anywhere. |
| `maxChars` | Maximum printed character length. |
| `maxNodes` | Maximum structural AST/token node count. |
| `maxDepth` | Maximum bracket/generic nesting depth. |
| `maxInstantiations` | Maximum TS6 fresh-checker instantiations for this symbol. |
| `maxTypes` | Maximum TS6 fresh-checker created types for this symbol. |

### `expectTypes(file, selector)`

Batch-hovers an array of targets in one TS7 pass and optionally enforces a **combined single-checker group budget** (`maxInstantiations`, `maxTypes`) across the whole group, plus shared defaults (`project`, `full`, `sortUnions`, `readable`, `noAny`) that individual rows can override.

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

Returns `Promise<string[]>` containing every completion name TypeScript 7 offers at a cursor. Essential for guarding human autosuggest (such as open literal unions `"open" | "closed" | (string & {})`).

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
- `typeReadabilityIssues(printed, rules?)` — pure synchronous analyzer over any printed type string (uses TS7's scanner so string literals are never misread as type syntax).
- `computeTypeMetrics(printed)` — returns deterministic `{ chars, nodes, depth, unionMembers, intersections }`.
- `DEFAULT_UTILITY_TYPES` — exported list of default flagged unresolved utility types (`Omit`, `Pick`, `Partial`, `Required`, `Readonly`, `Exclude`, `Extract`, `NonNullable`, `ReturnType`, `Parameters`, `ConstructorParameters`, `InstanceType`, `Awaited`, `ThisParameterType`, `OmitThisParameter`).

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

Built-in exemptions prevent common false positives:

- **Autocomplete-preserving empty intersections**: `string & {}` and `number & {}` are never flagged as `object-intersection`.
- **Readonly broad-key dictionaries**: `Readonly<Record<K, V>>` where `K` is `string`, `number`, `symbol`, `PropertyKey`, or a union thereof (e.g. `Readonly<Record<string, string>>`) is exempt from `utility-type`, while `Readonly<User>`, `Readonly<Record<"a" | "b", string>>`, and nested `Readonly<Record<string, Omit<User, "id">>>` are still flagged.
- **Effect v4 `Data.TaggedError` shapes**: `YieldableError & { readonly _tag: "..."; } & Readonly<{ ... }>` generated by `Data.TaggedError` is exempt from both `object-intersection` and `utility-type` on its outer wrapper, while real leaks nested inside its payload fields (`Omit<User, "id">`, `User & { extra: string }`) or outside `Data.TaggedError` are still flagged.
- **Deferred generic parameters**: `Omit<T, "id">` inside `<T>(x: T) => Omit<T, "id">` is exempt because `T` is an in-scope type parameter that TypeScript cannot resolve yet.
- **Allowlist**: pass `allow: ['string & { readonly __brand: "UserId"; }']` for intentional branded types.

---

## Fixture File Pattern (`declare const`)

Keep type-surface tests fast and free of runtime side effects by putting cursor and type probes in a `.ts` fixture file using `declare const`:

```ts
// test/fixtures/status.fixture.ts
import type { Status } from "../../src/status.ts";

export declare const statusValue: Status;
declare const probe: Status;
// Cursor after the opening quote for inferredCompletions:
const _completionProbe: Status = "";
```

Because nothing in the fixture needs to execute at runtime, `bun:test` never imports it — `typeprobe/testing` reads it statically through TS7.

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

Key fields on `AuditOutput` (verify any field via `typeprobe api typeprobe AuditOutput AuditFile AuditSymbol`):

- `output.passed` (`boolean`), `output.violations` (`readonly AuditViolation[]`), `output.files` (`readonly AuditFile[]`), `output.projectCost?`
- `output.files[i]`: `file`, `totals` (`{ symbols, issues, chars, nodes, maxDepth, maxUnion }`), `combinedCost?` (`{ instantiations, types }` — exported surface cost), `checkCost?` (`{ instantiations, types }` — body check cost), `symbols` (`readonly AuditSymbol[]`)
- `output.files[i].symbols[j]`: `name`, `kind`, `exported`, `line`, `column`, `definedIn?`, `signature`, `issues`, `metrics`, `cost?` (`{ instantiations, types }`)

---

## CI Integration Tips

- **Prefer in-process `typeprobe/testing` for test suites**: all `expectType` / `inferredCompletions` calls in a test run share one warm TS7 session (whose child process is automatically `unref()`'d on exit) and an mtime-checked TS6 program cache per `tsconfig.json`.
- **Batch CLI calls in CI**: if gating from shell scripts, pass multiple package directories or files to a single `typeprobe audit pkgA pkgB --readable --cost` invocation rather than spawning one subprocess per file.
