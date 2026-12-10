# Type-Craft Guide

Good TypeScript libraries are deep modules behind thin, readable interfaces: exported types stay flat, cheap to check, autocomplete-safe, and strictly verified without leaking internal complexity to consumers.

## Interface Patterns

### 1. Prefer `interface extends` over `&` Intersections

Object intersections (`A & { extra: string }`) stay unmerged in editor hovers and force TypeScript to re-evaluate structural merges at call sites. Extending an `interface` caches the type nominally by symbol and prints a flat hover.

```ts
// Avoid: unmerged intersection, repeated structural checks
export type AdminUser = User & {
	readonly permissions: readonly string[];
};

// Prefer: nominally cached, flat hover
export interface AdminUser extends User {
	readonly permissions: readonly string[];
}
```

### 2. Annotate Exported Schema & Factory Boundaries

Leaving schema combinators (`effect/Schema`, Zod, Valibot) or builder chains inferred pushes recursive expansions into hovers, `.d.ts` output, and every importer's `surface` cost. Declare a plain domain `interface` and annotate the exported boundary to terminate inference at the module edge.

```ts
export interface RepoMeta {
	readonly id: string;
	readonly defaultBranch: string;
	readonly labels: Readonly<Record<string, string>>;
}

export const RepoMetaSchema: Schema.Decoder<RepoMeta> = Schema.Struct({
	id: Schema.String,
	defaultBranch: Schema.String,
	labels: Schema.Record(Schema.String, Schema.String),
});
```

### 3. Preserve Open-Union Autocomplete (`string & {}`)

A union like `"open" | "closed" | string` widens immediately to `string`, erasing editor suggestions. Intersecting `string & {}` keeps literals visible while accepting any string; avoid `Exclude` workarounds, because `Exclude<IssueState, string & {}>` collapses to `never` and `Exclude<string, "open">` simplifies straight back to `string`.

```ts
export type IssueState = "open" | "closed" | (string & {});
```

```bash
typeprobe eval --completions --contains open,closed <<'EOF'
import type { IssueState } from "./src/types.ts";
const state: IssueState = "/*|*/";
EOF
```

In test suites, use `inferredCompletions` from [`typeprobe/testing`](./testing.md) to lock cursor suggestions directly.

### 4. Keep `--cost` Honest (No Unchecked Casts)

Casting with `as unknown as Schema.Codec<Foo>`, widening helpers to `Record<string, AnySchema>`, or disconnecting hand-written interfaces from runtime schemas zeroes `--cost` by turning off typechecking. When a schema library's full generic hierarchy is genuinely hot, wrap it in a thin structural interface that still checks every field name, optionality, and value type against `T`:

```ts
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
export declare function defineStruct<T extends object>(fields: FieldShape<T>): CodecLike<T>;

export const IssueSchema: CodecLike<Issue> = defineStruct<Issue>({
	id: stringCodec,
	state: literalCodec("OPEN", "CLOSED"),
	author: UserSchema,
});
```

Compare competing wrapper candidates with `typeprobe eval --cost --no-any` before touching codegen.

### 5. Keep Generic Constraints Clean & Pivot on `TS2590`

Widening a generic constraint with a sentinel (`L extends Language | typeof All`) and branching on conditionals breaks covariant assignability for downstream `<L extends SubUnion>` callers, triggering `TS2590` or checker timeouts. Keep constraints on the domain union with indexed access, probe a downstream generic caller with `eval`, and simplify the representation immediately if you hit `TS2590` or a timeout.

```ts
// Avoid: sentinel constraint + conditional dispatch breaks generic assignability
declare const All: unique symbol;
export type EntryBad<L extends Language | typeof All = typeof All> =
	[L] extends [typeof All] ? AllEntries : EntryFor<L>;

// Prefer: clean constraint preserves covariant assignability for <L extends SubUnion>
export type Entry<L extends Language = Language> = EntryMap[L];
```

```bash
typeprobe eval --cost -p tsconfig.json <<'EOF'
import type { Entry, SubLanguage } from "./src/types.ts";
export declare function consume<L extends SubLanguage>(e: Entry<L>): Entry;
EOF
```

