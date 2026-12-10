import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { HoverVerbosityLevel } from "../../core/ts7-lsp.ts";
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

function parseVerbosityLevel(raw: number | undefined): HoverVerbosityLevel | undefined {
	if (raw === undefined) return undefined;
	if (raw === 0 || raw === 1 || raw === 2) return raw;
	throw new TargetParseError({
		input: String(raw),
		message: `Invalid --verbosity value "${raw}".`,
		hint: "Pass --verbosity as 0 (default VS Code hover), 1, or 2 (expanded hover tooltip).",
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
			Flag.withDescription(
				"Print full untruncated signatures in compact output (sets --max-chars 0 unless --max-chars is specified) and expand all overloads.",
			),
		),
		verbosity: Flag.Int("verbosity").pipe(
			Flag.optional,
			Flag.withDescription(
				"Query exact VS Code / TS7 LSP hover tooltip at verbosity level 0 (default IDE tooltip), 1, or 2 (clicking '+' to expand aliases).",
			),
		),
		readable: Flag.Boolean("readable").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Gate: exit 1 if any hovered type has readability issues (utility-type, object-intersection, truncation, oversized hover wall; issues and metrics are always reported).",
			),
		),
		noAny: Flag.Boolean("no-any").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Gate: exit 1 if any hovered type leaks `any`."),
		),
		allow: Flag.String("allow").pipe(
			Flag.atLeast(0),
			Flag.withDescription(
				"Repeatable exact printed fragment to allowlist in readability checks.",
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
			Flag.optional,
			Flag.withDescription(
				"Cap printed type text in compact output (default 4000; 0 = unlimited; JSON is never truncated).",
			),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;

			const timeoutMs = resolveTimeoutMs(shared.timeout, DEFAULT_FAST_TIMEOUT_SECONDS);
			const expectedContains = parseContainsFlags(config.contains);
			const wantsCompletions =
				config.completions || expectedContains.length > 0 || Option.isSome(config.cursor);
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

			const verbosity = yield* Effect.try({
				try: () => parseVerbosityLevel(Option.getOrUndefined(config.verbosity)),
				catch: (err) => err as TargetParseError,
			});

			const output = yield* tp.hover(config.targets, {
				project: shared.project,
				full: true,
				verbosity,
				includeDocs: config.docs,
				sortUnions: config.sortUnions,
				readable: config.readable,
				noAny: config.noAny,
				allow: config.allow,
				includeCost: config.cost,
				timeoutMs,
			});

			const readabilityIssueCount = output.results.reduce(
				(sum, r) =>
					sum +
					(r.issues?.filter(
						(i) =>
							i.rule === "utility-type" ||
							i.rule === "object-intersection" ||
							i.rule === "truncation" ||
							i.rule === "oversized",
					).length ?? 0),
				0,
			);
			const anyLeakCount = output.results.reduce(
				(sum, r) => sum + (r.issues?.filter((i) => i.rule === "any-leak").length ?? 0),
				0,
			);
			const printerCapAnyCount = output.results.reduce(
				(sum, r) =>
					sum +
					(r.issues?.filter((i) => i.rule === "any-leak" && i.printerCap).length ?? 0),
				0,
			);
			const gateFailures: string[] = [];
			if (config.readable && readabilityIssueCount > 0) {
				gateFailures.push(
					`readability gate (${readabilityIssueCount} issue${readabilityIssueCount === 1 ? "" : "s"})`,
				);
			}
			if (config.noAny && anyLeakCount > 0) {
				const capNote =
					printerCapAnyCount > 0 ? `, ${printerCapAnyCount} likely TS7 printer-cap` : "";
				gateFailures.push(
					`--no-any gate (${anyLeakCount} leak${anyLeakCount === 1 ? "" : "s"}${capNote})`,
				);
			}

			const explicitMaxChars = Option.getOrUndefined(config.maxChars);
			const maxChars =
				explicitMaxChars !== undefined
					? Math.max(0, explicitMaxChars)
					: config.full
						? 0
						: DEFAULT_MAX_CHARS;

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(HoverOutputSchema, output));
			} else {
				yield* emitStdout(
					renderHoverCompact(output, {
						maxChars,
						full: config.full,
						showOkReadability: config.readable,
						gateFailures,
					}),
				);
			}

			if (gateFailures.length > 0) {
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
