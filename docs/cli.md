# CLI Reference

`typeprobe` ships 7 commands in a single compiled Effect v4 binary (`dist/typeprobe` / `dist/typeprobe.exe`).

## Shared Flags & Contracts

Every command accepts three shared flags:

| Flag | Default | Description |
| --- | --- | --- |
| `-p, --project <path>` | nearest `tsconfig.json` | Explicit `tsconfig.json` path or directory containing one. |
| `-f, --format <mode>` | `compact` | `compact` (token-efficient text for humans and agents) or `json` (`effect/Schema`-validated, never truncated). |
| `--timeout <seconds>` | `20` (`eval`/`hover`/`api`), `60` (`audit`/`diff`), `120` (`trace`) | Built-in watchdog that hard-kills hung TS7 child processes and TS6 cost workers on combinatorial/union explosions (`0` = unlimited). |

### Exit Codes & Errors

- **`0`**: command succeeded and every requested gate passed.
- **`1`**: a gate failed (`--readable`, `--no-any`, `--max-*`, `--fail-on-regressions`, missing `--contains` completion, or snippet diagnostics in `eval`) or an operational error occurred (`TimeoutError`, `SymbolNotFoundError`, `FileNotFoundError`, `CompilerError`, etc.).
- Operational errors go to `stderr` (structured JSON with `--format json`) with actionable hints and fuzzy symbol candidates scanned via TS7's lexer.
- Every `--format json` payload includes a `compiler` block (`{ name, version, exePath, source }`) recording which TS7 binary answered the request.

---

## `typeprobe audit`

**When to use it:** Audit and CI-gate a file, package, or workspace's exported type readability, `any` leaks, size/depth metrics, and instantiation budgets in one TS7 session.

Audits exported declarations (or `--all` top-level declarations) across files, globs, directories, or `package.json` paths.

```bash
typeprobe audit packages/auth --readable --no-any --cost --max-total-instantiations 10000
typeprobe audit src/schema.ts --cost --max-check-instantiations 25000 --sort cost --top 20
typeprobe audit package.json --readable --format json
```

### Smart Defaults

