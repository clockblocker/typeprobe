import path from "node:path";
import type { ApiOutput, AuditOutput, DiffOutput, HoverOutput, HoverResult } from "../schema.ts";

export const DEFAULT_MAX_CHARS = 4000;
const MAX_LISTED_OVERLOADS = 3;

export function capText(
	text: string,
	maxChars: number,
): { readonly text: string; readonly truncated: boolean; readonly total: number } {
	const total = text.length;
	if (maxChars <= 0 || total <= maxChars) {
		return { text, truncated: false, total };
	}
	let cut = maxChars;
	const window = text.slice(Math.floor(maxChars * 0.9), maxChars);
	const breakAt = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
	if (breakAt > 0) cut = Math.floor(maxChars * 0.9) + breakAt;
	const code = text.charCodeAt(cut - 1);
	if (code >= 0xd800 && code <= 0xdbff) cut--;
	return { text: text.slice(0, cut).trimEnd(), truncated: true, total };
}

function relPath(file: string): string {
	const rel = path.relative(process.cwd(), file);
	if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
		return rel.replace(/\\/g, "/");
	}
	return file.replace(/\\/g, "/");
}

function fmtNum(n: number): string {
	return n.toLocaleString("en-US");
}

function renderSingleHover(
	res: HoverResult,
	options: { readonly maxChars: number; readonly full: boolean; readonly multi: boolean },
): string {
	const lines: string[] = [];
	const loc = `${relPath(res.file)}:${res.line}:${res.column}`;

	if (options.multi) {
		const label = res.name ? `${res.name} (${res.kind})` : res.kind;
		lines.push(`### ${label} — ${loc}`);
	}

	const capped = capText(res.signature, options.maxChars);
	const extraOverloads = (res.overloads ?? []).filter((o) => o.trim() !== res.signature.trim());
	let sigLine = capped.text;
	if (extraOverloads.length > 0) {
		sigLine += ` (+${extraOverloads.length} overload${extraOverloads.length > 1 ? "s" : ""})`;
	}
	lines.push(sigLine);

	if (capped.truncated) {
		const unionNote = res.unionMembers ? `, union of ${fmtNum(res.unionMembers)} members` : "";
		lines.push(
			`… truncated (${fmtNum(capped.total)} chars total${unionNote}; pass --max-chars 0 for all)`,
		);
	}

	if (extraOverloads.length > 0) {
		const showCount = options.full
			? extraOverloads.length
			: Math.min(extraOverloads.length, MAX_LISTED_OVERLOADS);
		for (let i = 0; i < showCount; i++) {
			const ov = capText(extraOverloads[i]!, options.maxChars);
			lines.push(`  overload: ${ov.text}${ov.truncated ? " …" : ""}`);
		}
		if (extraOverloads.length > showCount) {
			lines.push(`  … +${extraOverloads.length - showCount} more overloads (pass --full)`);
		}
	}

	if (res.returnType) {
		const ret = capText(res.returnType, options.maxChars);
		lines.push(`returns: ${ret.text}${ret.truncated ? " …" : ""}`);
	}

	if (!options.multi) {
		const meta: string[] = [];
		if (res.name) meta.push(`name: ${res.name}`);
		meta.push(`kind: ${res.kind}`);
		meta.push(`at: ${loc}`);
		lines.push(meta.join(" | "));
	}

	if (res.alternatives?.length) {
		const otherLines = res.alternatives.map((a) => a.line).join(", ");
		lines.push(
			`note: matched line ${res.line} of ${res.alternatives.length + 1} declarations (also lines ${otherLines}); pass <file>:<name>:<line> to pick.`,
		);
	}

	if (res.documentation) {
		lines.push(`docs: ${res.documentation}`);
	}

	if (res.cost) {
		const who = res.cost.compiler ? ` (${res.cost.compiler})` : "";
		lines.push(
			`cost: ${fmtNum(res.cost.instantiations)} instantiations, ${fmtNum(res.cost.types)} types${who}`,
		);
	}

	if (res.metrics) {
		const parts = [
			`${fmtNum(res.metrics.chars)} chars`,
			`${res.metrics.nodes} nodes`,
			`depth ${res.metrics.depth}`,
		];
		if (res.metrics.unionMembers > 0) parts.push(`${res.metrics.unionMembers} union members`);
		if (res.metrics.intersections > 0) parts.push(`${res.metrics.intersections} intersections`);
		lines.push(`metrics: ${parts.join(", ")}`);
	}

	if (res.issues) {
		if (res.issues.length === 0) {
			lines.push("readability: ok");
		} else {
			lines.push(
				`readability: ${res.issues.length} issue${res.issues.length === 1 ? "" : "s"}`,
			);
			for (const issue of res.issues) {
				lines.push(`  ! [${issue.rule}] ${issue.message}`);
			}
		}
	}

	return lines.join("\n");
}

