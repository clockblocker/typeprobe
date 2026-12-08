import { Schema } from "effect";

export const OutputFormatSchema = Schema.Literals(["compact", "json"]);
export type OutputFormat = Schema.Schema.Type<typeof OutputFormatSchema>;

export const CompilerSourceSchema = Schema.Literals([
	"env",
	"project",
	"colocated",
	"bundled",
	"path",
]);
export type CompilerSource = Schema.Schema.Type<typeof CompilerSourceSchema>;

export const CompilerInfoSchema = Schema.Struct({
	name: Schema.String,
	version: Schema.String,
	exePath: Schema.String,
	source: CompilerSourceSchema,
});
export type CompilerInfo = Schema.Schema.Type<typeof CompilerInfoSchema>;

export const ReadabilityRuleSchema = Schema.Literals([
	"utility-type",
	"object-intersection",
	"truncation",
	"any-leak",
	"oversized",
]);
export type ReadabilityRule = Schema.Schema.Type<typeof ReadabilityRuleSchema>;

export const ReadabilityIssueSchema = Schema.Struct({
	rule: ReadabilityRuleSchema,
	text: Schema.String,
	offset: Schema.Number,
	message: Schema.String,
});
export type ReadabilityIssue = Schema.Schema.Type<typeof ReadabilityIssueSchema>;

export const TypeCostSchema = Schema.Struct({
	instantiations: Schema.Number,
	types: Schema.Number,
	compiler: Schema.optionalKey(Schema.String),
});
export type TypeCost = Schema.Schema.Type<typeof TypeCostSchema>;

export const TypeMetricsSchema = Schema.Struct({
	chars: Schema.Number,
	nodes: Schema.Number,
	depth: Schema.Number,
	unionMembers: Schema.Number,
	intersections: Schema.Number,
});
export type TypeMetrics = Schema.Schema.Type<typeof TypeMetricsSchema>;

export const ProjectCostSchema = Schema.Struct({
	files: Schema.Number,
	lines: Schema.Number,
	identifiers: Schema.Number,
	symbols: Schema.Number,
	types: Schema.Number,
	instantiations: Schema.Number,
	checkTimeMs: Schema.Number,
	totalTimeMs: Schema.Number,
});
export type ProjectCost = Schema.Schema.Type<typeof ProjectCostSchema>;

export const HoverAlternativeSchema = Schema.Struct({
	line: Schema.Number,
	column: Schema.Number,
	kind: Schema.optionalKey(Schema.String),
});
export type HoverAlternative = Schema.Schema.Type<typeof HoverAlternativeSchema>;

export const HoverResultSchema = Schema.Struct({
	file: Schema.String,
	signature: Schema.String,
	returnType: Schema.optionalKey(Schema.String),
	line: Schema.Number,
	column: Schema.Number,
	kind: Schema.String,
	name: Schema.optionalKey(Schema.String),
	documentation: Schema.optionalKey(Schema.String),
	overloads: Schema.optionalKey(Schema.Array(Schema.String)),
	unionMembers: Schema.optionalKey(Schema.Number),
	alternatives: Schema.optionalKey(Schema.Array(HoverAlternativeSchema)),
	issues: Schema.optionalKey(Schema.Array(ReadabilityIssueSchema)),
	metrics: Schema.optionalKey(TypeMetricsSchema),
	cost: Schema.optionalKey(TypeCostSchema),
	target: Schema.optionalKey(Schema.String),
});
export type HoverResult = Schema.Schema.Type<typeof HoverResultSchema>;

export const HoverOutputSchema = Schema.Struct({
	compiler: CompilerInfoSchema,
	results: Schema.Array(HoverResultSchema),
});
export type HoverOutput = Schema.Schema.Type<typeof HoverOutputSchema>;

export const AuditSymbolSchema = Schema.Struct({
	name: Schema.String,
	kind: Schema.String,
	exported: Schema.Boolean,
	line: Schema.Number,
	column: Schema.Number,
	signature: Schema.String,
	returnType: Schema.optionalKey(Schema.String),
	issues: Schema.Array(ReadabilityIssueSchema),
	metrics: TypeMetricsSchema,
	cost: Schema.optionalKey(TypeCostSchema),
});
export type AuditSymbol = Schema.Schema.Type<typeof AuditSymbolSchema>;

export const AuditFileTotalsSchema = Schema.Struct({
	symbols: Schema.Number,
	issues: Schema.Number,
	chars: Schema.Number,
	nodes: Schema.Number,
	maxDepth: Schema.Number,
	maxUnion: Schema.Number,
});
export type AuditFileTotals = Schema.Schema.Type<typeof AuditFileTotalsSchema>;

export const AuditFileSchema = Schema.Struct({
	file: Schema.String,
	symbols: Schema.Array(AuditSymbolSchema),
	totals: AuditFileTotalsSchema,
	combinedCost: Schema.optionalKey(TypeCostSchema),
	checkCost: Schema.optionalKey(TypeCostSchema),
});
export type AuditFile = Schema.Schema.Type<typeof AuditFileSchema>;

