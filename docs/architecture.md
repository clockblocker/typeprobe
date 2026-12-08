# Architecture & Compiler Model

`typeprobe` v5 is a **TypeScript 7+-primary**, Effect v4 compiled CLI with an isolated, lazy-loaded TypeScript 6 module dedicated solely to deterministic per-symbol and per-file instantiation counting.

```text
                       ┌─────────────────────────────────────────────┐
                       │  CLI (effect/cli)  │  typeprobe/testing     │
                       └──────────┬─────────┴───────────┬────────────┘
                                  │                     │
                                  ▼                     ▼
                       ┌─────────────────────────────────────────────┐
                       │     Typeprobe Service (Effect v4 Context)   │
                       └───┬─────────────────────────────────────┬───┘
                           │ (all queries)                       │ (only when --cost / budgets)
                           ▼                                     ▼
     ┌────────────────────────────────────────┐   ┌───────────────────────────────────┐
     │ Primary Engine: TypeScript 7+ (`tsgo`) │   │ Lazy Cost Engine: `cost-ts6.ts`   │
     │ - typescript/unstable/async (API)      │   │ - await import("typescript6")     │
     │ - unstable/ast + scanner (readability) │   │ - 108 embedded gzipped lib.*.d.ts │
     │ - unstable/fs (virtual FS overlays)    │   │ - fresh checker: surface & check  │
     └────────────────────────────────────────┘   └───────────────────────────────────┘
```

## TypeScript 7+ Primary Engine

All type printing, hover queries, symbol resolution, completions, package API exploration, snippet diagnostics, and readability scanning run directly on **TypeScript 7+ (`typescript@^7.0.2`)**:

- **`typescript/unstable/async`**: communicates with the native Go TS7 compiler process over its built-in API protocol (no separate LSP wrapper or TS5/TS6 parity layer).
- **`typescript/unstable/ast` & `typescript/unstable/ast/scanner`**: parses declarations, extracts AST `<TypeParams>` and `extends`/`implements` clauses for `api`, finds fuzzy symbol candidates while skipping comments and strings, and tokenizes printed types for `typeReadabilityIssues` and `sortUnionMembers` (splitting `>>`, `>>>`, `>=` tokens so nested generic arguments balance accurately).
- **`typescript/unstable/fs` (3-state Virtual FS Overlays)**: `API({ tsserverPath, cwd, fs })` supports in-memory file overlays where `readFile` returns a string (override), `null` (deleted), or `undefined` (fall through to disk). Three commands rely on this with zero disk mutations:
  1. **`diff`**: overlays `git show <base-ref>:<file>` contents onto the same `tsconfig.json` without checking out files or dirtying the working tree.
  2. **`api`**: mounts a tiny virtual probe importing the target specifier so TS7 resolves `package.json` `exports`, `customConditions`, and `.d.ts` types identically to consumer code.
  3. **`eval`**: mounts `<projectRoot>/__typeprobe_eval__.ts` and patches `tsconfig.json` `include`/`files` in memory so relative (`./src/...`) and workspace/npm imports resolve natively.

## Compiler Binary Resolution Order

`src/core/ts7-exe.ts` resolves the TS7 executable in strict priority order so project-specific compiler patches and workspace conditions match `tsc`:

1. **`TYPEPROBE_TS_EXE`** environment variable override.
2. **Target project's own `node_modules/typescript`** (or `@typescript/native-preview`), walking up from the project directory — automatically picks up `@effect/tsgo`-patched TS7 binaries and workspace-hoisted installs.
3. **Co-located `typeprobe-tsgo`** binary next to `typeprobe(.exe)`.
4. **`tsgo`** found on `PATH`.
5. **Bundled TS7 fallback** path captured at build time.

The chosen binary and source (`env`, `project`, `colocated`, `path`, `bundled`) are cached per directory and reported in every `--format json` output under `compiler`.

## Isolated Lazy TS6 Cost Module (`src/core/cost-ts6.ts`)

TypeScript 7 does not yet expose per-symbol instantiation counters over its async API. Rather than maintaining a dual compiler backend, `typeprobe` isolates instantiation measurement in a single lazy module (`src/core/cost-ts6.ts`) backed by `"typescript6": "npm:typescript@^6.0.3"`:

- **Zero startup cost when unused**: `await import("typescript6")` runs **only** when `--cost`, `--max-instantiations`, `--max-types`, `--max-total-instantiations`, `--max-check-instantiations`, `inferredTypeCost`, or cost expectations in `expectType`/`expectTypes` are requested.
- **TS7 locates targets first**: TS7 resolves every target's exact `(file, line, column)` position, so `cost-ts6.ts` only loads a cached `ts6.Program` (invalidated automatically via file `mtime`/`size` signatures) and measures counts at those coordinates.
- **Clean sunset path**: once TS7 exposes per-symbol instantiation counts natively, `src/core/cost-ts6.ts` and `src/core/ts6-libs.ts` can be deleted with zero public API churn.

### Why Both `surface` and `check` Cost Are Measured

Using TS6's internal `createTypeChecker(program)` factory gives deterministic, cache-free counts from a fresh checker instance:

1. **Per-symbol & combined `surface` cost**: creates a fresh checker, resolves `getTypeAtLocation` + `typeToString` for the exported declarations, and reads `getInstantiationCount()` / `getTypeCount()`. This measures the cost downstream consumers pay when importing the module's public type surface.
2. **Implementation body `check` cost**: creates a separate fresh checker and runs `checker.getDiagnostics(sourceFile)`, measuring `getInstantiationCount()` / `getTypeCount()` while typechecking every statement and initializer body in the file.

Reporting both side by side (`surface: X inst, Y types | check: A inst, B types`) prevents a classic blind spot: an explicit export annotation like `export const S: Schema.Codec<Foo> = Schema.Struct(...)` can reduce `surface` cost to ~50 instantiations while hiding a 40,000-instantiation initializer body behind it.

## Single-Binary Compilation (`scripts/build.ts`)

`bun run build` compiles `src/bin.ts` into a single standalone executable (`dist/typeprobe` or `dist/typeprobe.exe`) via `Bun.build({ compile: { outfile } })`:

- A compile-time Bun `onLoad` plugin reads all 108 `lib.*.d.ts` files from `node_modules/typescript6/lib`, gzips them (`~544 KiB`), and embeds them directly into `src/core/ts6-libs.ts`.
- At runtime, when `--cost` runs from any directory (even an isolated temp folder with no `node_modules`), `cost-ts6.ts` serves TS6's standard library files out of that embedded virtual map (`/__typeprobe_ts6_lib__`).
- Output formatting uses `effect/Schema` (`src/schema.ts`) for strict JSON encoding and typed `Data.TaggedError` hierarchies (`src/errors.ts`) for structured agent error reporting.
