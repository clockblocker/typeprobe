# typeprobe

TypeScript 7+ type-surface toolkit for humans and coding agents. Benchmark type designs in memory (`eval`), inspect package APIs without reading `.d.ts` walls (`api`), and catch hover explosions, silent `any` leaks, broken autocomplete, and runaway instantiations (`audit`, `diff`).

## What `typeprobe` Catches (and What Agents Stop Wasting Turns On)

`tsc --noEmit` proves that your code compiles. It stays silent when public types degrade — and it gives coding agents no fast way to inspect installed packages or benchmark type designs without polluting the working tree.

### What `tsc --noEmit` misses

- **Hover walls and unresolved wrappers**: exports that print as `Omit<User, "id">`, `User & { extra: number }`, `... 14 more ...`, or 40–66 KB recursive `Schema.Struct<...>` expansions.
- **Silent `any` leaks & literal widening**: recursion-depth collapses (`workflow: any`) that compile cleanly, or `"open" | "closed"` silently widening to `string`.
- **Broken editor autocomplete**: open literal unions written with `Exclude` tricks that typecheck while dropping literal suggestions at the cursor.
- **Instantiation bombs**: exported types (`surface`) or hidden initializer bodies (`check`) that trigger tens of thousands of type instantiations per import.

### What coding agents stop wasting turns on

- **Zero scratch `.ts` probe files (`typeprobe eval`)**: benchmark candidate type designs (`--cost --no-any`), verify variance, or test `/*|*/` cursor completions in memory inside the project's real `tsconfig.json` and `node_modules`.
- **Zero `node_modules/**/*.d.ts` grep loops (`typeprobe api`)**: query TS7-resolved package exports, own members, and `--grep` member filters in one compact call — without `Pipeable.pipe` overload walls.

## For Coding Agents (30-Second Setup)

**1. Install once on `PATH`:** put the standalone `typeprobe` (or `typeprobe.exe`) binary on your `PATH`. It runs against any TypeScript repo with **zero `package.json` changes and zero `file:` devDependencies**.

