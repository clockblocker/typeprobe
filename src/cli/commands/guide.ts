import { Command, Flag } from "effect/cli";
import { emitStdout } from "../shared.ts";

const AGENT_GUIDE = `# typeprobe v5 — TypeScript 7+ Type-Surface Testguard & Agent CLI

## When to Use Which Command
1. **Audit exported types & CI budgets** (files, dirs, \`package.json\` exports, globs — follows barrel re-exports with dedup, defaults to \`--top 30\`, issues first, shows inline \`[... | Xc, dN]\` size/depth):
   \`typeprobe audit packages/my-lib --readable --no-any --cost --max-total-instantiations 10000\`
   - \`--readable\` flags: unresolved \`Omit/Pick/Partial/Readonly/...\`, object \`&\`, \`...\` truncation (\`--no-any\` for \`any\` leaks; exempts \`string & {}\`, \`Readonly<Record<K, V>>\`, Effect \`Data.TaggedError\`).
   - Also: \`--sort cost|chars|name|source\` (\`cost\` tie-breaks by \`chars\` desc → \`nodes\` desc → \`name\`), \`--top 0\`, \`--max-type-chars N\`, \`--max-check-instantiations N\`, \`--allow "..."\`, \`--all\`; \`--cost\` shows both \`surface\` export cost and \`check\` body cost.
2. **Catch PR / refactor type drift** (in-memory TS7 virtual FS overlay, zero repo mutations):
   \`typeprobe diff HEAD --fail-on-regressions\`
3. **Inspect 1+ symbols, expressions, or cursor completions in one call** (always reports metrics & readability issues):
   \`typeprobe hover src/api.ts:createClient src/api.ts:42:result --cost --docs\`
   \`typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED\` (also \`--cursor end|start|N\`, \`--limit N\`)
4. **Explore installed packages or local modules** (no grepping huge \`.d.ts\` files; own members by default):
   \`typeprobe api effect/Schema Codec Decoder Struct Struct.Fields -p tsconfig.json\`
   (also: \`--grep <re>\`, \`--inherited\`, \`Codec.pipe --full\`, \`typeprobe api ./packages/pkg\`)
5. **Type-check, inspect, or test cursor completions on a snippet inside the project's real \`tsconfig.json\` & \`node_modules\`**:
   - PowerShell: \`@' import * as S from "effect/Schema"; export const x = S.Struct({ id: S.String }) '@ | typeprobe eval -p tsconfig.json\`
   - Bash: \`typeprobe eval -p tsconfig.json <<< 'import * as S from "effect/Schema"; export const x = S.String'\`
   - Open-union autocomplete check (zero fixture files): \`typeprobe eval --completions --contains OPEN,CLOSED <<< 'type S = "OPEN" | "CLOSED" | (string & {}); const s: S = "/*|*/";'\`

## Type-Craft & Stopping Rules
- Prefer \`interface extends\` over \`&\` intersections (cached nominally by TS, flat hovers).
- Annotate exported schema/factory boundaries (\`export const X: Schema.Decoder<T>\` / \`Schema.Codec<T>\`) to stop recursive inference and \`.d.ts\` bloat.
- Open literal unions: use \`"a" | "b" | (string & {})\` (verify autocomplete with \`inferredCompletions\`, never \`Exclude\`).
- Never game \`--cost\` by erasing compile-time verification (\`as unknown as\`, \`Record<string, AnySchema>\`) or duplicating disconnected types — keep runtime definitions statically checked against one source of truth (thin \`CodecLike\` / mapped wrappers if Effect's full \`Schema.Codec\` hierarchy is hot).
- Stopping rule: once readability issues = \`0\`, \`surface\` cost is low (\`<1k\` inst/module), and \`tsc\` check time is fast, stop micro-optimizing \`check\` cost.

## \`typeprobe/testing\` (run \`typeprobe guide --testing\` for copy-paste example + options)
- \`await expectType(file, { name | line+text | line+column, printed?, readable?, noAny?, maxChars?, maxNodes?, maxDepth?, maxInstantiations?, maxTypes?, project? })\`
- \`await expectTypes(file, { types: [...], readable?, noAny?, maxInstantiations?, maxTypes?, project? })\`
- \`await inferredType(file, target)\` | \`await inferredTypeInfo(file, target)\` | \`await inferredTypeCost(file, target | { names } | { targets })\` | \`await inferredCompletions(file, { line, text, cursor? })\` | \`await inferredTypeIssues(file, target)\`

Shared flags: \`-p, --project <tsconfig>\` | \`-f, --format compact|json\` (JSON is never truncated).
Sub-guides: \`typeprobe guide --testing\` | \`typeprobe guide --agents-md\`.
`;

const TESTING_GUIDE = `# typeprobe/testing — Async Type-Testing Quick Reference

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
- **base options**: \`project?: string\`, \`full?: boolean\` (default \`true\`), \`includeDocs?: boolean\`, \`sortUnions?: boolean\`
- **expectType checks**: \`printed?: string\`, \`readable?: boolean | ReadabilityRules\`, \`noAny?: boolean\`, \`maxChars?: number\`, \`maxNodes?: number\`, \`maxDepth?: number\`, \`maxInstantiations?: number\`, \`maxTypes?: number\`
- **ReadabilityRules**: \`{ utilityTypes?: string[] | false, objectIntersections?: boolean, truncation?: boolean, noAny?: boolean, maxChars?: number, allow?: string[] }\`
- **inferredCompletions**: \`{ line, text, occurrence?, cursor?: "end" | "start", project? }\` or \`{ line, column, project? }\`
- **inferredTypeCost**: single target -> \`{ instantiations, types }\`, \`{ names: [...] }\` -> \`Record<string, TypeCost>\`, \`{ targets: [...] }\` -> \`TypeCost[]\`
`;

const AGENTS_MD_SNIPPET = `## TypeScript Inspection (\`typeprobe\`)
- Use \`typeprobe api <pkg> [Symbol...]\` instead of grepping \`node_modules/**/*.d.ts\`, and \`typeprobe eval\` (via stdin) to test type-level snippets inside the project's \`tsconfig.json\`.
- Use \`typeprobe audit <dir|file> --readable --cost\` and \`typeprobe diff HEAD --fail-on-regressions\` to guard exported type ergonomics and instantiation budgets (keep \`tsc --noEmit\` for whole-repo error checking).
- Run \`typeprobe guide\` or \`typeprobe guide --testing\` for exact flags and \`typeprobe/testing\` helper signatures.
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
