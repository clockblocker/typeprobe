import path from "node:path";
import type {
	ApiOutput,
	AuditOutput,
	AuditViolation,
	CompletionsOutput,
	DiffOutput,
	EvalOutput,
	HoverOutput,
	HoverResult,
	ReadabilityIssue,
	TraceOutput,
} from "../schema.ts";

export const DEFAULT_MAX_CHARS = 4000;
export const DEFAULT_DIFF_MAX_CHARS = 600;
const MAX_LISTED_OVERLOADS = 3;
const MAX_INLINE_ISSUES = 5;
const MAX_HOVER_ISSUES = 10;
const MAX_GATE_VIOLATIONS = 15;
const MULTI_FILE_COLLAPSE_THRESHOLD = 5;

function summarizeCompactIssues(
	issues: readonly ReadabilityIssue[],
	limit: number,
	subject: string,
	indent: string,
	options: { readonly prefix?: string; readonly useText?: boolean } = {},
): string[] {
	if (issues.length === 0) return [];
	const prefix = options.prefix ?? "!";
	const useText = options.useText ?? false;
	const grouped: Array<{ readonly rule: string; readonly body: string; count: number }> = [];
	const byKey = new Map<
		string,
		{ readonly rule: string; readonly body: string; count: number }
	>();
	for (const issue of issues) {
		const body = useText ? issue.text : issue.message;
		const key = `${issue.rule}\0${body}`;
		const hit = byKey.get(key);
		if (hit) {
			hit.count++;
		} else {
			const entry = { rule: issue.rule, body, count: 1 };
			byKey.set(key, entry);
			grouped.push(entry);
		}
	}
	const visible = limit > 0 && grouped.length > limit ? grouped.slice(0, limit) : grouped;
	const shownCount = visible.reduce((sum, g) => sum + g.count, 0);
	const out = visible.map((g) => {
		const repeat = g.count > 1 ? ` (×${g.count})` : "";
		return `${indent}${prefix} [${g.rule}] ${g.body}${repeat}`;
	});
	const remaining = issues.length - shownCount;
	if (remaining > 0) {
		out.push(
			`${indent}… and ${fmtNum(remaining)} more issue${remaining === 1 ? "" : "s"} on ${subject} (pass --format json for all)`,
		);
	}
	return out;
}

const READABILITY_GATES = new Set([
	"utility-type",
	"object-intersection",
	"truncation",
	"oversized",
]);

function renderGateViolationsCompact(violations: readonly AuditViolation[]): string {
	const countsByGate = new Map<string, number>();
	for (const v of violations) {
		countsByGate.set(v.gate, (countsByGate.get(v.gate) ?? 0) + 1);
	}
	const breakdown = [...countsByGate.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([gate, n]) => `${fmtNum(n)} ${gate}`)
		.join(", ");

	// Deduplicate readability violations per (gate, file, symbol) so one noisy symbol never crowds out other failing symbols;
	// keep budget/non-readability violations first and exact.
	const grouped: Array<{ readonly v: AuditViolation; count: number }> = [];
	const byKey = new Map<string, { readonly v: AuditViolation; count: number }>();
	for (const v of violations) {
		const key = READABILITY_GATES.has(v.gate)
			? `${v.gate}\0${v.file ?? ""}\0${v.symbol ?? ""}`
			: `${v.gate}\0${v.file ?? ""}\0${v.symbol ?? ""}\0${v.message}`;
		const hit = byKey.get(key);
		if (hit) {
			hit.count++;
		} else {
			const entry = { v, count: 1 };
			byKey.set(key, entry);
			grouped.push(entry);
		}
	}
	grouped.sort((a, b) => {
		const aRead = READABILITY_GATES.has(a.v.gate) ? 1 : 0;
		const bRead = READABILITY_GATES.has(b.v.gate) ? 1 : 0;
		return aRead - bRead || b.count - a.count;
	});

	const visible = grouped.slice(0, MAX_GATE_VIOLATIONS);
	const shownTotal = visible.reduce((sum, g) => sum + g.count, 0);
	const lines = [`## Gate Violations (${fmtNum(violations.length)}: ${breakdown})`];
	for (const { v, count } of visible) {
		const where = v.file
			? `${relPath(v.file)}${v.line ? `:${v.line}` : ""}${v.symbol ? ` (${v.symbol})` : ""}`
			: "project";
		const repeat = count > 1 ? ` (×${count})` : "";
		lines.push(`- [${v.gate}] ${where}: ${v.message}${repeat}`);
	}
	const remaining = violations.length - shownTotal;
	if (remaining > 0) {
		lines.push(
			`  … and ${fmtNum(remaining)} more violation${remaining === 1 ? "" : "s"} (pass --format json for full list)`,
		);
	}
	return lines.join("\n");
}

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
	options: {
		readonly maxChars: number;
		readonly full: boolean;
		readonly multi: boolean;
		readonly showOkReadability: boolean;
	},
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
			`… truncated (${fmtNum(capped.total)} chars total${unionNote}; pass --full or --max-chars 0 for all)`,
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

	if (res.issues && res.issues.length > 0) {
		lines.push(`readability: ${res.issues.length} issue${res.issues.length === 1 ? "" : "s"}`);
		lines.push(...summarizeCompactIssues(res.issues, MAX_HOVER_ISSUES, res.name ?? loc, "  "));
	} else if (options.showOkReadability) {
		lines.push("readability: ok");
	}

	return lines.join("\n");
}