### 6. Stopping Rules

Stop optimizing once all three hold:

- `0` readability issues
- `< 1,000` exported `surface` instantiations per module
- Fast whole-repo `tsc --noEmit`

Every importer pays `surface` cost while only the defining file pays `check` cost, so only tune `check` cost when it flags runaway recursion (`--max-check-instantiations`).

Don't annotate unused or low-fan-in generated exports just to chase isolated `audit --cost` scores — explicit annotations turn lazy/skipped inference into eager structural assignability checks at definition time and can regress whole-project check cost. Always verify compile-time wins with uninstrumented `tsc --noEmit --extendedDiagnostics` wall time and instantiations.

## Verification Patterns

### 3-Layer Consumer Hover Probe

Module audits catch static signature leaks, while generic helpers returning `T & ...` or `Omit<S, ...>` only surface at call sites. Probe exports, concrete instantiations, and generic calls in one in-memory `typeprobe eval --file` pass:

```bash
typeprobe eval --file packages/my-lib/tests/types/consumer-probe.ts -p packages/my-lib/tsconfig.json --readable --no-any --cost <<'EOF'
import { createView, formatEntry } from "../../src/index.js";
import type { Entry, Reading } from "../../src/types.js";
// 1. Exported values & signatures
export const v_createView = createView;
export const v_formatEntry = formatEntry;
// 2. Concrete type instantiations
export declare const d_entry: Entry<"de", "NOUN">;
export declare const d_reading: Reading<"de", "NOUN">;
// 3. Concrete generic call sites
export const c_view = createView(d_entry);
export const c_formatted = formatEntry(d_reading);
EOF
```

### Miniature Compatibility Matrix

Before rewriting codegen or large type maps, test candidate encodings against a 3-route miniature in ~1s to verify sub-union widening, contravariant callbacks, and `@ts-expect-error` rejection:

```bash
typeprobe eval --cost --readable -p tsconfig.json <<'EOF'
interface DeNoun { readonly lang: "de"; readonly kind: "NOUN"; readonly gender: "m" | "f" | "n" }
interface DeVerb { readonly lang: "de"; readonly kind: "VERB"; readonly separable: boolean }
interface EnNoun { readonly lang: "en"; readonly kind: "NOUN"; readonly countable: boolean }
type LemmaMap = { de: { NOUN: DeNoun; VERB: DeVerb }; en: { NOUN: EnNoun } };
type Lang = keyof LemmaMap;
type Lemma<L extends Lang = Lang> = { [K in L]: LemmaMap[K][keyof LemmaMap[K]] }[L];
type Reading<L extends Lang = Lang> = { readonly lemma: Lemma<L>; readonly sense: string };

export function widen<L extends "de">(r: Reading<L>): Reading { return r; }
export declare function acceptDe(cb: (item: Lemma<"de">) => void): void;
export const ok = acceptDe((item: Lemma) => item.lang);
// @ts-expect-error — invalid key must stay rejected
export type InvalidLang = Lemma<"fr">;
EOF
```

## Monorepo & CI

### Workspace Packages & `@effect/tsgo`

- **Conditional exports**: passing a package directory or `package.json` to `typeprobe audit` resolves each `exports` subpath once, preferring source conditions (`source`, `bun`, `development`) over `dist/*.d.ts` so audits check source directly.
- **Project compiler & `@effect/tsgo`**: `typeprobe` automatically resolves the target project's own `node_modules/typescript` first, picking up `@effect/tsgo` patches and `tsconfig.json` `customConditions` identically to `tsc`.

### CI Gate

```json
{
	"scripts": {
		"typecheck": "tsc --noEmit",
		"audit:types": "typeprobe audit packages/core packages/schema --readable --no-any --cost --max-total-instantiations 10000",
		"diff:types": "typeprobe diff origin/main --fail-on-regressions",
		"validate": "bun run typecheck && bun run audit:types && bun test"
	}
}
```

For coding agents, run `typeprobe guide --agents-md` to generate the `AGENTS.md` snippet.
