# typeprobe v5

Agent-first **TypeScript 7+ & Effect 4+** type-surface testguard CLI and async testing library.

`typeprobe` guards exported type ergonomics and instantiation budgets in CI (`audit` & `diff`), provides surgical multi-target hover (`hover`), installed-package API exploration (`api`), and in-project snippet evaluation (`eval`), and ships lean async test assertions (`typeprobe/testing`) for `bun:test` and Effect tests.

## Install & Build

```bash
bun install
bun run build        # compiles standalone dist/typeprobe(.exe)
bun run typecheck    # TS 7.0.2 tsc --noEmit
bun run lint         # Biome check
bun test             # unit + CLI + compiled-binary tests
```

## CLI Commands

| Command | Purpose |
| --- | --- |
| `typeprobe audit <file\|dir\|package.json\|glob...>` | Audit exported types (or `--all`) for readability (`--readable`), `any` leaks (`--no-any`), printed size (`--max-type-chars`), structural complexity (`--max-nodes`, `--max-depth`), and deterministic TS6 instantiation budgets (`--cost`, `--max-instantiations`, `--max-types`, `--max-total-instantiations`, `--max-check-instantiations`). Defaults to `--top 30` in compact mode (`--top 0` for all, JSON always emits all) with issues floated first and `--sort cost\|chars\|size\|name\|source`. Exits `1` on violation. |
| `typeprobe diff [base-ref]` | Semantic diff of exported type surfaces between `base-ref` (default `HEAD`) and the working tree, evaluated in-memory via TS7's virtual FS overlay without mutating the repo. Pass `--fail-on-regressions` to exit `1` on readability regressions or newly introduced `any`. |
| `typeprobe hover <target...>` | Inspect 1 or many targets in one warm TS7 session (`<file>:<name>`, `<file>:<name>:<line>`, `<file>:<line>:<text>`, `<file>:<line>:<col>`) — always reports metrics & readability issues; supports `--full`, `--readable` (gate exit 1), `--cost`, `--docs`, `--sort-unions`, `--max-chars`. |
| `typeprobe api <specifier\|dir\|file> [symbol...]` | Explore TS7-resolved exports of installed packages (e.g. `effect/Schema`, `effect/cli`), package directories, or local modules in ONE session. Symbol drill-down prints full AST `<TypeParams>` + `extends` headers, own members by default (`--inherited` opt-in), merged function + interface + namespace facets, and `.d.ts` `file:line` locations while collapsing >3-overload methods like `Pipeable.pipe` unless explicitly drilled (`Codec.pipe --full`). |
| `typeprobe eval [code]` | Type-check and inspect a TypeScript snippet in-memory inside the project's real `tsconfig.json` & `node_modules` (auto-reads piped stdin, `-`, `--stdin`, or `--file <path>`). Exits `1` on diagnostics or `--readable` failures. |
| `typeprobe guide` | Print intent-driven agent recipes, copy-paste `typeprobe/testing` reference (`--testing`), or a 3-line `AGENTS.md` snippet (`--agents-md`). |

Shared flags:
- `-p, --project <tsconfig>` — explicit `tsconfig.json` or directory (defaults to nearest `tsconfig.json`).
- `-f, --format compact|json` — compact agent-first text (default) or untruncated `effect/Schema` JSON.

### Drop-in `AGENTS.md` Snippet

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval` (via stdin) to test type-level snippets inside the project's `tsconfig.json`.
- Use `typeprobe audit <dir|file> --readable --cost` and `typeprobe diff HEAD --fail-on-regressions` to guard exported type ergonomics and instantiation budgets (keep `tsc --noEmit` for whole-repo error checking).
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags and `typeprobe/testing` helper signatures.
```

### Compiler Resolution
- **Primary engine (TS7+)**: resolves the target project's own `node_modules/typescript` (including `@effect/tsgo`-patched binaries and workspace `customConditions` / conditional `package.json` `exports`) before falling back to co-located `typeprobe-tsgo`, `tsgo` on `PATH`, or bundled TS7. Override with `TYPEPROBE_TS_EXE`.
- **Deterministic per-symbol cost (`--cost` / `--max-instantiations`)**: lazily loads an isolated TS6 fresh-checker module (`src/core/cost-ts6.ts`) with embedded `lib.*.d.ts` only when cost metrics are requested — zero startup overhead otherwise.

### Examples

```bash
# Audit a workspace package's conditional exports in CI
typeprobe audit packages/battery/auth --readable --no-any --max-total-instantiations 10000

# Catch silent type widening or readability regressions in a PR
typeprobe diff origin/main --fail-on-regressions

# Inspect multiple symbols in one TS7 session without Pipeable.pipe overload vomit
typeprobe api effect/Schema Codec Decoder Opaque Struct Struct.Fields -p tsconfig.json

# Evaluate a snippet via stdin inside the project's real tsconfig & node_modules
echo 'import * as S from "effect/Schema"; export const x = S.Struct({ id: S.String })' | typeprobe eval -p tsconfig.json
```

## Type-Craft & Stopping Rules

- Prefer `interface extends` over `&` intersections (cached nominally by TS, flat hovers).
- Annotate exported schema/factory boundaries (`export const X: Schema.Decoder<T>` / `Schema.Codec<T>`) to stop recursive inference and `.d.ts` bloat.
- Open literal unions: use `"a" | "b" | (string & {})` (verify autocomplete with `inferredCompletions`, never `Exclude`).
- Never game `--cost` by erasing compile-time verification (`as unknown as`, `Record<string, AnySchema>`) or duplicating disconnected types — keep runtime definitions statically checked against one source of truth (thin `CodecLike` / mapped wrappers if Effect's full `Schema.Codec` hierarchy is hot).
- Stopping rule: once readability issues = `0`, `surface` cost is low (`<1k` inst/module), and `tsc` check time is fast, stop micro-optimizing `check` cost.

## Testing Library (`typeprobe/testing`)

Async helpers backed by a shared, idle-unref'd TS7 session (run `typeprobe guide --testing` for exact option shapes):

```ts
import { expect, test } from "bun:test";
import {
	expectType,
	expectTypes,
	inferredCompletions,
	inferredTypeCost,
} from "typeprobe/testing";

test("exported types stay readable and cheap", async () => {
	const mod = new URL("../src/api.ts", import.meta.url);
	await expectType(mod, { name: "User", readable: true, noAny: true, maxInstantiations: 500 });
	await expectTypes(mod, { types: [{ name: "createUser" }, { name: "User" }], maxInstantiations: 2_000 });
	expect(await inferredCompletions(mod, { line: 12, text: 'status = "' })).toContain("open");
});
```

Effect v4 users can also consume `Typeprobe` and `TypeprobeLive` directly from `"typeprobe"`.
