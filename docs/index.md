# typeprobe

Inspect, benchmark, and gate TypeScript exported type surfaces — built on TypeScript 7.

`tsc --noEmit` proves code compiles, but stays blind while exported types turn into 40 KB hover walls, recursion collapses silently leak `any`, autocomplete breaks, and instantiation counts explode — leaving humans and coding agents grepping `node_modules/**/*.d.ts` or writing throwaway compiler scripts.

## Quick Start

Build the standalone binary once and put `dist/typeprobe` (or `dist/typeprobe.exe`) on your `PATH`. It runs against any TypeScript repository with **zero `package.json` changes**:

```bash
git clone https://github.com/clockblocker/typeprobe.git
cd typeprobe
bun install && bun run build
# Add dist/typeprobe (or dist/typeprobe.exe) to your PATH
```

Try it immediately on any TypeScript repository:

```bash
# 1. Audit a package or file for hover walls, silent `any` leaks, and instantiation cost
typeprobe audit src --readable --no-any --cost

# 2. A/B-benchmark a type design in memory via stdin (isolated by default, zero scratch files)
echo 'import * as S from "effect/Schema"; export const User = S.Struct({ id: S.String })' | typeprobe eval -p tsconfig.json --cost --no-any

# 3. Inspect an installed package's exports without grepping node_modules/**/*.d.ts
typeprobe api effect/Schema Codec Decoder Struct.Fields -p tsconfig.json

# 4. Catch exported type regressions or new `any` leaks before committing
typeprobe diff origin/main --fail-on-regressions
```

## The 7 Commands

All commands share `-p, --project <tsconfig>`, `-f, --format compact|json`, and a built-in `--timeout <seconds>` watchdog (`20s` for `eval`/`hover`/`api`, `60s` for `audit`/`diff`, `120s` for `trace`, `0` = unlimited).

