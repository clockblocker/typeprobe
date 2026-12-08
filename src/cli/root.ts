import { Command } from "effect/cli";
import { apiCommand } from "./commands/api.ts";
import { auditCommand } from "./commands/audit.ts";
import { diffCommand } from "./commands/diff.ts";
import { evalCommand } from "./commands/eval.ts";
import { guideCommand } from "./commands/guide.ts";
import { hoverCommand } from "./commands/hover.ts";
import { traceCommand } from "./commands/trace.ts";
import { rootBase } from "./shared.ts";

export const rootCommand = rootBase.pipe(
	Command.withSubcommands([
		auditCommand,
		diffCommand,
		hoverCommand,
		apiCommand,
		evalCommand,
		traceCommand,
		guideCommand,
	]),
);
