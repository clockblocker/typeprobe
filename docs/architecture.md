# Architecture

`typeprobe` is a compiled CLI built on **TypeScript 7** and **Effect v4**. All queries run on TS7; an isolated TypeScript 6 checker is lazy-loaded only when `--cost` or instantiation budgets are requested.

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
│ - unstable/ast + scanner         │ │ - embedded lib.*.d.ts     │
│ - unstable/fs (virtual overlays) │ │ - surface & check counts  │
└──────────────────────────────────┘ └───────────────────────────┘
```

## TypeScript 7 Engine

- **`typescript/unstable/async`**: drives the native Go TS7 compiler process directly; `typeprobe/testing` shares one idle-`unref()`'d TS7 session per test process.
- **`typescript/unstable/ast` & scanner**: parses declaration headers (`<TypeParams>`, `extends`/`implements`), scans fuzzy symbol candidates outside comments and strings, and tokenizes printed types with balanced generic nesting (`>>`, `>>>`, `>=`).
- **`typescript/unstable/fs`**: 3-state in-memory overlays (`string` override, `null` deleted, `undefined` disk fall-through) powering `diff` git refs, `api` package probes, and `eval` isolated snippets with zero disk writes.

## Timeouts

Every CLI command runs under a `--timeout` watchdog (see [Shared Flags & Exit Codes](./cli.md#shared-flags-exit-codes) for per-command defaults). On expiry, `typeprobe` hard-kills hung TS7 processes and terminates TS6 cost workers, exiting with a structured `TimeoutError`.

## Binary Resolution

`src/core/ts7-exe.ts` resolves the TS7 executable in priority order and emits the chosen binary under `compiler` in every `--format json` output:

| Priority | `source` | Lookup |
| --- | --- | --- |
| 1 | `env` | `TYPEPROBE_TS_EXE` env override (fails immediately if missing). |
| 2 | `project` | Ancestor walk from the target project's `node_modules` (`@typescript/typescript-*`, `@typescript/native-preview-*`, or TS7+ via `typescript/package.json` — picks up `@effect/tsgo` and workspace hoisting). |
| 3 | `colocated` | Binary beside `process.execPath` (`typeprobe-tsgo`, `tsgo`, `tsc`, `lib/tsc`). |
| 4 | `bundled` | Source checkout `node_modules` when running uncompiled under Bun. |
| 5 | `path` | `tsgo` on `PATH`. |
| 6 | `bundled` | Build-time fallback path or `cwd` `node_modules`. |

## Lazy TS6 Cost Checker

TypeScript 7 does not yet expose per-symbol instantiation counters, so `src/core/cost-ts6.ts` lazy-loads `typescript6` only when `--cost` or cost gates run, keeping zero startup overhead when unused. When `--timeout` is active, each run shares one terminable Bun `Worker`; decompressed libs and `mtime`/`size`-validated `ts6.Program` instances stay cached across files in that run.

- **`surface` cost**: evaluates exported declarations via `getTypeAtLocation` + `typeToString` in a fresh checker, measuring the cost paid by consumers.
- **`check` cost**: runs `getDiagnostics(sourceFile)` in a second fresh checker, measuring implementation bodies so casts or heavy initializers cannot hide behind thin annotations.

## Single-Binary Build

`bun run build` compiles `src/bin.ts` into `dist/typeprobe` (`dist/typeprobe.exe`) and embeds the gzipped TS6 `lib.*.d.ts` files (`~544 KiB`) so `--cost` works from any directory without `node_modules`.
