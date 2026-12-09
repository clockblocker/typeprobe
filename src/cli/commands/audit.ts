import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { renderAuditCompact } from "../../format/render.ts";
import { AuditOutputSchema, encodeJson } from "../../schema.ts";
import { type AuditSortMode, Typeprobe } from "../../services/Typeprobe.ts";
import {
	DEFAULT_BATCH_TIMEOUT_SECONDS,
	emitStdout,
	readSharedConfig,
	resolveTimeoutMs,
} from "../shared.ts";

export const auditCommand = Command.make(
	"audit",
	{
		inputs: Argument.String("inputs").pipe(
			Argument.atLeast(1),
			Argument.withDescription(
				"One or more files, globs, directories, or package.json paths to audit.",
			),
		),
		all: Flag.Boolean("all").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Include unexported top-level declarations (default: exports only).",
			),
		),
		readable: Flag.Boolean("readable").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Gate: fail exit 1 on any readability issue (utility-type, object-intersection, truncation, oversized hover wall).",
			),
		),
		noAny: Flag.Boolean("no-any").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Gate: fail exit 1 if any audited type leaks `any`."),
		),
		strict: Flag.Boolean("strict").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Gate shorthand: equivalent to --readable --no-any."),
		),
		cost: Flag.Boolean("cost").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Include deterministic per-symbol and combined module { instantiations, types } (lazy TS6 checker).",
			),
		),
		projectCost: Flag.Boolean("project-cost").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Include whole-project TS7 --extendedDiagnostics --checkers 1 counts.",
			),
		),
		maxTypeChars: Flag.Int("max-type-chars").pipe(
			Flag.optional,
			Flag.withDescription(
				"Gate: fail exit 1 if any symbol's printed type exceeds N characters.",
			),
		),
		maxNodes: Flag.Int("max-nodes").pipe(
			Flag.optional,
			Flag.withDescription(
				"Gate: fail exit 1 if any symbol's structural type node count exceeds N.",
			),
		),
		maxDepth: Flag.Int("max-depth").pipe(
			Flag.optional,
			Flag.withDescription("Gate: fail exit 1 if any symbol's type nesting depth exceeds N."),
		),
		maxInstantiations: Flag.Int("max-instantiations").pipe(
			Flag.optional,
			Flag.withDescription(
				"Gate: fail exit 1 if any symbol exceeds N instantiations (triggers --cost).",
			),
		),
		maxTypes: Flag.Int("max-types").pipe(
			Flag.optional,
			Flag.withDescription(
				"Gate: fail exit 1 if any symbol exceeds N created types (triggers --cost).",
			),
		),
		maxTotalInstantiations: Flag.Int("max-total-instantiations").pipe(
			Flag.optional,
			Flag.withDescription(
				"Gate: fail exit 1 if a module's exported surface instantiations exceed N (triggers --cost).",
			),
		),
		maxCheckInstantiations: Flag.Int("max-check-instantiations").pipe(
			Flag.optional,
			Flag.withDescription(
				"Gate: fail exit 1 if checking the file's implementation bodies exceeds N instantiations (triggers --cost).",
			),
		),
		allow: Flag.String("allow").pipe(
			Flag.atLeast(0),
			Flag.withDescription(
				"Repeatable exact printed fragment to allowlist in readability checks.",
			),
		),
		sort: Flag.Literals("sort", ["source", "name", "cost", "chars", "size"]).pipe(
			Flag.optional,
			Flag.withDescription(
				"Sort order: source, name, cost, chars/size (default: cost with --cost, compact defaults to issues-first then chars desc, JSON defaults to source).",
			),
		),
		top: Flag.Int("top").pipe(
			Flag.withDefault(30),
			Flag.withDescription(
				"Max symbols printed per file in compact mode (default 30; 0 = all, also expands clean files in >5-file audits; JSON always emits all).",
			),
		),
		sortUnions: Flag.Boolean("sort-unions").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Sort union members deterministically."),
		),
		full: Flag.Boolean("full").pipe(
			Flag.withDefault(false),
			Flag.withDescription(
				"Print full untruncated signatures and expand clean files in multi-file compact output.",
			),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;
			const top = Math.max(0, config.top);
			const output = yield* tp.audit(config.inputs, {
				project: shared.project,
				includeAll: config.all,
				readable: config.readable || config.strict,
				noAny: config.noAny || config.strict,
				includeCost: config.cost,
				includeProjectCost: config.projectCost,
				maxTypeChars: Option.getOrUndefined(config.maxTypeChars),
				maxNodes: Option.getOrUndefined(config.maxNodes),
				maxDepth: Option.getOrUndefined(config.maxDepth),
				maxInstantiations: Option.getOrUndefined(config.maxInstantiations),
				maxTypes: Option.getOrUndefined(config.maxTypes),
				maxTotalInstantiations: Option.getOrUndefined(config.maxTotalInstantiations),
				maxCheckInstantiations: Option.getOrUndefined(config.maxCheckInstantiations),
				allow: config.allow,
				sort: Option.getOrUndefined(config.sort) as AuditSortMode | undefined,
				sortUnions: config.sortUnions,
				full: true,
				timeoutMs: resolveTimeoutMs(shared.timeout, DEFAULT_BATCH_TIMEOUT_SECONDS),
			});

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(AuditOutputSchema, output));
			} else {
				yield* emitStdout(
					renderAuditCompact(output, {
						maxChars: config.full ? 0 : 320,
						top,
						full: config.full,
						explicitSort: Option.isSome(config.sort),
					}),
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
		"Audit exported type surfaces of files, globs, directories, or package.json exports for readability, `any` leaks, and cost budgets.",
	),
);
