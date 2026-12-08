# typeprobe v5

A TypeScript 7+ and Effect 4+ type-surface testguard CLI and async testing library. Catch unreadable hovers, silent union widening, broken autocomplete, and runaway instantiation counts before they merge.

## What `typeprobe` Guards (and What `tsc --noEmit` Misses)

`tsc --noEmit` confirms that your code compiles. It stays silent when you hover an exported symbol and get a 40 KB `Schema.Struct<...>` wall, when `"open" | "closed"` widens to `string`, when open-union autocomplete disappears at the cursor, or when a single import triggers 65,000 type instantiations.

Run one command to inspect and gate a module's public type surface:

```bash
typeprobe audit packages/my-lib --readable --no-any --cost --max-total-instantiations 10000
```

`typeprobe` catches five regressions that typecheckers let through:

- **Hover walls and unresolved wrappers**: exports that print as `Omit<User, "id">`, `User & { extra: number }`, `... 14 more ...`, or 40 KB recursive `Schema.Struct<...>` expansions.
- **Silent literal-union widening**: `"open" | "closed"` collapsing to `string` across a helper or schema boundary.
- **Broken editor autocomplete**: open literal unions written with `Exclude` tricks that compile cleanly while dropping literal suggestions at the cursor.
- **Instantiation bombs**: exported types or hidden initializer bodies that cost tens of thousands of type instantiations per import.
- **`.d.ts` grepping and scratch files**: coding agents reading megabytes of `node_modules/**/*.d.ts` or writing throwaway `.ts` files just to check a library signature.

## Division of Labor

`typeprobe` has a narrow job. Run it alongside your compiler and linter rather than replacing them:

| Tool | Responsibility |
| --- | --- |
| `tsgo` / `tsc --noEmit` + `@effect/tsgo` + `oxlint-tsgolint` | Whole-repo typechecking, Effect service/error rules, and lint rules |
| `knip` / `dependency-cruiser` | Dead exports, unused dependencies, and module boundary rules |
| **`typeprobe`** | Exported hover readability, completion locks, PR type drift, `surface` + `check` instantiation budgets, package API lookup, and snippet evaluation |

## Empirical Study: `better-gh` Effect v4 GraphQL Schema

Measured on an Effect v4 GraphQL schema module in `better-gh` using `typeprobe audit --readable --cost`, `typeprobe api`, and `typeprobe eval`:

| Metric | Baseline | After Type-Craft Pass | Change |
| --- | --- | --- | --- |
| Exported `surface` instantiations | `65,986` | `200` | `-99.7%` |
| Implementation `check` body instantiations | `39,295` | `17,249` | `-56.1%` (strictly checked, zero casts) |
| Printed hover length | `39,627` chars | `26` chars | `-99.9%` |
| `node_modules/**/Schema.d.ts` file reads | Multiple large reads | `0` | Replaced by `typeprobe api effect/Schema ...` |
| Temporary scratch `.ts` files created | Multiple files | `0` | Replaced by `typeprobe eval` |

> **Why both `surface` and `check` matter:** An explicit boundary annotation collapses `surface` cost for every downstream importer, while `check` cost still catches runaway initializer bodies without letting anyone cheat with `as unknown as`.

## Quick Start

**1. Build** the standalone binary and put `dist/typeprobe` (or `dist/typeprobe.exe`) on your `PATH`:

```bash
bun install
bun run build          # builds standalone dist/typeprobe(.exe)
```

**2. Inspect** the built-in command cheat sheet and Type-Craft rules:

```bash
typeprobe guide
```

**3. Gate** a package or file on readability, `any` leaks, and instantiation budgets:

```bash
typeprobe audit packages/my-lib --readable --no-any --cost --max-total-instantiations 10000
```

## The 6 Commands

| Command | Purpose |
| --- | --- |
| [`typeprobe audit`](./cli.md#typeprobe-audit) | Audit exported types across files, globs, directories, `package.json` conditional exports, and barrels for readability, `any` leaks, inline size/depth metrics, and `surface` + `check` instantiation budgets. |
| [`typeprobe diff`](./cli.md#typeprobe-diff) | Diff exported type surfaces against a git ref (`HEAD` by default) in memory via TS7's virtual FS overlay with zero repo mutations. |
| [`typeprobe hover`](./cli.md#typeprobe-hover) | Inspect one or more symbols, expressions, or cursor completions (`--completions --contains`) in one warm TS7 session, with structural metrics and readability checks. |
| [`typeprobe api`](./cli.md#typeprobe-api) | Explore TS7-resolved exports of installed packages (`effect/Schema`), workspace directories, or local files — own members by default, without `Pipeable.pipe` overload walls. |
| [`typeprobe eval`](./cli.md#typeprobe-eval) | Type-check, inspect, or test cursor completions (`/*\|*/` + `--completions --contains`) on a snippet in memory using the project's real `tsconfig.json` and `node_modules`. |
| [`typeprobe guide`](./cli.md#typeprobe-guide) | Print the 6-command cheat sheet and Type-Craft rules, a copy-paste `typeprobe/testing` reference (`--testing`), or a 3-line `AGENTS.md` snippet (`--agents-md`). |

## Documentation

- **[CLI Reference](./cli.md)** — commands, flags, smart defaults, and compact vs JSON contracts.
- **[Testing Library (`typeprobe/testing`)](./testing.md)** — async `bun:test` assertions, completion locks, readability rules, and direct Effect v4 `Typeprobe` service usage.
- **[Type-Craft & Monorepo Guide](./type-craft.md)** — the 5 type-craft & stopping rules, `CodecLike` wrappers, Bun workspaces, `@effect/tsgo`, and CI gates.
- **[Architecture & Compiler Model](./architecture.md)** — TS7 virtual FS overlays, binary resolution order, lazy TS6 fresh-checker cost counting, and single-binary compilation.
