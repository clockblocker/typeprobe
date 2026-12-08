<p align="center">
  <img src="./typeprobe-logo.svg" alt="typeprobe" width="84" />
</p>

# typeprobe

**A TypeScript 7 type-surface toolkit for humans and coding agents.**

Benchmark type designs in memory, inspect package APIs without reading `.d.ts` walls, and catch hover explosions, silent `any` leaks, broken autocomplete, and runaway instantiations.

**Docs:** **[https://clockblocker.github.io/typeprobe/](https://clockblocker.github.io/typeprobe/)** · [CLI Reference](./docs/cli.md) · [Testing Library](./docs/testing.md) · [Type-Craft Guide](./docs/type-craft.md) · [Architecture](./docs/architecture.md)

---

## Why `typeprobe`?

`tsc --noEmit` proves a program compiles, but stays silent when an export turns into a 40–66 KB `Schema.Struct<...>` hover wall, a recursion-depth collapse silently leaks `any`, `"open" | "closed"` widens to `string`, open-union autocomplete breaks, or a single import triggers tens of thousands of type instantiations. For coding agents, it also eliminates throwing away turns grepping `node_modules/**/*.d.ts` (`api`) or creating scratch `.ts` probe files (`eval`).

| Tool | Responsibility |
| --- | --- |
| `tsgo` / `tsc --noEmit` + `@effect/tsgo` + `oxlint-tsgolint` | Whole-repo semantic correctness, Effect rules, linting |
| `knip` / `dependency-cruiser` | Dead exports, unused dependencies, module boundaries |
| **`typeprobe`** | Exported hover readability, completion locks, PR type drift, `surface` + `check` instantiation budgets, package API lookup, and in-memory snippet benchmarking |

### Measured Results

Measured on Effect v4 GraphQL schema modules and multi-package TypeScript workspaces:

| Metric | Before | After |
| --- | --- | --- |
| Exported `surface` instantiations | `65,986` | `200` (`-99.7%`) |
| Implementation `check` body instantiations | `39,295` | `17,249` (`-56.1%`, zero casts) |
| Hover & violation walls | `39,627c` / `1.35 MB` (548 leaks) | `26c` / one compact summary |
| Scratch `.ts` probe files created | `29` | `0` (`eval`) |
| Giant `node_modules/**/*.d.ts` grep loops | `4–5` | `0` (`api ... --grep`) |
| Silent recursion-depth `any` collapse | Accepted by `tsc --noEmit` | Flagged by `audit --no-any` |

## Install & Build

Put standalone `dist/typeprobe` (or `dist/typeprobe.exe`) on your `PATH` once — it runs against any TypeScript repo with **zero `package.json` dependency**:

```bash
bun install
bun run build        # compiles standalone dist/typeprobe(.exe)
bun run docs:build   # builds static 5-page docs site into site/
bun run typecheck    # TS 7.0.2 tsc --noEmit
bun run lint         # Biome check
bun test             # unit + CLI + compiled-binary tests
```

## CLI Commands

Shared flags on all commands: `-p, --project <tsconfig>`, `-f, --format compact|json` (untruncated `effect/Schema` JSON), and `--timeout <seconds>` (watchdog hard-killing hung TS7 & TS6 processes; default `20s` for `eval`/`hover`/`api`, `60s` for `audit`/`diff`, `0` = unlimited).

| Command | Purpose |
| --- | --- |
| `typeprobe api <specifier\|dir\|file> [symbol...]` | Explore TS7-resolved exports of installed packages (`effect/Schema` via isolated virtual tsconfig), workspace dirs, or local modules. Own members by default (capped safely when targeted; `--full` removes truncation), full AST headers, collapsed overloads, and `--grep <re>` filtering on listings *and* targeted symbol members. |
| `typeprobe eval [code]` | Type-check, A/B-benchmark (`--cost --readable --no-any --allow`), or lock `/*\|*/` cursor completions (`--completions --contains`) on a snippet in memory inside the project's real `tsconfig.json` & `node_modules` (fast single-file isolated mode by default; pass `--full-project` for unimported ambient `.d.ts`; auto-reads piped stdin). |
| `typeprobe audit <file\|dir\|package.json\|glob...>` | Audit exported types (or `--all`) across barrels (`export type`-aware) and deduplicated `package.json` `exports` (source `.ts` over `dist/*.d.ts`). Always reports readability issues & `any-leak` inline with separate `--readable` / `--no-any` gates, grouped/capped compact violations, >5-file clean-file collapsing, and shared-worker `surface` + `check` budgets (`--cost`). |
| `typeprobe diff [base-ref]` | Semantic diff of exported type surfaces (following barrel re-exports) against `base-ref` (default `HEAD`) in memory via TS7's virtual FS overlay — zero repo mutations. Reports readability & `any-leak` regressions (`--fail-on-regressions`, `--full`, `--max-chars`). |
| `typeprobe hover <target...>` | Inspect 1+ targets (`file:name`, `file:line:text`, `file:line:col`) untruncated in one warm TS7 session with structural metrics, inline readability/`any-leak` checks (`--readable`, `--no-any`, `--allow`, `--full`), or LSP cursor completions (`--completions` / `--cursor` / `--contains`). |
| `typeprobe guide` | Print the 6-command cheat sheet + Type-Craft stopping rules, copy-paste `typeprobe/testing` reference (`--testing`), or 3-line `AGENTS.md` snippet (`--agents-md`). |

### Examples

```bash
# Inspect package symbols or filter members with --grep (zero .d.ts reads)
typeprobe api effect/Schema Codec Decoder Struct Struct.Fields -p tsconfig.json
typeprobe api typescript/unstable/async Checker --grep "Export|Alias" -p tsconfig.json

# Fast single-file repro or A/B benchmark in memory via stdin (isolated by default, zero scratch .ts files, inherits tsconfig options)
echo 'import * as S from "effect/Schema"; export const x = S.Struct({ id: S.String })' | typeprobe eval -p tsconfig.json --cost --no-any

# Lock open-union autocomplete directly via CLI (zero fixture files)
echo 'type State = "OPEN" | "CLOSED" | (string & {}); const s: State = "/*|*/";' | typeprobe eval --completions --contains OPEN,CLOSED

# Audit a workspace package's deduplicated exports in CI
typeprobe audit packages/battery/auth --readable --no-any --cost --max-total-instantiations 10000

# Catch silent type widening, readability regressions, or new `any` leaks in a PR
typeprobe diff origin/main --fail-on-regressions
```

### Drop-in `AGENTS.md` Snippet

Run `typeprobe guide --agents-md` to print this 3-line block for coding agents:

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files or raw `tsc`.
- Use `typeprobe audit <dir|file> --readable --no-any --cost` and `typeprobe diff HEAD --fail-on-regressions` to catch silent `any` leaks, hover walls, and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```

## Testing Library (`typeprobe/testing`)

> **Portability Rule:** Never add a local `file:` or path dependency on `typeprobe` to a repo that does not already depend on it (it breaks `bun install` on CI). Use the standalone `typeprobe` CLI (`audit`, `hover --completions`, `eval --completions`) in external repos; import `typeprobe/testing` directly when `typeprobe` is already in `package.json`.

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
- Open literal unions: use `"a" | "b" | (string & {})` (verify autocomplete with CLI `eval --completions --contains a,b` / `hover --completions`, or `inferredCompletions`; never `Exclude`).
- Never game `--cost` by erasing compile-time verification (`as unknown as`, `Record<string, AnySchema>`) or duplicating disconnected types — keep runtime definitions statically checked against one source of truth (thin `CodecLike<out A>` wrappers when Effect's full `Schema.Codec` hierarchy is hot).
- Preserve clean generic constraints & pivot fast on `TS2590` / timeout: never widen public generic constraints with sentinel types (`unique symbol`, e.g. `L extends Language | All = All`) or layer conditional dispatch branches just to chase `0`-inst toy scores — that breaks TypeScript's covariant/lazy assignability shortcuts for downstream generic callers (`<L extends SubUnion>`). Always test a real downstream generic call site via `typeprobe eval -p tsconfig.json`, and if you hit `TS2590` or a timeout, simplify the representation rather than layering conditional workarounds.
- Stopping rule: once readability issues = `0`, `surface` cost is low (`<1k` inst/module), and `tsc` check time is fast, stop micro-optimizing `check` cost.

## Compiler Model

- **Primary engine (TS7+)**: resolves in 6 steps — `TYPEPROBE_TS_EXE` → target project's own `node_modules/typescript` (including `@effect/tsgo`-patched binaries & `customConditions`) → co-located `typeprobe-tsgo` / `tsgo` / `tsc` / `lib/tsc` → running-from-source `import.meta.url` `node_modules` → `tsgo` on `PATH` → build-time fallback.
- **Deterministic cost (`--cost` / `--max-instantiations`)**: lazily loads an isolated TS6 fresh-checker module (`src/core/cost-ts6.ts`) with 108 embedded gzipped `lib.*.d.ts` files and an `mtime`/`size`-validated program cache only when cost metrics are requested — zero startup cost otherwise. See [docs/architecture.md](./docs/architecture.md).
