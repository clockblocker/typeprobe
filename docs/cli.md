# CLI Reference

Seven commands in one binary (`typeprobe`), powered by TypeScript 7.

## Shared Flags & Exit Codes

| Flag | Default | Description |
| --- | --- | --- |
| `-p, --project <path>` | nearest `tsconfig.json` | Explicit `tsconfig.json` path or directory. |
| `-f, --format <mode>` | `compact` | `compact` text or structured `json` (includes `compiler` metadata; ignores `--max-chars`, though `api --limit` and `trace --top` still apply unless `0`). |
| `--timeout <seconds>` | `20` / `60` / `120` | Watchdog timeout (`20` `hover`/`api`/`eval`, `60` `audit`/`diff`, `120` `trace`, `0` = unlimited). |

- **Exit `0`**: succeeded and all requested gates passed.
- **Exit `1`**: gate failed, `eval` snippet had error diagnostics, or an operational error occurred (written to `stderr`, JSON with `-f json`).

## `typeprobe audit`

`typeprobe audit <inputs...> [flags]` — audits exported declarations (or `--all`) across files, globs, directories, or `package.json` entrypoints for readability, `any` leaks, size/depth, and instantiation budgets.

```bash
typeprobe audit packages/auth --readable --no-any --cost --max-total-instantiations 10000
typeprobe audit src/schema.ts --cost --max-check-instantiations 25000 --sort cost --top 20
typeprobe audit package.json --readable -f json
```

### Behavior

- Issues and `any` leaks always print inline (issues float to the top); `--readable`, `--no-any`, and `--max-*` turn them into exit-`1` gates.
- Compact mode caps at `--top 30` symbols/file and collapses clean files when auditing >5 files; `-f json` always emits every file and symbol.
- Follows barrel re-exports (including `export type`) and resolves `package.json` `exports`, preferring source `.ts`/`.tsx` over `dist/*.d.ts`.
- `--cost` reports both exported `surface` cost and implementation `check` cost (`own + imported`).

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--all` | `false` | Include unexported top-level declarations. |
| `--readable` | `false` | Gate: exit `1` on `utility-type`, `object-intersection`, or `truncation` issues. |
| `--no-any` | `false` | Gate: exit `1` on any `any` leak. |
| `--cost` | `false` | Measure per-symbol, `surface`, and `check` `{ instantiations, types }`. |
| `--project-cost` | `false` | Include whole-project TS7 `--extendedDiagnostics --checkers 1` counts. |
| `--max-type-chars <N>` | — | Gate: max printed characters per symbol. |
| `--max-nodes <N>` | — | Gate: max structural AST/token nodes per symbol. |
| `--max-depth <N>` | — | Gate: max nesting depth per symbol. |
| `--max-instantiations <N>` | — | Gate: max instantiations per symbol (enables `--cost`). |
| `--max-types <N>` | — | Gate: max created types per symbol (enables `--cost`). |
| `--max-total-instantiations <N>` | — | Gate: max module `surface` instantiations (enables `--cost`). |
| `--max-check-instantiations <N>` | — | Gate: max file body `check` instantiations (enables `--cost`). |
| `--allow <fragment>` | `[]` | Exact printed fragment to exempt from readability checks (repeatable). |
| `--sort <mode>` | auto | `source`, `name`, `cost`, `chars`, or `size` (default: `cost` with `--cost`, else `source`; sorts largest-first when capped by `--top`). |
| `--top <N>` | `30` | Max symbols per file in compact mode (`0` = all & expands clean files). |
| `--sort-unions` | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--full` | `false` | Lift `320`-char signature cap and expand clean files in compact mode. |

## `typeprobe diff`

`typeprobe diff [base-ref] [paths...] [flags]` — diffs exported type surfaces (including barrel re-exports) against a git ref in memory without touching your working tree. Supports `git diff`-style path scoping.

