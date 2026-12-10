import { Command, Flag } from "effect/cli";
import { AGENTS_MD_SNIPPET } from "../../guide-snippets.ts";
import { emitStdout } from "../shared.ts";

const AGENT_GUIDE = `# typeprobe v5 — TypeScript 7 Type-Surface CLI

## Commands
1. **\`typeprobe audit <inputs...>\`** — Audit files, dirs, barrels, or \`package.json\` exports for readability, \`any\` leaks, and cost budgets (compact defaults to issues-first → \`chars\` desc).
   - **Large-repo two-step workflow**: sweep fast with native TS7 (\`typeprobe audit packages/my-lib\` + \`typeprobe trace -p tsconfig.json\`), then run targeted \`typeprobe audit packages/my-lib/src/hot.ts --cost\` on hot files (or \`--project-cost\` for TS7 project totals; \`--cost\` runs single-threaded TS6 with 1 warm Program per tsconfig).
   - **CI gates**: \`typeprobe audit packages/my-lib --strict\` (shorthand for \`--readable --no-any\`; add \`--max-total-instantiations 10000\` or \`--max-type-chars N\`).
   - Issues, >16 KB hover walls (\`--max-type-chars 0\` to disable), & \`any-leak\` excerpts always print inline (exempts \`string & {}\`, branded primitives, broad/literal-key \`Readonly<Record<K, V>>\`, concise param \`Pick<Named, "k">\`, \`Data.TaggedError\` / \`Data.Error\`).
   - Flags: \`--sort cost|chars|name|source\`, \`--top 0\`, \`--full\`, \`--all\`, \`--allow "..."\`, \`--max-type-chars\`, \`--max-check-instantiations\` (\`--cost\` prints \`surface\` + \`check\` split into \`own + imported\`).
2. **\`typeprobe diff [base-ref] [paths...]\`** — Diff exported surfaces against a git ref in memory (follows barrels, supports \`git diff\` path scoping).
   \`typeprobe diff HEAD --fail-on-regressions\` | \`typeprobe diff HEAD -- packages/a/src\`
   - Flags: \`--files a.ts,b.ts\`, \`--full\`, \`--max-chars N\`, \`--allow "..."\`.
3. **\`typeprobe hover <targets...>\`** — Inspect symbols, expressions, VS Code LSP tooltips (\`--verbosity 0|1|2\`), or cursor completions in one TS7 session.
   \`typeprobe hover src/api.ts:createClient src/api.ts:42:result --cost --docs\`
   \`typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED\` (\`--cursor end|start|N\`, \`--limit N\`)
   - Gates/caps: \`--readable\`, \`--no-any\`, \`--allow "..."\`, \`--full\`, \`--max-chars N\`.
4. **\`typeprobe api <specifier> [symbols...]\`** — Inspect exports of installed packages (isolated tsconfig) or local modules without grepping \`.d.ts\` files.
   \`typeprobe api effect/Schema Codec Decoder Struct Struct.Fields -p tsconfig.json\`
   - Flags: \`--grep <re>\` (filters listing OR members on targeted symbols), \`--inherited\`, \`--full\`, \`--limit N\`, \`--docs\`.
5. **\`typeprobe eval [code]\`** — Type-check, benchmark (\`--cost\`), or test \`/*|*/\` completions on an in-memory snippet via stdin, inline arg, or \`--file <path>\`.
   - Isolated single-file mode by default; pass \`--full-project\` only for unimported ambient \`.d.ts\` files.
   - Stdin: \`typeprobe eval -p tsconfig.json --cost --no-any <<< 'import * as S from "effect/Schema"; export const x = S.String'\`
   - Virtual path: \`typeprobe eval --file tests/probe.ts -p tsconfig.json --readable <<< 'export { User } from "../src/index.ts";'\`
   - Completions: \`typeprobe eval --completions --contains OPEN,CLOSED <<< 'type S = "OPEN" | "CLOSED" | (string & {}); const s: S = "/*|*/";'\`
6. **\`typeprobe trace\`** — Profile TS7 \`--generateTrace\` into directory rollups, slowest files, hot \`file:line:col\` expressions, and depth-limit counts.
   \`typeprobe trace -p tsconfig.json --top 15 --group-depth 3 --max-check-ms 2500\` (also \`--min-ms N\`).

## Type-Craft & Stopping Rules
- Prefer \`interface extends\` over \`&\` intersections (nominally cached, flat hovers).
- Annotate exported schema/factory boundaries (\`Schema.Decoder<T>\` / \`Schema.Codec<T>\`) to stop recursive inference and \`.d.ts\` bloat.
- Open literal unions: use \`"a" | "b" | (string & {})\` (lock autocomplete with \`eval --completions --contains\`, never \`Exclude\`).
- Never game \`--cost\` with unchecked casts (\`as unknown as\`, \`Record<string, AnySchema>\`) — keep runtime definitions checked against one domain interface (use a thin typed wrapper interface if a schema library's full generic type is hot).
- Keep public generic constraints clean — avoid \`unique symbol\` sentinel constraints or conditional dispatch; they break downstream \`<L extends SubUnion>\` assignability and can trigger \`TS2590\` or timeouts. Simplify immediately on \`TS2590\` or timeout.
- **3-Layer Hover Probe**: verify refactors in one \`eval --readable --cost\` across (1) exported values/functions, (2) concrete type instantiations, and (3) concrete generic call sites.
- **Miniature Compatibility Matrix**: before changing codegen or generic algebras, test a 3–4 route miniature + downstream generic callers + \`@ts-expect-error\` in \`eval --cost --readable\`.
- **Stopping rule**: stop once readability issues = \`0\`, \`surface\` cost is \`<1k\` inst/module, and \`tsc --noEmit\` is fast. Don't annotate unused/low-fan-in generated exports just to chase isolated \`audit --cost\` scores (can regress whole-project check cost); always verify compile-time wins with uninstrumented \`tsc --noEmit --extendedDiagnostics\` wall time + instantiations.

## \`typeprobe/testing\`
- Only import \`typeprobe/testing\` if \`typeprobe\` is already in \`package.json\` (never add a local \`file:\` dependency; use CLI otherwise).
- \`expectType(file, target & checks)\` | \`expectTypes(file, { types, ... })\` | \`inferredType\` | \`inferredTypeInfo\` | \`inferredTypeCost\` | \`inferredCompletions\` | \`inferredTypeIssues\`

Shared flags: \`-p, --project <tsconfig>\` | \`-f, --format compact|json\` (JSON ignores \`--max-chars\`) | \`--timeout <sec>\` (\`20s\` eval/hover/api, \`60s\` audit/diff, \`120s\` trace, \`0\` = unlimited).
Sub-guides: \`typeprobe guide --testing\` | \`typeprobe guide --agents-md\`.
`;