export function renderHoverCompact(
	output: HoverOutput,
	options: { readonly maxChars?: number; readonly full?: boolean } = {},
): string {
	const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
	const full = options.full ?? false;
	const multi = output.results.length > 1;
	return output.results
		.map((res) => renderSingleHover(res, { maxChars, full, multi }))
		.join("\n\n");
}

export function renderAuditCompact(
	output: AuditOutput,
	options: { readonly maxChars?: number } = {},
): string {
	const maxChars = options.maxChars ?? 320;
	const sections: string[] = [];

	for (const f of output.files) {
		const headerParts = [
			`${f.totals.symbols} symbol${f.totals.symbols === 1 ? "" : "s"}`,
			`${f.totals.issues} issue${f.totals.issues === 1 ? "" : "s"}`,
			`${fmtNum(f.totals.nodes)} nodes`,
			`max-depth ${f.totals.maxDepth}`,
		];
		if (f.combinedCost) {
			headerParts.push(
				`combined: ${fmtNum(f.combinedCost.instantiations)} inst, ${fmtNum(f.combinedCost.types)} types`,
			);
		}
		const lines = [`## ${relPath(f.file)} (${headerParts.join(" | ")})`];

		if (f.symbols.length === 0) {
			lines.push(
				"  (no exported declarations; pass --all to include unexported top-level symbols)",
			);
		}

		for (const sym of f.symbols) {
			const sig = capText(sym.signature, maxChars);
			const costBadge = sym.cost
				? ` [${fmtNum(sym.cost.instantiations)} inst, ${fmtNum(sym.cost.types)} types]`
				: ` [${sym.metrics.nodes}n/d${sym.metrics.depth}]`;
			const expTag = sym.exported ? "" : " local";
			lines.push(
				`- ${sym.name} (${sym.kind}${expTag}, L${sym.line})${costBadge}: ${sig.text}${sig.truncated ? ` … (${fmtNum(sig.total)} chars)` : ""}`,
			);
			for (const issue of sym.issues) {
				lines.push(`    ! [${issue.rule}] ${issue.message}`);
			}
		}

		sections.push(lines.join("\n"));
	}

	if (output.projectCost) {
		const pc = output.projectCost;
		sections.push(
			`## TS7 Project Cost\ninstantiations: ${fmtNum(pc.instantiations)} | types: ${fmtNum(pc.types)} | symbols: ${fmtNum(pc.symbols)} | files: ${fmtNum(pc.files)} | check: ${pc.checkTimeMs}ms (total ${pc.totalTimeMs}ms)`,
		);
	}

	if (!output.passed) {
		const vLines = [
			`## Gate Violations (${output.violations.length})`,
			...output.violations.map((v) => {
				const where = v.file
					? `${relPath(v.file)}${v.line ? `:${v.line}` : ""}${v.symbol ? ` (${v.symbol})` : ""}`
					: "project";
				return `- [${v.gate}] ${where}: ${v.message}`;
			}),
		];
		sections.push(vLines.join("\n"));
	}

	return sections.join("\n\n");
}

