import { Command, Flag } from "effect/cli";
import { AGENTS_MD_SNIPPET } from "../../guide-snippets.ts";
import { emitStdout } from "../shared.ts";

const AGENT_GUIDE = `# typeprobe v5 — TypeScript 7+ Type-Surface Testguard & Agent CLI

## When to Use Which Command
1. **Audit exported types & CI budgets** (files, dirs, \`package.json\` exports, globs — follows barrel re-exports with dedup, defaults to \`--top 30\`, issues first, collapses clean files in >5-file audits unless \`--full\` / \`--top 0\`, shows inline \`[... | Xc, dN]\` size/depth):
   \`typeprobe audit packages/my-lib --readable --no-any --cost --max-total-instantiations 10000\`
   - Readability issues & \`any-leak\` are always reported inline; \`--readable\` gates \`utility-type\`/\`object-intersection\`/\`truncation\` and \`--no-any\` gates \`any-leak\` separately (exempts \`string & {}\`, branded primitives \`string|number|bigint|symbol|boolean & { ... }\`, \`Readonly<Record<K, V>>\`, Effect \`Data.TaggedError\` / \`Data.Error\`).
   - Also: \`--sort cost|chars|name|source\` (\`cost\` tie-breaks by \`chars\` desc → \`nodes\` desc → \`name\`; JSON stays \`source\` unless \`--sort\`/\`--cost\`), \`--top 0\`, \`--full\`, \`--max-type-chars N\`, \`--max-check-instantiations N\`, \`--allow "..."\`, \`--all\`; \`--cost\` reuses one TS6 worker and shows both \`surface\` export cost and \`check\` body cost split into \`own + imported\` (with top imported files).
2. **Catch PR / refactor type drift** (in-memory TS7 virtual FS overlay, zero repo mutations; follows barrel re-exports, tags inline \`[REGRESSION: any, Omit, intersection, ...]\` reasons, supports \`git diff\`-style positional file/dir scoping):
   \`typeprobe diff HEAD --fail-on-regressions\` | \`typeprobe diff HEAD packages/a/src src/types.ts\` (also: \`-- <paths...>\`, \`--files a.ts,b.ts\`, \`--full\`, \`--max-chars N\`, \`--allow "..."\`)
3. **Inspect 1+ symbols, expressions, or cursor completions in one call** (untruncated TS7 by default, always reports metrics, readability issues & \`any-leak\`):
   \`typeprobe hover src/api.ts:createClient src/api.ts:42:result --cost --docs\` (gates: \`--readable\`, \`--no-any\`, \`--allow "..."\`; compact cap: \`--full\` / \`--max-chars N\`; exact VS Code LSP tooltip: \`--verbosity 0|1|2\`)
   \`typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED\` (also \`--cursor end|start|N\` — implies \`--completions\`, \`--limit N\`)
4. **Explore installed packages or local modules** (isolated virtual tsconfig for packages, zero \`.d.ts\` grepping; own members capped at 40 when targeted, \`--max-chars 4000\`):
   \`typeprobe api effect/Schema Codec Decoder Struct Struct.Fields -p tsconfig.json\`
   (also: \`--grep <re>\` filters listings OR members on targeted symbols like \`api typescript/unstable/async Checker --grep "Export|Alias"\`, \`--inherited\`, \`--full\` expands all members/overloads/signatures, \`--limit N\`, \`typeprobe api ./packages/pkg\`)
5. **Type-check, inspect, or test cursor completions on a snippet inside the project's real \`tsconfig.json\` & \`node_modules\`** (fast single-file isolated mode by default — inherits \`compilerOptions\`/\`paths\`/\`customConditions\` without loading \`tsconfig.include\`; pass \`--full-project\` only when relying on unimported ambient \`.d.ts\` files or module augmentations; supports \`--file <path>\`, \`--readable\`, \`--no-any\`, \`--allow "..."\`, \`--cost\`, \`--full\`):
   - Fast single-file prototyping (distributive conditionals, nested lookups, large unions): use \`typeprobe eval -p tsconfig.json\` instead of scratch \`tsconfig.json\` + raw \`tsc\` — isolated by default with a 20s watchdog that hard-kills combinatorial hangs cleanly.
   - Virtual file placement (\`--file <path>\`): pipe stdin or pass inline code with \`--file tests/types/probe.ts -p tsconfig.json\` to place the in-memory snippet at that exact path without touching disk (resolves relative imports like \`../../src/index.js\` and can overlay existing files).
   - PowerShell: \`@' import * as S from "effect/Schema"; export const x = S.Struct({ id: S.String }) '@ | typeprobe eval -p tsconfig.json\`
   - Bash: \`typeprobe eval -p tsconfig.json <<< 'import * as S from "effect/Schema"; export const x = S.String'\`
   - Open-union autocomplete check (zero fixture files): \`typeprobe eval --completions --contains OPEN,CLOSED <<< 'type S = "OPEN" | "CLOSED" | (string & {}); const s: S = "/*|*/";'\`
6. **Profile whole-project TS7 check time** (wraps TS7 \`--generateTrace\` with auto-cleaned temp dir — directory rollups, slowest files, hot expressions mapped to \`file:line:col\` + source snippet, and depth/recursion limit counts):
   \`typeprobe trace -p tsconfig.json --top 15 --group-depth 3\` (also: \`--min-ms N\`, \`--max-check-ms N\` CI gate)

## Type-Craft & Stopping Rules
- Prefer \`interface extends\` over \`&\` intersections (cached nominally by TS, flat hovers).
- Annotate exported schema/factory boundaries (\`export const X: Schema.Decoder<T>\` / \`Schema.Codec<T>\`) to stop recursive inference and \`.d.ts\` bloat.
- Open literal unions: use \`"a" | "b" | (string & {})\` (verify autocomplete with CLI \`eval --completions --contains a,b\` / \`hover --completions\`, or \`inferredCompletions\` when \`typeprobe\` is already in \`package.json\`; never \`Exclude\`).
- Never game \`--cost\` by erasing compile-time verification (\`as unknown as\`, \`Record<string, AnySchema>\`) or duplicating disconnected types — keep runtime definitions statically checked against one source of truth (thin \`CodecLike\` / mapped wrappers if Effect's full \`Schema.Codec\` hierarchy is hot).
- Preserve clean generic constraints & pivot fast on \`TS2590\` / timeout: never widen public generic constraints with sentinel types (\`unique symbol\`, e.g. \`L extends Language | All = All\`) or layer conditional dispatch branches just to chase \`0\`-inst toy scores — that breaks TypeScript's covariant/lazy assignability shortcuts for downstream generic callers (\`<L extends SubUnion>\`). Always test a real downstream generic call site via \`typeprobe eval -p tsconfig.json\` (and test a concrete call site with \`eval --readable\` for generic helpers returning \`T & ...\` or \`Omit<S, ...>\` so callers see flat hovers); if you hit \`TS2590\` or a timeout, simplify the representation rather than layering conditional workarounds.
- **3-Layer Consumer Hover Probe**: verify a refactor in ONE \`typeprobe eval --readable --cost\` call across (1) exported values/functions (\`const v = fn\`), (2) concrete type instantiations (\`declare const d: MyType<"de", "NOUN">\`), and (3) concrete generic call sites (\`const c = fn(d)\`).
- **Miniature Compatibility Matrix**: before rewriting codegen or generic type algebras, pipe a 3–4 route miniature + real downstream generic callers (contravariant callbacks, sub-union \`<L extends SubUnion>\`, \`@ts-expect-error\`) into \`typeprobe eval --cost --readable\` (~1s per candidate, catches \`TS2590\` & variance breaks before touching files).
- Stopping rule: once readability issues = \`0\`, \`surface\` cost is low (\`<1k\` inst/module), and \`tsc\` check time is fast, stop micro-optimizing \`check\` cost.

## \`typeprobe/testing\` (run \`typeprobe guide --testing\` for copy-paste example, portability rule & result shapes)
- **Portability**: only import \`typeprobe/testing\` if \`typeprobe\` is already in \`package.json\` — never add a local \`file:\` dependency (use CLI \`audit\` / \`hover --completions\` / \`eval --completions\` otherwise).
- \`await expectType(file, { name | line+text | line+column, printed?, readable?, noAny?, maxChars?, maxNodes?, maxDepth?, maxInstantiations?, maxTypes?, project? })\`
- \`await expectTypes(file, { types: [...], readable?, noAny?, maxInstantiations?, maxTypes?, project? })\`
- \`await inferredType(file, target)\` | \`await inferredTypeInfo(file, target)\` | \`await inferredTypeCost(file, target | { names } | { targets })\` | \`await inferredCompletions(file, { line, text, cursor? })\` | \`await inferredTypeIssues(file, target)\`

Shared flags: \`-p, --project <tsconfig>\` | \`-f, --format compact|json\` (JSON is never truncated) | \`--timeout <sec>\` (watchdog killing hung TS7 & TS6; default: \`20s\` eval/hover/api, \`60s\` audit/diff, \`120s\` trace, \`0\` = unlimited).
Sub-guides: \`typeprobe guide --testing\` | \`typeprobe guide --agents-md\`.
`;

