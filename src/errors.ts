import { Data } from "effect";

export class FileNotFoundError extends Data.TaggedError("FileNotFoundError")<{
	readonly file: string;
	readonly message: string;
	readonly hint: string;
}> {}

export class TargetParseError extends Data.TaggedError("TargetParseError")<{
	readonly input: string;
	readonly message: string;
	readonly hint: string;
}> {}

export class InvalidPositionError extends Data.TaggedError("InvalidPositionError")<{
	readonly file: string;
	readonly line: number;
	readonly column?: number;
	readonly message: string;
	readonly hint: string;
}> {}

export class SymbolNotFoundError extends Data.TaggedError("SymbolNotFoundError")<{
	readonly file: string;
	readonly query?: string;
	readonly line?: number;
	readonly column?: number;
	readonly message: string;
	readonly hint?: string;
	readonly candidates?: ReadonlyArray<string>;
	readonly declaredAt?: ReadonlyArray<{
		readonly line: number;
		readonly column: number;
		readonly kind?: string;
	}>;
}> {}

export class CompilerNotFoundError extends Data.TaggedError("CompilerNotFoundError")<{
	readonly searchDir: string;
	readonly message: string;
	readonly hint: string;
}> {}

export class CompilerError extends Data.TaggedError("CompilerError")<{
	readonly message: string;
	readonly hint: string;
	readonly cause?: unknown;
}> {}

export class GitError extends Data.TaggedError("GitError")<{
	readonly message: string;
	readonly hint: string;
	readonly cause?: unknown;
}> {}

export const DEFAULT_TIMEOUT_HINT =
	"Simplify the candidate type (avoid sentinel generic constraints or nested distributive conditionals) or pass --timeout <seconds> (0 for unlimited).";

export const COST_TIMEOUT_HINT =
	"TS6 --cost runs single-threaded type checking across the project. Drop --cost for fast native TS7 scanning, narrow target files, use --project-cost for TS7 project totals, or pass --timeout <seconds> (0 for unlimited).";

export const TRACE_TIMEOUT_HINT =
	"TS7 --generateTrace includes trace emission and JSON post-processing. Target a smaller sub-project with -p <tsconfig> or pass a larger --timeout <seconds> (0 for unlimited).";

export class TimeoutError extends Data.TaggedError("TimeoutError")<{
	readonly operation: string;
	readonly timeoutSeconds: number;
	readonly message: string;
	readonly hint: string;
}> {}

export type TypeprobeError =
	| FileNotFoundError
	| TargetParseError
	| InvalidPositionError
	| SymbolNotFoundError
	| CompilerNotFoundError
	| CompilerError
	| GitError
	| TimeoutError;

const TYPEPROBE_ERROR_TAGS = new Set<string>([
	"FileNotFoundError",
	"TargetParseError",
	"InvalidPositionError",
	"SymbolNotFoundError",
	"CompilerNotFoundError",
	"CompilerError",
	"GitError",
	"TimeoutError",
]);

export const isTypeprobeError = (u: unknown): u is TypeprobeError =>
	typeof u === "object" &&
	u !== null &&
	"_tag" in u &&
	typeof (u as { _tag?: unknown })._tag === "string" &&
	TYPEPROBE_ERROR_TAGS.has((u as { _tag: string })._tag);

export interface FormattedAgentError {
	readonly error: string;
	readonly message: string;
	readonly hint?: string;
	readonly candidates?: ReadonlyArray<string>;
	readonly declaredAt?: ReadonlyArray<{
		readonly line: number;
		readonly column: number;
		readonly kind?: string;
	}>;
	readonly details?: Record<string, unknown>;
}

export const formatAgentError = (error: TypeprobeError): FormattedAgentError => {
	switch (error._tag) {
		case "FileNotFoundError":
			return {
				error: error._tag,
				message: error.message,
				hint: error.hint,
				details: { file: error.file },
			};
		case "TargetParseError":
			return {
				error: error._tag,
				message: error.message,
				hint: error.hint,
				details: { input: error.input },
			};
		case "InvalidPositionError":
			return {
				error: error._tag,
				message: error.message,
				hint: error.hint,
				details: {
					file: error.file,
					line: error.line,
					...(error.column !== undefined ? { column: error.column } : {}),
				},
			};
		case "SymbolNotFoundError":
			return {
				error: error._tag,
				message: error.message,
				...(error.hint ? { hint: error.hint } : {}),
				...(error.candidates?.length ? { candidates: error.candidates } : {}),
				...(error.declaredAt?.length ? { declaredAt: error.declaredAt } : {}),
				details: {
					file: error.file,
					...(error.query !== undefined ? { query: error.query } : {}),
					...(error.line !== undefined ? { line: error.line } : {}),
					...(error.column !== undefined ? { column: error.column } : {}),
				},
			};
		case "CompilerNotFoundError":
			return {
				error: error._tag,
				message: error.message,
				hint: error.hint,
				details: { searchDir: error.searchDir },
			};
		case "CompilerError":
			return {
				error: error._tag,
				message: error.message,
				hint: error.hint,
			};
		case "GitError":
			return {
				error: error._tag,
				message: error.message,
				hint: error.hint,
			};
		case "TimeoutError":
			return {
				error: error._tag,
				message: error.message,
				hint: error.hint,
				details: {
					operation: error.operation,
					timeoutSeconds: error.timeoutSeconds,
				},
			};
	}
};

export const renderAgentErrorText = (formatted: FormattedAgentError): string => {
	const lines = [`Error [${formatted.error}]: ${formatted.message}`];
	if (formatted.candidates?.length) {
		lines.push(`Did you mean: ${formatted.candidates.join(", ")}?`);
	}
	if (formatted.hint) {
		lines.push(`Hint: ${formatted.hint}`);
	}
	return lines.join("\n");
};
