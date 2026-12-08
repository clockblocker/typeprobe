# Benchmarks & Field Notes

What `typeprobe` actually changes on real TypeScript refactors — measured in blinded A/B runs, with full methodology, exact numbers, honest tradeoffs, and the real failure modes that shaped v5.

## Evaluation Protocol

Every benchmark below follows the same blinded A/B harness on real TypeScript repositories:

- **Controlled variables**: identical model, identical starting commit, and identical task prompt — differing by a single neutral line in the treatment arm noting that `typeprobe` is installed on `PATH`.
- **Independent scoring**: every arm is scored after completion using the same commands on the resulting tree (`tsc --noEmit --extendedDiagnostics --checkers 1`, `typeprobe audit --readable --no-any --cost`, and a full tool/trace audit counting `.d.ts` reads, scratch files created, failed commands, and unchecked casts).
- **No synthetic microbenchmarks**: all measurements come from end-to-end refactors where codegen, runtime schemas, unit tests, and downstream callers all have to compile and pass together.

---

## Case Study 1: `better-gh` — Effect v4 GraphQL Schema Codegen & Client Wiring

### The Task

Refactor `scripts/codegen-effect-schema.ts` and its generated output `src/generated/github-schemas.ts` (**207 exported symbols**) to:

1. Shrink massive hover walls and instantiation cost across the generated Effect v4 GraphQL schemas.
2. Preserve open-enum editor autocomplete and strict `__typename` discriminated-union narrowing.
3. Replace **44** `any`-typed normalizers in `GitHubClient.ts` with statically checked decoders.

### Baseline (`src/generated/github-schemas.ts`)

Before any refactor, `tsc --noEmit` passed cleanly while hiding severe type-surface degradation:

| Baseline Metric | Value | Notes |
| --- | --- | --- |
| Exported `surface` instantiations | `65,986` | Paid by downstream consumers importing the schema module |
| Implementation `check` (body) instantiations | `39,295` | Paid when checking initializers inside `github-schemas.ts` |
| Max type nesting depth | `37` | Deep recursive `Schema.Struct<...>` expansion |
| `GitHubOperationDataSchemas` hover | `39,627c` (`24,075` inst) | Depth `37` — unusable editor tooltip |
| `PRCoreFields` hover | `4,358c` (`14,871` inst) | Heavy fragment hover wall |
| Silent `any` leaks in schemas | `1` (`GetPRChecksData`) | Accepted silently by `tsc --noEmit` |
| `any` normalizers in `GitHubClient.ts` | `44` | Unchecked response normalization |

### Verified 4-Arm Progression

We ran one control arm without `typeprobe` and three progressive treatment arms as `typeprobe` evolved from `v5.0` through `v5.1` + Type-Craft stopping rules:

| Metric | Baseline | Control A (no `typeprobe`) | Treatment B (`v5.0`) | Treatment C (`v5.1`) | Treatment D (`v5.1` + Type-Craft) |
| --- | --- | --- | --- | --- | --- |
| Wall time | — | `25m 34s` | `27m 19s` | `30m 13s` | `29m 06s` *(82s polish tail)* |
| Exported `surface` inst | `65,986` | `147` | `176` | `200` | **`55` (`-99.92%`)** |
| Body `check` inst | `39,295` | `9,141` *(unchecked casts)* | `34,308` *(strict)* | `17,249` *(strict, 0 casts)* | `25,028` *(strict, +4 ops & +6 fragments)* |
| `GitHubOperationDataSchemas` | `39,627c` (`24,075` inst, d37) | — | — | — | **`28c` (`0` inst, d0)** |
| `PRCoreFields` hover | `4,358c` (`14,871` inst) | `1,717c` | `1,078c` | `1,058c` | `1,356c` *(d3)* |
| Silent `any` (`GetPRChecksData`) | Present (`1`) | **Missed** | **Caught** | **Caught** | **Caught (`0` issues / `0` `any`)** |
| `Schema.d.ts` reads (`R+G`) | — | `4+3g` | `5+2g` *(pre-`api --grep`)* | **`0`** (`typeprobe api`) | **`0`** (`typeprobe api`) |
| Scratch / temp `.ts` files | — | **`29`** | **`0`** (`typeprobe eval`) | **`0`** (`typeprobe eval`) | **`0`** (`typeprobe eval`) |
| Failed `typeprobe` commands | — | — | — | — | **`0`** |

*Legend:* `Schema.d.ts` reads are reported as `R+Gg` (`R` full/sliced file reads + `G` grep loops over `node_modules/effect/.../Schema.d.ts`).

### Honest Takeaways & Caveats

