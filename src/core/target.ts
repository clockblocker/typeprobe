import fs from "node:fs";
import path from "node:path";
import { TargetParseError } from "../errors.ts";

export type ParsedTarget =
	| {
			readonly kind: "position";
			readonly file: string;
			readonly line: number;
			readonly column: number;
	  }
	| { readonly kind: "text"; readonly file: string; readonly line: number; readonly text: string }
	| {
			readonly kind: "name";
			readonly file: string;
			readonly name: string;
			readonly line?: number;
	  };

const IDENTIFIER = "[\\p{ID_Start}$_][\\p{ID_Continue}$\\u200C\\u200D]*";
const SOURCE_EXTENSION_COLON = /\.[cm]?[jt]sx?:/i;
const SOURCE_EXTENSION = /\.[cm]?[jt]sx?$/i;

type Shape = (arg: string) => ParsedTarget | undefined;

const SHAPES: readonly Shape[] = [
	(arg) => {
		const match = /^(.+):(\d+):(\d+)$/.exec(arg);
		return match
			? {
					kind: "position",
					file: match[1]!,
					line: Number(match[2]),
					column: Number(match[3]),
				}
			: undefined;
	},
	(arg) => {
		const match = new RegExp(`^(.+):(${IDENTIFIER}):(\\d+)$`, "u").exec(arg);
		return match
			? {
					kind: "name",
					file: match[1]!,
					name: match[2]!,
					line: Number(match[3]),
				}
			: undefined;
	},
	(arg) => {
		// Note: handle Windows drive letters like C:\path\file.ts:12:text
		// by anchoring the match after a source extension or non-drive prefix.
		const match = /^((?:[A-Za-z]:)?[^:]+?):(\d+):(.+)$/s.exec(arg);
		return match
			? {
					kind: "text",
					file: match[1]!,
					line: Number(match[2]),
					text: match[3]!,
				}
			: undefined;
	},
	(arg) => {
		const match = new RegExp(`^(.+):(${IDENTIFIER})$`, "u").exec(arg);
		return match
			? {
					kind: "name",
					file: match[1]!,
					name: match[2]!,
				}
			: undefined;
	},
];

export function parseTargetArg(arg: string, cwd: string = process.cwd()): ParsedTarget {
	for (const shape of SHAPES) {
		const parsed = shape(arg);
		if (parsed && plausibleFile(parsed.file, cwd)) return parsed;
	}
	const extraHint = shellHint(arg);
	throw new TargetParseError({
		input: arg,
		message: `Invalid target "${arg}".`,
		hint:
			extraHint ??
			"Use <file>:<name>, <file>:<name>:<line>, <file>:<line>:<text>, or <file>:<line>:<col>.",
	});
}

function plausibleFile(file: string, cwd: string): boolean {
	// Skip bogus splits like "a.ts:foo" from "a.ts:foo:bar" unless that path exists,
	// while always allowing Windows drive letters like "C:\path\a.ts".
	const withoutDrive = file.replace(/^[A-Za-z]:/, "");
	return !SOURCE_EXTENSION_COLON.test(withoutDrive) || fs.existsSync(path.resolve(cwd, file));
}

export function shellHint(arg: string): string | undefined {
	if (arg.includes("$") || /:$|::/.test(arg)) {
		return "If the target contains $ (e.g. $store), single-quote the argument so the shell preserves it: 'src/store.ts:$store'.";
	}
	if (!SOURCE_EXTENSION.test(arg) && !SOURCE_EXTENSION_COLON.test(arg)) {
		return "Targets must include a source file path and symbol/position, e.g. src/app.ts:handler or src/app.ts:42:user.";
	}
	return undefined;
}
