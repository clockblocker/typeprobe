import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { renderTraceCompact } from "../../format/render.ts";
import { encodeJson, TraceOutputSchema } from "../../schema.ts";
import { Typeprobe } from "../../services/Typeprobe.ts";
import {
	DEFAULT_TRACE_TIMEOUT_SECONDS,
	emitStdout,
	readSharedConfig,
	resolveTimeoutMs,
} from "../shared.ts";

export const traceCommand = Command.make(
	"trace",
	{
		top: Flag.Int("top").pipe(
			Flag.withDefault(15),
			Flag.withDescription(
				"Max slowest files and hot expressions to report (default 15; 0 = all; applies to both compact and JSON).",
			),
		),
		groupDepth: Flag.Int("group-depth").pipe(
			Flag.withDefault(3),
			Flag.withDescription(
				"Directory segment depth for package/directory check-time rollups (default 3).",
			),
		),
		minMs: Flag.Int("min-ms").pipe(
			Flag.withDefault(1),
			Flag.withDescription(
				"Minimum expression/declaration hotspot duration in milliseconds to collect (default 1; 0 = all).",
			),
		),
		maxCheckMs: Flag.Int("max-check-ms").pipe(
			Flag.optional,
			Flag.withDescription(
				"Gate: exit 1 if wall-clock typecheck phase exceeds N milliseconds.",
			),
		),
	},
	(config) =>
		Effect.gen(function* () {
			const shared = yield* readSharedConfig;
			const tp = yield* Typeprobe;
			const maxCheckMs = Option.getOrUndefined(config.maxCheckMs);
			const output = yield* tp.trace({
				project: shared.project,
				top: Math.max(0, config.top),
				groupDepth: Math.max(1, config.groupDepth),
				minMs: Math.max(0, config.minMs),
				maxCheckMs,
				timeoutMs: resolveTimeoutMs(shared.timeout, DEFAULT_TRACE_TIMEOUT_SECONDS),
			});

			if (shared.format === "json") {
				yield* emitStdout(encodeJson(TraceOutputSchema, output));
			} else {
				yield* emitStdout(renderTraceCompact(output, { maxCheckMs }));
			}

			if (!output.passed) {
				yield* Effect.sync(() => {
					process.exitCode = 1;
				});
			}
		}),
).pipe(
	Command.withDescription(
		"Profile TS7 wall-clock typecheck hotspots via --generateTrace: directory rollups, slowest files (B/E paired), and file:line hot expressions.",
	),
);
