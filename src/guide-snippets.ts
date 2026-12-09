export const AGENTS_MD_SNIPPET = `## TypeScript Inspection (\`typeprobe\`)
- Use \`typeprobe api <pkg> [Symbol...] [--grep <re>]\` instead of grepping \`node_modules/**/*.d.ts\`, and \`typeprobe eval --cost --no-any\` (or \`--completions\`) via stdin instead of scratch \`.ts\` files or raw \`tsc\`.
- Explore fast with native TS7 (\`typeprobe audit <dir>\` and \`typeprobe trace -p tsconfig.json\`), then run targeted \`typeprobe audit <file> --cost\` on hot files (or \`--project-cost\` for whole-project TS7 counts); use \`typeprobe audit <path> --strict\` (\`--readable --no-any\`) and \`typeprobe diff HEAD --fail-on-regressions\` as CI gates.
- Run \`typeprobe guide\` or \`typeprobe guide --testing\` for exact flags, Type-Craft stopping rules, and \`typeprobe/testing\` helper signatures.
`;
