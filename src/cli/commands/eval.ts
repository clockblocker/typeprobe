import fs from "node:fs";
import path from "node:path";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { FileNotFoundError, TargetParseError } from "../../errors.ts";
import { DEFAULT_MAX_CHARS, renderEvalCompact } from "../../format/render.ts";
import { EvalOutputSchema, encodeJson } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
import { emitStdout, readSharedConfig } from "../shared.ts";

export const evalCommand = Command.make(
	"eval",
	{
		code: Argument.String("code").pipe(
			Argument.optional,
			Argument.withDescription(
				'Inline TypeScript snippet, or "-" to read stdin (piped stdin is also read automatically when omitted).',
			),
		),
		stdin: Flag.Boolean("stdin").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Read TypeScript snippet from stdin."),
		),
		file: Flag.String("file").pipe(
			Flag.optional,
			Flag.withDescription(
				"Read snippet from a file and evaluate it inside the target project's tsconfig.json & node_modules.",
			),
		),
		full: Flag.Boolean("full").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Disable TypeScript type truncation."),
		),
		readable: Flag.Boolean("readable").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Gate: fail exit 1 if any inferred snippet type has readability issues.",
			),
		),
		cost: Flag.Boolean("cost").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Measure deterministic per-symbol { instantiations, types } (lazy TS6 checker).",
			),
		),
		sortUnions: Flag.Boolean("sort-unions").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Sort union members deterministically."),
		),
		maxChars: Flag.Int("max-chars").pipe(
			Flag.withDefault(DEFAULT_MAX_CHARS),
			Flag.withDescription("Cap printed type text in compact output (0 = unlimited)."),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;

			const inlineCode = Option.getOrUndefined(config.code);
			const filePath = Option.getOrUndefined(config.file);
			const useStdin =
				config.stdin ||
				inlineCode === "-" ||
				(inlineCode === undefined && filePath === undefined && !process.stdin.isTTY);

			let snippet: string;
			if (filePath !== undefined) {
				const abs = path.resolve(process.cwd(), filePath);
				if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
					return yield* new FileNotFoundError({
						file: abs,
						message: `Snippet file not found: ${abs}`,
						hint: "Verify --file points to an existing file, or pipe code via stdin.",
					});
				}
				snippet = fs.readFileSync(abs, "utf8");
			} else if (useStdin) {
				snippet = yield* Effect.tryPromise({
					try: () => Bun.stdin.text(),
					catch: (err) =>
						new TargetParseError({
							input: "stdin",
							message: `Failed reading snippet from stdin: ${String(err)}`,
							hint: "Pipe TypeScript code via stdin, e.g. `@'import * as S from \"effect/Schema\"; export const x = S.String;'@ | typeprobe eval`.",
						}),
				});
			} else if (inlineCode !== undefined) {
				snippet = inlineCode;
			} else {
				return yield* new TargetParseError({
					input: "",
					message: "No TypeScript code provided to `typeprobe eval`.",
					hint: "Pass inline code (`typeprobe eval 'export const x = 1'`), `--file snippet.ts`, or pipe via stdin (`@'...'@ | typeprobe eval`).",
				});
			}

			const output = yield* tp.evalCode(snippet, {
				project: shared.project,
				full: config.full || true,
				readable: config.readable,
				includeCost: config.cost,
				sortUnions: config.sortUnions,
			});

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(EvalOutputSchema, output));
			} else {
				yield* emitStdout(
					renderEvalCompact(output, { maxChars: Math.max(0, config.maxChars) }),
				);
			}

			if (!output.passed) {
				yield* Effect.sync(() => {
					process.exitCode = 1;
				});
			}
		}),
).pipe(
	Command.withDescription(
		"Type-check and inspect a TypeScript snippet in-memory inside the target project's tsconfig.json & node_modules (supports auto-stdin).",
	),
);
