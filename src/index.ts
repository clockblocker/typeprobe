export { nearbyCandidates } from "./core/candidates.ts";
export {
	type CostMeasureOptions,
	type CostPosition,
	clearTs6CostCache,
	createTs6CostSession,
	measureTs6PositionCosts,
	type Ts6CostSession,
} from "./core/cost-ts6.ts";
export { DTS_EXT_RE, extractPackageEntrypoints, resolveAuditInputs } from "./core/entrypoints.ts";
export { type ParsedTarget, parseTargetArg } from "./core/target.ts";
export { resolveTextColumn, type TextTarget } from "./core/text-target.ts";
export { resolveTs7Executable, runTs7ExtendedDiagnostics } from "./core/ts7-exe.ts";
export { type HoverVerbosityLevel, queryTs7LspHover } from "./core/ts7-lsp.ts";
export {
	type ParsedTs7Trace,
	type ParseTs7TraceOptions,
	parseTs7TraceEvents,
	type RawTraceEvent,
	runTs7Trace,
} from "./core/ts7-trace.ts";
export {
	computeTypeMetrics,
	DEFAULT_UTILITY_TYPES,
	hasAnyLeak,
	type ReadabilityRules,
	singleLine,
	sortUnionMembers,
	typeReadabilityIssues,
} from "./core/type-analysis.ts";
export {
	CompilerError,
	CompilerNotFoundError,
	DEFAULT_TIMEOUT_HINT,
	FileNotFoundError,
	type FormattedAgentError,
	formatAgentError,
	GitError,
	InvalidPositionError,
	isTypeprobeError,
	renderAgentErrorText,
	SymbolNotFoundError,
	TargetParseError,
	TimeoutError,
	type TypeprobeError,
} from "./errors.ts";
export * from "./schema.ts";
export {
	type ApiOptions,
	type AuditOptions,
	type AuditSortMode,
	type CompletionCursor,
	type CompletionQuery,
	type DiffOptions,
	type EvalCompletionsOptions,
	type EvalOptions,
	type HoverCommandOptions,
	makeTypeprobeService,
	type TargetCompletionsOptions,
	type TraceOptions,
	Typeprobe,
	TypeprobeLive,
	type TypeprobeShape,
} from "./services/Typeprobe.ts";