const TESTING_GUIDE = `# typeprobe/testing — Async Type-Testing Reference

## Portability Rule
- If the repo does **not** already list \`typeprobe\` in \`package.json\`, do **not** add a local \`file:\` dependency — use the CLI (\`audit\`, \`hover --completions\`, \`eval --completions\`) instead.
- If it *does* depend on \`typeprobe\`, check exact signatures with \`typeprobe api typeprobe/testing\` or \`typeprobe api typeprobe\`.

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
- **base options**: \`project?\`, \`timeoutMs?\`, \`full?\` (default \`true\`), \`includeDocs?\`, \`sortUnions?\`
- **expectType checks**: \`printed?\`, \`readable?: boolean | ReadabilityRules\`, \`noAny?\`, \`maxChars?\`, \`maxNodes?\`, \`maxDepth?\`, \`maxInstantiations?\`, \`maxTypes?\`
- **ReadabilityRules**: \`{ utilityTypes?: string[] | false, objectIntersections?, truncation?, noAny?, maxChars?, allow?: string[] }\`
- **inferredCompletions**: \`{ line, text, occurrence?, cursor?: "end" | "start", project? }\` or \`{ line, column, project? }\`
- **inferredTypeCost**: single target -> \`{ instantiations, types }\` | \`{ names }\` -> \`Record<string, TypeCost>\` | \`{ targets }\` -> \`TypeCost[]\`
- **cleanup**: \`await close()\` closes the shared TS7 session and clears TS6 caches (optional; idle processes auto-\`unref()\`).

## Programmatic \`Typeprobe\` Service (\`import { Typeprobe, TypeprobeLive } from "typeprobe"\`)
- \`Typeprobe.audit(inputs, opts)\` -> \`{ passed, violations, files: AuditFile[], projectCost?, compiler }\`
  - \`AuditFile\`: \`{ file, configFile?, deduplicatedReExports?, totals: { symbols, issues, chars, nodes, maxDepth, maxUnion }, combinedCost?, checkCost?, checkBreakdown?: { own, imported, topImported }, symbols: AuditSymbol[] }\`
  - \`AuditSymbol\`: \`{ name, kind, exported, line, column, definedIn?, signature, returnType?, issues, metrics: { chars, nodes, depth, unionMembers, intersections }, cost? }\`
- \`Typeprobe.evalCode(code, opts)\` -> \`{ passed, errorCount, diagnostics, symbols, surfaceCost?, checkCost?, compiler }\`
- \`Typeprobe.trace(opts)\` -> \`{ wallCheckMs, totalWallMs?, cpuCheckMs, checkerThreads?, stragglerThread?, totalFiles, totalHotspots, directories, files, hotspots, limitEvents, project, groupDepth, hint?, passed, compiler }\`
- \`Typeprobe.completionsAtTargets(targets, opts)\` / \`evalCompletions(code, opts)\` -> \`{ passed, results: { file, line, column, completions: string[], entries, missing?: string[] }[], compiler }\`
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
		"Print the CLI cheat sheet, typeprobe/testing reference (--testing), or 3-line AGENTS.md snippet (--agents-md).",
	),
);
