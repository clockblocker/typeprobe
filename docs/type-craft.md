# Type-Craft & Monorepo Guide

Practical TypeScript type-authoring patterns distilled from real-world Effect v4 and Bun monorepo audits, paired with clear stopping rules so you improve ergonomics without chasing vanity metrics.

## The 5 Type-Craft & Stopping Rules

### 1. Prefer `interface extends` over `&` Intersections

TypeScript caches interfaces nominally by symbol and prints flat, clean hovers. Object intersections (`A & { extra: string }`) re-evaluate structurally at call sites and clutter hovers.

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

### 2. Annotate Exported Schema & Factory Boundaries

Complex schema combinators (`effect/Schema`, Zod, Valibot) and builder chains recursively expand enormous structural types when left inferred. Exporting an explicit boundary annotation stops recursive inference from leaking across modules and keeps `.d.ts` files tiny.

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

### 3. Open Literal Unions: `"a" | "b" | (string & {})` + `inferredCompletions`

When an API accepts known string literals plus arbitrary custom strings, write `"a" | "b" | (string & {})` — never `Exclude` tricks:

```ts
// Preserves autocomplete for "open" and "closed" while accepting any string
export type IssueState = "open" | "closed" | (string & {});
```

**Why `Exclude` fails here:** `string & {}` is mutually assignable with `string`. Passing an open union through `Exclude<IssueState, string & {}>` distributes over the union, checks whether each member extends `string & {}` (every string literal does!), and collapses the result to `never` — or conversely, `Exclude<string, "open">` simplifies straight back to `string` and loses literal hints.

Because `tsc --noEmit` cannot tell whether `"open" | "closed" | (string & {})` still triggers editor autocomplete after a refactor, lock it with `inferredCompletions`:

```ts
const suggestions = await inferredCompletions(fixture, {
	line: 5,
	text: 'const state: IssueState = "',
});
expect(suggestions).toContain("open");
expect(suggestions).toContain("closed");
```

### 4. Never Game `--cost` by Erasing Compile-Time Verification

It is trivially easy to make `--cost` drop to zero by casting (`as unknown as Schema.Codec<Foo>`), widening internal helpers to `Record<string, AnySchema>`, or duplicating disconnected runtime schemas and hand-written interfaces. **Do not do that.** Erasing typechecking defeats the entire purpose of TypeScript.

Keep runtime definitions statically checked against one source of truth. When Effect's full `Schema.Codec` generic hierarchy is genuinely hot inside a large module with dozens of DTOs, use a thin structural wrapper (`CodecLike` + branded `OptionalCodec`) that still statically validates every field name, optionality, and value type against your domain interface:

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

// Statically checks every field of T against the runtime schema object
export function defineStruct<T extends object>(fields: FieldShape<T>): CodecLike<T> {
	/* ... */
	return { decode: (input) => input as T };
}
```

In our `better-gh` GraphQL schema study, this pattern kept every schema field strictly verified against the domain interfaces while dropping exported `surface` cost from `65,986` to `200` instantiations and body `check` cost from `39,295` to `17,249`.

### 5. Stopping Rules

Do not optimize type instantiation counts indefinitely:

- Once **readability issues = `0`**,
- **`surface` cost** is low (`< 1,000` instantiations per module), and
- whole-repo `tsc --noEmit` check time is fast,

**stop micro-optimizing `check` cost.** `surface` cost is paid by every downstream importer; `check` cost is paid once inside the defining module and only needs intervention when it indicates a runaway recursive type (`--max-check-instantiations`).

---

## Monorepo Integration

### Bun Workspaces & Conditional `package.json` `exports`

Workspace packages (such as `packages/*` or `battery/*`) often publish multiple conditional entrypoints (`convex`, `bun`, `types`, `default`). Passing a package directory or `package.json` to `typeprobe audit` discovers and audits every TypeScript export entrypoint automatically:

```bash
typeprobe audit packages/battery/auth packages/battery/billing --readable --no-any --cost --max-total-instantiations 10000
```

### `@effect/tsgo`-Patched TS7 Binaries

`typeprobe` always prefers the **target project's own `node_modules/typescript`** before falling back to `PATH` or bundled TS7. If your monorepo patches `node_modules/typescript` in-place with `@effect/tsgo` and sets `customConditions` (e.g. `["convex", "bun"]`) in `tsconfig.json`, `typeprobe` executes that exact patched compiler and resolves workspace imports identically to `tsc`.

### CI / Turborepo `validate` Gate

Combine `tsc --noEmit`, your linter, and `typeprobe` in your validation script:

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

Run `typeprobe guide --agents-md` to emit this concise snippet for repository agent instructions:

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval` (via stdin) to test type-level snippets inside the project's `tsconfig.json`.
- Use `typeprobe audit <dir|file> --readable --cost` and `typeprobe diff HEAD --fail-on-regressions` to guard exported type ergonomics and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags and `typeprobe/testing` helper signatures.
```
