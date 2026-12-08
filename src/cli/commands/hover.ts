import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { TargetParseError } from "../../errors.ts";
import {
	DEFAULT_MAX_CHARS,
	renderCompletionsCompact,
	renderHoverCompact,
} from "../../format/render.ts";
import { CompletionsOutputSchema, encodeJson, HoverOutputSchema } from "../../schema.ts";
import { type CompletionCursor, Typeprobe } from "../../services/Typeprobe.ts";
import {
	DEFAULT_FAST_TIMEOUT_SECONDS,
	emitStdout,
	readSharedConfig,
	resolveTimeoutMs,
} from "../shared.ts";

function parseContainsFlags(raw: readonly string[]): string[] {
	return raw
		.flatMap((part) => part.split(","))
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

function parseCompletionCursor(raw: string | undefined): CompletionCursor | undefined {
	if (raw === undefined) return undefined;
	const trimmed = raw.trim().toLowerCase();
	if (trimmed === "start" || trimmed === "end") return trimmed;
	if (/^\d+$/.test(trimmed)) return Number(trimmed);
	throw new TargetParseError({
		input: raw,
		message: `Invalid --cursor value "${raw}".`,
		hint: 'Pass --cursor as "end" (default), "start", or a non-negative character offset (e.g. --cursor 10).',
	});
}

export const hoverCommand = Command.make(
	"hover",
	{
		targets: Argument.String("targets").pipe(
			Argument.atLeast(1),
			Argument.withDescription(
				"One or more targets: <file>:<name>, <file>:<name>:<line>, <file>:<line>:<text>, or <file>:<line>:<col>.",
			),
		),
		completions: Flag.Boolean("completions").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Inspect TS7 LSP completion entries at each target cursor instead of hover signature.",
			),
		),
		cursor: Flag.String("cursor").pipe(
			Flag.optional,
			Flag.withDescription(
				'With --completions: cursor placement for <file>:<line>:<text> targets ("end", "start", or 0-based char offset).',
			),
		),
		contains: Flag.String("contains").pipe(
			Flag.atLeast(0),
			Flag.withDescription(
				"With --completions: assert completion name(s) are present (comma-separated or repeatable); exits 1 if any are missing.",
			),
		),
		limit: Flag.Int("limit").pipe(
			Flag.withDefault(50),
			Flag.withDescription(
				"With --completions: max completions printed in compact mode (default 50; 0 = all; JSON always emits all).",
			),
		),
		full: Flag.Boolean("full").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Disable TypeScript type truncation (`... N more ...`)."),
		),
		readable: Flag.Boolean("readable").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Gate: exit 1 if any hovered type has readability issues (readability issues and metrics are always reported).",
			),
		),
		cost: Flag.Boolean("cost").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Measure deterministic per-symbol { instantiations, types } (lazy TS6 checker).",
			),
		),
		docs: Flag.Boolean("docs").pipe(
			Flag.withAlias("d"),
			Flag.withDefault(false),
			Flag.withDescription("Include JSDoc/TSDoc documentation."),
		),
		sortUnions: Flag.Boolean("sort-unions").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Sort union members deterministically (null, undefined last)."),
		),
		maxChars: Flag.Int("max-chars").pipe(
			Flag.withDefault(DEFAULT_MAX_CHARS),
			Flag.withDescription(
				"Cap printed type text in compact output (0 = unlimited; JSON is never truncated).",
			),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;

			const timeoutMs = resolveTimeoutMs(shared.timeout, DEFAULT_FAST_TIMEOUT_SECONDS);
			const expectedContains = parseContainsFlags(config.contains);
			const wantsCompletions = config.completions || expectedContains.length > 0;
			if (wantsCompletions) {
				const cursor = yield* Effect.try({
					try: () => parseCompletionCursor(Option.getOrUndefined(config.cursor)),
					catch: (err) => err as TargetParseError,
				});
				const output = yield* tp.completionsAtTargets(config.targets, {
					project: shared.project,
					cursor,
					contains: expectedContains,
					timeoutMs,
				});
				if (shared.format === "json") {
					yield* emitStdout(encodeJson(CompletionsOutputSchema, output));
				} else {
					yield* emitStdout(
						renderCompletionsCompact(output, {
							limit: Math.max(0, config.limit),
							contains: expectedContains,
						}),
					);
				}
				if (!output.passed) {
					yield* Effect.sync(() => {
						process.exitCode = 1;
					});
				}
				return;
			}

			const output = yield* tp.hover(config.targets, {
				project: shared.project,
				full: config.full,
				includeDocs: config.docs,
				sortUnions: config.sortUnions,
				readable: config.readable,
				includeCost: config.cost,
				includeMetrics: true,
				timeoutMs,
			});

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(HoverOutputSchema, output));
			} else {
				yield* emitStdout(
					renderHoverCompact(output, {
						maxChars: Math.max(0, config.maxChars),
						full: config.full,
						showOkReadability: config.readable,
					}),
				);
			}

			if (config.readable && output.results.some((r) => (r.issues?.length ?? 0) > 0)) {
				yield* Effect.sync(() => {
					process.exitCode = 1;
				});
			}
		}),
).pipe(
	Command.withDescription(
		"Inspect 1 or many symbol/token types (or --completions at cursor) in one warm TS7 session.",
	),
);
