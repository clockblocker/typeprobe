import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import type { OutputFormat } from "../schema.ts";

export const sharedFlags = {
	project: Flag.String("project").pipe(
		Flag.withAlias("p"),
		Flag.optional,
		Flag.withDescription(
			"Path to tsconfig.json (or its directory). Defaults to nearest tsconfig.json.",
		),
	),
	format: Flag.Literals("format", ["compact", "json"]).pipe(
		Flag.withAlias("f"),
		Flag.withDefault("compact" as OutputFormat),
		Flag.withDescription(
			"Output format: compact (agent-first text) or json (Effect Schema, untruncated).",
		),
	),
};

export const rootBase = Command.make("typeprobe").pipe(
	Command.withDescription(
		"TypeScript 7+ type-surface testguard & surgical CLI: audit exports, diff type drift, hover targets, and explore package APIs.",
	),
	Command.withSharedFlags(sharedFlags),
);

export interface SharedConfig {
	readonly project: string | undefined;
	readonly format: OutputFormat;
}

export const readSharedConfig = Effect.gen(function* () {
	const raw = yield* rootBase;
	return {
		project: Option.getOrUndefined(raw.project),
		format: raw.format as OutputFormat,
	} satisfies SharedConfig;
});

export const writeSafe = (stream: NodeJS.WriteStream, text: string): void => {
	try {
		stream.write(text);
	} catch (err: unknown) {
		if ((err as NodeJS.ErrnoException)?.code === "EPIPE") {
			process.exit(0);
		}
		throw err;
	}
};

export const emitStdout = (content: string): Effect.Effect<void> =>
	Effect.sync(() => {
		writeSafe(process.stdout, content.endsWith("\n") ? content : `${content}\n`);
	});
