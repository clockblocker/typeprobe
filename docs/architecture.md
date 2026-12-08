# Architecture & Compiler Model

`typeprobe` is a compiled CLI built on **TypeScript 7** and **Effect v4**. When cost budgets are requested, it lazy-loads an isolated TypeScript 6 checker to measure deterministic per-symbol and per-file instantiation counts.

```text
           ┌─────────────────────────────────────────┐
           │  CLI (effect/cli)  │ typeprobe/testing  │
           └──────────┬─────────┴──────────┬─────────┘
                      │                    │
                      ▼                    ▼
           ┌─────────────────────────────────────────┐
           │  Typeprobe Service (Effect v4 Context)  │
           └──────┬──────────────────────────┬───────┘
                  │ all queries              │ --cost / budgets
                  ▼                          ▼
┌──────────────────────────────────┐ ┌───────────────────────────┐
│ Primary Engine: TS7+ (tsgo)      │ │ Lazy Cost: cost-ts6.ts    │
│ - typescript/unstable/async      │ │ - import("typescript6")   │
│ - unstable/ast + scanner         │ │ - 108 gzipped lib.*.d.ts  │
│ - unstable/fs (virtual overlays) │ │ - surface & check counts  │
└──────────────────────────────────┘ └───────────────────────────┘
```

## TypeScript 7+ Primary Engine

Type printing, hovers, symbol resolution, cursor completions, package API lookup, snippet diagnostics, and readability scanning all run directly on **TypeScript 7+ (`typescript@^7.0.2`)**:

