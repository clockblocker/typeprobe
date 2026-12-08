# typeprobe v5

Agent-first **TypeScript 7+ & Effect 4+** type-surface testguard CLI and async testing library.

`typeprobe` guards exported type ergonomics and instantiation budgets in CI (`audit` & `diff`), provides surgical multi-target hover (`hover`) and installed-package API exploration (`api`), and ships lean async test assertions (`typeprobe/testing`) for `bun:test` and Effect tests.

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
| `typeprobe audit <file\|dir\|package.json\|glob...>` | Audit exported types (or `--all`) for readability (`--readable`), `any` leaks (`--no-any`), printed size (`--max-type-chars`), structural complexity (`--max-nodes`, `--max-depth`), and deterministic TS6 instantiation budgets (`--cost`, `--max-instantiations`, `--max-types`, `--max-total-instantiations`). Exits `1` on violation. |
| `typeprobe diff [base-ref]` | Semantic diff of exported type surfaces between `base-ref` (default `HEAD`) and the working tree, evaluated in-memory via TS7's virtual FS overlay without mutating the repo. Pass `--fail-on-regressions` to exit `1` on readability regressions or newly introduced `any`. |
| `typeprobe hover <target...>` | Inspect 1 or many targets in one warm TS7 session (`<file>:<name>`, `<file>:<name>:<line>`, `<file>:<line>:<text>`, `<file>:<line>:<col>`) with `--full`, `--readable`, `--cost`, `--docs`, `--sort-unions`, `--max-chars`. |
| `typeprobe api <specifier-or-file> [symbol]` | Explore TS7-resolved exports of installed packages (e.g. `effect/Schema`, `effect/cli`, `@effect/platform-bun`) or local modules with namespace drill-down (`effect/cli Command.make`), `--grep`, `--limit`, `--full`, `--docs`. |
| `typeprobe guide` | Print a concise ~18-line agent cheat sheet (useful as a 1-line pointer in `AGENTS.md`). |

Shared flags:
- `-p, --project <tsconfig>` — explicit `tsconfig.json` or directory (defaults to nearest `tsconfig.json`).
- `-f, --format compact|json` — compact agent-first text (default) or untruncated `effect/Schema` JSON.

### Compiler Resolution
- **Primary engine (TS7+)**: resolves the target project's own `node_modules/typescript` (including `@effect/tsgo`-patched binaries and workspace `customConditions` / conditional `package.json` `exports`) before falling back to co-located `typeprobe-tsgo`, `tsgo` on `PATH`, or bundled TS7. Override with `TYPEPROBE_TS_EXE`.
- **Deterministic per-symbol cost (`--cost` / `--max-instantiations`)**: lazily loads an isolated TS6 fresh-checker module (`src/core/cost-ts6.ts`) with embedded `lib.*.d.ts` only when cost metrics are requested — zero startup overhead otherwise.

### Examples

```bash
# Audit a workspace package's conditional exports in CI
typeprobe audit packages/battery/auth --readable --no-any --max-total-instantiations 10000

# Catch silent type widening or readability regressions in a PR
typeprobe diff origin/main --fail-on-regressions

# Inspect multiple targets with cost & readability in one call
typeprobe hover src/services/Client.ts:Client src/domain/issue.ts:BatchItem --readable --cost

# Explore Effect 4 APIs without grepping node_modules/**/*.d.ts
typeprobe api effect/Schema --grep Struct
typeprobe api effect/cli Command.make
```

## Testing Library (`typeprobe/testing`)

Async helpers backed by a shared, idle-unref'd TS7 session (no worker-thread hacks or manual teardown):

```ts
import { expect, test } from "bun:test";
import {
	expectType,
	expectTypes,
	inferredCompletions,
	inferredType,
	inferredTypeCost,
	inferredTypeIssues,
} from "typeprobe/testing";

test("exported types stay readable and cheap", async () => {
	await expectType(new URL("../src/api.ts", import.meta.url), {
		name: "User",
		readable: true,
		noAny: true,
		maxInstantiations: 500,
	});

	await expectTypes(new URL("../src/api.ts", import.meta.url), {
		types: [{ name: "createUser" }, { name: "User" }],
		readable: true,
		maxInstantiations: 2_000,
	});

	const completions = await inferredCompletions(
		new URL("../src/usage.ts", import.meta.url),
		{ line: 12, text: 'status = "' },
	);
	expect(completions).toContain("open");
});
```

Effect v4 users can also consume `Typeprobe` and `TypeprobeLive` directly from `"typeprobe"`.
