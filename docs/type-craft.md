# Type-Craft & Monorepo Guide

Six type-authoring and stopping rules distilled from Effect v4 and Bun monorepo audits, followed by monorepo and CI wiring.

## The 6 Type-Craft & Stopping Rules

### 1. Prefer `interface extends` over `&` Intersections

**Problem:** Object intersections (`A & { extra: string }`) stay unmerged in hovers and force TypeScript to re-evaluate structural intersections at call sites.

**Pattern:** Extend an `interface` instead of intersecting object types:

```ts
// Avoid: noisy intersection hover, repeated structural merges
export type AdminUser = User & {
	readonly permissions: readonly string[];
};

// Prefer: nominally cached, clean hover
export interface AdminUser extends User {
	readonly permissions: readonly string[];
}
```

**Why it works:** TypeScript caches interfaces nominally by symbol and prints flat, readable hovers for every consumer.

### 2. Annotate Exported Schema & Factory Boundaries

**Problem:** Leaving complex schema combinators (`effect/Schema`, Zod, Valibot) or builder chains inferred pushes recursive structural expansions into hovers, `.d.ts` files, and every downstream importer.

**Pattern:** Declare a plain domain `interface` and annotate the exported schema with `Schema.Decoder<T>` (or your library's boundary interface):

```ts
export interface RepoMeta {
	readonly id: string;
	readonly nameWithOwner: string;
	readonly defaultBranch: string;
	readonly labels: Readonly<Record<string, string>>;
}

// Stops downstream importers from paying for recursive Struct/Codec inference
export const RepoMetaSchema: Schema.Decoder<RepoMeta> = Schema.Struct({
	id: Schema.String,
	nameWithOwner: Schema.String,
	defaultBranch: Schema.String,
	labels: Schema.Record(Schema.String, Schema.String),
});
```

**Why it works:** The explicit annotation terminates recursive inference at the module boundary, keeping `.d.ts` output tiny and collapsing downstream `surface` instantiations.

### 3. Open Literal Unions: `"a" | "b" | (string & {})` + Completion Locks

**Problem:** A union like `"open" | "closed" | string` widens immediately to `string`, erasing editor autocomplete. Workarounds built on `Exclude` compile cleanly while breaking silently.

**Pattern:** Intersect `string` with `{}` and lock editor autocomplete. Start with the zero-dependency CLI check (works in any repo, zero fixture files):

```ts
// Preserves autocomplete for "open" and "closed" while accepting any string
export type IssueState = "open" | "closed" | (string & {});
```

```bash
# Zero-dependency CLI check (works on any repo via /*|*/ marker or hover <file>:<line>:<col>)
typeprobe eval --completions --contains open,closed <<'EOF'
import type { IssueState } from "./src/types.ts";
const state: IssueState = "/*|*/";
EOF
```

Inside a test suite using [`typeprobe/testing`](./testing.md), you can also lock completions directly with `inferredCompletions`:

```ts
const suggestions = await inferredCompletions(fixture, {
	line: 5,
	text: 'const state: IssueState = "',
});
expect(suggestions).toContain("open");
expect(suggestions).toContain("closed");
```

**Why it works:** `string & {}` prevents TypeScript from absorbing the string literals into `string` during type reduction, while remaining assignable from any `string`. Avoid `Exclude` here: `Exclude<IssueState, string & {}>` distributes over the union and collapses to `never` (every literal extends `string & {}`), while `Exclude<string, "open">` simplifies straight back to `string`. Because `tsc --noEmit` cannot tell whether autocomplete survived a refactor, `--completions --contains` (or `inferredCompletions`) guards the actual cursor output.

### 4. Never Game `--cost` by Erasing Compile-Time Verification

**Problem:** You can drop `--cost` to zero with `as unknown as Schema.Codec<Foo>`, widening internal helpers to `Record<string, AnySchema>`, or duplicating disconnected runtime schemas and hand-written interfaces. All three erase typechecking and defeat TypeScript.

**Pattern:** Keep runtime definitions checked against a single domain interface. When Effect's full `Schema.Codec` generic hierarchy is genuinely hot inside a module with dozens of DTOs, wrap `Schema.Struct` in a thin structural interface (`CodecLike<out A>` + branded `OptionalCodec<out A>`) that still checks every field name, optionality, and value type against `T`:

```ts
/** Minimal structural codec interface that avoids full Effect Schema.Codec variance overhead. */
export interface CodecLike<out A> {
	readonly _A?: () => A;
	readonly decode: (input: unknown) => A;
}

declare const OptionalBrand: unique symbol;

export interface OptionalCodec<out A> extends CodecLike<A | undefined> {
	readonly [OptionalBrand]: true;
}

type FieldShape<T> = {
	readonly [K in keyof T]-?: undefined extends T[K]
		? OptionalCodec<Exclude<T[K], undefined>>
		: CodecLike<T[K]>;
};

// Statically checks every field name, optionality, and type of T against the runtime field codecs
export declare function defineStruct<T extends object>(fields: FieldShape<T>): CodecLike<T>;

// Every exported schema stays cast-free and collapses to one line on hover
export const IssueSchema: CodecLike<Issue> = defineStruct<Issue>({
	id: stringCodec,
	state: literalCodec("OPEN", "CLOSED"),
	author: UserSchema,
});
```

**Design before codegen:** Before rewriting a schema generator, pipe two candidate wrappers into `typeprobe eval --cost --no-any` to compare their `surface` and `check` instantiations in seconds without touching the repo.

**Why it works:** Every schema field stays strictly checked against `T`, without paying full `Schema.Codec` variance overhead on every property. In our blinded `better-gh` Effect v4 GraphQL benchmark, this pattern cut exported `surface` cost from `65,986` to `55` instantiations (`-99.92%`) while keeping strict field checking with zero casts (see [Benchmarks & Field Notes](./benchmarks.md#case-study-1-better-gh-effect-v4-graphql-schema-codegen-client-wiring)).

### 5. Preserve Clean Generic Constraints & Pivot Fast on `TS2590` / Timeout

**Problem:** Chasing `0`-instantiation toy scores on `eval --cost` can tempt you into widening public generic constraints with sentinel types (`unique symbol`, e.g. `L extends Language | All = All`) or layering conditional dispatch branches (`[L] extends [All] ? ... : ...`). Those patterns pass isolated concrete checks while breaking TypeScript's covariant and lazy assignability shortcuts for downstream generic callers (`<L extends SubUnion>`), triggering `TS2590` (*Expression produces a union type that is too complex to represent*) or type-checker hangs in real codebases.

**Pattern:** Keep public generic constraints clean (`L extends Language = Language`), verify every candidate against a real downstream generic call site with `typeprobe eval -p tsconfig.json` (and for generic helper functions returning `T & ...` or `Omit<S, ...>`, verify a concrete call site with `typeprobe eval --readable` so callers see flat hovers), and if you hit `TS2590` or a timeout, simplify the underlying type representation rather than stacking conditional workarounds:

```ts
// Avoid: sentinel constraint + conditional dispatch breaks generic assignability shortcuts
declare const All: unique symbol;
export type EntryBad<L extends Language | typeof All = typeof All> =
	[L] extends [typeof All] ? AllEntries : EntryFor<L>;

// Prefer: clean generic constraint that preserves covariant assignability for <L extends SubUnion>
export type Entry<L extends Language = Language> = EntryMap[L];
```

```bash
# Always probe a real downstream generic caller, not just a concrete literal call
typeprobe eval --cost -p tsconfig.json <<'EOF'
import type { Entry, SubLanguage } from "./src/types.ts";
export declare function consume<L extends SubLanguage>(e: Entry<L>): Entry;
EOF
```

**Why it works:** When a generic parameter stays constrained to the real domain union without sentinel branches, TypeScript can relate `Entry<L>` to `Entry<Language>` lazily via constraint variance instead of distributing and cross-multiplying every branch. Treating `TS2590` or a `TimeoutError` as a signal to simplify prevents sunk-cost loops on doomed conditional encodings (see [Field Notes](./benchmarks.md#2-chasing-0-instantiation-toy-eval-scores-with-sentinel-generics-ts2590-checker-hangs)).

### 6. Stopping Rules

**Problem:** Chasing ever-lower instantiation numbers wastes time after real ergonomics and check latency are already healthy. This matters especially for coding agents, which can burn 10+ turns chasing `check` cost from `17k` down to `14k` after `surface` is already `< 1k` and readability issues are `0`.

**Pattern:** Stop optimizing once all three hold:

- **Readability issues = `0`**
- **Exported `surface` cost** is under `1,000` instantiations per module
- **Whole-repo `tsc --noEmit`** check time is fast

**Why it works:** Every downstream importer pays `surface` cost; only the defining module pays `check` cost. Only tune `check` cost when it signals a runaway recursive type (`--max-check-instantiations`).

---

## Verification Patterns (`typeprobe eval`)

### 3-Layer Consumer Hover Probe

Auditing a module's declaration signatures catches most leaks, but some readability issues (like generic helpers returning `T & ...` or `Omit<S, ...>`) only materialize when a consumer actually instantiates types and invokes generic functions. Verify a library refactor in **one** `typeprobe eval --readable --cost` call spanning all 3 layers:

```bash
typeprobe eval --file packages/my-lib/tests/types/consumer-probe.ts -p packages/my-lib/tsconfig.json --readable --no-any --cost <<'EOF'
import { createView, formatEntry } from "../../src/index.js";
import type { Entry, Reading } from "../../src/types.js";

// Layer 1: Exported values & function signatures as consumers import them
export const v_createView = createView;
export const v_formatEntry = formatEntry;

// Layer 2: Concrete type instantiations (what hovers show on typed variables)
export declare const d_entry: Entry<"de", "NOUN">;
export declare const d_reading: Reading<"de", "NOUN">;

// Layer 3: Concrete generic function call sites (catches T & ... and Omit<S, ...> leaks)
export const c_view = createView(d_entry);
export const c_formatted = formatEntry(d_reading);
EOF
```

Placing the probe via `--file` resolves relative imports identically to a real test file without writing anything to disk.

### Miniature Compatibility Matrix

Before rewriting a code generator or complex generic type algebra (hundreds of routes/unions), test candidate representations against a **tiny 3–4 route miniature** plus real downstream generic callers in a single `typeprobe eval --cost --readable` snippet (~1s per candidate, zero temp files):

```bash
typeprobe eval --cost --readable -p tsconfig.json <<'EOF'
// Tiny 3-route miniature standing in for a 137-route generated map
interface DeNounLemma { readonly lang: "de"; readonly kind: "NOUN"; readonly gender: "m" | "f" | "n" }
interface DeVerbLemma { readonly lang: "de"; readonly kind: "VERB"; readonly separable: boolean }
interface EnNounLemma { readonly lang: "en"; readonly kind: "NOUN"; readonly countable: boolean }

type LemmaMap = { de: { NOUN: DeNounLemma; VERB: DeVerbLemma }; en: { NOUN: EnNounLemma } };
type Lang = keyof LemmaMap;
type Lemma<L extends Lang = Lang> = { [K in L]: LemmaMap[K][keyof LemmaMap[K]] }[L];
type Reading<L extends Lang = Lang> = { readonly lemma: Lemma<L>; readonly sense: string };

// 1. Sub-union generic assignability (catches sentinel-constraint breaks & TS2590)
export declare function widenReading<L extends "de">(r: Reading<L>): Reading;
export declare function toLemma<L extends Lang>(r: Reading<L>): Lemma<L>;

// 2. Contravariant callback compatibility
export declare function acceptHandler(cb: (item: Lemma) => void): void;
export const okHandler = acceptHandler((item: Lemma) => item.lang);

// 3. Negative type test (@ts-expect-error fails if widening accidentally accepts invalid keys)
// @ts-expect-error — "fr" is not a valid Lang
export type InvalidLang = Lemma<"fr">;
EOF
```

Compare two candidate encodings side-by-side in seconds before touching any codegen template. If a candidate fails sub-union assignability, hits `TS2590`, or times out on a 4-route miniature, pivot immediately instead of regenerating the full codebase.

---

## Monorepo Integration

### Bun Workspaces & Conditional `package.json` `exports`

Workspace packages (`packages/*`) often publish conditional entrypoints (`source`, `bun`, `convex`, `types`, `default`). Passing a package directory or `package.json` to `typeprobe audit` resolves **one deduplicated entrypoint per export subpath**, preferring source `.ts`/`.tsx` conditions over `dist/*.d.ts` (falling back to `types` `.d.ts` only when no source exists):

```bash
typeprobe audit packages/auth packages/billing --readable --no-any --cost --max-total-instantiations 10000
```

### `@effect/tsgo`-Patched TS7 Binaries

`typeprobe` resolves the **target project's own `node_modules/typescript`** before falling back to `PATH` or its bundled TS7 binary. When a monorepo patches `node_modules/typescript` in place with `@effect/tsgo` and configures `customConditions` (such as `["convex", "bun"]`) in `tsconfig.json`, `typeprobe` runs that exact patched compiler and resolves workspace imports identically to `tsc`.

### CI / Turborepo `validate` Gate

Wire `typeprobe` next to `tsc --noEmit` and your linter in `package.json`:

```json
{
	"scripts": {
		"typecheck": "tsc --noEmit",
		"lint": "oxlint",
		"audit:types": "typeprobe audit packages/core packages/schema --readable --no-any --cost --max-total-instantiations 10000",
		"diff:types": "typeprobe diff origin/main --fail-on-regressions",
		"validate": "bun run typecheck && bun run lint && bun run audit:types && bun test"
	}
}
```

### Drop-in `AGENTS.md` Snippet

Run `typeprobe guide --agents-md` to emit this 3-line block for coding-agent instructions:

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files or raw `tsc`.
- Use `typeprobe audit <dir|file> --readable --no-any --cost` and `typeprobe diff HEAD --fail-on-regressions` to catch silent `any` leaks, hover walls, and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```
