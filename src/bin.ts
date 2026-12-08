#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Cause, Effect, Layer } from "effect";
import { CliError, CliOutput, Command } from "effect/cli";
import pkg from "../package.json" with { type: "json" };
import { rootCommand } from "./cli/root.ts";
import { formatAgentError, isTypeprobeError, renderAgentErrorText } from "./errors.ts";
import { TypeprobeLive } from "./services/Typeprobe.ts";

const VERSION = pkg.version;

// Gracefully exit on broken pipes (e.g. `typeprobe ... | head -n 5`) with exit 0 and no stack trace.
const ignoreEpipe = (err: NodeJS.ErrnoException) => {
	if (err?.code === "EPIPE") {
		process.exit(0);
	}
};
process.stdout.on("error", ignoreEpipe);
process.stderr.on("error", ignoreEpipe);

// Allow string-valued flags like `--grep "-foo"` or `--allow "..."` when the value begins with `-`.
const DASH_VALUE_FLAGS = new Set(["--grep", "-g", "--allow"]);
const KNOWN_META_FLAGS = new Set(["--help", "-h", "--version"]);
for (let i = 2; i < process.argv.length - 1; i++) {
	const cur = process.argv[i]!;
	if (cur === "--") break;
	const next = process.argv[i + 1]!;
	if (DASH_VALUE_FLAGS.has(cur) && next.startsWith("-") && !KNOWN_META_FLAGS.has(next)) {
		process.argv.splice(i, 2, `${cur}=${next}`);
	}
}

const wantsJsonError = process.argv.some(
	(a, idx) =>
		a === "--format=json" ||
		((a === "--format" || a === "-f") && process.argv[idx + 1] === "json"),
);

const inferHelpHint = (): string => {
	const words: string[] = [];
	for (const arg of process.argv.slice(2)) {
		if (arg.startsWith("-")) break;
		if (arg.includes(":") || arg.includes("/") || arg.includes("\\")) break;
		words.push(arg);
		if (words.length >= 1) break;
	}
	return words.length > 0
		? `Run \`typeprobe ${words.join(" ")} --help\` to inspect valid flags and usage.`
		: "Run `typeprobe --help` or `typeprobe guide` for commands and usage.";
};

const AgentCliFormatter = CliOutput.layer(
	CliOutput.defaultFormatter({
		colors: false,
		inheritedFlags: "summary",
		globalFlags: "none",
	}),
);

const AgentCliPresenter = CliOutput.layerPresenter({
	present: (event) => {
		if (event._tag === "InvalidInvocation") {
			return Effect.sync(() => {
				const msgs = event.errors.map(
					(e) => (e as { message?: string }).message ?? String(e),
				);
				const firstTag =
					(event.errors[0] as { _tag?: string })?._tag ?? "InvalidInvocation";
				const usage = event.helpDoc.usage;
				const hint = inferHelpHint();
				if (wantsJsonError) {
					process.stderr.write(
						`${JSON.stringify(
							{
								error: `CliParseError:${firstTag}`,
								message: msgs.join("; "),
								usage,
								hint,
							},
							null,
							2,
						)}\n`,
					);
				} else {
					process.stderr.write(
						`Error [CliParseError:${firstTag}]: ${msgs.join("; ")}\nUsage: ${usage}\nHint: ${hint}\n`,
					);
				}
			});
		}
		return CliOutput.defaultPresenter.present(event);
	},
});

const AppLayer = Layer.mergeAll(
	BunServices.layer,
	AgentCliFormatter,
	AgentCliPresenter,
	TypeprobeLive,
);

const program = Command.run(rootCommand, {
	version: VERSION,
}).pipe(
	Effect.provide(AppLayer),
	Effect.catchCause((cause) => {
		const failure = Cause.squash(cause);
		if (CliError.isCliError(failure)) {
			if (failure._tag !== "ShowHelp") {
				const msg = (failure as { message?: string }).message ?? String(failure);
				const hint = inferHelpHint();
				if (wantsJsonError) {
					process.stderr.write(
						`${JSON.stringify({ error: `CliParseError:${failure._tag}`, message: msg, hint }, null, 2)}\n`,
					);
				} else {
					process.stderr.write(
						`Error [CliParseError:${failure._tag}]: ${msg}\nHint: ${hint}\n`,
					);
				}
			}
			process.exitCode = 1;
			return Effect.void;
		}
		if (isTypeprobeError(failure)) {
			const formatted = formatAgentError(failure);
			if (wantsJsonError) {
				process.stderr.write(`${JSON.stringify(formatted, null, 2)}\n`);
			} else {
				process.stderr.write(`${renderAgentErrorText(formatted)}\n`);
			}
			process.exitCode = 1;
			return Effect.void;
		}
		return Effect.failCause(cause);
	}),
);

BunRuntime.runMain(program, { disableErrorReporting: false });
