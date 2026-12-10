import { Schema } from "effect";

export type OutputFormat = "compact" | "json";
export const OutputFormatSchema: Schema.Codec<OutputFormat> = Schema.Literals(["compact", "json"]);

export type CompilerSource = "env" | "project" | "colocated" | "bundled" | "path";
export const CompilerSourceSchema: Schema.Codec<CompilerSource> = Schema.Literals([
	"env",
	"project",
	"colocated",
	"bundled",
	"path",
]);

export interface CompilerInfo {
	readonly name: string;
	readonly version: string;
	readonly exePath: string;
	readonly source: CompilerSource;
}
export const CompilerInfoSchema: Schema.Codec<CompilerInfo> = Schema.Struct({
	name: Schema.String,
	version: Schema.String,
	exePath: Schema.String,
	source: CompilerSourceSchema,
});

export type ReadabilityRule =
	| "utility-type"
	| "object-intersection"
	| "truncation"
	| "any-leak"
	| "oversized";
export const ReadabilityRuleSchema: Schema.Codec<ReadabilityRule> = Schema.Literals([
	"utility-type",
	"object-intersection",
	"truncation",
	"any-leak",
	"oversized",
]);

export interface ReadabilityIssue {
	readonly rule: ReadabilityRule;
	readonly text: string;
	readonly offset: number;
	readonly message: string;
	readonly printerCap?: boolean;
}
export const ReadabilityIssueSchema: Schema.Codec<ReadabilityIssue> = Schema.Struct({
	rule: ReadabilityRuleSchema,
	text: Schema.String,
	offset: Schema.Number,
	message: Schema.String,
	printerCap: Schema.optionalKey(Schema.Boolean),
});

export interface TypeCost {
	readonly instantiations: number;
	readonly types: number;
	readonly compiler?: string;
}
export const TypeCostSchema: Schema.Codec<TypeCost> = Schema.Struct({
	instantiations: Schema.Number,
	types: Schema.Number,
	compiler: Schema.optionalKey(Schema.String),
});

export interface ImportedCostItem {
	readonly file: string;
	readonly instantiations: number;
	readonly types: number;
}
export const ImportedCostItemSchema: Schema.Codec<ImportedCostItem> = Schema.Struct({
	file: Schema.String,
	instantiations: Schema.Number,
	types: Schema.Number,
});

export interface CheckCostBreakdown {
	readonly own: TypeCost;
	readonly imported: TypeCost;
	readonly topImported: readonly ImportedCostItem[];
}
export const CheckCostBreakdownSchema: Schema.Codec<CheckCostBreakdown> = Schema.Struct({
	own: TypeCostSchema,
	imported: TypeCostSchema,
	topImported: Schema.Array(ImportedCostItemSchema),
});

export interface TypeMetrics {
	readonly chars: number;
	readonly nodes: number;
	readonly depth: number;
	readonly unionMembers: number;
	readonly intersections: number;
}
export const TypeMetricsSchema: Schema.Codec<TypeMetrics> = Schema.Struct({
	chars: Schema.Number,
	nodes: Schema.Number,
	depth: Schema.Number,
	unionMembers: Schema.Number,
	intersections: Schema.Number,
});

export interface ProjectCost {
	readonly files: number;
	readonly lines: number;
	readonly identifiers: number;
	readonly symbols: number;
	readonly types: number;
	readonly instantiations: number;
	readonly checkTimeMs: number;
	readonly totalTimeMs: number;
}
export const ProjectCostSchema: Schema.Codec<ProjectCost> = Schema.Struct({
	files: Schema.Number,
	lines: Schema.Number,
	identifiers: Schema.Number,
	symbols: Schema.Number,
	types: Schema.Number,
	instantiations: Schema.Number,
	checkTimeMs: Schema.Number,
	totalTimeMs: Schema.Number,
});

export interface HoverAlternative {
	readonly line: number;
	readonly column: number;
	readonly kind?: string;
}
export const HoverAlternativeSchema: Schema.Codec<HoverAlternative> = Schema.Struct({
	line: Schema.Number,
	column: Schema.Number,
	kind: Schema.optionalKey(Schema.String),
});

export interface HoverResult {
	readonly file: string;
	readonly signature: string;
	readonly returnType?: string;
	readonly line: number;
	readonly column: number;
	readonly kind: string;
	readonly name?: string;
	readonly documentation?: string;
	readonly overloads?: readonly string[];
	readonly unionMembers?: number;
	readonly alternatives?: readonly HoverAlternative[];
	readonly issues?: readonly ReadabilityIssue[];
	readonly metrics?: TypeMetrics;
	readonly cost?: TypeCost;
	readonly target?: string;
	readonly configFile?: string;
}
export const HoverResultSchema: Schema.Codec<HoverResult> = Schema.Struct({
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
	configFile: Schema.optionalKey(Schema.String),
});

