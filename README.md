<p align="center">
  <img src="./typeprobe-logo.svg" alt="typeprobe" width="84" />
</p>

# typeprobe

**Inspect, benchmark, and gate TypeScript exported type surfaces — built on TypeScript 7.**

`tsc --noEmit` proves code compiles, but stays blind while exported types turn into 40 KB hover walls, recursion collapses silently leak `any`, autocomplete breaks, and instantiation counts explode — leaving humans and coding agents grepping `node_modules/**/*.d.ts` or writing throwaway compiler scripts.

**Docs:** **[https://clockblocker.github.io/typeprobe/](https://clockblocker.github.io/typeprobe/)** · [CLI Reference](./docs/cli.md) · [Testing Library](./docs/testing.md) · [Benchmarks & Field Notes](./docs/benchmarks.md) · [Type-Craft Guide](./docs/type-craft.md) · [Architecture](./docs/architecture.md)

---

## What It Catches

On a real Effect v4 GraphQL schema module (`src/generated/github-schemas.ts`, 207 exports), `tsc --noEmit` passed with zero errors. One `typeprobe` command exposed both a 39 KB hover wall and a silent `any` leak:

```bash
typeprobe audit src/generated/github-schemas.ts --readable --no-any --cost
```

**Before (Baseline — `tsc --noEmit` passed, `65,986` surface inst · `max-depth 37` · `1` silent `any` leak):**

```ts
// GitHubOperationDataSchemas — 39,627 chars · 24,075 inst · depth 37
const GitHubOperationDataSchemas: S.Struct<{
  readonly GetPRChecks: S.Struct<{ readonly repository: S.Struct<{
    readonly pullRequest: S.Struct<{ /* ... 39,400+ chars ... */ }>
  }> }>;
  /* ... */
}>
// Flagged by --no-any: ! [any-leak] GetPRChecksData leaks `any`
```

**After (Boundary-annotated schemas — `55` surface inst `-99.92%` · `0` issues · `0` `any`):**

```ts
// GitHubOperationDataSchemas — 28 chars · 0 inst · depth 0
const GitHubOperationDataSchemas: GitHubOperationDataSchemaMap
```

One command surfaces exported `surface` cost alongside implementation `check` cost, flags silent `any` leaks, and verifies the whole module instead of the handful of symbols you remembered to hover.

---

## 30-Second Quick Start

Build the standalone binary once and put `dist/typeprobe` (or `dist/typeprobe.exe`) on your `PATH`. It runs against any TypeScript repository with **zero `package.json` changes**:

```bash
git clone https://github.com/clockblocker/typeprobe.git
cd typeprobe
bun install && bun run build
# Add dist/typeprobe (or dist/typeprobe.exe) to your PATH
```

Try it immediately on any TypeScript repo:

```bash
# 1. Audit a package or file for hover walls, silent `any` leaks, and instantiation cost
typeprobe audit src --readable --no-any --cost

# 2. Benchmark a type change in memory via stdin (isolated by default, zero scratch files)
echo 'import * as S from "effect/Schema"; export const User = S.Struct({ id: S.String })' | typeprobe eval -p tsconfig.json --cost --no-any

# 3. Inspect an installed package's exports without grepping node_modules/**/*.d.ts
typeprobe api effect/Schema Codec Decoder Struct.Fields -p tsconfig.json

# 4. Catch exported type regressions or new `any` leaks before committing
typeprobe diff origin/main --fail-on-regressions
```

---

## The 7 Commands

All commands share `-p, --project <tsconfig>`, `-f, --format compact|json`, and a built-in `--timeout <seconds>` watchdog (`20s` for `eval`/`hover`/`api`, `60s` for `audit`/`diff`, `120s` for `trace`). See the [CLI Reference](./docs/cli.md) for every flag and smart default.

| Command | Purpose |
| --- | --- |
| [`typeprobe audit`](./docs/cli.md#typeprobe-audit) | Audit files, barrels, and `package.json` exports for hover readability, silent `any` leaks, and `surface` + `check` (`own + imported`) instantiation budgets. |
| [`typeprobe diff`](./docs/cli.md#typeprobe-diff) | Semantically diff exported type surfaces against any git ref in memory without touching your working tree. |
| [`typeprobe hover`](./docs/cli.md#typeprobe-hover) | Inspect hover signatures, VS Code LSP tooltips (`--verbosity 0\|1\|2`), structural metrics, readability checks, or cursor completions in one warm TS7 session. |
| [`typeprobe api`](./docs/cli.md#typeprobe-api) | Query TS7-resolved exports and own members of installed packages, workspace packages, or local modules with `--grep` filtering. |
| [`typeprobe eval`](./docs/cli.md#typeprobe-eval) | Type-check, A/B-benchmark (`--cost`), or lock `/*\|*/` cursor completions on an in-memory snippet (via stdin or virtual `--file <path>`) inside your project's `tsconfig.json`. |
| [`typeprobe trace`](./docs/cli.md#typeprobe-trace) | Profile whole-project TS7 check time (`--generateTrace`) into directory rollups, slowest files, hot `file:line:col` expressions with source snippets, and depth-limit warnings. |
| [`typeprobe guide`](./docs/cli.md#typeprobe-guide) | Print the CLI cheat sheet, `typeprobe/testing` reference (`--testing`), or drop-in `AGENTS.md` snippet (`--agents-md`). |

---

## Evidence & ROI

In a blinded 4-arm A/B evaluation on `better-gh` (refactoring Effect v4 GraphQL schema codegen across 207 exported symbols and replacing 44 `any` normalizers in `GitHubClient.ts` — identical model, starting commit, and task prompt except one line noting `typeprobe` was on `PATH`):

| Outcome | Baseline | Control A (no `typeprobe`) | Treatment D (`v5.1` + Type-Craft) |
| --- | --- | --- | --- |
| Exported `surface` inst | `65,986` | `147` | **`55` (`-99.92%`)** |
| Body `check` inst | `39,295` | `9,141` *(erased via unchecked casts)* | `25,028` *(strict, zero casts, +4 ops & +6 fragments)* |
| `GitHubOperationDataSchemas` | `39,627c` / `24,075` inst / d37 | — | **`28c` / `0` inst / d0** |
| Silent `any` (`GetPRChecksData`) | Present (`1`) | **Missed** | **Caught (`0` issues / `0` `any`)** |
| Scratch `.ts` files / `Schema.d.ts` reads | — | `29` files / `4+3g` reads | **`0` files / `0` reads** |

**Honest caveats & Case Study 2 (`texteater`):** Wall time was not faster on either benchmark (`25m 34s` vs. `29m 06s` on `better-gh`; `36m 54s` vs. `41m 53s` on `texteater`). On our second clean blinded A/B (`texteater`, a 137-route generated unit type algebra across 5 packages), both arms cut `tsc` instantiations `-75%` (`15.62M → 3.88M` / `3.90M`), while Treatment B ran `8.2%` faster sequentially (`51.49s` vs. `56.08s`, `dumdict` `2.0×` faster), cut `UnitRoute` (`768c` truncated / `10,386c` full → `70c`) and `v1` expanded hovers (`-32%` to `-49%`), and wrote `0` scratch files vs. Control A's `13` hand-rolled probe scripts (`84.3 KB`) — while Control A's upfront 4-route matrix and 3-layer consumer probe beat Treatment B on wall time and `syncretism.ts`, directly driving our v5 generic-return `Omit`/`Pick`, `--verbosity`, and `eval --file` improvements. See **[Benchmarks & Field Notes](./docs/benchmarks.md)** for full numbers on both [`better-gh`](./docs/benchmarks.md#case-study-1-better-gh-effect-v4-graphql-schema-codegen-client-wiring) and [`texteater`](./docs/benchmarks.md#case-study-2-texteater-137-route-generated-unit-type-algebra).

---

## Using with Coding Agents

Run `typeprobe guide --agents-md` and drop the 3-line output into `AGENTS.md`:

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files or raw `tsc`.
- Use `typeprobe audit <dir|file> --readable --no-any --cost` and `typeprobe diff HEAD --fail-on-regressions` to catch silent `any` leaks, hover walls, and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```

That gives coding agents a tight 4-step loop: **`api`** (lookup dependency types without `.d.ts` reads) → **`eval`** (benchmark designs and `/*|*/` completions in stdin) → **`audit`** (verify the whole exported surface) → **`diff`** (confirm zero regressions before finishing).

---

## Testing Library (`typeprobe/testing`)

Use the standalone CLI on `PATH` when you want zero repo dependencies in CI or local workflows. When you want type, readability, instantiation, and autocomplete assertions inside `bun:test` or Vitest, install `typeprobe` and import `typeprobe/testing` (backed by one shared, idle-`unref()`'d TS7 session):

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

Effect v4 users can also consume `Typeprobe` and `TypeprobeLive` directly from `"typeprobe"`. See [Testing Library](./docs/testing.md).

---

## When You Need It (and When You Don't)

- **Skip it** for plain application code where `tsc --noEmit` is already fast and few other modules import your types.
- **Use it** for shared libraries, SDKs, Effect/Zod/Valibot schema modules, GraphQL/OpenAPI codegen, and complex generic type algebras where hover bloat, silent widening, or instantiation spikes hurt consumers.
- **Use it with coding agents** whenever an agent is refactoring typed libraries or schemas — it replaces `.d.ts` grep loops and throwaway probe scripts with fast, bounded, deterministic checks.

## Division of Labor

`typeprobe` complements your compiler and linter rather than replacing them:

| Tool | Responsibility |
| --- | --- |
| `tsgo` / `tsc --noEmit` + `@effect/tsgo` + linters | Whole-repo typechecking, Effect rules, and style/lint rules |
| `knip` / `dependency-cruiser` | Dead exports, unused dependencies, and module boundaries |
| **`typeprobe`** | Exported hover readability, silent `any` leaks, completion locks, PR type drift, `surface` + `check` cost budgets, package API lookup, and in-memory snippet evaluation |

---

## Documentation

- **[CLI Reference](./docs/cli.md)** — commands, flags, smart defaults, exit codes, and compact vs JSON schemas.
- **[Testing Library (`typeprobe/testing`)](./docs/testing.md)** — async test assertions, cursor completion locks, readability rules, and Effect v4 service usage.
- **[Benchmarks & Field Notes](./docs/benchmarks.md)** — blinded A/B protocol, verified `better-gh` and `texteater` case studies, honest tradeoffs, and failure modes that shaped v5.
- **[Type-Craft & Monorepo Guide](./docs/type-craft.md)** — practical type-authoring rules, `CodecLike` wrappers, Bun workspaces, `@effect/tsgo`, and CI wiring.
- **[Architecture & Compiler Model](./docs/architecture.md)** — TS7 virtual FS overlays, binary resolution order, lazy TS6 cost worker, and single-binary compilation.

## Contributing

```bash
bun install
bun run typecheck    # TS 7.0.2 tsc --noEmit
bun run lint         # Biome check
bun test             # unit + CLI + compiled-binary tests
bun run docs:build   # builds static docs site into site/ and validates links
bun run build        # compiles standalone dist/typeprobe(.exe)
```