export function renderHoverCompact(
	output: HoverOutput,
	options: {
		readonly maxChars?: number;
		readonly full?: boolean;
		readonly showOkReadability?: boolean;
		readonly gateFailures?: readonly string[];
	} = {},
): string {
	const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
	const full = options.full ?? false;
	const multi = output.results.length > 1;
	const showOkReadability = options.showOkReadability ?? false;
	const body = output.results
		.map((res) => renderSingleHover(res, { maxChars, full, multi, showOkReadability }))
		.join("\n\n");
	if (options.gateFailures && options.gateFailures.length > 0) {
		return `${body}\n\nFAILED: ${options.gateFailures.join(", ")}`;
	}
	return body;
}

export function renderAuditCompact(
	output: AuditOutput,
	options: {
		readonly maxChars?: number;
		readonly top?: number;
		readonly full?: boolean;
		readonly explicitSort?: boolean;
	} = {},
): string {
	const maxChars = options.maxChars ?? 320;
	const top = options.top ?? 30;
	const full = options.full ?? false;
	const explicitSort = options.explicitSort ?? false;
	const collapseCleanFiles =
		output.files.length > MULTI_FILE_COLLAPSE_THRESHOLD && !full && top > 0;
	const sections: string[] = [];

	const filesToRender = collapseCleanFiles
		? [...output.files].sort((a, b) => {
				const maxCharsOf = (file: (typeof output.files)[number]) =>
					file.symbols.reduce((m, s) => Math.max(m, s.metrics.chars), 0);
				return (
					b.totals.issues - a.totals.issues ||
					(b.combinedCost?.instantiations ?? 0) - (a.combinedCost?.instantiations ?? 0) ||
					maxCharsOf(b) - maxCharsOf(a) ||
					a.file.localeCompare(b.file)
				);
			})
		: output.files;

	let collapsedCleanCount = 0;

	for (const f of filesToRender) {
		const symLabel =
			f.totals.symbols === 0 && f.deduplicatedReExports && f.deduplicatedReExports > 0
				? `0 symbols (${fmtNum(f.deduplicatedReExports)} re-export${f.deduplicatedReExports === 1 ? "" : "s"} deduped)`
				: `${f.totals.symbols} symbol${f.totals.symbols === 1 ? "" : "s"}`;
		const headerParts = [
			symLabel,
			`${f.totals.issues} issue${f.totals.issues === 1 ? "" : "s"}`,
			`${fmtNum(f.totals.nodes)} nodes`,
			`max-depth ${f.totals.maxDepth}`,
		];
		if (f.combinedCost) {
			headerParts.push(
				`surface: ${fmtNum(f.combinedCost.instantiations)} inst, ${fmtNum(f.combinedCost.types)} types`,
			);
		}
		if (f.checkCost) {
			if (f.checkBreakdown && f.checkBreakdown.imported.instantiations > 0) {
				const topDeps = f.checkBreakdown.topImported
					.slice(0, 2)
					.map((d) => `${path.basename(d.file)} ${fmtNum(d.instantiations)}`)
					.join(", ");
				const topNote = topDeps ? `; top: ${topDeps}` : "";
				headerParts.push(
					`check: ${fmtNum(f.checkCost.instantiations)} inst (${fmtNum(f.checkBreakdown.own.instantiations)} own + ${fmtNum(f.checkBreakdown.imported.instantiations)} imported${topNote}), ${fmtNum(f.checkCost.types)} types`,
				);
			} else {
				headerParts.push(
					`check: ${fmtNum(f.checkCost.instantiations)} inst, ${fmtNum(f.checkCost.types)} types`,
				);
			}
		}
		const header = `## ${relPath(f.file)} (${headerParts.join(" | ")})`;

		if (collapseCleanFiles && f.totals.issues === 0) {
			collapsedCleanCount++;
			sections.push(header);
			continue;
		}

		const lines = [header];

		if (f.symbols.length === 0) {
			if (f.deduplicatedReExports && f.deduplicatedReExports > 0) {
				lines.push(
					`  (barrel file: ${fmtNum(f.deduplicatedReExports)} re-export${f.deduplicatedReExports === 1 ? "" : "s"} already audited in defining files)`,
				);
			} else {
				lines.push(
					"  (no exported declarations; pass --all to include unexported top-level symbols)",
				);
			}
		}

		const hasCost = Boolean(f.combinedCost) || f.symbols.some((s) => s.cost !== undefined);
		const orderedSymbols =
			!explicitSort && !hasCost
				? [...f.symbols].sort((a, b) => {
						const aHas = a.issues.length > 0 ? 0 : 1;
						const bHas = b.issues.length > 0 ? 0 : 1;
						if (aHas !== bHas) return aHas - bHas;
						return (
							b.metrics.chars - a.metrics.chars ||
							b.metrics.nodes - a.metrics.nodes ||
							a.name.localeCompare(b.name) ||
							a.line - b.line
						);
					})
				: f.symbols;

		const visible =
			top > 0 && orderedSymbols.length > top ? orderedSymbols.slice(0, top) : orderedSymbols;
		for (const sym of visible) {
			const sig = capText(sym.signature, maxChars);
			const sizePart = `${fmtNum(sym.metrics.chars)}c, d${sym.metrics.depth}`;
			const costBadge = sym.cost
				? ` [${fmtNum(sym.cost.instantiations)} inst, ${fmtNum(sym.cost.types)} types | ${sizePart}]`
				: ` [${sizePart}]`;
			const expTag = sym.exported ? "" : " local";
			const locTag = sym.definedIn ? `${relPath(sym.definedIn)}:${sym.line}` : `L${sym.line}`;
			lines.push(
				`- ${sym.name} (${sym.kind}${expTag}, ${locTag})${costBadge}: ${sig.text}${sig.truncated ? ` … (${fmtNum(sig.total)} chars)` : ""}`,
			);
			lines.push(...summarizeCompactIssues(sym.issues, MAX_INLINE_ISSUES, sym.name, "    "));
		}

		if (visible.length < orderedSymbols.length) {
			lines.push(
				`  … and ${orderedSymbols.length - visible.length} more symbols (pass --top 0 for all)`,
			);
		}

		sections.push(lines.join("\n"));
	}

	if (collapsedCleanCount > 0) {
		sections.push(
			`… ${collapsedCleanCount} clean file${collapsedCleanCount === 1 ? "" : "s"} collapsed to 1-line summaries (pass --full or --top 0 to expand all files)`,
		);
	}

	if (output.projectCost) {
		const pc = output.projectCost;
		sections.push(
			`## TS7 Project Cost\ninstantiations: ${fmtNum(pc.instantiations)} | types: ${fmtNum(pc.types)} | symbols: ${fmtNum(pc.symbols)} | files: ${fmtNum(pc.files)} | check: ${pc.checkTimeMs}ms (total ${pc.totalTimeMs}ms)`,
		);
	}

	if (!output.passed) {
		sections.push(renderGateViolationsCompact(output.violations));
	}

	return sections.join("\n\n");
}