**2. Paste 3 lines into `AGENTS.md`:** run `typeprobe guide --agents-md` and drop the output into your repo's `AGENTS.md` (agents call `typeprobe guide` on demand when they need exact flags):

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files.
- Use `typeprobe audit <dir|file> --readable --no-any --cost` and `typeprobe diff HEAD --fail-on-regressions` to catch silent `any` leaks, hover walls, and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```

**3. Follow the 4-step loop:**

- **`api`** — inspect dependency types (`typeprobe api effect/Schema Codec Struct.Fields` or `--grep "Export|Alias"`).
- **`eval --cost --no-any`** — A/B-benchmark candidate type designs or `/*|*/` completions in stdin before editing source or codegen.
- **`audit --readable --no-any --cost`** — gate exports for readability, silent `any` leaks, and `surface` + `check` budgets.
- **`diff HEAD --fail-on-regressions`** — verify a PR or refactor introduced no exported type regressions.

## Empirical Results

Measured across controlled coding-agent runs on `better-gh` (Effect v4 GraphQL schemas), `texteater`, and `typeprobe` self-audits:

| Metric | Baseline | With `typeprobe` | Impact |
| --- | --- | --- | --- |
| Exported `surface` instantiations (`better-gh`) | `65,986` | `200` | `-99.7%` |
| Implementation `check` body instantiations | `39,295` | `17,249` | `-56.1%` (strictly checked, zero casts) |
| Hover & violation walls | `39,627c` / `1.35 MB` (548 leaks) | `26c` / one 35-line summary | `-99.9%` hover length |
| Scratch `.ts` probe files created | `29` files | `0` | Replaced by `typeprobe eval` |
| Giant `node_modules/**/*.d.ts` grep loops | `4–5` loops | `0` | Replaced by `typeprobe api ... --grep` |
| Silent recursion-depth `workflow: any` leak | Missed by control run | Caught by `audit --no-any` | Blocked before merge |

> **Honest positioning:** `typeprobe` delivers higher type-craft quality, zero silent `any` leaks, zero scratch/`.d.ts` churn, and measurable hover and instantiation budgets. It is not a claim to halve wall-clock coding time — it makes the types humans and agents ship measurably cleaner and safer.

> **Why both `surface` and `check` matter:** An explicit boundary annotation collapses `surface` cost for every downstream importer, while `check` cost still catches runaway initializer bodies without letting anyone cheat with `as unknown as`.

## The 6 Commands

| Command | Purpose |
| --- | --- |
| [`typeprobe api`](./cli.md#typeprobe-api) | Explore TS7-resolved exports of installed packages (`effect/Schema`), workspace directories, or local files — own members by default, with `--grep` filtering on both listings and targeted symbol members. |
| [`typeprobe eval`](./cli.md#typeprobe-eval) | Type-check, A/B-benchmark (`--cost --readable --no-any`), or test `/*\|*/` cursor completions (`--completions --contains`) on a snippet in memory using the project's real `tsconfig.json` and `node_modules`. |
| [`typeprobe audit`](./cli.md#typeprobe-audit) | Audit files, globs, barrels (`export type`-aware), and deduplicated `package.json` conditional exports (source `.ts` over `dist/*.d.ts`) for readability, silent `any` leaks, grouped/capped violations, and `surface` + `check` budgets. |
| [`typeprobe diff`](./cli.md#typeprobe-diff) | Diff exported type surfaces against a git ref (`HEAD` by default) in memory via TS7's virtual FS overlay with zero repo mutations. |
| [`typeprobe hover`](./cli.md#typeprobe-hover) | Inspect one or more symbols, expressions, or cursor completions (`--completions --contains`) in one warm TS7 session, with structural metrics and readability checks. |
| [`typeprobe guide`](./cli.md#typeprobe-guide) | Print the 6-command cheat sheet and Type-Craft stopping rules, a copy-paste `typeprobe/testing` reference (`--testing`), or the 3-line `AGENTS.md` snippet (`--agents-md`). |

## Division of Labor

`typeprobe` has a narrow job. Run it alongside your compiler and linter rather than replacing them:

| Tool | Responsibility |
| --- | --- |
| `tsgo` / `tsc --noEmit` + `@effect/tsgo` + `oxlint-tsgolint` | Whole-repo typechecking, Effect service/error rules, and lint rules |
| `knip` / `dependency-cruiser` | Dead exports, unused dependencies, and module boundary rules |
| **`typeprobe`** | Exported hover readability, completion locks, PR type drift, `surface` + `check` instantiation budgets, package API lookup, and in-memory snippet benchmarking |

## Quick Start

Install the standalone binary once on your `PATH` and run it against any TypeScript repository — no `package.json` dependency required:

```bash
# 1. Build the standalone binary once and put dist/typeprobe(.exe) on PATH
bun install
bun run build

# 2. Emit the 3-line AGENTS.md snippet for coding agents (or run `typeprobe guide`)
typeprobe guide --agents-md

# 3. Audit a package for hover walls, silent `any` leaks, and instantiation budgets
typeprobe audit packages/my-lib --readable --no-any --cost --max-total-instantiations 10000
```

## Documentation

- **[CLI Reference](./cli.md)** — commands, flags, smart defaults, and compact vs JSON contracts.
- **[Testing Library (`typeprobe/testing`)](./testing.md)** — async `bun:test` assertions, completion locks, readability rules, and direct Effect v4 `Typeprobe` service usage.
- **[Type-Craft & Monorepo Guide](./type-craft.md)** — the 5 type-craft & stopping rules, `CodecLike` wrappers, Bun workspaces, `@effect/tsgo`, and CI gates.
- **[Architecture & Compiler Model](./architecture.md)** — TS7 virtual FS overlays, 6-step binary resolution, lazy TS6 fresh-checker cost counting, and single-binary compilation.