```bash
typeprobe diff HEAD --fail-on-regressions
typeprobe diff origin/main --fail-on-regressions --full
typeprobe diff HEAD -- packages/a/src src/types.ts
typeprobe diff packages/a/src/types.ts # omits ref -> defaults to HEAD
```

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `[base-ref]` | `HEAD` | Base git ref (defaults to `HEAD` when the first positional arg is a path). |
| `[paths...]` | changed `.ts`/`.tsx` | Optional file or directory paths (`--` supported; merges with `--files`). |
| `--files <path>` | changed `.ts`/`.tsx` | Filter to specific file or directory paths (repeatable or comma-separated). |
| `--fail-on-regressions` | `false` | Exit `1` if any added or modified export introduces readability issues or `any` leaks. |
| `--allow <fragment>` | `[]` | Exact printed fragment to exempt from readability checks (repeatable). |
| `--full` | `false` | Print untruncated before/after signatures (`--max-chars 0`). |
| `--max-chars <N>` | `600` | Cap before/after signatures in compact mode (`0` = unlimited). |

## `typeprobe hover`

`typeprobe hover <targets...> [flags]` — inspects one or more symbol signatures, metrics, readability issues, VS Code LSP tooltips, or cursor completions in a single TS7 session.

```bash
typeprobe hover src/api.ts:createClient src/api.ts:42:result --cost --docs
typeprobe hover src/orders/schema.ts:OrderSchema --verbosity 1
typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED
```

### Target Formats

| Format | Meaning |
| --- | --- |
| `<file>:<name>` | First top-level or exported declaration named `<name>`. |
| `<file>:<name>:<line>` | Disambiguate declarations named `<name>` near `<line>`. |
| `<file>:<line>:<text>` | Substring match on 1-based `<line>` (prefers whole identifiers). |
| `<file>:<line>:<col>` | Exact 1-based line and column. |

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--completions` | `false` | Query TS7 LSP completions at each cursor instead of hover signatures. |
| `--cursor <pos>` | `end` (for `:text`) | Cursor offset for `:text` targets (`end`, `start`, or 0-based index; implies `--completions`). |
| `--contains <names>` | `[]` | Assert completion names exist (comma-separated or repeatable; implies `--completions`). |
| `--limit <N>` | `50` | Max completions in compact mode (`0` = all). |
| `--verbosity <0\|1\|2>` | — | Exact TS7 LSP expandable hover tooltip (`0` = default IDE hover, `1`/`2` = expanded). |
| `--readable` | `false` | Gate: exit `1` on readability issues. |
| `--no-any` | `false` | Gate: exit `1` on `any` leaks. |
| `--allow <fragment>` | `[]` | Exact printed fragment to exempt from readability checks (repeatable). |
| `--cost` | `false` | Include per-target `{ instantiations, types }`. |
| `-d, --docs` | `false` | Include JSDoc/TSDoc comments. |
| `--sort-unions` | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--full` | `false` | Lift compact signature truncation (`--max-chars 0`) and expand all overloads. |
| `--max-chars <N>` | `4000` | Cap signature length in compact mode (`0` = unlimited). |

## `typeprobe api`

`typeprobe api <specifier> [symbols...] [flags]` — lists or drills into TS7-resolved exported signatures of an installed package, workspace directory, or local module without reading `node_modules/**/*.d.ts`.

```bash
typeprobe api effect/Schema --grep Struct -p tsconfig.json
typeprobe api effect/Schema Codec Decoder Struct Struct.Fields -p tsconfig.json
typeprobe api typescript/unstable/async Checker --grep "Export|Alias"
typeprobe api ./packages/my-lib
```

### Notes

- Shows own members by default (`--inherited` adds mixins); `>3` overloads collapse unless targeted with `--full`.
- Package lookups skip local project source files for speed; directory targets also list `package.json` `exports` subpaths.

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `-g, --grep <pattern>` | — | Filter export names (listing mode) or symbol members (targeted mode) by regex or substring. |
| `-n, --limit <N>` | `40` (`50` namespace) | Max exports returned in listing/namespace mode (`0` = all). |
| `--inherited` | `false` | Include inherited interface/class members. |
| `--full` | `false` | Disable signature, member, and (when targeting symbols) overload truncation. |
| `--max-chars <N>` | `360` / `4000` | Cap signature length in compact mode (`360` listing, `4000` targeted, `0` = unlimited). |
| `-d, --docs` | `false` | Include JSDoc/TSDoc comments. |

