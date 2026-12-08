# typeprobe v5

TypeScript 7+ & Effect 4+ type-surface testguard CLI and async testing library. Audit hover readability, deterministic instantiation budgets, PR type drift, installed-package APIs, and in-project snippets.

## What `typeprobe` Guards (and What `tsc --noEmit` Misses)

`tsc --noEmit` checks whether your code compiles. It does not fail when a refactor quietly degrades the type surface downstream consumers and editors actually see:

- **Hover walls and unresolved wrappers**: exported types that print as `Omit<User, "id">`, `User & { extra: number }`, `... 14 more ...`, or 40 KB recursive `Schema.Struct<...>` expansions.
- **Silent literal-union widening**: `"open" | "closed"` accidentally collapsing to `string` across a helper or schema boundary.
- **Broken editor autocomplete**: open literal unions written incorrectly (such as `Exclude` tricks) where TypeScript compiles cleanly but drops literal suggestions at the cursor.
- **Instantiation bombs**: exported surfaces or hidden initializer bodies that trigger tens of thousands of type instantiations per import.
- **Wasteful `.d.ts` grepping and scratch files**: coding agents reading megabytes of `node_modules/**/*.d.ts` or creating throwaway `.ts` files just to check an Effect or library signature.

## Division of Labor

`typeprobe` is deliberately narrow. Pair it with your existing compiler and linters rather than replacing them:

| Tool | Responsibility |
| --- | --- |
| `tsgo` / `tsc --noEmit` + `@effect/tsgo` + `oxlint-tsgolint` | Whole-repo semantic correctness, Effect service/error semantics, lint rules |
| `knip` / `dependency-cruiser` | Dead exports, unused dependencies, package and layer import boundaries |
| **`typeprobe`** | Exported type-surface readability, hover & completion locks, PR type drift, deterministic instantiation budgets (`surface` + `check`), package API lookup, snippet evaluation |

## Empirical Study: `better-gh` Effect v4 GraphQL Schema

Measured on an Effect v4 GraphQL schema module in `better-gh` using `typeprobe audit --readable --cost`, `typeprobe api`, and `typeprobe eval`:

| Metric | Baseline | After Type-Craft Pass | Change |
| --- | --- | --- | --- |
| Exported `surface` instantiations | `65,986` | `200` | `-99.7%` |
| Implementation `check` body instantiations | `39,295` | `17,249` | `-56.1%` (strictly checked, zero casts) |
| Printed hover length | `39,627` chars | `26` chars | `-99.9%` |
| `node_modules/**/Schema.d.ts` file reads | Multiple large reads | `0` | Replaced by `typeprobe api effect/Schema ...` |
| Temporary scratch `.ts` files created | Multiple files | `0` | Replaced by `typeprobe eval` |

> **Why both `surface` and `check` matter:** Adding an explicit boundary annotation collapses `surface` cost for every downstream importer, while `check` cost ensures you still catch runaway body instantiations without cheating via `as unknown as`.

## Quick Start

Install dependencies and build the standalone single-file binary:

```bash
bun install
bun run build          # builds standalone dist/typeprobe(.exe)
```

Place `dist/typeprobe` (or `dist/typeprobe.exe`) on your `PATH`, then print the built-in intent-driven cheat sheet:

```bash
typeprobe guide
```

Audit a package or file with readability, `any`-leak, and instantiation gates:

```bash
typeprobe audit packages/my-lib --readable --no-any --cost --max-total-instantiations 10000
```

## The 6 Commands

| Command | Purpose |
| --- | --- |
| [`typeprobe audit`](./cli.md#typeprobe-audit) | Audit exported types (files, globs, dirs, `package.json` conditional exports, and barrel re-exports) for readability, `any` leaks, inline size/depth metrics, and `surface` + `check` instantiation budgets. |
| [`typeprobe diff`](./cli.md#typeprobe-diff) | Semantic diff of exported type surfaces against a git ref (`HEAD` by default) in memory via TS7's virtual FS overlay — zero repo mutations. |
| [`typeprobe hover`](./cli.md#typeprobe-hover) | Inspect 1 or many symbol/expression targets (or `--completions` at cursor with `--contains` gating) in one warm TS7 session, always reporting structural metrics and readability issues. |
| [`typeprobe api`](./cli.md#typeprobe-api) | Explore TS7-resolved exports of installed packages (`effect/Schema`), workspace package dirs, or local files — own members by default, no `Pipeable.pipe` overload walls. |
| [`typeprobe eval`](./cli.md#typeprobe-eval) | Type-check, inspect, or test cursor completions (`/*\|*/` + `--completions --contains`) on a TypeScript snippet in memory inside the project's real `tsconfig.json` and `node_modules` (auto-reads piped stdin). |
| [`typeprobe guide`](./cli.md#typeprobe-guide) | Print the agent command cheat sheet + Type-Craft rules, copy-paste `typeprobe/testing` reference (`--testing`), or 3-line `AGENTS.md` snippet (`--agents-md`). |

## Documentation

- **[CLI Reference](./cli.md)** — every command, flag, smart default, and compact vs JSON output contract.
- **[Testing Library (`typeprobe/testing`)](./testing.md)** — async `bun:test` assertions, completion locks, readability rules, and Effect v4 `Typeprobe` service usage.
- **[Type-Craft & Monorepo Guide](./type-craft.md)** — the 5 type-craft & stopping rules, `CodecLike` patterns, Bun workspaces, `@effect/tsgo`, and CI integration.
- **[Architecture & Compiler Model](./architecture.md)** — TS7 virtual FS overlays, compiler binary resolution, lazy TS6 fresh-checker cost counting, and single-binary compilation.
