import { Command } from "effect/cli";
import { emitStdout } from "../shared.ts";

const AGENT_GUIDE = `# typeprobe v5 — TypeScript 7+ Type-Surface Testguard & Agent CLI

Use \`typeprobe\` to guard exported type ergonomics & instantiation budgets, catch PR type drift, inspect inferred types, and explore installed package APIs without grepping huge \`.d.ts\` files.

## Commands (5)
1. \`typeprobe audit <file|dir|package.json|glob...>\` — Audit exported types (or \`--all\`): readability (\`--readable\`), \`--no-any\`, \`--max-type-chars <N>\`, \`--max-nodes <N>\`, \`--max-depth <N>\`, deterministic TS6 \`--cost\` / \`--max-instantiations <N>\` / \`--max-total-instantiations <N>\`, \`--allow <frag>\`, \`--sort cost|name|source\`. Exits 1 on violation.
2. \`typeprobe diff [base-ref]\` — Compare exported type surface of git-modified files vs \`base-ref\` (default \`HEAD\`) in-memory via TS7 virtual FS overlay. Flags: \`--files <f>\`, \`--fail-on-regressions\`, \`--no-any\`.
3. \`typeprobe hover <target...>\` — Hover 1+ targets in one warm TS7 session: \`<file>:<name>\`, \`<file>:<name>:<line>\`, \`<file>:<line>:<text>\`, \`<file>:<line>:<col>\`. Flags: \`--full\`, \`--readable\`, \`--cost\`, \`--docs\`, \`--sort-unions\`, \`--max-chars <N>\`.
4. \`typeprobe api <specifier-or-file> [symbol]\` — Inspect TS7-resolved exports of installed packages (e.g. \`effect/Schema\`, \`effect/cli\`, \`@effect/platform-bun\`) or local files. Flags: \`--grep <pattern>\`, \`--limit <N>\`, \`--full\`, \`--docs\`, \`-p <tsconfig>\`.
5. \`typeprobe guide\` — Print this cheat sheet.

## Testing Library (\`typeprobe/testing\`)
Async helpers for \`bun:test\` / Effect tests: \`expectType\`, \`expectTypes\`, \`inferredType\`, \`inferredTypeInfo\`, \`inferredTypeCost\`, \`inferredCompletions\`, \`inferredTypeIssues\`, \`typeReadabilityIssues\`.

## Shared Flags & Environment
- \`-p, --project <tsconfig>\` (defaults to nearest \`tsconfig.json\`) | \`-f, --format compact|json\` (JSON is never truncated).
- Resolves the project's own TS7 binary (\`@effect/tsgo\`-patched \`node_modules/typescript\`) first; override via \`TYPEPROBE_TS_EXE\`.
`;

export const guideCommand = Command.make("guide", {}, () => emitStdout(AGENT_GUIDE)).pipe(
	Command.withDescription(
		"Print concise agent quick-reference for typeprobe CLI and testing helpers.",
	),
);