function extractUtilityWrapperName(text: string): string | undefined {
	const m = /^([A-Za-z_$][A-Za-z0-9_$]*)\s*</.exec(text.trim());
	return m?.[1];
}

function formatRegressionTag(ch: DiffOutput["changes"][number]): string {
	if (!ch.regressed) return "";
	const reasons: string[] = [];
	const pushUnique = (label: string): void => {
		if (!reasons.includes(label)) reasons.push(label);
	};

	if (ch.introducedAny || ch.newIssues.some((i) => i.rule === "any-leak")) {
		pushUnique("any");
	}

	const utilNames: string[] = [];
	let hasUnknownUtil = false;
	for (const issue of ch.newIssues) {
		if (issue.rule !== "utility-type") continue;
		const wrapper = extractUtilityWrapperName(issue.text);
		if (wrapper) {
			if (!utilNames.includes(wrapper)) utilNames.push(wrapper);
		} else {
			hasUnknownUtil = true;
		}
	}
	if (utilNames.length > 0) {
		for (const u of utilNames.slice(0, 3)) pushUnique(u);
		if (utilNames.length > 3) {
			pushUnique(`+${utilNames.length - 3} utility`);
		}
	} else if (hasUnknownUtil) {
		pushUnique("utility-type");
	}

	if (ch.newIssues.some((i) => i.rule === "object-intersection")) {
		pushUnique("intersection");
	}
	if (ch.newIssues.some((i) => i.rule === "truncation")) {
		pushUnique("truncation");
	}
	if (ch.newIssues.some((i) => i.rule === "oversized")) {
		pushUnique("oversized");
	}

	if (ch.kind === "changed") {
		const beforeChars = ch.beforeMetrics?.chars ?? ch.before?.length;
		const afterChars = ch.afterMetrics?.chars ?? ch.after?.length;
		if (beforeChars !== undefined && afterChars !== undefined) {
			const delta = afterChars - beforeChars;
			if (delta >= 200) {
				pushUnique(`+${fmtNum(delta)}c`);
			}
		}
	}

	return reasons.length > 0 ? ` [REGRESSION: ${reasons.join(", ")}]` : " [REGRESSION]";
}

