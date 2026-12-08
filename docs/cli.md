# CLI Reference

`typeprobe` exposes 6 focused commands on a single compiled Effect v4 CLI (`dist/typeprobe` / `dist/typeprobe.exe`).

## Shared Flags & Contracts

Every command accepts two shared flags:

| Flag | Alias | Default | Description |
| --- | --- | --- | --- |
| `--project <path>` | `-p` | nearest `tsconfig.json` | Explicit `tsconfig.json` path or directory containing one. |
| `--format <mode>` | `-f` | `compact` | `compact` (token-efficient text for humans/agents) or `json` (`effect/Schema`-validated, never truncated). |

### Exit Codes & Errors

- **`0`**: command succeeded and all requested gates passed.
- **`1`**: a gate failed (`--readable`, `--no-any`, `--max-*`, `--fail-on-regressions`, or snippet diagnostics in `eval`) or an operational error occurred (`SymbolNotFoundError`, `FileNotFoundError`, `CompilerError`, etc.).
- Operational errors are written to `stderr` (structured JSON when `--format json` is set) with actionable hints and fuzzy nearby symbol candidates scanned via TS7's lexer.
- Every `--format json` payload includes a `compiler` block (`{ name, version, exePath, source }`) recording which TS7 binary answered the request.

---

## `typeprobe audit`

Audit exported declarations (or `--all` top-level declarations) across one or more files, globs, directories, or `package.json` paths in a single TS7 session.

```bash
typeprobe audit packages/battery/auth --readable --no-any --cost --max-total-instantiations 10000
typeprobe audit src/schema.ts --cost --max-check-instantiations 25000 --sort cost --top 20
typeprobe audit package.json --readable --format json
```

### Smart Defaults

- **Progressive disclosure (`--top 30`)**: compact output shows up to 30 symbols per file with a `… and N more symbols (pass --top 0 for all)` trailer. Pass `--top 0` to print all symbols. `--format json` always emits every symbol.
- **Issues always float first**: symbols with readability issues are listed at the top regardless of sort mode.
- **Auto sort order & tie-breaking**: when `--sort` is omitted, `audit` defaults to `cost` if `--cost` (or any instantiation/type budget) is active, `chars` when symbol count exceeds `--top`, and `source` otherwise. Under `--sort cost`, equal-instantiation ties break by `chars` descending, then `nodes` descending, then symbol `name` so the largest/deepest types surface first.
- **Inline size & depth metrics**: every compact symbol line shows printed chars and nesting depth inline — e.g. `[1 inst, 37 types | 1,356c, d3]` with `--cost` or `[1,356c, d3]` without `--cost`.
- **Always shows readability issues**: readability issues are computed and printed on every run (`--readable` flags unresolved `Omit/Pick/Partial/Readonly/...`, object `&`, and `...` truncation; `--no-any` flags `any` leaks; exempts `string & {}`, `Readonly<Record<K, V>>`, and Effect `Data.TaggedError`). `--readable`, `--no-any`, and `--max-*` control exit-1 CI gating.
- **Follows barrel re-exports**: auditing a barrel entrypoint or `package.json` export (`typeprobe audit .`) follows `export { ... } from`, `export * from`, and `export * as Ns from` chains with cycle protection and deduplication (symbols already audited in their defining module are not double-reported when auditing a whole directory).
- **Conditional `package.json` `exports`**: passing a directory or `package.json` resolves every TypeScript entrypoint across conditional export maps (such as `convex`, `bun`, `types`, `default`).
- **`surface` vs `check` body cost**: when `--cost` is active, the file header reports both `surface: X inst, Y types` (combined exported signature cost) and `check: A inst, B types` (fresh-checker body diagnostics cost across all statements and initializers).

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--all` | `false` | Include unexported top-level declarations (default: exports only). |
| `--readable` | `false` | Gate: exit `1` on any readability issue (`utility-type`, `object-intersection`, `truncation`). |
| `--no-any` | `false` | Gate: exit `1` if any audited type leaks `any`. |
| `--cost` | `false` | Measure deterministic per-symbol, `surface`, and `check` `{ instantiations, types }` via lazy TS6 checker. |
| `--project-cost` | `false` | Also run whole-project TS7 `--extendedDiagnostics --checkers 1` counts. |
| `--max-type-chars <N>` | — | Gate: fail if any symbol's printed type exceeds `N` characters. |
| `--max-nodes <N>` | — | Gate: fail if any symbol's structural node count exceeds `N`. |
| `--max-depth <N>` | — | Gate: fail if any symbol's type nesting depth exceeds `N`. |
| `--max-instantiations <N>` | — | Gate: fail if any single symbol exceeds `N` instantiations (enables `--cost`). |
| `--max-types <N>` | — | Gate: fail if any single symbol exceeds `N` created types (enables `--cost`). |
| `--max-total-instantiations <N>` | — | Gate: fail if a module's combined exported `surface` instantiations exceed `N` (enables `--cost`). |
| `--max-check-instantiations <N>` | — | Gate: fail if checking a file's implementation bodies exceeds `N` instantiations (enables `--cost`). |
| `--allow <fragment>` | `[]` | Repeatable exact printed fragment to allowlist in readability checks. |
| `--sort <mode>` | auto | One of `source`, `name`, `cost`, `chars`, `size` (`size` aliases `chars`). |
| `--top <N>` | `30` | Max symbols per file in compact output (`0` = all). |
| `--sort-unions` | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--full` | `false` | Disable per-line signature truncation (`320` chars) in compact output. |