- **Wall time was not faster.** Control A finished in `25m 34s` vs. `29m 06s` for Treatment D (including an `82s` polish tail). On a 25–30 minute refactor, `typeprobe` is **not** a raw speed shortcut — it trades a couple of minutes of verification for measurably stronger type guarantees.
- **Control A's low `check` cost (`9,141`) came from erasing type safety.** Without visibility into both `surface` and `check` cost, Control A typed its helper as `Record<string, AnySchema> as unknown as Schema.Codec<T, E>` — dropping checker work by turning off compile-time field verification. Treatments B, C, and D kept strict key + value checking with zero unchecked casts.
- **Silent `any` leaks slip past `tsc --noEmit` and manual review.** Control A missed the silent `any` leak in `GetPRChecksData`. Every `typeprobe` arm caught it via `audit --no-any`, and Treatment D finished with `0` readability issues and `0` `any` leaks while covering `+4` extra operations and `+6` extra fragments beyond the earlier arms.
- **Zero `.d.ts` thrash and zero scratch files.** Control A created `29` temporary `.ts` probe files on disk and made `4` reads + `3` grep loops into `Schema.d.ts`. Treatment B eliminated scratch files (`0`) with `eval`, and adding `api --grep` in `v5.1` dropped `Schema.d.ts` reads from `5+2g` straight to `0` across Treatments C and D.
- **What still needed work (Run D finding):** Treatment D surfaced a documentation gap in `typeprobe guide --testing` that led the agent to read extra source files to confirm helper result shapes. That finding directly drove expanding `typeprobe guide --testing` with copy-paste examples and exact output shapes.

---

## Field Notes: Real Failure Modes That Shaped `typeprobe` v5

Beyond single-repo scorecards, several concrete failure modes observed during real monorepo refactors directly changed `typeprobe`'s architecture and defaults:

### 1. Goodharting `surface` Cost With Unchecked Casts

Early type-cost experiments showed how easy it is to drive exported `surface` instantiations close to zero by annotating an export with a clean interface and stuffing `as unknown as Schema.Codec<T, E>` or `Record<string, AnySchema>` into the implementation. The export looks cheap, but compile-time verification between runtime schemas and domain types quietly disappears.

**What changed in `typeprobe`:** `audit --cost` and `eval --cost` always report **`surface`** (consumer-facing exported type cost) and **`check`** (fresh-checker implementation body diagnostics cost) side by side, and [Type-Craft Rule 4](./type-craft.md#4-never-game-cost-by-erasing-compile-time-verification) pairs that metric with cast-free `CodecLike<out A>` wrappers so field checking stays real.

### 2. Chasing `0`-Instantiation Toy `eval` Scores With Sentinel Generics (`TS2590` & Checker Hangs)

In a large generic-heavy workspace, optimizing a type alias in isolation for a `0`-instantiation `eval --cost` score tempted widening a public generic constraint with a `unique symbol` sentinel (`L extends Language | All = All`) and branching with conditional types (`[L] extends [All] ? ... : ...`). Concrete unit probes passed cleanly, but downstream generic callers (`<L extends SubUnion>`) lost TypeScript's covariant and lazy assignability shortcuts — triggering `TS2590` (*Expression produces a union type that is too complex to represent*) and multi-minute `tsc` hangs across the full project.

**What changed in `typeprobe`:**

- **`eval` now runs in isolated single-file mode by default** (inheriting `compilerOptions`, `paths`, `customConditions`, and `node_modules` without loading unrelated `tsconfig.include` files; pass `--full-project` when you need unimported ambient `.d.ts` files).
- **Every command enforces a hard `--timeout` watchdog** (`20s` default for `eval`/`hover`/`api`, `60s` for `audit`/`diff`, `0` = unlimited) that hard-kills hung TS7 child processes and terminates TS6 cost `Worker`s instead of stalling a terminal or agent loop.
- **[Type-Craft Rule 5](./type-craft.md#5-preserve-clean-generic-constraints-pivot-fast-on-ts2590-timeout)** explicitly instructs testing a real downstream generic caller via `eval` and simplifying the underlying representation immediately on `TS2590` or `TimeoutError`.

### 3. The Blind-Spot Trap of Manual Hover Probes

When engineers or agents debug type walls with hand-rolled compiler scripts or ad-hoc LSP checks, they naturally inspect the two or three symbols they already suspect. In real workspaces, those targeted probes routinely miss 6,000–10,000-character expanded unions hiding on *other* exports in the same package or barrel.

**What changed in `typeprobe`:** `typeprobe audit` walks the entire exported surface of a file, barrel chain, or `package.json` `exports` map in one pass, sorts worst offenders first, and surfaces every readability issue, `any` leak, and size/depth outlier together — without leaving blind spots behind.

---

## When `typeprobe` Pays Off (and When Plain `tsc` Is Enough)

Use `typeprobe` selectively where type-surface quality actually moves the needle:

| Situation | Recommendation |
| --- | --- |
| **Plain application code with fast `tsc --noEmit`** (standard CRUD routes, React components, thin DTOs) | **Skip `typeprobe`.** Plain `tsc` / `tsgo` and your linter already cover what you need. |
| **Public libraries, SDKs, and shared workspace packages** | **High leverage.** `audit --readable --no-any` and `diff origin/main --fail-on-regressions` stop `Pick`/`Omit`/`&` hover walls and silent widening before consumers feel them. |
| **Schema- and combinator-heavy TypeScript** (Effect v4, Zod, Valibot, GraphQL/OpenAPI codegen, complex generic algebras) | **High leverage.** Measuring both `surface` and `check` cost plus nesting depth catches instantiation bombs and recursion-depth `any` collapses that compile cleanly. |
| **Coding agents refactoring typed codebases** | **High leverage.** `api` replaces `.d.ts` grep loops, `eval` replaces scratch `.ts` probe files, and `audit`/`diff` give agents a deterministic readability and `any`-leak gate. |
