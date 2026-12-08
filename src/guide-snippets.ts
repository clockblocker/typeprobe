export const AGENTS_MD_SNIPPET = `## TypeScript Inspection (\`typeprobe\`)
- Use \`typeprobe api <pkg> [Symbol...] [--grep <re>]\` instead of grepping \`node_modules/**/*.d.ts\`, and \`typeprobe eval --isolated --timeout 15 --cost --no-any\` (or \`--completions\`) via stdin instead of scratch \`.ts\` files or raw \`tsc\`.
- Use \`typeprobe audit <dir|file> --readable --no-any --cost\` and \`typeprobe diff HEAD --fail-on-regressions\` to catch silent \`any\` leaks, hover walls, and instantiation budgets (keep \`tsc --noEmit\` for whole-repo error checking).
- Run \`typeprobe guide\` or \`typeprobe guide --testing\` for exact flags, Type-Craft stopping rules, and \`typeprobe/testing\` helper signatures.
`;