| Command | Purpose |
| --- | --- |
| [`typeprobe audit`](./cli.md#typeprobe-audit) | Audit files, barrels (`export type`-aware), and deduplicated `package.json` exports for readability, silent `any` leaks (inline reporting with separate `--readable` / `--no-any` gates), and shared-worker `surface` + `check` (`own + imported`) budgets. |
| [`typeprobe eval`](./cli.md#typeprobe-eval) | Type-check, A/B-benchmark (`--cost --readable --no-any`), or lock `/*\|*/` cursor completions (`--completions --contains`) on an in-memory snippet via stdin or virtual `--file <path>` (fast single-file isolated mode by default; pass `--full-project` for unimported ambient `.d.ts`). |
| [`typeprobe api`](./cli.md#typeprobe-api) | Explore TS7-resolved exports of installed packages (isolated virtual tsconfig), workspace dirs, or local files — own members capped safely when targeted (`--grep` or `--full`), zero `.d.ts` grep loops. |
| [`typeprobe diff`](./cli.md#typeprobe-diff) | Semantically diff exported type surfaces (following barrel re-exports) against a git ref (`HEAD` by default) in memory via TS7 virtual FS overlays, flagging readability and `any-leak` regressions. |
| [`typeprobe hover`](./cli.md#typeprobe-hover) | Inspect one or more symbols, expressions, VS Code LSP tooltips (`--verbosity 0\|1\|2`), or cursor completions (`--completions --contains`) in one warm TS7 session, with inline metrics, readability, and `any-leak` checks. |
| [`typeprobe trace`](./cli.md#typeprobe-trace) | Profile whole-project TS7 check time (`--generateTrace`) into directory rollups, slowest files, hot `file:line:col` expressions with source snippets, depth-limit counters, and optional `--max-check-ms` CI gates. |
| [`typeprobe guide`](./cli.md#typeprobe-guide) | Print the 7-command cheat sheet and Type-Craft stopping rules, copy-paste `typeprobe/testing` reference (`--testing`), or 3-line `AGENTS.md` snippet (`--agents-md`). |

## Evidence & ROI

In a blinded 4-arm A/B evaluation on `better-gh` (refactoring Effect v4 GraphQL schema codegen across 207 exported symbols and replacing 44 `any` normalizers in `GitHubClient.ts` — identical model, starting commit, and prompt except one neutral line noting `typeprobe` was installed on `PATH`):

| Outcome | Baseline | Control A (no `typeprobe`) | Treatment D (`v5.1` + Type-Craft) |
| --- | --- | --- | --- |
| Exported `surface` inst | `65,986` | `147` | **`55` (`-99.92%`)** |
| Body `check` inst | `39,295` | `9,141` *(erased via unchecked casts)* | `25,028` *(strict, zero casts, +4 ops & +6 fragments)* |
| `GitHubOperationDataSchemas` | `39,627c` / `24,075` inst / d37 | — | **`28c` / `0` inst / d0** |
| Silent `any` (`GetPRChecksData`) | Present (`1`) | **Missed** | **Caught (`0` issues / `0` `any`)** |
| Scratch `.ts` files / `Schema.d.ts` reads | — | `29` files / `4+3g` reads | **`0` files / `0` reads** |

> **Honest scope & Case Study 2 (`texteater`):** Wall time was not faster on either study (`25m 34s` vs. `29m 06s` on `better-gh`; `36m 54s` vs. `41m 53s` on `texteater`). On `texteater` (137-route unit type algebra across 5 packages), both arms cut `tsc` instantiations `-75%` (`15.62M → 3.88M` / `3.90M`), while Treatment B ran `8.2%` faster sequentially (`51.49s` vs. `56.08s`, `dumdict` `2.0×` faster), shrank `UnitRoute` (`768c` truncated / `10,386c` full → `70c`) and `v1` expanded hovers (`-32%` to `-49%`), and wrote `0` scratch scripts vs. Control A's `13` (`84.3 KB`) — while Control A's wins on wall time and `syncretism.ts` directly drove v5's generic-return `Omit`/`Pick`, `--verbosity`, and `eval --file` improvements. Read both case studies and failure-mode field notes in [Benchmarks & Field Notes](./benchmarks.md).

## For Coding Agents

Run `typeprobe guide --agents-md` and paste the 3-line output into `AGENTS.md` (agents call `typeprobe guide` on demand when they need exact flags):

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files or raw `tsc`.
- Use `typeprobe audit <dir|file> --readable --no-any --cost` and `typeprobe diff HEAD --fail-on-regressions` to catch silent `any` leaks, hover walls, and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```

That locks coding agents into a tight 4-step workflow:

1. **`api`** — inspect dependency types without reading `node_modules/**/*.d.ts`.
2. **`eval --cost --no-any`** — A/B-benchmark candidate designs or `/*|*/` completions in stdin with zero scratch files.
3. **`audit --readable --no-any --cost`** — check the full exported surface for hover walls, silent `any` leaks, and `surface` + `check` budgets.
4. **`diff HEAD --fail-on-regressions`** — verify the change introduced no exported type regressions.

## When You Need It (and When You Don't)

- **Skip it** for plain application code where `tsc --noEmit` is already fast and few other modules import your types.
- **Use it** for shared libraries, SDKs, Effect/Zod/Valibot schema modules, GraphQL/OpenAPI codegen, and complex generic algebras where hover bloat, silent widening, or instantiation spikes hurt consumers.
- **Use it with coding agents** whenever an agent is refactoring typed libraries or schemas to eliminate `.d.ts` grep loops, throwaway probe files, and unchecked-cast shortcuts.

### Division of Labor

`typeprobe` complements your compiler and linter rather than replacing them:

| Tool | Responsibility |
| --- | --- |
| `tsgo` / `tsc --noEmit` + `@effect/tsgo` + linters | Whole-repo typechecking, Effect service/error rules, and lint rules |
| `knip` / `dependency-cruiser` | Dead exports, unused dependencies, and module boundary rules |
| **`typeprobe`** | Exported hover readability, silent `any` leaks, completion locks, PR type drift, `surface` + `check` instantiation budgets, package API lookup, and in-memory snippet evaluation |

## Documentation

- **[CLI Reference](./cli.md)** — commands, flags, smart defaults, exit codes, and compact vs JSON contracts.
- **[Testing Library (`typeprobe/testing`)](./testing.md)** — async test assertions, completion locks, readability rules, and Effect v4 `Typeprobe` service usage.
- **[Benchmarks & Field Notes](./benchmarks.md)** — blinded A/B protocol, verified `better-gh` and `texteater` case studies, honest tradeoffs, and failure modes that shaped v5.
- **[Type-Craft & Monorepo Guide](./type-craft.md)** — practical type-authoring rules, `CodecLike` wrappers, Bun workspaces, `@effect/tsgo`, and CI gates.
- **[Architecture & Compiler Model](./architecture.md)** — TS7 virtual FS overlays, binary resolution order, lazy TS6 cost worker, and single-binary compilation.
