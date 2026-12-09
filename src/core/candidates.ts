import fs from "node:fs";
import { LanguageVariant, SyntaxKind } from "typescript/unstable/ast";
import { createScanner } from "typescript/unstable/ast/scanner";
import { lineStarts, positionAt, stripBom } from "./lines.ts";

const MAX_CANDIDATES = 5;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const WINDOW = 2;

export interface CandidateQuery {
	readonly line?: number;
	readonly query?: string;
	readonly strict?: boolean;
}

interface IdentifierEntry {
	readonly name: string;
	readonly line: number;
	readonly lines: Set<number>;
}

/**
 * Nearby identifier names in a source file for `SymbolNotFoundError` hints,
 * powered by the TS7 scanner (skips comments, strings, and keywords).
 */
export function nearbyCandidates(
	file: string,
	{ line, query, strict = false }: CandidateQuery = {},
): string[] | undefined {
	try {
		const stats = fs.statSync(file);
		if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return undefined;
		const identifiers = collectIdentifiers(fs.readFileSync(file, "utf8"));
		const near = (identifier: IdentifierEntry) =>
			line === undefined ||
			[...identifier.lines].some((found) => Math.abs(found - line) <= WINDOW);
		let pool = identifiers.filter(near);
		if (query !== undefined && strict) {
			const close = (list: readonly IdentifierEntry[]) =>
				list.filter((identifier) => isClose(identifier.name, query));
			pool = close(pool);
			if (pool.length === 0 && line !== undefined) {
				pool = close(identifiers);
			}
		}
		const candidates = rank(pool, line, query)
			.map((identifier) => identifier.name)
			.filter((name) => name !== query)
			.slice(0, MAX_CANDIDATES);
		return candidates.length > 0 ? candidates : undefined;
	} catch {
		return undefined;
	}
}

export function collectIdentifiers(rawText: string): IdentifierEntry[] {
	const text = stripBom(rawText);
	const starts = lineStarts(text);
	const scanner = createScanner(true, LanguageVariant.Standard, text);
	const byName = new Map<string, IdentifierEntry>();
	const templateDepths: number[] = [];
	let braceDepth = 0;
	let lastEnd = -1;

	for (;;) {
		let kind = scanner.scan();
		if (kind === SyntaxKind.EndOfFile) break;
		let tokenStart = scanner.getTokenStart();
		let tokenEnd = scanner.getTokenEnd();
		if (tokenEnd <= lastEnd || tokenEnd <= tokenStart) {
			const nextPos = Math.max(lastEnd, tokenStart, tokenEnd) + 1;
			if (nextPos >= text.length) break;
			scanner.resetTokenState(nextPos);
			lastEnd = nextPos;
			continue;
		}
		lastEnd = tokenEnd;
		if (kind === SyntaxKind.OpenBraceToken) {
			braceDepth++;
		} else if (kind === SyntaxKind.CloseBraceToken) {
			if (templateDepths.at(-1) === braceDepth) {
				kind = scanner.reScanTemplateToken(false);
				tokenStart = scanner.getTokenStart();
				tokenEnd = scanner.getTokenEnd();
				if (tokenEnd > lastEnd) lastEnd = tokenEnd;
				if (kind === SyntaxKind.TemplateTail) templateDepths.pop();
			} else {
				braceDepth = Math.max(0, braceDepth - 1);
			}
		} else if (kind === SyntaxKind.TemplateHead) {
			templateDepths.push(braceDepth);
		}
		if (kind === SyntaxKind.Identifier || kind === SyntaxKind.PrivateIdentifier) {
			const name = scanner.getTokenText();
			if (name.length === 0) continue;
			const line = positionAt(starts, tokenStart).line + 1;
			const existing = byName.get(name);
			if (existing) {
				existing.lines.add(line);
			} else {
				byName.set(name, { name, line, lines: new Set([line]) });
			}
		}
	}
	return [...byName.values()];
}

function rank(
	identifiers: readonly IdentifierEntry[],
	line: number | undefined,
	query: string | undefined,
): IdentifierEntry[] {
	const lineDistance = (identifier: IdentifierEntry) =>
		line === undefined
			? 0
			: Math.min(...[...identifier.lines].map((found) => Math.abs(found - line)));
	return [...identifiers].sort(
		(left, right) =>
			(query === undefined
				? 0
				: nameDistance(left.name, query) - nameDistance(right.name, query)) ||
			lineDistance(left) - lineDistance(right) ||
			left.line - right.line,
	);
}

function isClose(name: string, query: string): boolean {
	const a = name.toLowerCase();
	const b = query.toLowerCase();
	if (Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a))) {
		return true;
	}
	return nameDistance(a, b) <= Math.max(1, Math.ceil(b.length / 3));
}

export function nameDistance(left: string, right: string): number {
	const a = left.toLowerCase();
	const b = right.toLowerCase();
	const row = Array.from({ length: b.length + 1 }, (_, index) => index);
	for (let i = 1; i <= a.length; i++) {
		let previous = row[0] ?? 0;
		row[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const current = row[j] ?? 0;
			row[j] = Math.min(
				(row[j] ?? 0) + 1,
				(row[j - 1] ?? 0) + 1,
				previous + (a[i - 1] === b[j - 1] ? 0 : 1),
			);
			previous = current;
		}
	}
	return row[b.length] ?? Number.MAX_SAFE_INTEGER;
}