---

## `typeprobe diff`

Semantic diff of exported type surfaces between a git base ref (default `HEAD`) and the current working tree. Base files are loaded in memory via TS7's virtual FS overlay — your working tree and git index are never touched.

```bash
typeprobe diff HEAD --fail-on-regressions
typeprobe diff origin/main --fail-on-regressions --no-any
typeprobe diff HEAD~1 --files src/api.ts --files src/schema.ts --format json
```

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `[base-ref]` | `HEAD` | Git ref to compare the working tree against. |
| `--files <path>` | all changed `.ts`/`.tsx` | Repeatable file filter limiting which changed modules are diffed. |
| `--fail-on-regressions` | `false` | Exit `1` if any added or modified export introduces new readability issues or new `any` leaks. |
| `--no-any` | `false` | Include `any-leak` checks inside readability issue lists. |
| `--allow <fragment>` | `[]` | Repeatable exact printed fragment to ignore in readability checks. |

---

## `typeprobe hover`

Inspect 1 or many symbols, expressions, or cursor positions in a single warm TS7 session. Always computes and displays structural metrics (`chars`, `nodes`, `depth`, `unionMembers`, `intersections`) and any readability issues. Pass `--completions` to query TS7 LSP completions at cursor positions instead of hover signatures (portable CI autocomplete gating via `--contains`).

```bash
typeprobe hover src/api.ts:createClient src/api.ts:42:result --cost --docs
typeprobe hover src/types.ts:PublicUser --full --readable

# Inspect or assert cursor completions directly from the CLI
typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED
typeprobe hover src/fixture.ts:12:coffee --completions --cursor start --contains coffee,tea -f json
```

### Target Formats

| Format | Meaning |
| --- | --- |
| `<file>:<name>` | First top-level or exported declaration named `<name>` (fuzzy candidates printed on miss). |
| `<file>:<name>:<line>` | Disambiguate multiple declarations named `<name>` near `<line>`. |
| `<file>:<line>:<text>` | Substring match on 1-based `<line>` (prefers whole-identifier matches). |
| `<file>:<line>:<col>` | Exact 1-based line and column offset. |

Windows drive paths (`C:\repo\src\api.ts:42:result`) are parsed cleanly without colliding with `:` delimiters.

### Flags

| Flag | Alias | Default | Description |
| --- | --- | --- | --- |
| `--completions` | — | `false` | Query TS7 LSP completion entries at each target cursor instead of hover signature. |
| `--cursor <pos>` | — | `end` (for `:text`) | With `--completions`: `"end"`, `"start"`, or a 0-based character offset inside matched `<file>:<line>:<text>`. |
| `--contains <names>` | — | `[]` | With `--completions`: assert completion names are present (comma-separated or repeatable); exits `1` if any are missing. |
| `--limit <N>` | — | `50` | With `--completions`: max completions printed in compact output (`0` = all; JSON always emits all). |
| `--full` | — | `false` | Disable TypeScript type truncation (`... N more ...`). |
| `--readable` | — | `false` | Gate: exit `1` if any target has readability issues (issues are always printed). |
| `--cost` | — | `false` | Include deterministic per-target `{ instantiations, types }` via lazy TS6 checker. |
| `--docs` | `-d` | `false` | Include JSDoc/TSDoc documentation comments. |
| `--sort-unions` | — | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--max-chars <N>` | — | `2000` | Cap printed signature length in compact output (`0` = unlimited; JSON is never truncated). |

---

## `typeprobe api`

Explore TS7-resolved exported signatures of installed npm/workspace packages (e.g. `effect/Schema`, `effect/cli`), package directories, or local `.ts` files — without grepping massive `.d.ts` files.

```bash
# Listing mode (1 line per export, default limit 40)
typeprobe api effect/Schema --grep Struct -p tsconfig.json