const TESTING_GUIDE = `# typeprobe/testing — Async Type-Testing Quick Reference

## Portability Rule (Read First)
- If the target repo does **NOT** already depend on \`typeprobe\` in \`package.json\`, **do NOT add a local \`file:\` / path dependency** just to write tests (it breaks \`bun install\` on CI and other machines).
- Instead, use the \`typeprobe\` CLI (\`typeprobe audit --readable --no-any --cost\`, \`typeprobe hover <file>:<line>:<col> --completions --contains ...\`, \`typeprobe eval --completions --contains ...\`) or \`tsc --noEmit\` in tests (guard CLI tests on \`typeprobe\` being on \`PATH\`).
- When a repo *does* depend on \`typeprobe\`, inspect its exact API with \`typeprobe api typeprobe/testing\` or \`typeprobe api typeprobe\` instead of reading \`typeprobe\` source files.

\`\`\`ts
import { expect, test } from "bun:test";
import { expectType, expectTypes, inferredCompletions, inferredTypeCost } from "typeprobe/testing";

const mod = new URL("../src/api.ts", import.meta.url);
test("public types stay readable and cheap", async () => {
  await expectType(mod, { name: "User", readable: true, noAny: true, maxInstantiations: 500 });
  await expectTypes(mod, { types: [{ name: "createUser" }, { name: "User" }], maxInstantiations: 2_000 });
  expect(await inferredCompletions(mod, { line: 12, text: 'status = "' })).toContain("open");
});
\`\`\`

## Targets & Options
- **file**: \`string | URL\` (prefer \`import.meta.url\` or \`new URL("./file.ts", import.meta.url)\`)
- **target**: \`{ name, line? }\` | \`{ line, text, occurrence? }\` | \`{ line, column }\` (1-based)
- **base options**: \`project?: string\`, \`timeoutMs?: number\`, \`full?: boolean\` (default \`true\`), \`includeDocs?: boolean\`, \`sortUnions?: boolean\`
- **cleanup**: \`await close()\` closes the shared TS7 session and clears TS6 caches (optional; idle processes are auto-\`unref()\`'d).
- **expectType checks**: \`printed?: string\`, \`readable?: boolean | ReadabilityRules\`, \`noAny?: boolean\`, \`maxChars?: number\`, \`maxNodes?: number\`, \`maxDepth?: number\`, \`maxInstantiations?: number\`, \`maxTypes?: number\`
- **ReadabilityRules**: \`{ utilityTypes?: string[] | false, objectIntersections?: boolean, truncation?: boolean, noAny?: boolean, maxChars?: number, allow?: string[] }\`
- **inferredCompletions**: \`{ line, text, occurrence?, cursor?: "end" | "start", project? }\` or \`{ line, column, project? }\`
- **inferredTypeCost**: single target -> \`{ instantiations, types }\`, \`{ names: [...] }\` -> \`Record<string, TypeCost>\`, \`{ targets: [...] }\` -> \`TypeCost[]\`

## Programmatic \`Typeprobe\` Service Result Shapes (\`import { Typeprobe, TypeprobeLive } from "typeprobe"\`)
- \`Typeprobe.audit(inputs, opts)\` -> \`AuditOutput\`:
  - \`passed: boolean\`, \`violations: { file?, symbol?, line?, gate, message }[]\`, \`files: AuditFile[]\`, \`projectCost?\`, \`compiler\`
  - \`files[i]\` (\`AuditFile\`): \`{ file, configFile?, totals: { symbols, issues, chars, nodes, maxDepth, maxUnion }, combinedCost?: { instantiations, types }, checkCost?: { instantiations, types }, checkBreakdown?: { own, imported, topImported }, symbols: AuditSymbol[] }\`
    *(exported surface cost is \`files[i].combinedCost?.instantiations\`, body check cost is \`files[i].checkCost?.instantiations\` split by \`checkBreakdown\`, issue count is \`files[i].totals.issues\`)*
  - \`files[i].symbols[j]\` (\`AuditSymbol\`): \`{ name, kind, exported, line, column, definedIn?, signature, issues, metrics: { chars, nodes, depth, unionMembers, intersections }, cost?: { instantiations, types } }\`
- \`Typeprobe.evalCode(code, opts)\` -> \`{ passed, errorCount, diagnostics, symbols, surfaceCost?, checkCost? }\`
- \`Typeprobe.trace(opts)\` -> \`{ wallCheckMs, cpuCheckMs, totalFiles, totalHotspots, directories, files, hotspots, limitEvents, project, groupDepth, hint?, passed, compiler }\`
- \`Typeprobe.completionsAtTargets(targets, opts)\` / \`evalCompletions(code, opts)\` -> \`{ passed, results: { file, line, column, completions: string[], entries, missing?: string[] }[] }\`
- Discover full signatures anytime via \`typeprobe api typeprobe\` or \`typeprobe api typeprobe/testing\`.
`;

export const guideCommand = Command.make(
	"guide",
	{
		testing: Flag.Boolean("testing").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Print a copy-paste bun:test example and exact typeprobe/testing option shapes.",
			),
		),
		agentsMd: Flag.Boolean("agents-md").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Print a 3-line AGENTS.md drop-in snippet."),
		),
	},
	(config) => {
		if (config.testing) return emitStdout(TESTING_GUIDE);
		if (config.agentsMd) return emitStdout(AGENTS_MD_SNIPPET);
		return emitStdout(AGENT_GUIDE);
	},
).pipe(
	Command.withDescription(
		"Print intent-driven agent cheat sheet, typeprobe/testing reference (--testing), or 3-line AGENTS.md snippet (--agents-md).",
	),
);