export function renderDiffCompact(
	output: DiffOutput,
	options: { readonly maxChars?: number } = {},
): string {
	const maxChars = options.maxChars ?? DEFAULT_DIFF_MAX_CHARS;
	const { summary } = output;
	const header = `# Type Surface Diff vs ${output.baseRef} (${output.filesChecked.length} files | +${summary.added} -${summary.removed} ~${summary.changed} | ${summary.regressions} regression${summary.regressions === 1 ? "" : "s"})`;

	if (output.filesChecked.length === 0) {
		const tip =
			output.baseRef === "HEAD"
				? " (Tip: if changes are already committed, run `typeprobe diff main` or `typeprobe diff HEAD~1`.)"
				: "";
		return `${header}\nNo modified TypeScript files.${tip}`;
	}
	if (output.changes.length === 0) {
		return `${header}\nNo exported type-surface changes.`;
	}

	const fmtSig = (sig: string): string => {
		const capped = capText(sig, maxChars);
		return capped.truncated
			? `${capped.text} … (${fmtNum(capped.total)} chars; pass --full)`
			: capped.text;
	};

	const lines = [header];
	for (const ch of output.changes) {
		const marker = ch.kind === "added" ? "+" : ch.kind === "removed" ? "-" : "~";
		const lineNum = ch.afterLine ?? ch.beforeLine;
		const loc = `${ch.file}${lineNum ? `:${lineNum}` : ""}`;
		const flag = formatRegressionTag(ch);

		if (ch.kind === "added") {
			lines.push(
				`${marker} ${loc} ${ch.name} (${ch.symbolKind})${flag}: ${fmtSig(ch.after ?? "")}`,
			);
		} else if (ch.kind === "removed") {
			lines.push(
				`${marker} ${loc} ${ch.name} (${ch.symbolKind}): ${fmtSig(ch.before ?? "")}`,
			);
		} else {
			lines.push(`${marker} ${loc} ${ch.name} (${ch.symbolKind})${flag}`);
			lines.push(`    - ${fmtSig(ch.before ?? "")}`);
			lines.push(`    + ${fmtSig(ch.after ?? "")}`);
		}

		const effectiveNewIssues: readonly ReadabilityIssue[] =
			ch.introducedAny && !ch.newIssues.some((i) => i.rule === "any-leak")
				? [
						{
							rule: "any-leak",
							text: "any",
							offset: 0,
							message: "Newly introduced `any` in exported type.",
						},
						...ch.newIssues,
					]
				: ch.newIssues;

		lines.push(
			...summarizeCompactIssues(effectiveNewIssues, MAX_INLINE_ISSUES, ch.name, "    "),
		);
		lines.push(
			...summarizeCompactIssues(ch.resolvedIssues, MAX_INLINE_ISSUES, ch.name, "    ", {
				prefix: "✓ resolved",
				useText: true,
			}),
		);
	}

	return lines.join("\n");
}

