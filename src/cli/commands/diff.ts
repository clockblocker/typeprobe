import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { TargetParseError } from "../../errors.ts";
import { DEFAULT_DIFF_MAX_CHARS, renderDiffCompact } from "../../format/render.ts";
import { DiffOutputSchema, encodeJson } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
import {
	DEFAULT_BATCH_TIMEOUT_SECONDS,
	emitStdout,
	readSharedConfig,
	resolveTimeoutMs,
} from "../shared.ts";

function parseFilesFlags(raw: readonly string[]): string[] {
	return raw
		.flatMap((part) => part.split(","))
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

export const diffCommand = Command.make(
	"diff",
	{
		baseRef: Argument.String("base-ref").pipe(
			Argument.optional,
			Argument.withDescription(
				"Git base ref to compare against (default: HEAD; if omitted and the first arg is a file/directory path, defaults to HEAD).",
			),
		),
		paths: Argument.String("paths").pipe(
			Argument.atLeast(0),
			Argument.withDescription(
				"Optional file or directory paths to scope diff (e.g. `typeprobe diff HEAD src/types.ts` or `typeprobe diff HEAD -- packages/a/src`).",
			),
		),
		files: Flag.String("files").pipe(
			Flag.atLeast(0),
			Flag.withDescription(
				"Limit diff to specific file or directory path(s) (repeatable or comma-separated, e.g. --files a.ts,b.ts; merges with positional paths).",
			),
		),
		failOnRegressions: Flag.Boolean("fail-on-regressions").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Exit 1 if any changed/added export introduces new readability issues or `any` leaks.",
			),
		),
		allow: Flag.String("allow").pipe(
			Flag.atLeast(0),
			Flag.withDescription(
				"Repeatable exact printed fragment to ignore in readability checks.",
			),
		),
		full: Flag.Boolean("full").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Print full untruncated before/after signatures in compact output (sets --max-chars 0 unless --max-chars is specified).",
			),
		),
		maxChars: Flag.Int("max-chars").pipe(
			Flag.optional,
			Flag.withDescription(
				"Cap printed before/after signatures in compact output (default 600; 0 = unlimited; JSON is never truncated).",
			),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;
			const parsedFiles = parseFilesFlags(config.files);
			if (config.files.length > 0 && parsedFiles.length === 0) {
				return yield* new TargetParseError({
					input: config.files.join(","),
					message: "No valid file paths provided to --files.",
					hint: "Pass one or more file/directory paths via positional args or --files a.ts,b.ts.",
				});
			}
			const combinedPaths = [...config.paths, ...parsedFiles];
			const output = yield* tp.diff({
				baseRef: Option.getOrUndefined(config.baseRef),
				files: combinedPaths.length > 0 ? combinedPaths : undefined,
				project: shared.project,
				failOnRegressions: config.failOnRegressions,
				allow: config.allow,
				timeoutMs: resolveTimeoutMs(shared.timeout, DEFAULT_BATCH_TIMEOUT_SECONDS),
			});

			const explicitMaxChars = Option.getOrUndefined(config.maxChars);
			const maxChars =
				explicitMaxChars !== undefined
					? Math.max(0, explicitMaxChars)
					: config.full
						? 0
						: DEFAULT_DIFF_MAX_CHARS;

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(DiffOutputSchema, output));
			} else {
				yield* emitStdout(renderDiffCompact(output, { maxChars }));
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