# Multi-symbol + dotted member drill-down in ONE session
typeprobe api effect/Schema Codec Decoder Opaque Struct Struct.Fields -p tsconfig.json

# Filter members inside a large targeted interface/class/namespace
typeprobe api typescript/unstable/async Checker --grep "Export|Alias" -p tsconfig.json

# Expand >3-overload methods only when explicitly requested
typeprobe api effect/Schema Codec.pipe --full -p tsconfig.json

# Explore a local workspace package directory (resolves root export + lists subpaths)
typeprobe api ./packages/my-lib
```

### Ergonomic Formatting Defaults

- **Full AST headers**: targeted symbol drill-down prints full `<TypeParams>` and `extends` / `implements` heritage clauses along with `.d.ts`/`.ts` `file:line` source locations.
- **Merged symbols**: declarations sharing a name (such as `Struct` as `function + interface + namespace`) display every facet together.
- **Own members by default**: interfaces and classes show only their own declared members unless `--inherited` is passed, eliminating noise from base mixins like `Pipeable`.
- **Overload collapsing**: methods with more than 3 overloads (e.g. `Codec.pipe`) collapse automatically until you explicitly drill in with `--full`.
- **Actionable subpath hints**: targeting a package directory lists its `package.json` `exports` subpaths; mistyping a subpath suggests the matching export entry.

### Flags

| Flag | Alias | Default | Description |
| --- | --- | --- | --- |
| `--grep <pattern>` | `-g` | — | Filter export names (listing mode) or symbol members (when symbol name(s) are given) by case-insensitive regex or substring. |
| `--limit <N>` | `-n` | `40` | Max exports printed in listing mode (`0` = all). |
| `--inherited` | — | `false` | Include inherited interface/class members. |
| `--full` | — | `false` | Disable listing truncation; expand all overloads on dotted member drill-down. |
| `--docs` | `-d` | `false` | Include JSDoc/TSDoc comments. |

---

## `typeprobe eval`

Type-check and inspect a TypeScript snippet in memory inside the target project's real `tsconfig.json` and `node_modules`. The snippet is mounted at `<projectRoot>/__typeprobe_eval__.ts` in TS7's virtual FS, so both relative imports (`./src/...`) and installed packages (`effect/Schema`, workspace libraries) resolve identically to real files without touching disk.

### Input Methods

- **Piped stdin (auto-detected)**, explicit `--stdin`, or `-`:

```powershell
# PowerShell
@'
import * as S from "effect/Schema";
export const User = S.Struct({ id: S.String, role: S.Literals(["admin", "member"]) });
export type UserType = S.Schema.Type<typeof User>;
'@ | typeprobe eval -p tsconfig.json --cost
```

```bash
# Bash / Zsh
typeprobe eval -p tsconfig.json --cost <<'EOF'
import * as S from "effect/Schema";
export const User = S.Struct({ id: S.String });
export type UserType = S.Schema.Type<typeof User>;
EOF
```

- **Inline argument**: `typeprobe eval 'export const x = [1, 2] as const'`
- **From a file**: `typeprobe eval --file ./snippet.ts -p tsconfig.json`
- **Inline cursor completions (no fixture file needed)**: embed `/*|*/` at the cursor position (or pass `--cursor <line>:<col>`) with `--completions` / `--contains`:

```bash
typeprobe eval --completions --contains OPEN,CLOSED <<'EOF'
import type { IssueState } from "./src/types.ts";
const state: IssueState = "/*|*/";
EOF
```

### Behavior & Flags

- Prints any TypeScript diagnostics in the snippet first (exits `1` on errors), followed by inferred types of all `export`ed declarations (or all top-level declarations if none are exported).
- Supports `--cost` (showing both `surface` and `check` body instantiations), `--readable` (exits `1` on readability issues), `--no-any` (exits `1` on `any` leaks), `--full`, `--sort-unions`, `--max-chars <N>`, plus `--completions`, `--cursor <line>:<col>`, `--contains <names>`, and `--limit <N>`.

---

## `typeprobe guide`

Prints compact, up-to-date reference sheets directly from the binary:

| Invocation | Output |
| --- | --- |
| `typeprobe guide` | Intent-driven 6-command cheat sheet, **Type-Craft & Stopping Rules**, and `typeprobe/testing` summary. |
| `typeprobe guide --testing` | Copy-paste `bun:test` example and exact `typeprobe/testing` option shapes. |
| `typeprobe guide --agents-md` | 3-line drop-in `AGENTS.md` snippet for coding agents. |
