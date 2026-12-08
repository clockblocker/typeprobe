import fs from "node:fs";
import path from "node:path";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { FileNotFoundError, TargetParseError } from "../../errors.ts";
import {
	DEFAULT_MAX_CHARS,
	renderCompletionsCompact,
	renderEvalCompact,
} from "../../format/render.ts";
import { CompletionsOutputSchema, EvalOutputSchema, encodeJson } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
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

function parseLineColCursor(
	raw: string | undefined,
): { readonly line: number; readonly column: number } | undefined {
	if (raw === undefined) return undefined;
	const m = /^(\d+):(\d+)$/.exec(raw.trim());
	if (!m) {
		throw new TargetParseError({
			input: raw,
			message: `Invalid --cursor "${raw}" for eval --completions.`,
			hint: "Pass --cursor as 1-based <line>:<col> (e.g. --cursor 2:24) or embed /*|*/ in the snippet.",
		});
	}
	return { line: Number(m[1]), column: Number(m[2]) };
}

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
				"Virtual file path (relative to cwd or absolute) where the in-memory eval snippet is placed so relative imports resolve without touching disk; if no inline code or stdin is piped, reads the file from disk.",
			),
		),
		fullProject: Flag.Boolean("full-project").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Load all tsconfig.include files instead of default fast single-file isolated mode (use when a snippet depends on unimported ambient .d.ts files or module augmentations).",
			),
		),
		isolated: Flag.Boolean("isolated").pipe(
			Flag.withDefault(true),
			Flag.withDescription(
				"Fast single-file project inheriting -p tsconfig compilerOptions & node_modules without loading tsconfig.include files (default: true; pass --full-project or --no-isolated to load the full project).",
			),
		),
		full: Flag.Boolean("full").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Print full untruncated signatures in compact output (sets --max-chars 0 unless --max-chars is specified).",
			),
		),
		readable: Flag.Boolean("readable").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Gate: fail exit 1 if any inferred snippet type has readability issues (utility-type, object-intersection, truncation).",
			),
		),
		noAny: Flag.Boolean("no-any").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Gate: fail exit 1 if any inferred snippet type leaks `any`."),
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
		sortUnions: Flag.Boolean("sort-unions").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Sort union members deterministically."),
		),
		maxChars: Flag.Int("max-chars").pipe(
			Flag.optional,
			Flag.withDescription(
				"Cap printed type text in compact output (default 4000; 0 = unlimited; JSON is never truncated).",
			),
		),
		completions: Flag.Boolean("completions").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Inspect TS7 completions at /*|*/ cursor marker in snippet (or --cursor <line>:<col>).",
			),
		),
		cursor: Flag.String("cursor").pipe(
			Flag.optional,
			Flag.withDescription(
				"With --completions: explicit 1-based <line>:<col> cursor position in snippet.",
			),
		),
		contains: Flag.String("contains").pipe(
			Flag.atLeast(0),
			Flag.withDescription(
				"With --completions: assert completion name(s) are present (comma-separated or repeatable); exits 1 if missing.",
			),
		),
		limit: Flag.Int("limit").pipe(
			Flag.withDefault(50),
			Flag.withDescription(
				"With --completions: max completions printed in compact mode (default 50; 0 = all).",
			),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;

			const inlineCode = Option.getOrUndefined(config.code);
			const filePath = Option.getOrUndefined(config.file);
			const explicitStdin = config.stdin || inlineCode === "-";
			const readStdin = () =>
				Effect.tryPromise({
					try: () => Bun.stdin.text(),
					catch: (err) =>
						new TargetParseError({
							input: "stdin",
							message: `Failed reading snippet from stdin: ${String(err)}`,
							hint: "Pipe TypeScript code via stdin, e.g. `@'import * as S from \"effect/Schema\"; export const x = S.String;'@ | typeprobe eval`.",
						}),
				});

			let snippet: string;
			if (inlineCode !== undefined && inlineCode !== "-") {
				snippet = inlineCode;
			} else if (explicitStdin) {
				snippet = yield* readStdin();
			} else if (filePath !== undefined) {
				const piped = !process.stdin.isTTY ? yield* readStdin() : "";
				if (piped.length > 0) {
					snippet = piped;
				} else {
					const abs = path.resolve(process.cwd(), filePath);
					if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
						return yield* new FileNotFoundError({
							file: abs,
							message: `Snippet file not found: ${abs}`,
							hint: "Pipe stdin or pass inline code to evaluate at this virtual path without touching disk, or point --file at an existing file.",
						});
					}
					snippet = fs.readFileSync(abs, "utf8");
				}
			} else if (!process.stdin.isTTY) {
				snippet = yield* readStdin();
			} else {
				return yield* new TargetParseError({
					input: "",
					message: "No TypeScript code provided to `typeprobe eval`.",
					hint: "Pass inline code (`typeprobe eval 'export const x = 1'`), `--file snippet.ts`, or pipe via stdin (`@'...'@ | typeprobe eval`).",
				});
			}

			const timeoutMs = resolveTimeoutMs(shared.timeout, DEFAULT_FAST_TIMEOUT_SECONDS);
			const isolated = config.isolated && !config.fullProject;
			const expectedContains = parseContainsFlags(config.contains);
			const wantsCompletions =
				config.completions ||
				expectedContains.length > 0 ||
				Option.isSome(config.cursor) ||
				snippet.includes("/*|*/");
			if (wantsCompletions) {
				const cursor = yield* Effect.try({
					try: () => parseLineColCursor(Option.getOrUndefined(config.cursor)),
					catch: (err) => err as TargetParseError,
				});
				const output = yield* tp.evalCompletions(snippet, {
					project: shared.project,
					file: filePath,
					line: cursor?.line,
					column: cursor?.column,
					contains: expectedContains,
					isolated,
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

			const output = yield* tp.evalCode(snippet, {
				project: shared.project,
				file: filePath,
				full: true,
				readable: config.readable,
				noAny: config.noAny,
				allow: config.allow,
				includeCost: config.cost,
				sortUnions: config.sortUnions,
				isolated,
				timeoutMs,
			});

			const readabilityIssueCount = output.symbols.reduce(
				(sum, s) =>
					sum +
					s.issues.filter(
						(i) =>
							i.rule === "utility-type" ||
							i.rule === "object-intersection" ||
							i.rule === "truncation",
					).length,
				0,
			);
			const anyLeakCount = output.symbols.reduce(
				(sum, s) => sum + s.issues.filter((i) => i.rule === "any-leak").length,
				0,
			);
			const gateFailures: string[] = [];
			if (config.readable && readabilityIssueCount > 0) {
				gateFailures.push(
					`readability gate (${readabilityIssueCount} issue${readabilityIssueCount === 1 ? "" : "s"})`,
				);
			}
			if (config.noAny && anyLeakCount > 0) {
				gateFailures.push(
					`--no-any gate (${anyLeakCount} leak${anyLeakCount === 1 ? "" : "s"})`,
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
				yield* emitStdout(encodeJson(EvalOutputSchema, output));
			} else {
				yield* emitStdout(renderEvalCompact(output, { maxChars, gateFailures }));
			}

			if (!output.passed) {
				yield* Effect.sync(() => {
					process.exitCode = 1;
				});
			}
		}),
).pipe(
	Command.withDescription(
		"Type-check and inspect a TypeScript snippet in-memory inside the target project's tsconfig.json & node_modules (isolated single-file mode by default; supports auto-stdin).",
	),
);
