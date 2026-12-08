import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { DEFAULT_MAX_CHARS, renderHoverCompact } from "../../format/render.ts";
import { encodeJson, HoverOutputSchema } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
import { emitStdout, readSharedConfig } from "../shared.ts";

export const hoverCommand = Command.make(
	"hover",
	{
		targets: Argument.String("targets").pipe(
			Argument.atLeast(1),
			Argument.withDescription(
				"One or more targets: <file>:<name>, <file>:<name>:<line>, <file>:<line>:<text>, or <file>:<line>:<col>.",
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
			const output = yield* tp.hover(config.targets, {
				project: shared.project,
				full: config.full,
				includeDocs: config.docs,
				sortUnions: config.sortUnions,
				readable: config.readable,
				includeCost: config.cost,
				includeMetrics: true,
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
		"Inspect 1 or many symbol/token types in one warm TS7 session (always reports metrics & readability issues).",
	),
);
