import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { renderApiCompact } from "../../format/render.ts";
import { ApiOutputSchema, encodeJson } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
import {
	DEFAULT_FAST_TIMEOUT_SECONDS,
	emitStdout,
	readSharedConfig,
	resolveTimeoutMs,
} from "../shared.ts";

export const apiCommand = Command.make(
	"api",
	{
		specifier: Argument.String("specifier").pipe(
			Argument.withDescription(
				"Installed package specifier (e.g. effect/Schema, effect/cli), package directory, or local .ts file.",
			),
		),
		symbols: Argument.String("symbols").pipe(
			Argument.atLeast(0),
			Argument.withDescription(
				"Optional export name(s) to inspect in ONE session (supports dotted drill-down like Struct.Fields, Command.make, Codec.pipe).",
			),
		),
		grep: Flag.String("grep").pipe(
			Flag.withAlias("g"),
			Flag.optional,
			Flag.withDescription(
				"Filter export names (listing mode) or symbol members (when symbol name(s) are given) by case-insensitive regex or substring.",
			),
		),
		limit: Flag.Int("limit").pipe(
			Flag.withAlias("n"),
			Flag.optional,
			Flag.withDescription(
				"Max exports returned in listing/namespace mode (default 40, or 50 for namespace drill-down; 0 for all; applies to both compact and JSON).",
			),
		),
		inherited: Flag.Boolean("inherited").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Include inherited interface/class members (default: own declared members only).",
			),
		),
		full: Flag.Boolean("full").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Disable signature, member, and overload truncation (use --limit 0 to list all exports).",
			),
		),
		maxChars: Flag.Int("max-chars").pipe(
			Flag.optional,
			Flag.withDescription(
				"Cap printed signature length per export in compact mode (default 360 in listing mode, 4000 when targeting symbols; 0 = unlimited; JSON is never truncated).",
			),
		),
		docs: Flag.Boolean("docs").pipe(
			Flag.withAlias("d"),
			Flag.withDefault(false),
			Flag.withDescription("Include JSDoc/TSDoc documentation comments."),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;
			const targeted = config.symbols.length > 0;
			const output = yield* tp.api(config.specifier, {
				symbols: config.symbols,
				grep: Option.getOrUndefined(config.grep),
				limit: Option.getOrUndefined(config.limit),
				full: config.full ? true : undefined,
				inherited: config.inherited,
				includeDocs: config.docs,
				project: shared.project,
				timeoutMs: resolveTimeoutMs(shared.timeout, DEFAULT_FAST_TIMEOUT_SECONDS),
			});

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(ApiOutputSchema, output));
				return;
			}
			yield* emitStdout(
				renderApiCompact(output, {
					full: config.full,
					targeted,
					maxChars: Option.getOrUndefined(config.maxChars),
				}),
			);
		}),
).pipe(
	Command.withDescription(
		"Explore TS7-resolved exported signatures of an installed package (e.g. effect/Schema), package dir, or local module.",
	),
);
