import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import { clearTs6CostCache, measureTs6PositionCosts } from "./core/cost-ts6.ts";
import type { ParsedTarget } from "./core/target.ts";
import { resolveTextColumn } from "./core/text-target.ts";
import {
	computeTypeMetrics,
	DEFAULT_UTILITY_TYPES,
	hasAnyLeak,
	type ReadabilityRules,
	typeReadabilityIssues,
} from "./core/type-analysis.ts";
import { FileNotFoundError, TargetParseError } from "./errors.ts";
import type { HoverResult, ReadabilityIssue, TypeCost, TypeMetrics } from "./schema.ts";
import {
	makeTypeprobeService,
	Typeprobe,
	TypeprobeLive,
	type TypeprobeShape,
} from "./services/Typeprobe.ts";

export {
	computeTypeMetrics,
	DEFAULT_UTILITY_TYPES,
	type ReadabilityIssue,
	type ReadabilityRules,
	Typeprobe,
	TypeprobeLive,
	typeReadabilityIssues,
};

/**
 * A source file for testing helpers. Pass `import.meta.url` for the test file
 * itself, `new URL("../src/mod.ts", import.meta.url)` for another module, or a
 * path string (resolved against `process.cwd()`).
 */
export type TestingFile = string | URL;

export interface ProjectSelectorOption {
	/** Optional tsconfig.json path (defaults to nearest tsconfig.json). */
	readonly project?: string;
	/** Optional per-call timeout in milliseconds (default: undefined — keeps in-process TS6 cache warm). */
	readonly timeoutMs?: number;
}

export interface BaseSelectorOptions extends ProjectSelectorOption {
	/** Untruncated types by default so snapshots catch any nested drift. */
	readonly full?: boolean;
	/** Include JSDoc/TSDoc documentation. */
	readonly includeDocs?: boolean;
	/** Sort union members deterministically (null, undefined last). */
	readonly sortUnions?: boolean;
}

export type TypeTarget =
	| { readonly name: string; readonly line?: number }
	| { readonly line: number; readonly column: number }
	| { readonly line: number; readonly text: string; readonly occurrence?: number };

export type InferredTypeSelector = TypeTarget & BaseSelectorOptions;

export type InferredCompletionsSelector =
	| {
			readonly line: number;
			readonly column: number;
			readonly project?: string;
			readonly timeoutMs?: number;
	  }
	| {
			readonly line: number;
			readonly text: string;
			readonly occurrence?: number;
			readonly cursor?: "start" | "end";
			readonly project?: string;
			readonly timeoutMs?: number;
	  };

export interface IssuesSelectorOptions extends BaseSelectorOptions {
	readonly rules?: ReadabilityRules;
}

export type InferredTypeIssuesSelector = TypeTarget & IssuesSelectorOptions;

export interface NamedCostSelector extends ProjectSelectorOption {
	readonly names: readonly string[];
}

export interface TargetsCostSelector extends ProjectSelectorOption {
	readonly targets: readonly TypeTarget[];
}

export type InferredTypeCostSelector =
	| (TypeTarget & ProjectSelectorOption)
	| NamedCostSelector
	| TargetsCostSelector;

export interface TypeExpectations {
	readonly printed?: string;
	readonly readable?: boolean | ReadabilityRules;
	readonly noAny?: boolean;
	readonly maxChars?: number;
	readonly maxNodes?: number;
	readonly maxDepth?: number;
	readonly maxInstantiations?: number;
	readonly maxTypes?: number;
}

export type ExpectTypeSelector = InferredTypeSelector & TypeExpectations;

export interface ExpectTypesSelector {
	readonly types: readonly ExpectTypeSelector[];
	readonly project?: string;
	readonly timeoutMs?: number;
	readonly full?: boolean;
	readonly includeDocs?: boolean;
	readonly sortUnions?: boolean;
	readonly readable?: boolean | ReadabilityRules;
	readonly noAny?: boolean;
	readonly maxInstantiations?: number;
	readonly maxTypes?: number;
}