- **`typescript/unstable/async`**: talks to the native Go TS7 compiler process over its built-in async API — no external LSP wrapper or TS5/TS6 compatibility layer. `typeprobe/testing` reuses one shared, idle-`unref()`'d TS7 session per test process so tests stay fast without synchronous worker-thread (`Atomics.wait`) hacks.
- **`typescript/unstable/ast` & `typescript/unstable/ast/scanner`**: parses declarations, extracts `<TypeParams>` and `extends`/`implements` clauses for `api`, scans fuzzy symbol candidates while skipping comments and strings, and tokenizes printed types for `typeReadabilityIssues` and `sortUnionMembers` (splitting `>>`, `>>>`, and `>=` so nested generic depth balances accurately).
- **`typescript/unstable/fs` (3-state Virtual FS Overlays)**: `API({ tsserverPath, cwd, fs })` supports in-memory file overlays where `readFile` returns a string (override), `null` (deleted), or `undefined` (fall through to disk). Three commands rely on this with zero disk writes:
  1. **`diff`**: overlays `git show <base-ref>:<file>` onto the same `tsconfig.json` without checking out files or modifying the working tree.
  2. **`api`**: mounts an isolated single-file virtual probe and tsconfig for installed packages (inheriting `compilerOptions`, `paths`, `customConditions`, and `node_modules` without loading unrelated local `tsconfig.include` files), so TS7 resolves `package.json` `exports` and `.d.ts` files identically to consumer code.
  3. **`eval`**: mounts `<projectRoot>/__typeprobe_eval__.ts` in **isolated single-file mode by default** (inheriting `-p tsconfig`'s `compilerOptions`, `extends`, `paths`, `customConditions`, and `node_modules` without parsing unrelated `tsconfig.include` files; pass `--full-project` when a snippet depends on unimported project-local ambient `.d.ts` files or module augmentations).

## Watchdog Timeouts (`--timeout`)

Combinatorial conditional types and large distributed unions can stall TypeScript's checker for minutes. Every CLI command enforces a hard `--timeout <seconds>` watchdog (default `20s` for `eval`/`hover`/`api`, `60s` for `audit`/`diff`, `0` = unlimited) that hard-kills hung TS7 child processes and terminates TS6 cost `Worker`s, exiting cleanly with a structured `TimeoutError` and actionable hint.

## Compiler Binary Resolution Order

`src/core/ts7-exe.ts` resolves the TS7 binary in strict priority order so project-specific compiler patches and workspace conditions match `tsc`:

1. **`TYPEPROBE_TS_EXE`** environment variable override (`source: "env"`).
2. **Target project's own `node_modules/typescript`** (or `@typescript/native-preview`), walking up from the project directory — automatically picks up `@effect/tsgo`-patched TS7 binaries and workspace-hoisted installs (`source: "project"`).
3. **Co-located binary** next to `process.execPath` — checks `typeprobe-tsgo`, `tsgo`, `tsc`, and `lib/tsc` (`source: "colocated"`).
4. **Running-from-source `import.meta.url` `node_modules`** (outside `/$bunfs`) — walks ancestors of the source checkout when running directly under Bun (`source: "bundled"`).
5. **`tsgo`** found on `PATH` (`source: "path"`).
6. **Build-time fallback** path captured at compile time, or `process.cwd()` `node_modules` (`source: "bundled"`).

The resolved binary and source (`env`, `project`, `colocated`, `path`, `bundled`) are cached per directory and emitted under `compiler` in every `--format json` payload.

## Isolated Lazy TS6 Cost Module (`src/core/cost-ts6.ts`)

TypeScript 7 does not yet expose per-symbol instantiation counters over its async API. Rather than maintaining two compiler backends, `typeprobe` isolates instantiation counting in `src/core/cost-ts6.ts` on `"typescript6": "npm:typescript@^6.0.3"`:

- **Zero startup cost when unused**: `await import("typescript6")` runs only when `--cost`, `--max-instantiations`, `--max-types`, `--max-total-instantiations`, `--max-check-instantiations`, `inferredTypeCost`, or cost checks in `expectType`/`expectTypes` are requested.
- **Shared scoped Bun `Worker` (`cost-ts6.ts` + `cost-ts6-worker.ts`)**: TS7 resolves each target's exact `(file, line, column)` coordinates first. When `--timeout` is active (all CLI commands by default), multi-file `audit --cost` and `hover --cost` reuse **one scoped Bun `Worker`** across every file in the run — keeping decompressed embedded libs and the `mtime`/`size`-validated `ts6.Program` cache warm while remaining cleanly terminable via `worker.terminate()` on timeout.
- **Clean sunset path**: once TS7 exposes native per-symbol instantiation counters, `src/core/cost-ts6*.ts` and `src/core/ts6-libs.ts` can be removed without changing any public API.

### Why Both `surface` and `check` Cost Are Measured

Calling TS6's internal `createTypeChecker(program)` creates a fresh, cache-free checker for each measurement:

1. **Per-symbol & combined `surface` cost**: runs `getTypeAtLocation` + `typeToString` on the exported declarations and reads `getInstantiationCount()` / `getTypeCount()`. This captures the cost downstream consumers pay when importing the module.
2. **Implementation body `check` cost**: creates a second fresh checker and runs `checker.getDiagnostics(sourceFile)`, measuring `getInstantiationCount()` / `getTypeCount()` across every statement and initializer body.

Reporting both side by side (`surface: X inst, Y types | check: A inst, B types`) closes a common blind spot: an explicit annotation like `export const S: Schema.Codec<Foo> = Schema.Struct(...)` can cut `surface` cost to ~50 instantiations while hiding a 40,000-instantiation initializer body behind it.

## Single-Binary Compilation (`scripts/build.ts`)

`bun run build` compiles `src/bin.ts` into a standalone executable (`dist/typeprobe` or `dist/typeprobe.exe`) via `Bun.build({ compile: { outfile } })`:

- A compile-time Bun `onLoad` plugin reads all 108 `lib.*.d.ts` files from `node_modules/typescript6/lib`, gzips them (`~544 KiB`), and embeds them in `src/core/ts6-libs.ts`.
- When `--cost` runs from any directory — even an empty temp directory with no `node_modules` — `cost-ts6.ts` serves TS6's standard library out of that embedded virtual map (`/__typeprobe_ts6_lib__`).
- JSON payloads are validated with `effect/Schema` (`src/schema.ts`), and operational errors use `Data.TaggedError` hierarchies (`src/errors.ts`) for structured agent reporting.