- **Progressive disclosure (`--top 30`) & multi-file collapsing**: compact output shows up to 30 symbols per file, followed by `… and N more symbols (pass --top 0 for all)`. In multi-file audits (`> 5` files), compact output sorts files worst-first (issues, surface cost, max chars) and collapses clean (`0`-issue) files to 1-line summary headers unless `--full` or `--top 0` is passed. `--format json` always emits every file and symbol.
- **Issues always float first**: symbols with readability or `any-leak` issues appear at the top regardless of `--sort`.
- **Auto sort & tie-breaking**: omitting `--sort` picks `cost` when `--cost` or any budget flag is active, and `source` otherwise (in compact mode, files exceeding `--top` auto-sort by `chars` descending so the biggest types surface first, while `--format json` and programmatic `Typeprobe.audit()` always keep deterministic `source` order). Under `--sort cost`, ties break by `chars` descending, `nodes` descending, then `name`.
- **Inline size & depth metrics**: every compact symbol line shows printed chars and nesting depth — e.g. `[1 inst, 37 types | 1,356c, d3]` with `--cost`, or `[1,356c, d3]` without.
- **Readability & `any-leak` always visible**: readability issues (`utility-type` for unresolved `Omit/Pick/Partial/Readonly/...`, `object-intersection` for object `&`, `truncation` for `...`) and `any-leak` print on every run (exempts `string & {}`, branded primitives `string|number|bigint|symbol|boolean & { ... }`, `Readonly<Record<K, V>>`, and Effect `Data.TaggedError` / `Data.Error` outer wrappers with strict validation). Passing `--readable`, `--no-any`, or `--max-*` turns each category into an independent exit-`1` gate.
- **Compact grouped & capped violation walls**: in compact text mode, repeated issues collapse with `(×N)`, huge type excerpts cap at 140 chars, and output limits to 5 inline issues per symbol and 15 gate violations — keeping noisy modules scannable in one screen while `--format json` stays lossless.
- **Barrel re-exports & `export type` filtering**: auditing a barrel or `package.json` entrypoint (`typeprobe audit .`) follows `export { ... } from`, `export * from`, and `export * as Ns from` chains with cycle protection and deduplication. Re-exports written with `export type { Foo } from ...` filter out unexported value facets of merged value+type symbols (`const Foo` + `type Foo`).
- **Conditional `package.json` `exports` (source-over-`dist/*.d.ts` dedup)**: passing a directory or `package.json` picks **one deduplicated entrypoint per export subpath**, preferring source `.ts`/`.tsx` conditions (`source`, `bun`, `convex`, `development`, `import`, `default`) over `dist/*.d.ts` (falling back to `types` `.d.ts` only when no source file exists).
- **`surface` vs `check` cost (`own + imported`)**: with `--cost`, a single shared TS6 worker runs across all audited files and each file header prints `surface: X inst, Y types` (combined exported signature cost) alongside `check: A inst (B own + C imported; top: dep.ts N), D types` (fresh-checker body diagnostics cost split between the file's own declarations and transitive imports, with `checkBreakdown` in JSON).
- **Solution-style `tsconfig.json` visibility**: `--format json` records the matched referenced sub-tsconfig in `configFile` on each `AuditFile` (and `HoverResult`).

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--all` | `false` | Include unexported top-level declarations (default: exports only). |
| `--readable` | `false` | Gate: exit `1` on any readability issue (`utility-type`, `object-intersection`, `truncation`). |
| `--no-any` | `false` | Gate: exit `1` if any audited type leaks `any`. |
| `--cost` | `false` | Measure per-symbol, `surface`, and `check` `{ instantiations, types }` via lazy TS6 checker. |
| `--project-cost` | `false` | Also run whole-project TS7 `--extendedDiagnostics --checkers 1` counts. |
| `--max-type-chars <N>` | — | Gate: fail if any symbol's printed type exceeds `N` characters. |
| `--max-nodes <N>` | — | Gate: fail if any symbol's structural node count exceeds `N`. |
| `--max-depth <N>` | — | Gate: fail if any symbol's type nesting depth exceeds `N`. |
| `--max-instantiations <N>` | — | Gate: fail if any single symbol exceeds `N` instantiations (enables `--cost`). |
| `--max-types <N>` | — | Gate: fail if any single symbol exceeds `N` created types (enables `--cost`). |
| `--max-total-instantiations <N>` | — | Gate: fail if a module's combined exported `surface` instantiations exceed `N` (enables `--cost`). |
| `--max-check-instantiations <N>` | — | Gate: fail if checking a file's implementation bodies exceeds `N` instantiations (enables `--cost`). |
| `--allow <fragment>` | `[]` | Repeatable exact printed fragment to allowlist in readability checks. |
| `--sort <mode>` | auto | One of `source`, `name`, `cost`, `chars`, or `size` (`size` aliases `chars`). |
| `--top <N>` | `30` | Max symbols per file in compact output (`0` = all; also expands clean files in `> 5`-file audits). |
| `--sort-unions` | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--full` | `false` | Disable per-line signature truncation (`320` chars) and expand clean files in multi-file compact output. |

---

## `typeprobe diff`

**When to use it:** Check a PR or local branch for exported type drift, new readability regressions, or new `any` leaks before committing.

Computes a semantic diff of exported type surfaces (including barrel re-exports with deduplication across changed files) between a git base ref (default `HEAD`) and the current working tree. Base files are loaded in memory via TS7's virtual FS overlay, leaving your working tree and git index untouched. Readability regressions and `any-leak` issues are always reported in `newIssues`/`resolvedIssues` and summarized inline on compact headers (e.g. `[REGRESSION: any, Omit, intersection]`). Supports `git diff`-style positional file and directory scoping (`--` separator optional).

```bash
typeprobe diff HEAD --fail-on-regressions
typeprobe diff origin/main --fail-on-regressions --full
typeprobe diff HEAD packages/a/src packages/b/src/types.ts --fail-on-regressions
typeprobe diff HEAD -- packages/a/src/types.ts
typeprobe diff packages/a/src/types.ts                   # omits ref -> defaults to HEAD
typeprobe diff HEAD~1 --files src/api.ts,src/schema.ts --format json
```

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `[base-ref]` | `HEAD` | Git ref to compare the working tree against. If omitted and the first positional argument is a file/directory path (on disk or in `HEAD`), defaults to `HEAD` and treats all positional args as paths. |
| `[paths...]` | all changed `.ts`/`.tsx` | Optional variadic file paths or directory prefixes (supports `--` separator, just like `git diff HEAD -- <paths...>`). Merges with `--files` and fails with `FileNotFoundError` if any path exists in neither the working tree nor `base-ref`. |
| `--files <path>` | all changed `.ts`/`.tsx` | Filter diff to specific file or directory path(s) — repeatable (`--files a.ts --files b.ts`) or comma-separated (`--files a.ts,b.ts`); merges with positional `[paths...]`. Fails with `FileNotFoundError` if any path exists in neither the working tree nor `base-ref`. |
| `--fail-on-regressions` | `false` | Exit `1` if any added or modified export introduces new readability issues or new `any` leaks. |
| `--allow <fragment>` | `[]` | Repeatable exact printed fragment to ignore in readability checks. |
| `--full` | `false` | Print full untruncated before/after signatures in compact output (sets `--max-chars 0` unless `--max-chars` is specified). |
| `--max-chars <N>` | `600` | Cap printed before/after signatures in compact output (`0` = unlimited; truncated lines append `… (N chars; pass --full)`; JSON is never truncated). |

---

## `typeprobe hover`

**When to use it:** Inspect the exact hover signature, metrics, instantiation cost, or cursor completions of specific symbols and expressions in real source files.

Inspects one or more targets in a single warm TS7 session, always reporting structural metrics (`chars`, `nodes`, `depth`, `unionMembers`, `intersections`) and readability issues (with `configFile` in `--format json` showing the matched sub-tsconfig in solution-style setups). Preserves in-scope source-written aliases and source union order by default (pass `--sort-unions` for alphabetical union sorting). Add `--completions` to query TS7 LSP completions at cursor positions (with optional `--contains` CI gating).

```bash
typeprobe hover src/api.ts:createClient src/api.ts:42:result --cost --docs
typeprobe hover src/types.ts:PublicUser --full --readable

# Exact VS Code / TS7 LSP expandable hover tooltip (0 = default IDE hover, 1/2 = clicking '+')
typeprobe hover src/identity.ts:sameReading --verbosity 0
typeprobe hover src/identity.ts:sameReading --verbosity 1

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

Windows drive paths (`C:\repo\src\api.ts:42:result`) parse cleanly without colliding with `:` delimiters.

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--completions` | `false` | Query TS7 LSP completion entries at each target cursor instead of hover signature (also implied by `--cursor` or `--contains`). |
| `--cursor <pos>` | `end` (for `:text`) | Implies `--completions`: `"end"`, `"start"`, or a 0-based character offset inside matched `<file>:<line>:<text>`. |
| `--contains <names>` | `[]` | Implies `--completions`: assert completion names are present (comma-separated or repeatable); exits `1` if any are missing. |
| `--limit <N>` | `50` | With `--completions`: max completions printed in compact output (`0` = all; JSON always emits all). |
| `--full` | `false` | Lift compact output truncation (sets `--max-chars 0` unless `--max-chars` is specified) and expand all overloads. TS7 always runs untruncated so JSON and readability checks never miss nested issues. |
| `--verbosity <0\|1\|2>` | — | Query exact VS Code / TS7 LSP `textDocument/hover` tooltip at verbosity level `0` (default IDE hover including `... N more ...`), `1`, or `2` (clicking `+` to expand aliases). Spawns a short-lived TS7 LSP process only when passed. |
| `--readable` | `false` | Gate: exit `1` if any target has readability issues (`utility-type`, `object-intersection`, `truncation`; issues and `any-leak` always print). |
| `--no-any` | `false` | Gate: exit `1` if any target leaks `any`. |
| `--allow <fragment>` | `[]` | Repeatable exact printed fragment to allowlist in readability checks. |
| `--cost` | `false` | Include deterministic per-target `{ instantiations, types }` via lazy TS6 checker. |
| `-d, --docs` | `false` | Include JSDoc/TSDoc documentation comments. |
| `--sort-unions` | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--max-chars <N>` | `4000` | Cap printed signature length in compact output (`0` = unlimited; JSON is never truncated). |

---

## `typeprobe api`

**When to use it:** Look up exported signatures of an installed npm package (`effect/Schema`), workspace package, or local file without grepping `node_modules/**/*.d.ts`.

Resolves modules through TS7 using your project's `tsconfig.json` and `package.json` `exports`. Installed package probes run in an **isolated single-file virtual tsconfig** (inheriting `compilerOptions`, `paths`, `customConditions`, and `node_modules` without loading unrelated local `tsconfig.include` files); local file targets use the full project session.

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

- **Full AST headers**: symbol drill-down prints full `<TypeParams>` and `extends` / `implements` heritage clauses plus `.d.ts`/`.ts` `file:line` source locations.
- **Merged symbols**: declarations sharing a name (such as `Struct` as `function + interface + namespace`) display every facet together.
- **Own members by default (with safe context caps)**: interfaces and classes list only their own declared members unless `--inherited` is passed, hiding noise from mixins like `Pipeable`. Listing mode caps at `16` members / `360` chars; targeted symbols cap at `40` members / `4000` chars (with `--grep <re>` or `--full` hints) so probing giant types like `Checker` never floods context.
- **Overload collapsing**: functions and methods with more than 3 overloads (e.g. `pipe`, `Codec.pipe`) collapse automatically until you target them with `--full`.
- **Actionable subpath hints**: targeting a package directory lists its `package.json` `exports` subpaths; mistyping a subpath suggests the closest export entry.

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `-g, --grep <pattern>` | — | Filter export names (listing mode) or members (when symbol names are given) by case-insensitive regex or substring. |
| `-n, --limit <N>` | `40` (`50` namespace) | Max exports returned in listing/namespace mode (`0` = all; applies to both compact and JSON). |
| `--inherited` | `false` | Include inherited interface/class members (capped at `20` listing / `40` targeted / `200` under `--full`). |
| `--full` | `false` | Disable signature, member, and overload truncation (use `--limit 0` to list all exports). |
| `--max-chars <N>` | `360` listing / `4000` targeted | Cap printed signature length per export in compact mode (`0` = unlimited; JSON is never truncated). |
| `-d, --docs` | `false` | Include JSDoc/TSDoc comments. |

---

## `typeprobe eval`

**When to use it:** Prototype a type-level snippet, verify how an Effect or schema expression infers, or assert cursor completions without creating a scratch `.ts` file on disk.

Evaluates a TypeScript snippet in memory at `<projectRoot>/__typeprobe_eval__.ts` via TS7's virtual FS, so relative imports (`./src/...`) and installed packages (`effect/Schema`, workspace libraries) resolve identically to real files. Runs in **fast single-file isolated mode by default** — inheriting `-p tsconfig`'s `compilerOptions`, `extends`, `paths`, `customConditions`, and `node_modules` without loading unrelated `tsconfig.include` files (pass `--full-project` when a snippet relies on unimported project-local ambient `.d.ts` files or module augmentations). Prints diagnostics first (exiting `1` on errors), then inferred types for all `export`ed declarations (or all top-level declarations if none are exported).

### Input Methods

Provide code via piped stdin (auto-detected, or explicit `--stdin` / `-`), an inline argument, or `--file <path>`:

```powershell
# PowerShell (piped stdin)
@'
import * as S from "effect/Schema";
export const User = S.Struct({ id: S.String, role: S.Literals(["admin", "member"]) });
export type UserType = S.Schema.Type<typeof User>;
'@ | typeprobe eval -p tsconfig.json --cost
```

```bash
# Bash / Zsh (piped stdin)
typeprobe eval -p tsconfig.json --cost <<'EOF'
import * as S from "effect/Schema";
export const User = S.Struct({ id: S.String, role: S.Literals(["admin", "member"]) });
export type UserType = S.Schema.Type<typeof User>;
EOF
```

```bash
# Fast single-file repro against a huge monorepo package (isolated by default — inherits compilerOptions/paths without loading tsconfig.include)
typeprobe eval -p packages/app/tsconfig.json --cost --no-any <<'EOF'
import type { Widget } from "@lib/types";
export type Check = Widget["id"];
EOF

# Opt into loading all tsconfig.include files when relying on unimported project-local ambient .d.ts files
typeprobe eval --full-project -p packages/app/tsconfig.json <<< 'export const ok = __AMBIENT_GLOBAL__;'

# A/B-benchmark two candidate type designs before editing source or codegen
typeprobe eval -p tsconfig.json --cost --no-any <<'EOF'
import * as S from "effect/Schema";
interface Issue { readonly id: string; readonly state: "OPEN" | "CLOSED" }
export const Raw = S.Struct({ id: S.String, state: S.Literals(["OPEN", "CLOSED"]) });
export const Annotated: S.Decoder<Issue> = Raw;
EOF

# Inline cursor completions via /*|*/ marker (zero fixture files)
typeprobe eval --completions --contains OPEN,CLOSED <<'EOF'
import type { IssueState } from "./src/types.ts";
const state: IssueState = "/*|*/";
EOF

# Place an in-memory virtual eval file at a nested path (resolves relative imports & overlays existing files without touching disk)
typeprobe eval --file packages/app/tests/types/probe.ts -p packages/app/tsconfig.json --cost --readable <<'EOF'
import { sameReading } from "../../src/index.js";
import type { Reading } from "../../src/types.js";
export declare const r: Reading;
export const ok = sameReading(r, r);
EOF

# Evaluate an existing scratch file on disk at its own path (when no inline code or stdin is piped)
typeprobe eval --file ./snippet.ts -p tsconfig.json --cost --no-any
```

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `[code]` | — | Inline TypeScript snippet, or `"-"` to read stdin (piped stdin is auto-detected when omitted). |
| `--stdin` | `false` | Explicitly read the TypeScript snippet from stdin. |
| `--file <path>` | `<projectRoot>/__typeprobe_eval__.ts` | Virtual file path (relative to cwd or absolute) where the in-memory snippet is placed so relative imports (`../../src/...`) resolve naturally and existing paths can be overlaid without touching disk (wired through both TS7 and TS6 `--cost`). When no inline code or stdin is piped, reads the snippet from that file on disk. |
| `--full-project` | `false` | Load all files matched by `tsconfig.include` instead of the default fast single-file isolated mode. Use when a snippet depends on unimported project-local ambient `.d.ts` files or module augmentations. |
| `--isolated` | `true` | Fast single-file project inheriting `-p tsconfig` `compilerOptions`, `extends`, `paths`, `customConditions`, and `node_modules` without loading `tsconfig.include` files (default on; pass `--full-project` or `--no-isolated` to disable). |
| `--cost` | `false` | Measure per-symbol, `surface`, and `check` body instantiations via lazy TS6 checker. |
| `--readable` | `false` | Gate: exit `1` if any inferred snippet type has readability issues (`utility-type`, `object-intersection`, `truncation`; issues and `any-leak` always print). |
| `--no-any` | `false` | Gate: exit `1` if any inferred snippet type leaks `any`. |
| `--allow <fragment>` | `[]` | Repeatable exact printed fragment to allowlist in readability checks. |
| `--full` | `false` | Print full untruncated signatures in compact output (sets `--max-chars 0` unless `--max-chars` is specified). TS7 always runs untruncated. |
| `--sort-unions` | `false` | Sort union members deterministically (`null`, `undefined` last). |
| `--max-chars <N>` | `4000` | Cap printed type length in compact output (`0` = unlimited; JSON is never truncated). |
| `--completions` | `false` | Query TS7 completions at `/*\|*/` in the snippet (or `--cursor`); auto-enabled when `/*\|*/`, `--cursor`, or `--contains` is used. |
| `--cursor <line>:<col>` | — | Implies `--completions`: explicit 1-based `<line>:<col>` cursor position in the snippet. |
| `--contains <names>` | `[]` | With `--completions`: assert completion names are present (comma-separated or repeatable); exits `1` if missing. |
| `--limit <N>` | `50` | With `--completions`: max completions printed in compact output (`0` = all; JSON always emits all). |

---

## `typeprobe trace`

**When to use it:** Profile whole-project TS7 check time (`--generateTrace`) to pinpoint which packages/directories, source files, and individual expressions (`file:line:col` + source snippet) dominate `tsc --noEmit` wall time — plus compiler depth/recursion limit warnings.

Runs `<tsExe> --noEmit [-p tsconfig] --generateTrace <tmpDir>` under the built-in watchdog (default `120s`, auto-cleaning the temporary trace directory in `finally`), parses the TS7 trace events, pairs multi-checker `checkSourceFile` durations, maps expression/declaration byte offsets (`pos`/`end`) back to `file:line:col` + trimmed source lines (deduplicated per `(file, line)`), and summarizes any compiler depth-limit instant events.

```bash
# Profile nearest tsconfig.json (directory rollups + top 15 slowest files + top 15 hot expressions)
typeprobe trace

# Profile a specific workspace package with custom grouping and CI check-time budget
typeprobe trace -p packages/app/tsconfig.json --top 20 --group-depth 3 --max-check-ms 2500

# Machine-readable JSON output for CI dashboards or agent analysis
typeprobe trace -p tsconfig.json --format json
```

### Smart Defaults

- **Wall vs. CPU check time**: prints `wall` (`checkSourceFiles` total wall time) alongside `cpu` (sum of parallel `checkSourceFile` durations across TS7 checkers) and total checked files.
- **Directory rollups (`--group-depth 3`)**: groups checked files by repository-relative directory prefix (e.g. `packages/app/src`) sorted by total check ms.
- **Hotspot mapping & deduplication**: resolves TS7 `pos`/`end` byte offsets on `checkExpression`, `checkVariableDeclaration`, and `checkDeferredNode` events to `file:line:col` + source snippet, keeping the hottest span per `(file, line)`.
- **Solution-style `tsconfig.json` hint**: if a root solution tsconfig (`"files": []` + `"references"`) checks `0` files, prints an actionable hint pointing to the referenced sub-tsconfigs to trace directly.

### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--top <N>` | `15` | Max slowest files and expression hotspots returned (`0` = all; compact directory rollups show up to 20 entries). |
| `--group-depth <N>` | `3` | Repository-relative directory depth used for package/directory rollups. |
| `--min-ms <N>` | `1` | Minimum check duration in ms to include an expression/declaration hotspot (default `1`ms; `0` = all). |
| `--max-check-ms <N>` | — | CI gate: exit `1` if total wall check time (`wallCheckMs`) exceeds `N` milliseconds. |

---

## `typeprobe guide`

**When to use it:** Print an up-to-date CLI cheat sheet, `typeprobe/testing` snippet, or `AGENTS.md` block directly from your installed binary.

| Invocation | Output |
| --- | --- |
| `typeprobe guide` | Intent-driven 7-command cheat sheet, **Type-Craft & Stopping Rules**, and `typeprobe/testing` summary. |
| `typeprobe guide --testing` | Copy-paste `bun:test` example, CLI-vs-library guidance, and exact `typeprobe/testing` option & result shapes. |
| `typeprobe guide --agents-md` | 3-line drop-in `AGENTS.md` snippet for coding agents. |

Put just those 3 lines into `AGENTS.md` so coding agents use `api`, `eval`, `audit`, and `diff` by default and call `typeprobe guide` on demand when they need exact flags:

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files or raw `tsc`.
- Use `typeprobe audit <dir|file> --readable --no-any --cost` and `typeprobe diff HEAD --fail-on-regressions` to catch silent `any` leaks, hover walls, and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```