export interface ExpectedType {
	readonly printed: string;
	readonly metrics: TypeMetrics;
	readonly cost?: TypeCost;
}

export interface ExpectedTypes {
	readonly types: ExpectedType[];
	readonly cost?: TypeCost;
}

export interface TypeExpectationFailure {
	readonly check: string;
	readonly index?: number;
	readonly message: string;
}

/**
 * Thrown by `expectType` and `expectTypes`, listing every failed check.
 * When a single printed type mismatches, sets `actual`, `expected`, and
 * `showDiff` so test runners display a diff automatically.
 */
export class TypeExpectationError extends Error {
	readonly failures: readonly TypeExpectationFailure[];
	readonly actual?: string;
	readonly expected?: string;
	readonly showDiff?: boolean;

	constructor(
		message: string,
		failures: readonly TypeExpectationFailure[],
		diff?: { readonly actual: string; readonly expected: string },
	) {
		super(message);
		this.name = "TypeExpectationError";
		this.failures = failures;
		if (diff) {
			this.actual = diff.actual;
			this.expected = diff.expected;
			this.showDiff = true;
		}
	}
}

// Lazy shared TS7 service whose idle processes are unref'd automatically
let sharedService: TypeprobeShape | undefined;
let sharedClose: (() => Promise<void>) | undefined;

function getSharedService(): TypeprobeShape {
	if (!sharedService) {
		const created = makeTypeprobeService();
		sharedService = created.service;
		sharedClose = created.close;
	}
	return sharedService;
}

/** Close the shared TS7 session and clear any cached TS6 cost programs/workers. */
export async function close(): Promise<void> {
	clearTs6CostCache();
	const closer = sharedClose;
	sharedService = undefined;
	sharedClose = undefined;
	if (closer) {
		await closer();
	}
}

function resolveFile(file: TestingFile): string {
	if (file instanceof URL) return fileURLToPath(file);
	if (file.startsWith("file:")) return fileURLToPath(file);
	return path.resolve(process.cwd(), file);
}

function readSourceText(absFile: string): string {
	if (!fs.existsSync(absFile)) {
		throw new FileNotFoundError({
			file: absFile,
			message: `File not found: ${absFile}`,
			hint: 'Pass import.meta.url or new URL("./file.ts", import.meta.url) to resolve relative to the test file.',
		});
	}
	return fs.readFileSync(absFile, "utf8");
}

function toParsedTarget(absFile: string, target: TypeTarget): ParsedTarget {
	if ("name" in target) {
		return {
			kind: "name",
			file: absFile,
			name: target.name,
			...(target.line !== undefined ? { line: target.line } : {}),
		};
	}
	if ("column" in target) {
		return { kind: "position", file: absFile, line: target.line, column: target.column };
	}
	if ("text" in target) {
		const text = readSourceText(absFile);
		const column = resolveTextColumn(
			text,
			{ line: target.line, text: target.text, occurrence: target.occurrence },
			absFile,
		);
		return { kind: "position", file: absFile, line: target.line, column };
	}
	throw new TargetParseError({
		input: JSON.stringify(target),
		message: "Invalid type target selector.",
		hint: "Pass { name, line? }, { line, text, occurrence? }, or { line, column }.",
	});
}

function describeTarget(target: TypeTarget): string {
	if ("name" in target) {
		return target.line !== undefined
			? `"${target.name}" (line ${target.line})`
			: `"${target.name}"`;
	}
	if ("text" in target) return `${JSON.stringify(target.text)} on line ${target.line}`;
	return `line ${target.line}, column ${target.column}`;
}

function textDiff(expected: string, actual: string): string {
	let at = 0;
	while (at < expected.length && expected[at] === actual[at]) at++;
	return [
		`type differs at character ${at + 1}.`,
		`  expected: ${expected}`,
		`  actual:   ${actual}`,
		`            ${" ".repeat(at)}^`,
	].join("\n");
}