export interface HoverOutput {
	readonly compiler: CompilerInfo;
	readonly results: readonly HoverResult[];
}
export const HoverOutputSchema: Schema.Codec<HoverOutput> = Schema.Struct({
	compiler: CompilerInfoSchema,
	results: Schema.Array(HoverResultSchema),
});

export interface AuditSymbol {
	readonly name: string;
	readonly kind: string;
	readonly exported: boolean;
	readonly line: number;
	readonly column: number;
	readonly definedIn?: string;
	readonly signature: string;
	readonly returnType?: string;
	readonly issues: readonly ReadabilityIssue[];
	readonly metrics: TypeMetrics;
	readonly cost?: TypeCost;
}
export const AuditSymbolSchema: Schema.Codec<AuditSymbol> = Schema.Struct({
	name: Schema.String,
	kind: Schema.String,
	exported: Schema.Boolean,
	line: Schema.Number,
	column: Schema.Number,
	definedIn: Schema.optionalKey(Schema.String),
	signature: Schema.String,
	returnType: Schema.optionalKey(Schema.String),
	issues: Schema.Array(ReadabilityIssueSchema),
	metrics: TypeMetricsSchema,
	cost: Schema.optionalKey(TypeCostSchema),
});

export interface AuditFileTotals {
	readonly symbols: number;
	readonly issues: number;
	readonly chars: number;
	readonly nodes: number;
	readonly maxDepth: number;
	readonly maxUnion: number;
}
export const AuditFileTotalsSchema: Schema.Codec<AuditFileTotals> = Schema.Struct({
	symbols: Schema.Number,
	issues: Schema.Number,
	chars: Schema.Number,
	nodes: Schema.Number,
	maxDepth: Schema.Number,
	maxUnion: Schema.Number,
});

export interface AuditFile {
	readonly file: string;
	readonly configFile?: string;
	readonly symbols: readonly AuditSymbol[];
	readonly totals: AuditFileTotals;
	readonly deduplicatedReExports?: number;
	readonly combinedCost?: TypeCost;
	readonly checkCost?: TypeCost;
	readonly checkBreakdown?: CheckCostBreakdown;
}
export const AuditFileSchema: Schema.Codec<AuditFile> = Schema.Struct({
	file: Schema.String,
	configFile: Schema.optionalKey(Schema.String),
	symbols: Schema.Array(AuditSymbolSchema),
	totals: AuditFileTotalsSchema,
	deduplicatedReExports: Schema.optionalKey(Schema.Number),
	combinedCost: Schema.optionalKey(TypeCostSchema),
	checkCost: Schema.optionalKey(TypeCostSchema),
	checkBreakdown: Schema.optionalKey(CheckCostBreakdownSchema),
});

export interface AuditViolation {
	readonly file?: string;
	readonly symbol?: string;
	readonly line?: number;
	readonly gate: string;
	readonly message: string;
}
export const AuditViolationSchema: Schema.Codec<AuditViolation> = Schema.Struct({
	file: Schema.optionalKey(Schema.String),
	symbol: Schema.optionalKey(Schema.String),
	line: Schema.optionalKey(Schema.Number),
	gate: Schema.String,
	message: Schema.String,
});

export interface AuditOutput {
	readonly compiler: CompilerInfo;
	readonly files: readonly AuditFile[];
	readonly projectCost?: ProjectCost;
	readonly passed: boolean;
	readonly violations: readonly AuditViolation[];
}
export const AuditOutputSchema: Schema.Codec<AuditOutput> = Schema.Struct({
	compiler: CompilerInfoSchema,
	files: Schema.Array(AuditFileSchema),
	projectCost: Schema.optionalKey(ProjectCostSchema),
	passed: Schema.Boolean,
	violations: Schema.Array(AuditViolationSchema),
});

export type DiffChangeKind = "added" | "removed" | "changed";
export const DiffChangeKindSchema: Schema.Codec<DiffChangeKind> = Schema.Literals([
	"added",
	"removed",
	"changed",
]);

