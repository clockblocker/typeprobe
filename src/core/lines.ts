import { InvalidPositionError } from "../errors.ts";

export interface LineCharacter {
	readonly line: number;
	readonly character: number;
}

const BOM = "\uFEFF";
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;

export function stripBom(text: string): string {
	return text.startsWith(BOM) ? text.slice(1) : text;
}

export function splitLines(text: string): string[] {
	return text.split(LINE_BREAK);
}

export function lineStarts(text: string): number[] {
	const starts = [0];
	for (let index = 0; index < text.length; index++) {
		const code = text.charCodeAt(index);
		if (code === 13) {
			if (text.charCodeAt(index + 1) === 10) index++;
			starts.push(index + 1);
		} else if (code === 10 || code === 0x2028 || code === 0x2029) {
			starts.push(index + 1);
		}
	}
	return starts;
}

export function positionAt(starts: readonly number[], offset: number): LineCharacter {
	let low = 0;
	let high = starts.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if ((starts[middle] ?? 0) <= offset) low = middle;
		else high = middle - 1;
	}
	return { line: low, character: offset - (starts[low] ?? 0) };
}

export function offsetForLineColumn(
	text: string,
	line: number,
	column: number,
	file: string,
): number {
	const clean = stripBom(text);
	const lines = splitLines(clean);
	if (!Number.isInteger(line) || line < 1 || line > lines.length) {
		throw new InvalidPositionError({
			file,
			line,
			column,
			message: `Line ${line} is outside ${file}, which has ${lines.length} line${lines.length === 1 ? "" : "s"}.`,
			hint: `Use a line between 1 and ${lines.length}.`,
		});
	}
	const lineText = lines[line - 1] ?? "";
	if (!Number.isInteger(column) || column < 1 || column > lineText.length + 1) {
		throw new InvalidPositionError({
			file,
			line,
			column,
			message: `Column ${column} is outside line ${line} of ${file}.`,
			hint: `Line ${line} has ${lineText.length} character${lineText.length === 1 ? "" : "s"}; use a column between 1 and ${lineText.length + 1}.`,
		});
	}
	const starts = lineStarts(clean);
	return (starts[line - 1] ?? 0) + (column - 1);
}