/** Return the printed inferred type of a target (untruncated by default). */
export async function inferredType(
	file: TestingFile,
	selector: InferredTypeSelector,
): Promise<string> {
	const info = await inferredTypeInfo(file, selector);
	return info.signature;
}

/** Return full hover metadata (signature, kind, returnType, docs, overloads, line/col). */
export async function inferredTypeInfo(
	file: TestingFile,
	selector: InferredTypeSelector,
): Promise<HoverResult> {
	const absFile = resolveFile(file);
	const parsed = toParsedTarget(absFile, selector);
	const out = await Effect.runPromise(
		getSharedService().hover([parsed], {
			project: selector.project,
			full: selector.full ?? true,
			includeDocs: selector.includeDocs ?? false,
			sortUnions: selector.sortUnions ?? false,
			timeoutMs: selector.timeoutMs,
		}),
	);
	return out.results[0]!;
}

/** Return every completion name TypeScript 7 offers at a cursor. */
export async function inferredCompletions(
	file: TestingFile,
	selector: InferredCompletionsSelector,
): Promise<string[]> {
	const absFile = resolveFile(file);
	let column: number;
	if ("column" in selector) {
		column = selector.column;
	} else {
		const start = resolveTextColumn(
			readSourceText(absFile),
			{ line: selector.line, text: selector.text, occurrence: selector.occurrence },
			absFile,
		);
		const place = selector.cursor ?? "end";
		column = place === "end" ? start + selector.text.length : start;
	}
	const entries = await Effect.runPromise(
		getSharedService().completions({
			file: absFile,
			line: selector.line,
			column,
			project: selector.project,
			timeoutMs: selector.timeoutMs,
		}),
	);
	return entries.map((e) => e.name);
}

/** Return readability issues in a target's printed type. */
export async function inferredTypeIssues(
	file: TestingFile,
	selector: InferredTypeIssuesSelector,
): Promise<ReadabilityIssue[]> {
	const printed = await inferredType(file, selector);
	return typeReadabilityIssues(printed, selector.rules ?? {});
}

/** Measure deterministic TS6 `{ instantiations, types }` cost for 1 or many targets. */
export async function inferredTypeCost(
	file: TestingFile,
	selector: {
		readonly names: readonly string[];
		readonly project?: string;
		readonly timeoutMs?: number;
	},
): Promise<Record<string, TypeCost>>;
export async function inferredTypeCost(
	file: TestingFile,
	selector: {
		readonly targets: readonly TypeTarget[];
		readonly project?: string;
		readonly timeoutMs?: number;
	},
): Promise<TypeCost[]>;
export async function inferredTypeCost(
	file: TestingFile,
	selector: TypeTarget & { readonly project?: string; readonly timeoutMs?: number },
): Promise<TypeCost>;
export async function inferredTypeCost(
	file: TestingFile,
	selector: InferredTypeCostSelector,
): Promise<TypeCost | TypeCost[] | Record<string, TypeCost>> {
	const absFile = resolveFile(file);
	const svc = getSharedService();

	if ("names" in selector) {
		const parsed = selector.names.map((name) => toParsedTarget(absFile, { name }));
		const hovered = await Effect.runPromise(
			svc.hover(parsed, {
				project: selector.project,
				full: true,
				timeoutMs: selector.timeoutMs,
			}),
		);
		const { costs } = await measureTs6PositionCosts(
			absFile,
			hovered.results.map((r) => ({ line: r.line, column: r.column })),
			{ project: selector.project, timeoutMs: selector.timeoutMs },
		);
		return Object.fromEntries(selector.names.map((name, i) => [name, costs[i]!]));
	}

	if ("targets" in selector) {
		const parsed = selector.targets.map((t) => toParsedTarget(absFile, t));
		const hovered = await Effect.runPromise(
			svc.hover(parsed, {
				project: selector.project,
				full: true,
				timeoutMs: selector.timeoutMs,
			}),
		);
		const { costs } = await measureTs6PositionCosts(
			absFile,
			hovered.results.map((r) => ({ line: r.line, column: r.column })),
			{ project: selector.project, timeoutMs: selector.timeoutMs },
		);
		return costs;
	}

	const hovered = await inferredTypeInfo(absFile, selector);
	const { costs } = await measureTs6PositionCosts(
		absFile,
		[{ line: hovered.line, column: hovered.column }],
		{ project: selector.project, timeoutMs: selector.timeoutMs },
	);
	return costs[0]!;
}