export function renderApiCompact(
	output: ApiOutput,
	options: {
		readonly maxChars?: number;
		readonly full?: boolean;
		readonly targeted?: boolean;
	} = {},
): string {
	const targeted = options.targeted ?? false;
	const full = options.full ?? false;
	const cap =
		options.maxChars !== undefined
			? Math.max(0, options.maxChars)
			: full
				? 0
				: targeted
					? DEFAULT_MAX_CHARS
					: 360;

	const lines = [
		`# ${output.specifier} (${output.matchedExports}/${output.totalExports} exports)`,
	];
	if (output.subpaths?.length) {
		lines.push(`subpaths: ${output.subpaths.join(", ")}`);
	}

	if (output.exports.length === 0) {
		lines.push("No matching exports.");
		return lines.join("\n");
	}

	const truncNote = (total: number) => ` … (${fmtNum(total)} chars; pass --full)`;

	for (const exp of output.exports) {
		const sig = capText(exp.signature, cap);
		const locSuffix = targeted && exp.location ? ` — ${exp.location}` : "";
		lines.push(
			`- ${exp.name} (${exp.kind}${locSuffix}): ${sig.text}${sig.truncated ? truncNote(sig.total) : ""}`,
		);

		if (exp.overloads?.length) {
			const show = full ? exp.overloads.length : Math.min(exp.overloads.length, 2);
			for (let i = 0; i < show; i++) {
				const ov = capText(exp.overloads[i]!, cap);
				lines.push(`    overload: ${ov.text}${ov.truncated ? " …" : ""}`);
			}
			const hidden = (exp.hiddenOverloads ?? 0) + (exp.overloads.length - show);
			if (hidden > 0) {
				lines.push(
					`    (+${hidden} more overload${hidden === 1 ? "" : "s"}; pass ${exp.name} --full)`,
				);
			}
		} else if (exp.hiddenOverloads && exp.hiddenOverloads > 0) {
			lines.push(
				`    (+${exp.hiddenOverloads} more overload${exp.hiddenOverloads === 1 ? "" : "s"}; pass ${exp.name} --full)`,
			);
		}

		if (exp.interfaceSignature) {
			const iface = capText(exp.interfaceSignature, cap);
			lines.push(
				`    interface: ${iface.text}${iface.truncated ? truncNote(iface.total) : ""}`,
			);
		}
		if (exp.classSignature) {
			const cls = capText(exp.classSignature, cap);
			lines.push(`    class: ${cls.text}${cls.truncated ? truncNote(cls.total) : ""}`);
		}
		if (exp.typeSignature) {
			const ty = capText(exp.typeSignature, cap);
			lines.push(`    type: ${ty.text}${ty.truncated ? truncNote(ty.total) : ""}`);
		}
		if (exp.namespaceSummary) {
			lines.push(`    ${exp.namespaceSummary}`);
		}
		if (exp.documentation) {
			lines.push(`    docs: ${exp.documentation.replace(/\r?\n/g, " ")}`);
		}
	}

	if (output.truncated) {
		const remaining = output.matchedExports - output.exports.length;
		lines.push(
			`… ${remaining} more exports; narrow with --grep <pattern>, pass symbol names, or use --limit 0.`,
		);
	}

	return lines.join("\n");
}

