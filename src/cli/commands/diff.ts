import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { renderDiffCompact } from "../../format/render.ts";
import { DiffOutputSchema, encodeJson } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
import {
	DEFAULT_BATCH_TIMEOUT_SECONDS,
	emitStdout,
	readSharedConfig,
	resolveTimeoutMs,
} from "../shared.ts";

export const diffCommand = Command.make(
	"diff",
	{
		baseRef: Argument.String("base-ref").pipe(
			Argument.optional,
			Argument.withDescription("Git base ref to compare against (default: HEAD)."),
		),
		files: Flag.String("files").pipe(
			Flag.atLeast(0),
			Flag.withDescription("Limit diff to specific file path(s) (repeatable)."),
		),
		failOnRegressions: Flag.Boolean("fail-on-regressions").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Exit 1 if any changed/added export introduces new readability issues or `any` leaks.",
			),
		),
		noAny: Flag.Boolean("no-any").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Flag `any` leaks in readability issue lists as well."),
		),
		allow: Flag.String("allow").pipe(
			Flag.atLeast(0),
			Flag.withDescription(
				"Repeatable exact printed fragment to ignore in readability checks.",
			),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;
			const output = yield* tp.diff({
				baseRef: Option.getOrUndefined(config.baseRef) ?? "HEAD",
				files: config.files.length > 0 ? config.files : undefined,
				project: shared.project,
				failOnRegressions: config.failOnRegressions,
				noAny: config.noAny,
				allow: config.allow,
				timeoutMs: resolveTimeoutMs(shared.timeout, DEFAULT_BATCH_TIMEOUT_SECONDS),
			});

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(DiffOutputSchema, output));
			} else {
				yield* emitStdout(renderDiffCompact(output));
			}

			if (!output.passed) {
				yield* Effect.sync(() => {
					process.exitCode = 1;
				});
			}
		}),
).pipe(
	Command.withDescription(
		"Semantic diff of exported type surfaces between a git base ref (default HEAD) and the working tree without mutating the repo.",
	),
);
