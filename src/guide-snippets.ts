export const AGENTS_MD_SNIPPET = `## TypeScript Inspection (\`typeprobe\`)
- Use \`typeprobe api <pkg> [Symbol...] [--grep <re>]\` instead of grepping \`node_modules/**/*.d.ts\`, and \`typeprobe eval --cost --no-any\` (or \`--completions\`) via stdin instead of scratch \`.ts\` files or raw \`tsc\`.
- Explore fast with native TS7 (\`typeprobe audit <dir>\` and \`typeprobe trace -p tsconfig.json\`), then run targeted \`typeprobe audit <file> --cost\` on hot files (or \`--project-cost\` for whole-project TS7 counts); use \`typeprobe audit <path> --strict\` (\`--readable --no-any\`) and \`typeprobe diff HEAD --fail-on-regressions\` as CI gates.
- Don't annotate unused/low-fan-in generated exports just to chase isolated \`audit --cost\` scores (can regress whole-project check cost); verify compile-time wins with uninstrumented \`tsc --noEmit --extendedDiagnostics\` wall time + instantiations, and run \`typeprobe guide\` / \`typeprobe guide --testing\` for exact flags.
`;