export interface DiffSymbolChange {
	readonly file: string;
	readonly name: string;
	readonly kind: DiffChangeKind;
	readonly symbolKind: string;
	readonly before?: string;
	readonly after?: string;
	readonly beforeLine?: number;
	readonly afterLine?: number;
	readonly beforeMetrics?: TypeMetrics;
	readonly afterMetrics?: TypeMetrics;
	readonly newIssues: readonly ReadabilityIssue[];
	readonly resolvedIssues: readonly ReadabilityIssue[];
	readonly introducedAny: boolean;
	readonly regressed: boolean;
}
export const DiffSymbolChangeSchema: Schema.Codec<DiffSymbolChange> = Schema.Struct({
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

export interface DiffSummary {
	readonly added: number;
	readonly removed: number;
	readonly changed: number;
	readonly regressions: number;
}
export const DiffSummarySchema: Schema.Codec<DiffSummary> = Schema.Struct({
	added: Schema.Number,
	removed: Schema.Number,
	changed: Schema.Number,
	regressions: Schema.Number,
});

export interface DiffOutput {
	readonly compiler: CompilerInfo;
	readonly baseRef: string;
	readonly filesChecked: readonly string[];
	readonly changes: readonly DiffSymbolChange[];
	readonly summary: DiffSummary;
	readonly passed: boolean;
}
export const DiffOutputSchema: Schema.Codec<DiffOutput> = Schema.Struct({
	compiler: CompilerInfoSchema,
	baseRef: Schema.String,
	filesChecked: Schema.Array(Schema.String),
	changes: Schema.Array(DiffSymbolChangeSchema),
	summary: DiffSummarySchema,
	passed: Schema.Boolean,
});

export interface ApiExport {
	readonly name: string;
	readonly kind: string;
	readonly signature: string;
	readonly overloads?: readonly string[];
	readonly hiddenOverloads?: number;
	readonly interfaceSignature?: string;
	readonly classSignature?: string;
	readonly typeSignature?: string;
	readonly namespaceSummary?: string;
	readonly namespaceMembers?: readonly string[];
	readonly location?: string;
	readonly documentation?: string;
}
export const ApiExportSchema: Schema.Codec<ApiExport> = Schema.Struct({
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

export interface ApiOutput {
	readonly compiler: CompilerInfo;
	readonly specifier: string;
	readonly resolvedFrom: string;
	readonly totalExports: number;
	readonly matchedExports: number;
	readonly truncated: boolean;
	readonly subpaths?: readonly string[];
	readonly exports: readonly ApiExport[];
}
export const ApiOutputSchema: Schema.Codec<ApiOutput> = Schema.Struct({
	compiler: CompilerInfoSchema,
	specifier: Schema.String,
	resolvedFrom: Schema.String,
	totalExports: Schema.Number,
	matchedExports: Schema.Number,
	truncated: Schema.Boolean,
	subpaths: Schema.optionalKey(Schema.Array(Schema.String)),
	exports: Schema.Array(ApiExportSchema),
});

export type EvalDiagnosticCategory = "error" | "warning" | "suggestion" | "message";
export const EvalDiagnosticCategorySchema: Schema.Codec<EvalDiagnosticCategory> = Schema.Literals([
	"error",
	"warning",
	"suggestion",
	"message",
]);

export interface EvalDiagnostic {
	readonly line: number;
	readonly column: number;
	readonly code: number;
	readonly category: EvalDiagnosticCategory;
	readonly message: string;
}
export const EvalDiagnosticSchema: Schema.Codec<EvalDiagnostic> = Schema.Struct({
	line: Schema.Number,
	column: Schema.Number,
	code: Schema.Number,
	category: EvalDiagnosticCategorySchema,
	message: Schema.String,
});

export interface EvalOutput {
	readonly compiler: CompilerInfo;
	readonly resolvedFrom: string;
	readonly diagnostics: readonly EvalDiagnostic[];
	readonly errorCount: number;
	readonly symbols: readonly AuditSymbol[];
	readonly surfaceCost?: TypeCost;
	readonly checkCost?: TypeCost;
	readonly passed: boolean;
}
export const EvalOutputSchema: Schema.Codec<EvalOutput> = Schema.Struct({
	compiler: CompilerInfoSchema,
	resolvedFrom: Schema.String,
	diagnostics: Schema.Array(EvalDiagnosticSchema),
	errorCount: Schema.Number,
	symbols: Schema.Array(AuditSymbolSchema),
	surfaceCost: Schema.optionalKey(TypeCostSchema),
	checkCost: Schema.optionalKey(TypeCostSchema),
	passed: Schema.Boolean,
});

export interface CompletionEntry {
	readonly name: string;
	readonly kind?: number;
	readonly sortText?: string;
	readonly insertText?: string;
	readonly detail?: string;
}
export const CompletionEntrySchema: Schema.Codec<CompletionEntry> = Schema.Struct({
	name: Schema.String,
	kind: Schema.optionalKey(Schema.Number),
	sortText: Schema.optionalKey(Schema.String),
	insertText: Schema.optionalKey(Schema.String),
	detail: Schema.optionalKey(Schema.String),
});

export interface CompletionsTargetResult {
	readonly file: string;
	readonly line: number;
	readonly column: number;
	readonly target?: string;
	readonly completions: readonly string[];
	readonly entries: readonly CompletionEntry[];
	readonly missing?: readonly string[];
}
export const CompletionsTargetResultSchema: Schema.Codec<CompletionsTargetResult> = Schema.Struct({
	file: Schema.String,
	line: Schema.Number,
	column: Schema.Number,
	target: Schema.optionalKey(Schema.String),
	completions: Schema.Array(Schema.String),
	entries: Schema.Array(CompletionEntrySchema),
	missing: Schema.optionalKey(Schema.Array(Schema.String)),
});

export interface CompletionsOutput {
	readonly compiler: CompilerInfo;
	readonly results: readonly CompletionsTargetResult[];
	readonly passed: boolean;
}
export const CompletionsOutputSchema: Schema.Codec<CompletionsOutput> = Schema.Struct({
	compiler: CompilerInfoSchema,
	results: Schema.Array(CompletionsTargetResultSchema),
	passed: Schema.Boolean,
});

export interface TraceDirectoryRollup {
	readonly directory: string;
	readonly ms: number;
	readonly percent: number;
	readonly fileCount: number;
}
export const TraceDirectoryRollupSchema: Schema.Codec<TraceDirectoryRollup> = Schema.Struct({
	directory: Schema.String,
	ms: Schema.Number,
	percent: Schema.Number,
	fileCount: Schema.Number,
});

export interface TraceFileHotspot {
	readonly file: string;
	readonly ms: number;
	readonly percent: number;
}
export const TraceFileHotspotSchema: Schema.Codec<TraceFileHotspot> = Schema.Struct({
	file: Schema.String,
	ms: Schema.Number,
	percent: Schema.Number,
});

export interface TraceHotspot {
	readonly file: string;
	readonly line: number;
	readonly column: number;
	readonly event: string;
	readonly ms: number;
	readonly snippet?: string;
}
export const TraceHotspotSchema: Schema.Codec<TraceHotspot> = Schema.Struct({
	file: Schema.String,
	line: Schema.Number,
	column: Schema.Number,
	event: Schema.String,
	ms: Schema.Number,
	snippet: Schema.optionalKey(Schema.String),
});

export interface TraceLimitSummary {
	readonly name: string;
	readonly count: number;
}
export const TraceLimitSummarySchema: Schema.Codec<TraceLimitSummary> = Schema.Struct({
	name: Schema.String,
	count: Schema.Number,
});

export interface TraceStragglerThread {
	readonly tid: number;
	readonly ms: number;
	readonly fileCount: number;
	readonly topFiles: readonly TraceFileHotspot[];
}
export const TraceStragglerThreadSchema: Schema.Codec<TraceStragglerThread> = Schema.Struct({
	tid: Schema.Number,
	ms: Schema.Number,
	fileCount: Schema.Number,
	topFiles: Schema.Array(TraceFileHotspotSchema),
});

export interface TraceOutput {
	readonly compiler: CompilerInfo;
	readonly project: string;
	readonly groupDepth: number;
	readonly wallCheckMs: number;
	readonly totalWallMs?: number;
	readonly cpuCheckMs: number;
	readonly checkerThreads?: number;
	readonly stragglerThread?: TraceStragglerThread;
	readonly totalFiles: number;
	readonly totalHotspots: number;
	readonly directories: readonly TraceDirectoryRollup[];
	readonly files: readonly TraceFileHotspot[];
	readonly hotspots: readonly TraceHotspot[];
	readonly limitEvents: readonly TraceLimitSummary[];
	readonly hint?: string;
	readonly passed: boolean;
}
export const TraceOutputSchema: Schema.Codec<TraceOutput> = Schema.Struct({
	compiler: CompilerInfoSchema,
	project: Schema.String,
	groupDepth: Schema.Number,
	wallCheckMs: Schema.Number,
	totalWallMs: Schema.optionalKey(Schema.Number),
	cpuCheckMs: Schema.Number,
	checkerThreads: Schema.optionalKey(Schema.Number),
	stragglerThread: Schema.optionalKey(TraceStragglerThreadSchema),
	totalFiles: Schema.Number,
	totalHotspots: Schema.Number,
	directories: Schema.Array(TraceDirectoryRollupSchema),
	files: Schema.Array(TraceFileHotspotSchema),
	hotspots: Schema.Array(TraceHotspotSchema),
	limitEvents: Schema.Array(TraceLimitSummarySchema),
	hint: Schema.optionalKey(Schema.String),
	passed: Schema.Boolean,
});

export const encodeJson = <A, E>(schema: Schema.Codec<A, E>, value: A): string =>
	JSON.stringify(Schema.encodeSync(schema)(value), null, 2);
