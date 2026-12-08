import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { renderApiCompact } from "../../format/render.ts";
import { ApiOutputSchema, encodeJson } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
import { emitStdout, readSharedConfig } from "../shared.ts";

export const apiCommand = Command.make(
	"api",
	{
		specifier: Argument.String("specifier").pipe(
			Argument.withDescription(
				"Installed package specifier (e.g. effect/Schema, effect/cli, @effect/platform-bun) or local .ts file.",
			),
		),
		symbol: Argument.String("symbol").pipe(
			Argument.optional,
			Argument.withDescription("Optional export name to inspect in detail."),
		),
		grep: Flag.String("grep").pipe(
			Flag.withAlias("g"),
			Flag.optional,
			Flag.withDescription("Filter export names by case-insensitive regex or substring."),
		),
		limit: Flag.Int("limit").pipe(
			Flag.withAlias("n"),
			Flag.optional,
			Flag.withDescription("Max exports to print (default 40; 0 for all)."),
		),
		full: Flag.Boolean("full").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Disable signature truncation and show all overloads."),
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
			const output = yield* tp.api(config.specifier, {
				symbol: Option.getOrUndefined(config.symbol),
				grep: Option.getOrUndefined(config.grep),
				limit: Option.getOrUndefined(config.limit),
				full: config.full,
				includeDocs: config.docs,
				project: shared.project,
			});

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(ApiOutputSchema, output));
				return;
			}
			yield* emitStdout(renderApiCompact(output, { full: config.full }));
		}),
).pipe(
	Command.withDescription(
		"Explore TS7-resolved exported signatures of an installed package (e.g. effect/Schema) or local module.",
	),
);