export function renderEvalCompact(
	output: EvalOutput,
	options: { readonly maxChars?: number; readonly gateFailures?: readonly string[] } = {},
): string {
	const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
	const sections: string[] = [];

	if (output.diagnostics.length > 0) {
		const dLines = [
			`## Diagnostics (${output.errorCount} error${output.errorCount === 1 ? "" : "s"})`,
			...output.diagnostics.map(
				(d) => `eval:${d.line}:${d.column} ${d.category} TS${d.code}: ${d.message}`,
			),
		];
		sections.push(dLines.join("\n"));
	}

	const costParts: string[] = [];
	if (output.surfaceCost) {
		costParts.push(
			`surface: ${fmtNum(output.surfaceCost.instantiations)} inst, ${fmtNum(output.surfaceCost.types)} types`,
		);
	}
	if (output.checkCost) {
		costParts.push(
			`check: ${fmtNum(output.checkCost.instantiations)} inst, ${fmtNum(output.checkCost.types)} types`,
		);
	}
	const costSuffix = costParts.length > 0 ? ` (${costParts.join(" | ")})` : "";

	if (output.symbols.length > 0) {
		const sLines = [`## Inferred Types${costSuffix}`];
		for (const sym of output.symbols) {
			const sig = capText(sym.signature, maxChars);
			const sizePart = `${fmtNum(sym.metrics.chars)}c, d${sym.metrics.depth}`;
			const badge = sym.cost
				? ` [${fmtNum(sym.cost.instantiations)} inst, ${fmtNum(sym.cost.types)} types | ${sizePart}]`
				: ` [${sizePart}]`;
			sLines.push(
				`- ${sym.name} (${sym.kind}, L${sym.line})${badge}: ${sig.text}${sig.truncated ? ` … (${fmtNum(sig.total)} chars; pass --full)` : ""}`,
			);
			sLines.push(...summarizeCompactIssues(sym.issues, MAX_INLINE_ISSUES, sym.name, "    "));
		}
		sections.push(sLines.join("\n"));
	} else if (costParts.length > 0) {
		sections.push(`## Cost${costSuffix}`);
	}

	if (options.gateFailures && options.gateFailures.length > 0) {
		sections.push(`FAILED: ${options.gateFailures.join(", ")}`);
	}

	if (sections.length === 0) {
		return "OK (no diagnostics, no top-level declarations).";
	}

	return sections.join("\n\n");
}

export function renderCompletionsCompact(
	output: CompletionsOutput,
	options: { readonly limit?: number; readonly contains?: readonly string[] } = {},
): string {
	const limit = options.limit ?? 50;
	const expected = options.contains ?? [];
	const blocks: string[] = [];

	for (const res of output.results) {
		const loc = `${relPath(res.file)}:${res.line}:${res.column}`;
		const total = res.completions.length;
		const lines = [`# ${loc} (${total} completion${total === 1 ? "" : "s"})`];
		if (total === 0) {
			lines.push("(none)");
		} else {
			const shown =
				limit > 0 && total > limit ? res.completions.slice(0, limit) : res.completions;
			lines.push(shown.join(", "));
			if (shown.length < total) {
				lines.push(
					`… and ${total - shown.length} more completions (pass --limit 0 for all)`,
				);
			}
		}
		if (res.missing && res.missing.length > 0) {
			lines.push(`! missing completions: ${res.missing.join(", ")}`);
		} else if (expected.length > 0) {
			lines.push(`contains: ok (${expected.join(", ")})`);
		}
		blocks.push(lines.join("\n"));
	}

	return blocks.join("\n\n");
}