/**
 * Assert a target's printed type, readability, `any`-freedom, complexity metrics,
 * and deterministic instantiation/type budgets in one call.
 */
export async function expectType(
	file: TestingFile,
	selector: ExpectTypeSelector,
): Promise<ExpectedType> {
	const absFile = resolveFile(file);
	const hasCheck =
		selector.printed !== undefined ||
		(selector.readable !== undefined && selector.readable !== false) ||
		selector.noAny === true ||
		selector.maxChars !== undefined ||
		selector.maxNodes !== undefined ||
		selector.maxDepth !== undefined ||
		selector.maxInstantiations !== undefined ||
		selector.maxTypes !== undefined;

	if (!hasCheck) {
		throw new TargetParseError({
			input: describeTarget(selector),
			message: "expectType got nothing to check.",
			hint: "Pass at least one of printed, readable, noAny, maxChars, maxNodes, maxDepth, maxInstantiations, or maxTypes.",
		});
	}

	const info = await inferredTypeInfo(absFile, selector);
	const printed = info.signature;
	const metrics = computeTypeMetrics(printed, info.unionMembers);
	const needsCost = selector.maxInstantiations !== undefined || selector.maxTypes !== undefined;
	let cost: TypeCost | undefined;
	if (needsCost) {
		const measured = await measureTs6PositionCosts(
			absFile,
			[{ line: info.line, column: info.column }],
			{ project: selector.project, timeoutMs: selector.timeoutMs },
		);
		cost = measured.costs[0];
	}

	const failures = evaluateChecks(printed, metrics, cost, selector);
	if (failures.length > 0) {
		const rel = path.relative(process.cwd(), absFile) || absFile;
		const header = `expectType failed ${failures.length} check${failures.length === 1 ? "" : "s"} for ${describeTarget(selector)} at ${rel}:${info.line}:${info.column}:`;
		const body = failures.map((f) => `- ${f.check}: ${f.message.replaceAll("\n", "\n  ")}`);
		const diff =
			selector.printed !== undefined && printed !== selector.printed
				? { actual: printed, expected: selector.printed }
				: undefined;
		throw new TypeExpectationError([header, ...body].join("\n"), failures, diff);
	}

	return cost ? { printed, metrics, cost } : { printed, metrics };
}

/**
 * Assert multiple targets in one file (loading TS7 once) plus an optional combined
 * single-checker group budget (`maxInstantiations` / `maxTypes`).
 */