export function renderDiffCompact(output: DiffOutput): string {
	const { summary } = output;
	const header = `# Type Surface Diff vs ${output.baseRef} (${output.filesChecked.length} files | +${summary.added} -${summary.removed} ~${summary.changed} | ${summary.regressions} regression${summary.regressions === 1 ? "" : "s"})`;

	if (output.filesChecked.length === 0) {
		return `${header}\nNo modified TypeScript files.`;
	}
	if (output.changes.length === 0) {
		return `${header}\nNo exported type-surface changes.`;
	}

	const lines = [header];
	for (const ch of output.changes) {
		const marker = ch.kind === "added" ? "+" : ch.kind === "removed" ? "-" : "~";
		const lineNum = ch.afterLine ?? ch.beforeLine;
		const loc = `${ch.file}${lineNum ? `:${lineNum}` : ""}`;
		const flag = ch.regressed ? " [REGRESSION]" : "";

		if (ch.kind === "added") {
			lines.push(
				`${marker} ${loc} ${ch.name} (${ch.symbolKind})${flag}: ${capText(ch.after ?? "", 300).text}`,
			);
		} else if (ch.kind === "removed") {
			lines.push(
				`${marker} ${loc} ${ch.name} (${ch.symbolKind}): ${capText(ch.before ?? "", 300).text}`,
			);
		} else {
			lines.push(`${marker} ${loc} ${ch.name} (${ch.symbolKind})${flag}`);
			lines.push(`    - ${capText(ch.before ?? "", 300).text}`);
			lines.push(`    + ${capText(ch.after ?? "", 300).text}`);
		}

		if (ch.introducedAny) {
			lines.push("    ! [any-leak] Newly introduced `any` in exported type.");
		}
		for (const issue of ch.newIssues) {
			if (issue.rule === "any-leak" && ch.introducedAny) continue;
			lines.push(`    ! [${issue.rule}] ${issue.message}`);
		}
		for (const issue of ch.resolvedIssues) {
			lines.push(`    ✓ resolved [${issue.rule}] ${issue.text}`);
		}
	}

	return lines.join("\n");
}

export function renderApiCompact(
	output: ApiOutput,
	options: { readonly maxChars?: number; readonly full?: boolean } = {},
): string {
	const maxChars = options.maxChars ?? 360;
	const full = options.full ?? false;
	const lines = [
		`# ${output.specifier} (${output.matchedExports}/${output.totalExports} exports)`,
	];

	if (output.exports.length === 0) {
		lines.push("No matching exports.");
		return lines.join("\n");
	}

	for (const exp of output.exports) {
		const sig = capText(exp.signature, full ? 0 : maxChars);
		lines.push(
			`- ${exp.name} (${exp.kind}): ${sig.text}${sig.truncated ? ` … (${fmtNum(sig.total)} chars)` : ""}`,
		);
		if (exp.overloads?.length) {
			const show = full ? exp.overloads.length : Math.min(exp.overloads.length, 2);
			for (let i = 0; i < show; i++) {
				const ov = capText(exp.overloads[i]!, full ? 0 : maxChars);
				lines.push(`    overload: ${ov.text}${ov.truncated ? " …" : ""}`);
			}
			if (exp.overloads.length > show) {
				lines.push(`    … +${exp.overloads.length - show} more overloads (pass --full)`);
			}
		}
		if (exp.documentation) {
			lines.push(`    docs: ${exp.documentation.replace(/\r?\n/g, " ")}`);
		}
	}

	if (output.truncated) {
		const remaining = output.matchedExports - output.exports.length;
		lines.push(
			`… ${remaining} more exports; narrow with --grep <pattern>, pass [symbol], or use --limit 0.`,
		);
	}

	return lines.join("\n");
}
