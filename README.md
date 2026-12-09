<p align="center">
  <img src="./typeprobe-logo.svg" alt="typeprobe" width="84" />
</p>

# typeprobe

**Audit, diff, and gate TypeScript exported type surfaces — built on TypeScript 7.**

`tsc --noEmit` proves code compiles, not that module boundaries stay clean. `typeprobe` catches hover walls, silent `any` leaks, broken autocomplete, and runaway instantiations when cleaning up a codebase or designing deep modules behind thin interfaces.

**Docs:** **[clockblocker.github.io/typeprobe](https://clockblocker.github.io/typeprobe/)** · [CLI Reference](./docs/cli.md) · [Testing Library](./docs/testing.md) · [Type-Craft Guide](./docs/type-craft.md) · [Architecture](./docs/architecture.md)

## What It Catches

```bash
typeprobe audit src/orders/schema.ts --readable --no-any --cost
```

Unannotated schema combinators compile cleanly under `tsc --noEmit` while pushing recursive hovers and silent `any` leaks onto every importer:

```ts
// Before — module surface: 872 inst · OrderSchema: 453c, 305 inst, depth 6 · Order: ! [any-leak]
const LineItemSchema = S.Struct({ sku: S.String, qty: S.Number, meta: S.Any });
export const OrderSchema = S.Struct({ id: S.String, customer: CustomerSchema, items: S.Array(LineItemSchema) });
export type Order = S.Schema.Type<typeof OrderSchema>;

// After — module surface: 4 inst · OrderSchema: 23c (S.Decoder<Order, never>), 0 inst, depth 1 · 0 issues
const LineItemSchema: S.Decoder<LineItem> = S.Struct({ sku: S.String, qty: S.Number, meta: S.Record(S.String, S.Unknown) });
export const OrderSchema: S.Decoder<Order> = S.Struct({ id: S.String, customer: CustomerSchema, items: S.Array(LineItemSchema) });
```

## Quick Start

Build the standalone binary once and add `dist/typeprobe` (`dist/typeprobe.exe` on Windows) to your `PATH`. Runs on any TypeScript repo with zero `package.json` changes:

```bash
git clone https://github.com/clockblocker/typeprobe.git
cd typeprobe
bun install && bun run build
```

```bash
# Fast native-TS7 sweep (surfaces readability issues, hover walls & any leaks inline)
typeprobe audit src
# Deep-dive instantiation cost on a hot file (TS6), or gate CI with --strict (--readable --no-any)
typeprobe audit src/hot.ts --cost
typeprobe audit src --strict

# Probe a type change in memory via stdin (zero scratch files, works in any TS repo)
echo 'interface Base { id: string; secret: string } export type User = Omit<Base, "secret"> & { role: string }' | typeprobe eval --readable --cost

# Inspect an installed package's exports without grepping node_modules/**/*.d.ts
typeprobe api effect/Schema Codec Decoder Struct.Fields -p tsconfig.json

# Catch exported type regressions or new any leaks before committing
typeprobe diff origin/main --fail-on-regressions
```

## Commands

All commands share `-p, --project <tsconfig>`, `-f, --format compact|json`, and `--timeout <seconds>`. See the [CLI Reference](./docs/cli.md).

| Command | Purpose |
| --- | --- |
| [`typeprobe audit`](./docs/cli.md#typeprobe-audit) | Audit files, barrels, and `package.json` exports for readability, `any` leaks, and `surface` + `check` cost budgets. |
| [`typeprobe diff`](./docs/cli.md#typeprobe-diff) | Diff exported type surfaces against any git ref in memory without touching your working tree. |
| [`typeprobe hover`](./docs/cli.md#typeprobe-hover) | Inspect symbol hovers, VS Code LSP tooltips (`--verbosity 0\|1\|2`), readability issues, or cursor completions. |
| [`typeprobe api`](./docs/cli.md#typeprobe-api) | Look up resolved exports and own members of installed packages or local modules. |
| [`typeprobe eval`](./docs/cli.md#typeprobe-eval) | Type-check, benchmark (`--cost`), or assert `/*\|*/` completions on an in-memory snippet. |
| [`typeprobe trace`](./docs/cli.md#typeprobe-trace) | Profile TS7 check time by directory, file, and hot `file:line:col` expression. |
| [`typeprobe guide`](./docs/cli.md#typeprobe-guide) | Print the CLI cheat sheet, `--testing` reference, or `--agents-md` snippet. |

## Coding Agents

Run `typeprobe guide --agents-md` and drop the 3-line block into `AGENTS.md`:

```markdown
## TypeScript Inspection (`typeprobe`)
- Use `typeprobe api <pkg> [Symbol...] [--grep <re>]` instead of grepping `node_modules/**/*.d.ts`, and `typeprobe eval --cost --no-any` (or `--completions`) via stdin instead of scratch `.ts` files or raw `tsc`.
- Explore fast with native TS7 (`typeprobe audit <dir>` and `typeprobe trace -p tsconfig.json`), then run targeted `typeprobe audit <file> --cost` on hot files (or `--project-cost` for whole-project TS7 counts); use `typeprobe audit <path> --strict` (`--readable --no-any`) and `typeprobe diff HEAD --fail-on-regressions` as CI gates.
- Run `typeprobe guide` or `typeprobe guide --testing` for exact flags, Type-Craft stopping rules, and `typeprobe/testing` helper signatures.
```

## Testing Library

For type, readability, instantiation, and autocomplete assertions inside `bun:test` or Vitest, import `typeprobe/testing` (see [Testing Library](./docs/testing.md)):

```ts
import { expect, test } from "bun:test";
import { expectType, expectTypes, inferredCompletions } from "typeprobe/testing";

test("exported types stay readable, autocomplete-safe, and cheap", async () => {
	const mod = new URL("../src/api.ts", import.meta.url);
	await expectType(mod, { name: "User", readable: true, noAny: true, maxInstantiations: 500 });
	await expectTypes(mod, { types: [{ name: "createUser" }, { name: "User" }], maxInstantiations: 2_000 });
	expect(await inferredCompletions(mod, { line: 12, text: 'status = "' })).toContain("open");
});
```

## Contributing

```bash
bun install
bun run typecheck    # TS 7 tsc --noEmit
bun run lint         # Biome check
bun test             # unit + CLI + compiled-binary tests
bun run docs:build   # build static site into site/ and validate links
bun run build        # compile standalone dist/typeprobe(.exe)
```