export async function expectTypes(
	file: TestingFile,
	selector: ExpectTypesSelector,
): Promise<ExpectedTypes> {
	const absFile = resolveFile(file);
	if (!Array.isArray(selector.types) || selector.types.length === 0) {
		throw new TargetParseError({
			input: "types",
			message: "expectTypes requires a non-empty `types` array.",
			hint: 'Pass { types: [{ name: "a", printed: "string" }], maxInstantiations: 5000 }.',
		});
	}

	const hasGroupCheck =
		(selector.readable !== undefined && selector.readable !== false) ||
		selector.noAny === true ||
		selector.maxInstantiations !== undefined ||
		selector.maxTypes !== undefined;
	const hasRowCheck = selector.types.some(
		(row) =>
			row.printed !== undefined ||
			(row.readable !== undefined && row.readable !== false) ||
			row.noAny === true ||
			row.maxChars !== undefined ||
			row.maxNodes !== undefined ||
			row.maxDepth !== undefined ||
			row.maxInstantiations !== undefined ||
			row.maxTypes !== undefined,
	);
	if (!hasGroupCheck && !hasRowCheck) {
		throw new TargetParseError({
			input: "types",
			message: "expectTypes got nothing to check.",
			hint: "Pass at least one group or per-type check (printed, readable, noAny, maxChars, maxNodes, maxDepth, maxInstantiations, or maxTypes).",
		});
	}

	const rows = selector.types.map((row) => ({
		...row,
		project: selector.project,
		timeoutMs: row.timeoutMs ?? selector.timeoutMs,
		full: row.full ?? selector.full ?? true,
		includeDocs: row.includeDocs ?? selector.includeDocs ?? false,
		sortUnions: row.sortUnions ?? selector.sortUnions ?? false,
		readable: row.readable ?? selector.readable,
		noAny: row.noAny ?? selector.noAny,
	}));

	// Batch hover all targets in ONE warm TS7 session
	const hovered = await Effect.runPromise(
		getSharedService().hover(
			rows.map((r) => toParsedTarget(absFile, r)),
			{
				project: selector.project,
				full: selector.full ?? true,
				includeDocs: selector.includeDocs ?? false,
				sortUnions: selector.sortUnions ?? false,
				timeoutMs: selector.timeoutMs,
			},
		),
	);

	// Re-apply per-row overrides if any row overrode full/includeDocs/sortUnions differently from group
	const infos: HoverResult[] = await Promise.all(
		rows.map(async (row, idx) => {
			if (
				row.full !== (selector.full ?? true) ||
				row.includeDocs !== (selector.includeDocs ?? false) ||
				row.sortUnions !== (selector.sortUnions ?? false)
			) {
				return inferredTypeInfo(absFile, row);
			}
			return hovered.results[idx]!;
		}),
	);

	const hasGroupBudget =
		selector.maxInstantiations !== undefined || selector.maxTypes !== undefined;
	const anyRowBudget = rows.some(
		(r) => r.maxInstantiations !== undefined || r.maxTypes !== undefined,
	);

	let rowCosts: TypeCost[] | undefined;
	let combinedCost: TypeCost | undefined;
	if (hasGroupBudget || anyRowBudget) {
		const measured = await measureTs6PositionCosts(
			absFile,
			infos.map((info) => ({ line: info.line, column: info.column })),
			{
				project: selector.project,
				includeCombined: hasGroupBudget,
				timeoutMs: selector.timeoutMs,
			},
		);
		rowCosts = measured.costs;
		combinedCost = measured.combined;
	}

	const allFailures: TypeExpectationFailure[] = [];
	const lines: string[] = [];
	const results: ExpectedType[] = [];
	let singleDiff: { readonly actual: string; readonly expected: string } | undefined;
	let diffCount = 0;

	for (let i = 0; i < rows.length; i++) {
		const row = rows[i]!;
		const info = infos[i]!;
		const printed = info.signature;
		const metrics = computeTypeMetrics(printed, info.unionMembers);
		const cost = rowCosts?.[i];
		const failures = evaluateChecks(printed, metrics, cost, row);
		if (failures.length > 0) {
			lines.push(`- types[${i}], ${describeTarget(row)} (L${info.line}:${info.column}):`);
			for (const f of failures) {
				allFailures.push({ ...f, index: i });
				lines.push(`    - ${f.check}: ${f.message.replaceAll("\n", "\n      ")}`);
			}
			if (row.printed !== undefined && printed !== row.printed) {
				diffCount++;
				singleDiff = { actual: printed, expected: row.printed };
			}
		}
		results.push(cost ? { printed, metrics, cost } : { printed, metrics });
	}

	if (hasGroupBudget && combinedCost) {
		if (
			selector.maxInstantiations !== undefined &&
			combinedCost.instantiations > selector.maxInstantiations
		) {
			const msg = `${combinedCost.instantiations} combined instantiations exceeds group budget of ${selector.maxInstantiations} by ${combinedCost.instantiations - selector.maxInstantiations}.`;
			allFailures.push({ check: "maxInstantiations", message: msg });
			lines.push(`- group maxInstantiations: ${msg}`);
		}
		if (selector.maxTypes !== undefined && combinedCost.types > selector.maxTypes) {
			const msg = `${combinedCost.types} combined types exceeds group budget of ${selector.maxTypes} by ${combinedCost.types - selector.maxTypes}.`;
			allFailures.push({ check: "maxTypes", message: msg });
			lines.push(`- group maxTypes: ${msg}`);
		}
	}

	if (allFailures.length > 0) {
		const rel = path.relative(process.cwd(), absFile) || absFile;
		const header = `expectTypes failed ${allFailures.length} check${allFailures.length === 1 ? "" : "s"} in ${rel}:`;
		throw new TypeExpectationError(
			[header, ...lines].join("\n"),
			allFailures,
			diffCount === 1 ? singleDiff : undefined,
		);
	}

	return combinedCost ? { types: results, cost: combinedCost } : { types: results };
}

