# typeprobe

Audit, diff, and gate TypeScript exported type surfaces — built on TypeScript 7.

`tsc --noEmit` proves code compiles, not that module boundaries stay clean. `typeprobe` catches hover walls, silent `any` leaks, broken autocomplete, and runaway instantiations when cleaning up a codebase or designing deep modules behind thin interfaces.

## Quick Start

Build the standalone binary once and put `dist/typeprobe` (`dist/typeprobe.exe` on Windows) on your `PATH`. Runs on any TypeScript repo with zero `package.json` changes:

```bash
git clone https://github.com/clockblocker/typeprobe.git
cd typeprobe
bun install && bun run build
```

Run it against any repo:

```bash
# Audit exports for hover walls, silent any leaks, and instantiation cost
typeprobe audit src --readable --no-any --cost

# Probe a type change in memory via stdin (zero scratch files, works in any TS repo)
echo 'interface Base { id: string; secret: string } export type User = Omit<Base, "secret"> & { role: string }' | typeprobe eval --readable --cost

# Inspect an installed package's exports without grepping node_modules/**/*.d.ts
typeprobe api effect/Schema Codec Decoder Struct.Fields -p tsconfig.json

# Catch exported type regressions or new any leaks before committing
typeprobe diff origin/main --fail-on-regressions
```

## Commands

| Command | Purpose |
| --- | --- |
| [`typeprobe audit`](./cli.md#typeprobe-audit) | Audit files, barrels, and `package.json` exports for readability, `any` leaks, and `surface` + `check` cost budgets. |
| [`typeprobe diff`](./cli.md#typeprobe-diff) | Diff exported type surfaces against any git ref in memory without touching your working tree. |
| [`typeprobe hover`](./cli.md#typeprobe-hover) | Inspect symbol hovers, VS Code LSP tooltips (`--verbosity 0\|1\|2`), readability issues, or cursor completions. |
| [`typeprobe api`](./cli.md#typeprobe-api) | Look up resolved exports and own members of installed packages or local modules. |
| [`typeprobe eval`](./cli.md#typeprobe-eval) | Type-check, benchmark (`--cost`), or assert `/*\|*/` completions on an in-memory snippet. |
| [`typeprobe trace`](./cli.md#typeprobe-trace) | Profile TS7 check time by directory, file, and hot `file:line:col` expression. |
| [`typeprobe guide`](./cli.md#typeprobe-guide) | Print the CLI cheat sheet, `--testing` reference, or `--agents-md` snippet. |

## For Coding Agents

Run `typeprobe guide --agents-md` and drop the 3-line snippet into `AGENTS.md`:

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files or raw `tsc`.
- Use `typeprobe audit <dir|file> --readable --no-any --cost` and `typeprobe diff HEAD --fail-on-regressions` to catch silent `any` leaks, hover walls, and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```

That gives agents a tight loop: **`api`** (dependency lookup) → **`eval`** (in-memory probes & completions) → **`audit`** (full module surface check) → **`diff`** (regression gate).

## Documentation

- **[CLI Reference](./cli.md)** — commands, flags, defaults, and exit codes.
- **[Testing Library](./testing.md)** — async `bun:test` / Vitest assertions, completion locks, readability rules, and Effect v4 service.
- **[Type-Craft Guide](./type-craft.md)** — patterns for deep modules behind thin interfaces, `eval` probes, and monorepo CI gates.
- **[Architecture](./architecture.md)** — TS7 virtual FS overlays, binary resolution, lazy TS6 cost checking, and single-binary builds.
