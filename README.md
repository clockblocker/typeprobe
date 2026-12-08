<p align="center">
  <img src="./typeprobe-logo.webp" alt="typeprobe" width="84" />
</p>

# typeprobe v5

**TypeScript 7+ & Effect 4+ type-surface testguard CLI and async testing library** — audit hover readability, deterministic instantiation budgets, PR type drift, installed-package APIs, and in-project snippets.

**Docs:** **[https://clockblocker.github.io/typeprobe/](https://clockblocker.github.io/typeprobe/)** · [CLI Reference](./docs/cli.md) · [Testing Library](./docs/testing.md) · [Type-Craft Guide](./docs/type-craft.md) · [Architecture](./docs/architecture.md)

---

## Why `typeprobe`?

`tsc --noEmit` proves a program compiles, but stays silent when a refactor turns an exported hover into a 40 KB `Schema.Struct<...>` wall, leaks `Omit<User, "id">` or `User & { extra: number }`, widens `"open" | "closed"` to `string`, breaks editor autocomplete, or triggers tens of thousands of type instantiations per import.

| Tool | Responsibility |
| --- | --- |
| `tsgo` / `tsc --noEmit` + `@effect/tsgo` + `oxlint-tsgolint` | Whole-repo semantic correctness, Effect rules, linting |
| `knip` / `dependency-cruiser` | Dead exports, unused dependencies, module boundaries |
| **`typeprobe`** | Exported type-surface readability, hover & completion locks, PR type drift, deterministic `surface` + `check` instantiation budgets, package API lookup, snippet evaluation |

### Real Benchmark (`better-gh` Effect v4 GraphQL Schema)

| Metric | Baseline | After Type-Craft Pass |
| --- | --- | --- |
| Exported `surface` instantiations | `65,986` | `200` (`-99.7%`) |
| Implementation `check` body instantiations | `39,295` | `17,249` (strictly checked, zero casts) |
| Hover length | `39,627` chars | `26` chars |
| `Schema.d.ts` reads / scratch `.ts` files | Multiple | `0` / `0` (via `api` + `eval`) |

## Install & Build

```bash
bun install
bun run build        # compiles standalone dist/typeprobe(.exe)
bun run docs:build   # builds static 5-page docs site into site/
bun run typecheck    # TS 7.0.2 tsc --noEmit
bun run lint         # Biome check
bun test             # unit + CLI + compiled-binary tests
```

## CLI Commands

Shared flags on all commands: `-p, --project <tsconfig>` and `-f, --format compact|json` (untruncated `effect/Schema` JSON).

| Command | Purpose |
| --- | --- |
| `typeprobe audit <file\|dir\|package.json\|glob...>` | Audit exported types (or `--all`) — follows barrel re-exports (`export { ... } from`, `export * from`, `export * as Ns from`) with cycle protection & deduplication. Gates readability (`--readable`), `any` leaks (`--no-any`), printed size (`--max-type-chars`), complexity (`--max-nodes`, `--max-depth`), and TS6 instantiation budgets (`--cost`, `--max-instantiations`, `--max-types`, `--max-total-instantiations`, `--max-check-instantiations`). Defaults to `--top 30` with issues first, inline `[... \| 1,356c, d3]` size/depth metrics, `cost` tie-breaking by `chars` → `nodes` → `name`, and both `surface` + `check` body cost. |
| `typeprobe diff [base-ref]` | Semantic diff of exported type surfaces between `base-ref` (default `HEAD`) and the working tree in memory via TS7's virtual FS overlay — zero repo mutations. Pass `--fail-on-regressions` to exit `1` on new readability issues or `any` leaks. |
| `typeprobe hover <target...>` | Inspect 1 or many targets in one warm TS7 session (`<file>:<name>`, `<file>:<name>:<line>`, `<file>:<line>:<text>`, `<file>:<line>:<col>`). Always reports structural metrics and readability issues (`--readable` gates exit `1`). Pass `--completions [--cursor end\|start\|N] [--contains a,b]` to inspect or gate TS7 LSP cursor completions directly from the CLI. |
| `typeprobe api <specifier\|dir\|file> [symbol...]` | Explore TS7-resolved exports of installed packages (`effect/Schema`, `effect/cli`), package dirs, or local modules in ONE session. Full AST `<TypeParams>` + `extends` headers, own members by default (`--inherited` opt-in), merged facets, and >3-overload collapsing (`Codec.pipe --full` to expand). |
| `typeprobe eval [code]` | Type-check, inspect, or test cursor completions (`/*\|*/` marker + `--completions --contains a,b`) on a snippet in memory inside the project's real `tsconfig.json` & `node_modules` (auto-reads piped stdin, `-`, `--stdin`, or `--file <path>`). Exits `1` on diagnostics, `--readable`, or missing `--contains` failures. |
| `typeprobe guide` | Print the intent-driven agent cheat sheet + Type-Craft rules, copy-paste `typeprobe/testing` reference (`--testing`), or 3-line `AGENTS.md` snippet (`--agents-md`). |

### Examples

```bash
# Audit a workspace package's conditional exports in CI
typeprobe audit packages/battery/auth --readable --no-any --cost --max-total-instantiations 10000

# Catch silent type widening or readability regressions in a PR
typeprobe diff origin/main --fail-on-regressions

# Inspect multiple package symbols in one TS7 session without Pipeable.pipe overload walls
typeprobe api effect/Schema Codec Decoder Opaque Struct Struct.Fields -p tsconfig.json

# Evaluate a snippet via stdin inside the project's real tsconfig & node_modules
echo 'import * as S from "effect/Schema"; export const x = S.Struct({ id: S.String })' | typeprobe eval -p tsconfig.json

# Verify open-union autocomplete directly via CLI (no test file needed)
echo 'type State = "OPEN" | "CLOSED" | (string & {}); const s: State = "/*|*/";' | typeprobe eval --completions --contains OPEN,CLOSED
```

### Drop-in `AGENTS.md` Snippet

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval` (via stdin) to test type-level snippets inside the project's `tsconfig.json`.
- Use `typeprobe audit <dir|file> --readable --cost` and `typeprobe diff HEAD --fail-on-regressions` to guard exported type ergonomics and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags and `typeprobe/testing` helper signatures.
```

## Testing Library (`typeprobe/testing`)

Async helpers backed by a shared, idle-unref'd TS7 session (see [docs/testing.md](./docs/testing.md) or run `typeprobe guide --testing`):

```ts
import { expect, test } from "bun:test";
import {
	expectType,
	expectTypes,
	inferredCompletions,
	inferredTypeCost,
} from "typeprobe/testing";

test("exported types stay readable, autocomplete-safe, and cheap", async () => {
	const mod = new URL("../src/api.ts", import.meta.url);
	await expectType(mod, { name: "User", readable: true, noAny: true, maxInstantiations: 500 });
	await expectTypes(mod, { types: [{ name: "createUser" }, { name: "User" }], maxInstantiations: 2_000 });
	expect(await inferredCompletions(mod, { line: 12, text: 'status = "' })).toContain("open");
});
```

Effect v4 users can also consume `Typeprobe` and `TypeprobeLive` directly from `"typeprobe"`.

## Type-Craft & Stopping Rules

- Prefer `interface extends` over `&` intersections (cached nominally by TS, flat hovers).
- Annotate exported schema/factory boundaries (`export const X: Schema.Decoder<T>` / `Schema.Codec<T>`) to stop recursive inference and `.d.ts` bloat.
- Open literal unions: use `"a" | "b" | (string & {})` (verify autocomplete with `inferredCompletions`, never `Exclude`).
- Never game `--cost` by erasing compile-time verification (`as unknown as`, `Record<string, AnySchema>`) or duplicating disconnected types — keep runtime definitions statically checked against one source of truth (thin `CodecLike` / mapped wrappers if Effect's full `Schema.Codec` hierarchy is hot).
- Stopping rule: once readability issues = `0`, `surface` cost is low (`<1k` inst/module), and `tsc` check time is fast, stop micro-optimizing `check` cost.

## Compiler Model

- **Primary engine (TS7+)**: prefers the target project's own `node_modules/typescript` (including `@effect/tsgo`-patched binaries and workspace `customConditions` / conditional `package.json` `exports`) before falling back to co-located `typeprobe-tsgo`, `tsgo` on `PATH`, or bundled TS7. Override with `TYPEPROBE_TS_EXE`.
- **Deterministic cost (`--cost` / `--max-instantiations`)**: lazily loads an isolated TS6 fresh-checker module (`src/core/cost-ts6.ts`) with 108 embedded gzipped `lib.*.d.ts` files only when cost metrics are requested — zero startup cost otherwise. See [docs/architecture.md](./docs/architecture.md).