function evaluateChecks(
	printed: string,
	metrics: TypeMetrics,
	cost: TypeCost | undefined,
	spec: TypeExpectations,
): TypeExpectationFailure[] {
	const failures: TypeExpectationFailure[] = [];

	if (spec.printed !== undefined && printed !== spec.printed) {
		failures.push({ check: "printed", message: textDiff(spec.printed, printed) });
	}

	if (spec.readable !== undefined && spec.readable !== false) {
		const rules: ReadabilityRules = spec.readable === true ? {} : spec.readable;
		const issues = typeReadabilityIssues(printed, rules);
		if (issues.length > 0) {
			failures.push({
				check: "readable",
				message: [
					`${issues.length} readability issue${issues.length === 1 ? "" : "s"} in ${printed}:`,
					...issues.map((i) => `  [${i.rule}] ${i.message}`),
				].join("\n"),
			});
		}
	}

	if (spec.noAny && hasAnyLeak(printed)) {
		failures.push({
			check: "noAny",
			message: `Printed type leaks \`any\`: ${printed}`,
		});
	}

	if (spec.maxChars !== undefined && metrics.chars > spec.maxChars) {
		failures.push({
			check: "maxChars",
			message: `Printed type is ${metrics.chars} chars, exceeding maxChars ${spec.maxChars}.`,
		});
	}

	if (spec.maxNodes !== undefined && metrics.nodes > spec.maxNodes) {
		failures.push({
			check: "maxNodes",
			message: `Type complexity is ${metrics.nodes} nodes, exceeding maxNodes ${spec.maxNodes}.`,
		});
	}

	if (spec.maxDepth !== undefined && metrics.depth > spec.maxDepth) {
		failures.push({
			check: "maxDepth",
			message: `Type nesting depth is ${metrics.depth}, exceeding maxDepth ${spec.maxDepth}.`,
		});
	}

	if (
		spec.maxInstantiations !== undefined &&
		cost &&
		cost.instantiations > spec.maxInstantiations
	) {
		failures.push({
			check: "maxInstantiations",
			message: `${cost.instantiations} instantiations exceeds budget ${spec.maxInstantiations} by ${cost.instantiations - spec.maxInstantiations} (${cost.compiler ?? "ts6"}).`,
		});
	}

	if (spec.maxTypes !== undefined && cost && cost.types > spec.maxTypes) {
		failures.push({
			check: "maxTypes",
			message: `${cost.types} types exceeds budget ${spec.maxTypes} by ${cost.types - spec.maxTypes} (${cost.compiler ?? "ts6"}).`,
		});
	}

	return failures;
}