function fmtMs(ms: number): string {
	return `${ms.toLocaleString("en-US", { maximumFractionDigits: 1 })}ms`;
}

export function renderTraceCompact(
	output: TraceOutput,
	options: { readonly maxCheckMs?: number } = {},
): string {
	const sections: string[] = [];
	const wallPart =
		output.totalWallMs !== undefined
			? `check wall ${fmtMs(output.wallCheckMs)} | total ${fmtMs(output.totalWallMs)}`
			: `wall ${fmtMs(output.wallCheckMs)}`;
	const header = `# TS7 Typecheck Trace (${relPath(output.project)} | ${wallPart} | cpu ${fmtMs(output.cpuCheckMs)} | ${fmtNum(output.totalFiles)} files)`;
	const topLines = [header];

	if (output.limitEvents.length > 0) {
		const summary = output.limitEvents.map((e) => `${e.name} ×${fmtNum(e.count)}`).join(", ");
		topLines.push(`! limit events: ${summary}`);
	}
	if (output.hint) {
		topLines.push(`Hint: ${output.hint}`);
	}
	topLines.push(
		"Note: --generateTrace adds ~2–4× instrumentation overhead; verify wall-time wins with uninstrumented `tsc --noEmit --extendedDiagnostics`.",
	);
	sections.push(topLines.join("\n"));

	if (output.stragglerThread) {
		const st = output.stragglerThread;
		const threadCountNote =
			output.checkerThreads && output.checkerThreads > 1
				? ` | ${output.checkerThreads} checker threads`
				: "";
		const stLines = [
			`## Critical-Path Checker Thread (tid ${st.tid}: ${fmtMs(st.ms)} across ${fmtNum(st.fileCount)} file${st.fileCount === 1 ? "" : "s"}${threadCountNote})`,
		];
		for (const f of st.topFiles) {
			stLines.push(`- ${f.file}: ${fmtMs(f.ms)} (${f.percent.toFixed(1)}% of thread)`);
		}
		sections.push(stLines.join("\n"));
	}

	if (output.directories.length > 0) {
		const dirLines = [`## Directories (depth ${output.groupDepth})`];
		for (const d of output.directories.slice(0, 20)) {
			dirLines.push(
				`- ${d.directory}: ${fmtMs(d.ms)} (${d.percent.toFixed(1)}%, ${d.fileCount} file${d.fileCount === 1 ? "" : "s"})`,
			);
		}
		if (output.directories.length > 20) {
			dirLines.push(`  … and ${output.directories.length - 20} more directories`);
		}
		sections.push(dirLines.join("\n"));
	}

	if (output.files.length > 0) {
		const fLines = [`## Slowest Files (${output.files.length}/${fmtNum(output.totalFiles)})`];
		for (const f of output.files) {
			fLines.push(`- ${f.file}: ${fmtMs(f.ms)} (${f.percent.toFixed(1)}%)`);
		}
		if (output.files.length < output.totalFiles) {
			fLines.push(
				`  … and ${fmtNum(output.totalFiles - output.files.length)} more files (pass --top 0 for all)`,
			);
		}
		sections.push(fLines.join("\n"));
	}

	if (output.hotspots.length > 0) {
		const hLines = [
			`## Hot Expressions & Declarations (${output.hotspots.length}/${fmtNum(output.totalHotspots)})`,
		];
		for (const h of output.hotspots) {
			const snip = h.snippet ? `: ${h.snippet}` : "";
			hLines.push(`- ${h.file}:${h.line}:${h.column} [${h.event}, ${fmtMs(h.ms)}]${snip}`);
		}
		if (output.hotspots.length < output.totalHotspots) {
			hLines.push(
				`  … and ${fmtNum(output.totalHotspots - output.hotspots.length)} more hotspots (pass --top 0 for all)`,
			);
		}
		sections.push(hLines.join("\n"));
	}

	if (!output.passed && options.maxCheckMs !== undefined) {
		sections.push(
			`FAILED: --max-check-ms gate (wall ${fmtMs(output.wallCheckMs)} > ${fmtMs(options.maxCheckMs)})`,
		);
	}

	return sections.join("\n\n");
}