export const AuditViolationSchema = Schema.Struct({
	file: Schema.optionalKey(Schema.String),
	symbol: Schema.optionalKey(Schema.String),
	line: Schema.optionalKey(Schema.Number),
	gate: Schema.String,
	message: Schema.String,
});
export type AuditViolation = Schema.Schema.Type<typeof AuditViolationSchema>;

export const AuditOutputSchema = Schema.Struct({
	compiler: CompilerInfoSchema,
	files: Schema.Array(AuditFileSchema),
	projectCost: Schema.optionalKey(ProjectCostSchema),
	passed: Schema.Boolean,
	violations: Schema.Array(AuditViolationSchema),
});
export type AuditOutput = Schema.Schema.Type<typeof AuditOutputSchema>;

export const DiffChangeKindSchema = Schema.Literals(["added", "removed", "changed"]);
export type DiffChangeKind = Schema.Schema.Type<typeof DiffChangeKindSchema>;

export const DiffSymbolChangeSchema = Schema.Struct({
	file: Schema.String,
	name: Schema.String,
	kind: DiffChangeKindSchema,
	symbolKind: Schema.String,
	before: Schema.optionalKey(Schema.String),
	after: Schema.optionalKey(Schema.String),
	beforeLine: Schema.optionalKey(Schema.Number),
	afterLine: Schema.optionalKey(Schema.Number),
	beforeMetrics: Schema.optionalKey(TypeMetricsSchema),
	afterMetrics: Schema.optionalKey(TypeMetricsSchema),
	newIssues: Schema.Array(ReadabilityIssueSchema),
	resolvedIssues: Schema.Array(ReadabilityIssueSchema),
	introducedAny: Schema.Boolean,
	regressed: Schema.Boolean,
});
export type DiffSymbolChange = Schema.Schema.Type<typeof DiffSymbolChangeSchema>;

export const DiffOutputSchema = Schema.Struct({
	compiler: CompilerInfoSchema,
	baseRef: Schema.String,
	filesChecked: Schema.Array(Schema.String),
	changes: Schema.Array(DiffSymbolChangeSchema),
	summary: Schema.Struct({
		added: Schema.Number,
		removed: Schema.Number,
		changed: Schema.Number,
		regressions: Schema.Number,
	}),
	passed: Schema.Boolean,
});
export type DiffOutput = Schema.Schema.Type<typeof DiffOutputSchema>;

export const ApiExportSchema = Schema.Struct({
	name: Schema.String,
	kind: Schema.String,
	signature: Schema.String,
	overloads: Schema.optionalKey(Schema.Array(Schema.String)),
	hiddenOverloads: Schema.optionalKey(Schema.Number),
	interfaceSignature: Schema.optionalKey(Schema.String),
	classSignature: Schema.optionalKey(Schema.String),
	typeSignature: Schema.optionalKey(Schema.String),
	namespaceSummary: Schema.optionalKey(Schema.String),
	namespaceMembers: Schema.optionalKey(Schema.Array(Schema.String)),
	location: Schema.optionalKey(Schema.String),
	documentation: Schema.optionalKey(Schema.String),
});
export type ApiExport = Schema.Schema.Type<typeof ApiExportSchema>;

export const ApiOutputSchema = Schema.Struct({
	compiler: CompilerInfoSchema,
	specifier: Schema.String,
	resolvedFrom: Schema.String,
	totalExports: Schema.Number,
	matchedExports: Schema.Number,
	truncated: Schema.Boolean,
	subpaths: Schema.optionalKey(Schema.Array(Schema.String)),
	exports: Schema.Array(ApiExportSchema),
});
export type ApiOutput = Schema.Schema.Type<typeof ApiOutputSchema>;

export const EvalDiagnosticSchema = Schema.Struct({
	line: Schema.Number,
	column: Schema.Number,
	code: Schema.Number,
	category: Schema.Literals(["error", "warning", "suggestion", "message"]),
	message: Schema.String,
});
export type EvalDiagnostic = Schema.Schema.Type<typeof EvalDiagnosticSchema>;

export const EvalOutputSchema = Schema.Struct({
	compiler: CompilerInfoSchema,
	resolvedFrom: Schema.String,
	diagnostics: Schema.Array(EvalDiagnosticSchema),
	errorCount: Schema.Number,
	symbols: Schema.Array(AuditSymbolSchema),
	surfaceCost: Schema.optionalKey(TypeCostSchema),
	checkCost: Schema.optionalKey(TypeCostSchema),
	passed: Schema.Boolean,
});
export type EvalOutput = Schema.Schema.Type<typeof EvalOutputSchema>;

export const CompletionEntrySchema = Schema.Struct({
	name: Schema.String,
	kind: Schema.optionalKey(Schema.Number),
	sortText: Schema.optionalKey(Schema.String),
	insertText: Schema.optionalKey(Schema.String),
	detail: Schema.optionalKey(Schema.String),
});
export type CompletionEntry = Schema.Schema.Type<typeof CompletionEntrySchema>;

export const encodeJson = <A, E>(schema: Schema.Codec<A, E>, value: A): string =>
	JSON.stringify(Schema.encodeSync(schema)(value), null, 2);