## `typeprobe eval`

`typeprobe eval [code] [flags]` — evaluates a TypeScript snippet in memory via stdin, inline argument, or `--file`. Runs in isolated single-file mode by default; pass `--full-project` if the snippet needs unimported ambient `.d.ts` files.

```bash
typeprobe eval --readable --cost <<'EOF'
interface Base { readonly id: string; readonly secret: string }
export type User = Omit<Base, "secret"> & { readonly role: string };
EOF
typeprobe eval --completions --contains OPEN,CLOSED <<< 'type S = "OPEN" | "CLOSED" | (string & {}); const s: S = "/*|*/";'
typeprobe eval --file packages/app/tests/probe.ts -p packages/app/tsconfig.json --readable <<< 'export { User } from "../src/index.ts";'
typeprobe eval --file ./snippet.ts -p tsconfig.json --cost --no-any
```

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `[code]` | — | Inline snippet or `"-"` for stdin (piped stdin is auto-detected). |
| `--stdin` | `false` | Explicitly read snippet from stdin. |
| `--file <path>` | `<root>/__typeprobe_eval__.ts` | Virtual path for relative imports/overlays; reads from disk when no code or stdin is passed. |
| `--full-project` | `false` | Load all `tsconfig.include` files instead of isolated single-file mode. |
| `--isolated` | `true` | Isolated single-file mode inheriting `compilerOptions`, `paths`, and `node_modules` (`--no-isolated` disables). |
| `--cost` | `false` | Measure per-symbol, `surface`, and `check` instantiations. |
| `--readable` | `false` | Gate: exit `1` on readability issues. |
| `--no-any` | `false` | Gate: exit `1` on `any` leaks. |
| `--allow <fragment>` | `[]` | Exact printed fragment to exempt from readability checks (repeatable). |
| `--full` | `false` | Print untruncated signatures in compact mode (`--max-chars 0`). |
| `--sort-unions` | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--max-chars <N>` | `4000` | Cap printed type length in compact mode (`0` = unlimited). |
| `--completions` | `false` | Query TS7 completions at `/*\|*/` or `--cursor` (implied by `/*\|*/`, `--cursor`, `--contains`). |
| `--cursor <line>:<col>` | — | 1-based cursor position for `--completions`. |
| `--contains <names>` | `[]` | Assert completion names exist (comma-separated or repeatable; implies `--completions`). |
| `--limit <N>` | `50` | Max completions in compact mode (`0` = all). |

## `typeprobe trace`

`typeprobe trace [flags]` — wraps TS7 `--generateTrace` into directory rollups, slowest files, hot `file:line:col` expressions, and depth-limit counts.

```bash
typeprobe trace
typeprobe trace -p packages/app/tsconfig.json --top 20 --max-check-ms 2500
typeprobe trace -p tsconfig.json -f json
```

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--top <N>` | `15` | Max slowest files and hot expressions returned (`0` = all). |
| `--group-depth <N>` | `3` | Repository-relative directory depth for rollups. |
| `--min-ms <N>` | `1` | Minimum duration (ms) to include an expression hotspot (`0` = all). |
| `--max-check-ms <N>` | — | Gate: exit `1` if total wall check time (`wallCheckMs`) exceeds `N` ms. |

## `typeprobe guide`

`typeprobe guide [--testing | --agents-md]` — prints a compact CLI cheat sheet, `typeprobe/testing` reference, or `AGENTS.md` snippet directly from the binary.

| Invocation | Output |
| --- | --- |
| `typeprobe guide` | CLI cheat sheet, Type-Craft stopping rules, and `typeprobe/testing` summary. |
| `typeprobe guide --testing` | Copy-paste `bun:test` example, portability rule, and `typeprobe/testing` option & result shapes. |
| `typeprobe guide --agents-md` | 3-line drop-in `AGENTS.md` snippet for coding agents. |
