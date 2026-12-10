import { LanguageVariant, SyntaxKind } from "typescript/unstable/ast";
import { createScanner } from "typescript/unstable/ast/scanner";
import type { ReadabilityIssue, TypeMetrics } from "../schema.ts";

export interface ReadabilityRules {
	/**
	 * Utility type names flagged when printed unresolved with type arguments.
	 * Default: `DEFAULT_UTILITY_TYPES`. Pass `false` to disable.
	 */
	readonly utilityTypes?: readonly string[] | false;
	/**
	 * Flag intersections containing a non-empty object type literal (e.g. `User & { id: string }`).
	 * `string & {}` is never flagged. Default: `true`.
	 */
	readonly objectIntersections?: boolean;
	/**
	 * Flag TypeScript truncation markers (`... 3 more ...`, `{ ...; }`, trailing `...`).
	 * Default: `true`.
	 */
	readonly truncation?: boolean;
	/**
	 * Flag explicit `any` type leaks anywhere in the printed type.
	 * Default: `false`.
	 */
	readonly noAny?: boolean;
	/**
	 * Flag printed types whose length exceeds `maxChars` characters.
	 * Defaults to `DEFAULT_MAX_READABLE_CHARS` (16,384) to catch extreme hover walls;
	 * pass `0` to disable.
	 */
	readonly maxChars?: number;
	/**
	 * Exact printed fragments to ignore.
	 */
	readonly allow?: readonly string[];
}

export const DEFAULT_MAX_READABLE_CHARS = 16_384;
export const PRINTER_CAP_MIN_CHARS = 100_000;
export const PRINTER_CAP_MIN_TOKENS = 60_000;
const PRINTER_CAP_TAIL_TOKEN = 50_000;

export const DEFAULT_UTILITY_TYPES: readonly string[] = [
	"Omit",
	"Pick",
	"Partial",
	"Required",
	"Readonly",
	"Exclude",
	"Extract",
	"NonNullable",
	"ReturnType",
	"Parameters",
	"ConstructorParameters",
	"InstanceType",
	"Awaited",
	"ThisParameterType",
	"OmitThisParameter",
];

interface Token {
	readonly kind: SyntaxKind;
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

const OPEN_TO_CLOSE = new Map<SyntaxKind, SyntaxKind>([
	[SyntaxKind.OpenBraceToken, SyntaxKind.CloseBraceToken],
	[SyntaxKind.OpenParenToken, SyntaxKind.CloseParenToken],
	[SyntaxKind.OpenBracketToken, SyntaxKind.CloseBracketToken],
	[SyntaxKind.LessThanToken, SyntaxKind.GreaterThanToken],
]);

/**
 * Scan printed TypeScript type text into tokens using TS7's scanner.
 * Splits `>>`, `>>>`, `>=` into individual `>` (and `=`) tokens so nested
 * generic arguments like `Effect<Array<User>>` balance accurately.
 */
function scanTypeTokens(text: string): Token[] {
	const scanner = createScanner(true, LanguageVariant.Standard, text);
	const tokens: Token[] = [];
	const templates: number[] = [];
	let braceDepth = 0;
	let lastEnd = -1;

	for (;;) {
		let kind = scanner.scan();
		if (kind === SyntaxKind.EndOfFile) break;

		let start = scanner.getTokenStart();
		let end = scanner.getTokenEnd();
		if (end <= lastEnd || end <= start) {
			const nextPos = Math.max(lastEnd, start, end) + 1;
			if (nextPos >= text.length) break;
			scanner.resetTokenState(nextPos);
			lastEnd = nextPos;
			continue;
		}
		lastEnd = end;

		if (kind === SyntaxKind.OpenBraceToken) {
			braceDepth++;
		} else if (kind === SyntaxKind.CloseBraceToken) {
			if (templates.at(-1) === braceDepth) {
				kind = scanner.reScanTemplateToken(false);
				start = scanner.getTokenStart();
				end = scanner.getTokenEnd();
				if (end > lastEnd) lastEnd = end;
				if (kind === SyntaxKind.TemplateTail) templates.pop();
			} else {
				braceDepth = Math.max(0, braceDepth - 1);
			}
		} else if (kind === SyntaxKind.TemplateHead) {
			templates.push(braceDepth);
		}

		if (kind === SyntaxKind.GreaterThanGreaterThanToken) {
			tokens.push(
				{ kind: SyntaxKind.GreaterThanToken, start, end: start + 1, text: ">" },
				{ kind: SyntaxKind.GreaterThanToken, start: start + 1, end, text: ">" },
			);
			continue;
		}
		if (kind === SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
			tokens.push(
				{ kind: SyntaxKind.GreaterThanToken, start, end: start + 1, text: ">" },
				{ kind: SyntaxKind.GreaterThanToken, start: start + 1, end: start + 2, text: ">" },
				{ kind: SyntaxKind.GreaterThanToken, start: start + 2, end, text: ">" },
			);
			continue;
		}
		if (kind === SyntaxKind.GreaterThanEqualsToken) {
			tokens.push(
				{ kind: SyntaxKind.GreaterThanToken, start, end: start + 1, text: ">" },
				{ kind: SyntaxKind.EqualsToken, start: start + 1, end, text: "=" },
			);
			continue;
		}

		tokens.push({ kind, start, end, text: scanner.getTokenText() });
	}
	return tokens;
}

/** Match balanced brackets/angles from an opening token index. */
function findMatchingClose(tokens: readonly Token[], openIdx: number): number {
	const openKind = tokens[openIdx]?.kind;
	if (openKind === undefined) return -1;
	const closeKind = OPEN_TO_CLOSE.get(openKind);
	if (closeKind === undefined) return -1;

	const stack: SyntaxKind[] = [closeKind];
	for (let i = openIdx + 1; i < tokens.length; i++) {
		const kind = tokens[i]!.kind;
		const expectedClose = OPEN_TO_CLOSE.get(kind);
		if (expectedClose !== undefined) {
			stack.push(expectedClose);
		} else if (kind === stack.at(-1)) {
			stack.pop();
			if (stack.length === 0) return i;
		}
	}
	return -1;
}

/** Split token slice `[start, end)` by top-level delimiter `sepKind`. */
function splitTopLevel(
	tokens: readonly Token[],
	start: number,
	end: number,
	sepKind: SyntaxKind,
): Array<readonly [number, number]> {
	const parts: Array<readonly [number, number]> = [];
	const stack: SyntaxKind[] = [];
	let segStart = start;

	for (let i = start; i < end; i++) {
		const kind = tokens[i]!.kind;
		const close = OPEN_TO_CLOSE.get(kind);
		if (close !== undefined) {
			stack.push(close);
			continue;
		}
		if (stack.length > 0 && kind === stack.at(-1)) {
			stack.pop();
			continue;
		}
		if (stack.length === 0 && kind === sepKind) {
			parts.push([segStart, i]);
			segStart = i + 1;
		}
	}
	parts.push([segStart, end]);
	return parts;
}

/** Collect declared type parameter names (`<T, const U extends Foo>`) in the printed signature. */
function collectTypeParameters(tokens: readonly Token[]): Set<string> {
	const names = new Set<string>();
	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i]!;
		if (tok.kind !== SyntaxKind.LessThanToken) continue;
		const prev = tokens[i - 1];
		const close = findMatchingClose(tokens, i);
		if (close < 0) continue;
		// Verify it's a declaration `<T>(...)` or `method<T>(...)` or `type Foo<T> =` or `interface Foo<T> {`
		const after = tokens[close + 1];
		const isDeclTypeParams =
			i === 0 ||
			prev?.kind === SyntaxKind.EqualsGreaterThanToken ||
			prev?.kind === SyntaxKind.ColonToken ||
			prev?.kind === SyntaxKind.OpenParenToken ||
			prev?.kind === SyntaxKind.SemicolonToken ||
			prev?.kind === SyntaxKind.OpenBraceToken ||
			(after?.kind === SyntaxKind.OpenParenToken &&
				(prev?.kind === SyntaxKind.Identifier ||
					prev?.kind === SyntaxKind.QuestionToken)) ||
			(prev?.kind === SyntaxKind.Identifier &&
				i >= 2 &&
				(tokens[i - 2]!.text === "type" ||
					tokens[i - 2]!.text === "interface" ||
					tokens[i - 2]!.text === "class" ||
					tokens[i - 2]!.text === "function"));
		if (!isDeclTypeParams) continue;
		const isParamList =
			after?.kind === SyntaxKind.OpenParenToken ||
			after?.kind === SyntaxKind.EqualsToken ||
			after?.kind === SyntaxKind.OpenBraceToken ||
			after?.text === "extends";
		if (!isParamList) continue;

		for (const [pStart, pEnd] of splitTopLevel(tokens, i + 1, close, SyntaxKind.CommaToken)) {
			let cur = pStart;
			while (
				cur < pEnd &&
				(tokens[cur]!.text === "const" ||
					tokens[cur]!.text === "in" ||
					tokens[cur]!.text === "out")
			) {
				cur++;
			}
			const id = tokens[cur];
			if (id?.kind === SyntaxKind.Identifier) {
				names.add(id.text);
			}
		}
	}
	return names;
}

function spanMentionsTypeParam(
	tokens: readonly Token[],
	start: number,
	end: number,
	typeParams: ReadonlySet<string>,
): boolean {
	for (let i = start; i < end; i++) {
		const tok = tokens[i]!;
		if (tok.kind === SyntaxKind.ThisKeyword) return true;
		if (tok.kind === SyntaxKind.Identifier && typeParams.has(tok.text)) {
			// Skip property names after `.` or followed by `:` / `?:` inside object literals
			const prev = tokens[i - 1];
			const next = tokens[i + 1];
			if (prev?.kind === SyntaxKind.DotToken) continue;
			if (
				next?.kind === SyntaxKind.ColonToken ||
				(next?.kind === SyntaxKind.QuestionToken &&
					tokens[i + 2]?.kind === SyntaxKind.ColonToken)
			) {
				continue;
			}
			return true;
		}
	}
	return false;
}

/** Whether a token range represents a non-empty object literal `{ a: number }` or mapped type. */
function isNonEmptyObjectLiteral(tokens: readonly Token[], start: number, end: number): boolean {
	let s = start;
	let e = end;
	while (
		s < e - 1 &&
		tokens[s]!.kind === SyntaxKind.OpenParenToken &&
		findMatchingClose(tokens, s) === e - 1
	) {
		s++;
		e--;
	}
	if (s >= e) return false;
	if (tokens[s]!.kind !== SyntaxKind.OpenBraceToken) return false;
	const close = findMatchingClose(tokens, s);
	if (close !== e - 1) return false;
	// Empty `{}` (e.g. `string & {}`) is allowed!
	return close > s + 1;
}

function startsTypeOrName(kind: SyntaxKind): boolean {
	return (
		kind === SyntaxKind.Identifier ||
		(kind >= SyntaxKind.FirstKeyword && kind <= SyntaxKind.LastKeyword) ||
		kind === SyntaxKind.OpenBracketToken ||
		kind === SyntaxKind.OpenParenToken ||
		kind === SyntaxKind.OpenBraceToken ||
		kind === SyntaxKind.LessThanToken ||
		kind === SyntaxKind.StringLiteral ||
		kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
		kind === SyntaxKind.TemplateHead
	);
}

function findTruncationIssues(text: string, tokens: readonly Token[]): ReadabilityIssue[] {
	const issues: ReadabilityIssue[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i]!;
		if (tok.kind !== SyntaxKind.DotDotDotToken) continue;
		const next = tokens[i + 1];
		const more = tokens[i + 2];
		const close = tokens[i + 3];
		if (
			next?.kind === SyntaxKind.NumericLiteral &&
			more?.kind === SyntaxKind.Identifier &&
			more.text === "more" &&
			close?.kind === SyntaxKind.DotDotDotToken
		) {
			const marked = text.slice(tok.start, close.end);
			issues.push({
				rule: "truncation",
				text: marked,
				offset: tok.start,
				message: `${marked} stands for ${next.text} members TypeScript left out.`,
			});
			i += 3;
			continue;
		}
		if (next && startsTypeOrName(next.kind)) continue;
		issues.push({
			rule: "truncation",
			text: "...",
			offset: tok.start,
			message:
				next === undefined
					? "TypeScript cut the type text short at its length limit."
					: "... stands for a part of the type TypeScript left out.",
		});
	}
	return issues;
}

function isIdiomaticRecordKeyToken(tok: Token): boolean {
	return (
		tok.kind === SyntaxKind.StringKeyword ||
		tok.kind === SyntaxKind.NumberKeyword ||
		tok.kind === SyntaxKind.SymbolKeyword ||
		tok.kind === SyntaxKind.StringLiteral ||
		tok.kind === SyntaxKind.NumericLiteral ||
		tok.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
		(tok.kind === SyntaxKind.Identifier && tok.text === "PropertyKey")
	);
}

/**
 * Exempt `Readonly<Record<K, V>>` when `K` is a broad index key (`string`, `number`,
 * `symbol`, `PropertyKey`), a closed literal-key union (`"a" | "b"`), or a union thereof,
 * because TypeScript prints readonly dictionary/lookup maps in this concise idiomatic form.
 */
function isReadonlyBroadRecord(
	tokens: readonly Token[],
	nameIdx: number,
	closeIdx: number,
): boolean {
	if (tokens[nameIdx]?.text !== "Readonly") return false;
	let innerStart = nameIdx + 2;
	let innerEnd = closeIdx;
	while (
		innerStart < innerEnd - 1 &&
		tokens[innerStart]!.kind === SyntaxKind.OpenParenToken &&
		findMatchingClose(tokens, innerStart) === innerEnd - 1
	) {
		innerStart++;
		innerEnd--;
	}
	if (
		innerStart + 3 >= innerEnd ||
		tokens[innerStart]!.kind !== SyntaxKind.Identifier ||
		tokens[innerStart]!.text !== "Record" ||
		tokens[innerStart + 1]!.kind !== SyntaxKind.LessThanToken
	) {
		return false;
	}
	const recordClose = findMatchingClose(tokens, innerStart + 1);
	if (recordClose !== innerEnd - 1) return false;

	const typeArgs = splitTopLevel(tokens, innerStart + 2, recordClose, SyntaxKind.CommaToken);
	if (typeArgs.length !== 2) return false;
	const [keyStart, keyEnd] = typeArgs[0]!;
	const [valStart, valEnd] = typeArgs[1]!;
	if (keyStart >= keyEnd || valStart >= valEnd) return false;

	const keyParts = splitTopLevel(tokens, keyStart, keyEnd, SyntaxKind.BarToken);
	if (keyParts.length === 0) return false;
	return keyParts.every(([pStart, pEnd]) => {
		let s = pStart;
		let e = pEnd;
		while (
			s < e - 1 &&
			tokens[s]!.kind === SyntaxKind.OpenParenToken &&
			findMatchingClose(tokens, s) === e - 1
		) {
			s++;
			e--;
		}
		return e === s + 1 && isIdiomaticRecordKeyToken(tokens[s]!);
	});
}

function unwrapParens(
	tokens: readonly Token[],
	start: number,
	end: number,
): readonly [number, number] {
	let s = start;
	let e = end;
	while (
		s < e - 1 &&
		tokens[s]!.kind === SyntaxKind.OpenParenToken &&
		findMatchingClose(tokens, s) === e - 1
	) {
		s++;
		e--;
	}
	return [s, e];
}

function isYieldableErrorPart(tokens: readonly Token[], start: number, end: number): boolean {
	const [s, e] = unwrapParens(tokens, start, end);
	if (s >= e) return false;
	const last = tokens[e - 1]!;
	if (last.kind !== SyntaxKind.Identifier || last.text !== "YieldableError") return false;
	if (e === s + 1) return true;
	const prev = tokens[e - 2]!;
	return prev.kind === SyntaxKind.DotToken || prev.kind === SyntaxKind.ExtendsKeyword;
}

function isTagLiteralObjectPart(tokens: readonly Token[], start: number, end: number): boolean {
	const [s, e] = unwrapParens(tokens, start, end);
	if (s + 4 >= e || tokens[s]!.kind !== SyntaxKind.OpenBraceToken) return false;
	if (findMatchingClose(tokens, s) !== e - 1) return false;
	let cur = s + 1;
	if (tokens[cur]?.kind === SyntaxKind.ReadonlyKeyword) cur++;
	if (tokens[cur]?.kind !== SyntaxKind.Identifier || tokens[cur]!.text !== "_tag") return false;
	cur++;
	if (tokens[cur]?.kind !== SyntaxKind.ColonToken) return false;
	cur++;
	const valKind = tokens[cur]?.kind;
	if (
		valKind !== SyntaxKind.StringLiteral &&
		valKind !== SyntaxKind.NoSubstitutionTemplateLiteral
	) {
		return false;
	}
	cur++;
	if (tokens[cur]?.kind === SyntaxKind.SemicolonToken) cur++;
	return cur === e - 1;
}

function readonlyPartStartOffset(
	tokens: readonly Token[],
	start: number,
	end: number,
): number | undefined {
	const [s, e] = unwrapParens(tokens, start, end);
	if (
		s + 2 >= e ||
		tokens[s]!.kind !== SyntaxKind.Identifier ||
		tokens[s]!.text !== "Readonly" ||
		tokens[s + 1]!.kind !== SyntaxKind.LessThanToken
	) {
		return undefined;
	}
	if (findMatchingClose(tokens, s + 1) !== e - 1) return undefined;
	return tokens[s]!.start;
}

function isPrimitiveKeywordPart(tokens: readonly Token[], start: number, end: number): boolean {
	const [s, e] = unwrapParens(tokens, start, end);
	if (e !== s + 1) return false;
	const k = tokens[s]!.kind;
	return (
		k === SyntaxKind.StringKeyword ||
		k === SyntaxKind.NumberKeyword ||
		k === SyntaxKind.BigIntKeyword ||
		k === SyntaxKind.SymbolKeyword ||
		k === SyntaxKind.BooleanKeyword
	);
}

function isObjectLiteralPart(tokens: readonly Token[], start: number, end: number): boolean {
	const [s, e] = unwrapParens(tokens, start, end);
	if (s >= e || tokens[s]!.kind !== SyntaxKind.OpenBraceToken) return false;
	return findMatchingClose(tokens, s) === e - 1;
}

/**
 * Exempt branded primitives (`string & { readonly __brand?: unique symbol; ... }`,
 * `number & { ... }`, `bigint & { ... }`, `symbol & { ... }`, `boolean & { ... }`)
 * because primitive branding requires an intersection and cannot be flattened into
 * an object type. Nested leaks inside brand property values are still checked recursively.
 */
function isPrimitiveBrandIntersection(
	tokens: readonly Token[],
	parts: ReadonlyArray<readonly [number, number]>,
): boolean {
	if (parts.length < 2) return false;
	let primitiveCount = 0;
	for (const [pS, pE] of parts) {
		if (isPrimitiveKeywordPart(tokens, pS, pE)) {
			primitiveCount++;
		} else if (!isObjectLiteralPart(tokens, pS, pE)) {
			return false;
		}
	}
	return primitiveCount === 1;
}

/**
 * Match Effect v4 nominal marker-only object literals such as
 * `{ readonly "~effect/rpc/RpcMiddleware": ... }` or
 * `{ readonly "~effect/http-api/HttpApiMiddleware": ... }`.
 */
function isEffectMarkerObjectPart(tokens: readonly Token[], start: number, end: number): boolean {
	const [s, e] = unwrapParens(tokens, start, end);
	if (s + 2 >= e || tokens[s]!.kind !== SyntaxKind.OpenBraceToken) return false;
	if (findMatchingClose(tokens, s) !== e - 1) return false;
	const members = splitTopLevel(tokens, s + 1, e - 1, SyntaxKind.SemicolonToken).filter(
		([mS, mE]) => mS < mE,
	);
	if (members.length === 0) return false;
	return members.every(([mS, mE]) => {
		let cur = mS;
		if (tokens[cur]?.kind === SyntaxKind.ReadonlyKeyword) cur++;
		const keyTok = tokens[cur];
		if (
			!keyTok ||
			(keyTok.kind !== SyntaxKind.StringLiteral &&
				keyTok.kind !== SyntaxKind.NoSubstitutionTemplateLiteral)
		) {
			return false;
		}
		const unquoted = keyTok.text.slice(1, -1);
		if (!unquoted.startsWith("~effect/")) return false;
		cur++;
		if (tokens[cur]?.kind === SyntaxKind.QuestionToken) cur++;
		return cur < mE && tokens[cur]!.kind === SyntaxKind.ColonToken;
	});
}

/**
 * Exempt Effect v4 service/middleware heritage intersections like
 * `Context.ServiceClass.Shape<...> & { readonly "~effect/rpc/RpcMiddleware": ... }`
 * where every non-empty object literal part contains only `"~effect/..."` marker keys.
 * Nested leaks inside marker property values are still checked recursively.
 */
function isEffectMarkerIntersection(
	tokens: readonly Token[],
	parts: ReadonlyArray<readonly [number, number]>,
): boolean {
	if (parts.length < 2) return false;
	let nonObjectBaseCount = 0;
	let effectMarkerCount = 0;
	for (const [pS, pE] of parts) {
		if (isObjectLiteralPart(tokens, pS, pE)) {
			if (!isNonEmptyObjectLiteral(tokens, pS, pE)) continue;
			if (!isEffectMarkerObjectPart(tokens, pS, pE)) return false;
			effectMarkerCount++;
		} else {
			nonObjectBaseCount++;
		}
	}
	return nonObjectBaseCount >= 1 && effectMarkerCount >= 1;
}

function isEffectTaggedErrorIntersection(
	tokens: readonly Token[],
	parts: ReadonlyArray<readonly [number, number]>,
): boolean {
	if (parts.length < 2) return false;
	let yieldableCount = 0;
	let tagCount = 0;
	let readonlyCount = 0;
	for (const [pS, pE] of parts) {
		if (isYieldableErrorPart(tokens, pS, pE)) {
			yieldableCount++;
		} else if (isTagLiteralObjectPart(tokens, pS, pE)) {
			tagCount++;
		} else if (readonlyPartStartOffset(tokens, pS, pE) !== undefined) {
			readonlyCount++;
		} else {
			return false;
		}
	}
	return (
		yieldableCount === 1 && tagCount <= 1 && readonlyCount <= 1 && tagCount + readonlyCount >= 1
	);
}

/**
 * Collect byte offsets of `Readonly<...>` wrappers that are direct `&`-operands of
 * an Effect v4 `Data.TaggedError` (`YieldableError & { readonly _tag: "..." } & Readonly<{ ... }>`).
 */
function collectTaggedErrorReadonlyOffsets(tokens: readonly Token[]): Set<number> {
	const offsets = new Set<number>();
	const visit = (start: number, end: number): void => {
		if (start >= end) return;
		for (const [cStart, cEnd] of splitAtSeparators(tokens, start, end)) {
			const parts = splitTopLevel(tokens, cStart, cEnd, SyntaxKind.AmpersandToken);
			if (isEffectTaggedErrorIntersection(tokens, parts)) {
				for (const [pS, pE] of parts) {
					const roOffset = readonlyPartStartOffset(tokens, pS, pE);
					if (roOffset !== undefined) offsets.add(roOffset);
				}
			}
			for (let i = cStart; i < cEnd; i++) {
				const close = findMatchingClose(tokens, i);
				if (close > i) {
					visit(i + 1, close);
					i = close;
				}
			}
		}
	};
	visit(0, tokens.length);
	return offsets;
}

const MAX_ISSUE_EXCERPT_CHARS = 140;

const RETURN_GENERIC_UTILITIES = new Set<string>(["Omit", "Pick"]);

const FN_DECL_MODIFIERS = new Set<string>([
	"export",
	"declare",
	"async",
	"function",
	"abstract",
	"public",
	"private",
	"protected",
	"static",
	"readonly",
	"get",
	"set",
	"new",
]);

function isCallableMemberName(tok: Token): boolean {
	return (
		tok.kind === SyntaxKind.Identifier ||
		tok.kind === SyntaxKind.StringLiteral ||
		tok.kind === SyntaxKind.NumericLiteral ||
		tok.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
		(tok.kind >= SyntaxKind.FirstKeyword && tok.kind <= SyntaxKind.LastKeyword)
	);
}

/**
 * If `tokens[start..end)` begins with a function, arrow, call, construct, or method
 * signature (`[mods] [name] [?] [<...>] (...) (: | =>) ReturnType`), return the
 * parameter list token bounds (`paramOpen`, `paramClose`) and `retStart`.
 */
function findFunctionSignatureParts(
	tokens: readonly Token[],
	start: number,
	end: number,
):
	| { readonly paramOpen: number; readonly paramClose: number; readonly retStart: number }
	| undefined {
	let cur = start;
	let sawFunctionKeyword = false;
	while (cur < end && FN_DECL_MODIFIERS.has(tokens[cur]!.text)) {
		if (tokens[cur]!.text === "function") sawFunctionKeyword = true;
		cur++;
	}
	if (cur >= end) return undefined;

	// Skip optional method / function name (identifier, keyword, literal, or computed `[expr]`)
	if (tokens[cur]!.kind === SyntaxKind.OpenBracketToken) {
		const closeBracket = findMatchingClose(tokens, cur);
		if (closeBracket > cur && closeBracket + 1 < end) {
			const afterName = tokens[closeBracket + 1]!;
			const afterOpt =
				afterName.kind === SyntaxKind.QuestionToken ? tokens[closeBracket + 2] : afterName;
			if (
				afterOpt &&
				(afterOpt.kind === SyntaxKind.OpenParenToken ||
					afterOpt.kind === SyntaxKind.LessThanToken)
			) {
				cur =
					afterName.kind === SyntaxKind.QuestionToken
						? closeBracket + 2
						: closeBracket + 1;
			}
		}
	} else if (
		tokens[cur]!.kind !== SyntaxKind.OpenParenToken &&
		tokens[cur]!.kind !== SyntaxKind.LessThanToken &&
		isCallableMemberName(tokens[cur]!)
	) {
		const next = tokens[cur + 1];
		const afterOpt = next?.kind === SyntaxKind.QuestionToken ? tokens[cur + 2] : next;
		if (
			sawFunctionKeyword ||
			(afterOpt &&
				(afterOpt.kind === SyntaxKind.OpenParenToken ||
					afterOpt.kind === SyntaxKind.LessThanToken))
		) {
			cur = next?.kind === SyntaxKind.QuestionToken ? cur + 2 : cur + 1;
		}
	}

	if (cur < end && tokens[cur]!.kind === SyntaxKind.LessThanToken) {
		const closeAngle = findMatchingClose(tokens, cur);
		if (closeAngle < 0 || closeAngle >= end) return undefined;
		cur = closeAngle + 1;
	}

	if (cur >= end || tokens[cur]!.kind !== SyntaxKind.OpenParenToken) return undefined;
	const closeParen = findMatchingClose(tokens, cur);
	if (closeParen < 0 || closeParen + 2 >= end) return undefined;

	const sep = tokens[closeParen + 1]!;
	if (sep.kind !== SyntaxKind.ColonToken && sep.kind !== SyntaxKind.EqualsGreaterThanToken) {
		return undefined;
	}
	return { paramOpen: cur, paramClose: closeParen, retStart: closeParen + 2 };
}

function findFunctionReturnStart(
	tokens: readonly Token[],
	start: number,
	end: number,
): number | undefined {
	return findFunctionSignatureParts(tokens, start, end)?.retStart;
}

function isSimpleNamedTypeRef(
	tokens: readonly Token[],
	start: number,
	end: number,
	flaggedUtilities: ReadonlySet<string>,
): boolean {
	const [s, e] = unwrapParens(tokens, start, end);
	if (s >= e || tokens[s]!.kind !== SyntaxKind.Identifier) return false;
	if (flaggedUtilities.has(tokens[s]!.text)) return false;
	let cur = s + 1;
	while (cur + 1 < e && tokens[cur]!.kind === SyntaxKind.DotToken) {
		if (tokens[cur + 1]!.kind !== SyntaxKind.Identifier) return false;
		cur += 2;
	}
	if (cur === e) return true;
	if (tokens[cur]!.kind === SyntaxKind.LessThanToken) {
		const close = findMatchingClose(tokens, cur);
		if (close !== e - 1) return false;
		for (let i = cur + 1; i < close; i++) {
			const k = tokens[i]!.kind;
			if (k === SyntaxKind.OpenBraceToken || k === SyntaxKind.AmpersandToken) return false;
		}
		return true;
	}
	return false;
}

function isConcisePickKeyUnion(tokens: readonly Token[], start: number, end: number): boolean {
	const parts = splitTopLevel(tokens, start, end, SyntaxKind.BarToken);
	if (parts.length === 0) return false;
	return parts.every(([pStart, pEnd]) => {
		const [s, e] = unwrapParens(tokens, pStart, pEnd);
		if (e === s + 1) {
			const k = tokens[s]!.kind;
			return (
				k === SyntaxKind.StringLiteral ||
				k === SyntaxKind.NumericLiteral ||
				k === SyntaxKind.NoSubstitutionTemplateLiteral
			);
		}
		return false;
	});
}

function isConcisePick(
	tokens: readonly Token[],
	nameIdx: number,
	closeIdx: number,
	flaggedUtilities: ReadonlySet<string>,
): boolean {
	if (tokens[nameIdx]?.text !== "Pick") return false;
	const args = splitTopLevel(tokens, nameIdx + 2, closeIdx, SyntaxKind.CommaToken);
	if (args.length !== 2) return false;
	const [targetS, targetE] = args[0]!;
	const [keyS, keyE] = args[1]!;
	return (
		isSimpleNamedTypeRef(tokens, targetS, targetE, flaggedUtilities) &&
		isConcisePickKeyUnion(tokens, keyS, keyE)
	);
}

/**
 * Collect byte offsets of concise `Pick<NamedType, "a" | "b">` usages that appear
 * inside function/method parameter lists (where `Pick<State, "k1" | "k2">` is an
 * idiomatic structural slice constraint rather than an expanded hover leak).
 */
function collectConciseParamPickOffsets(
	tokens: readonly Token[],
	flaggedUtilities: ReadonlySet<string>,
): Set<number> {
	const offsets = new Set<number>();
	if (tokens.length === 0) return offsets;

	const scanParamRange = (start: number, end: number): void => {
		for (let i = start; i < end; i++) {
			const tok = tokens[i]!;
			if (
				tok.kind === SyntaxKind.Identifier &&
				tok.text === "Pick" &&
				tokens[i + 1]?.kind === SyntaxKind.LessThanToken &&
				tokens[i - 1]?.kind !== SyntaxKind.DotToken
			) {
				const close = findMatchingClose(tokens, i + 1);
				if (
					close > i + 1 &&
					close < end &&
					isConcisePick(tokens, i, close, flaggedUtilities)
				) {
					offsets.add(tok.start);
					i = close;
					continue;
				}
			}
			// Do not treat return types of nested callback parameters as parameter-level Picks
			const nestedFn = findFunctionSignatureParts(tokens, i, end);
			if (nestedFn) {
				scanParamRange(nestedFn.paramOpen + 1, nestedFn.paramClose);
				i = nestedFn.paramClose;
			}
		}
	};

	const visitRange = (rawStart: number, rawEnd: number): void => {
		const [start, end] = unwrapParens(tokens, rawStart, rawEnd);
		if (start >= end) return;

		const fnParts = findFunctionSignatureParts(tokens, start, end);
		if (fnParts) {
			scanParamRange(fnParts.paramOpen + 1, fnParts.paramClose);
			visitRange(fnParts.retStart, end);
			return;
		}

		const unionParts = splitTopLevel(tokens, start, end, SyntaxKind.BarToken);
		if (unionParts.length > 1) {
			for (const [uStart, uEnd] of unionParts) visitRange(uStart, uEnd);
			return;
		}
		const interParts = splitTopLevel(tokens, start, end, SyntaxKind.AmpersandToken);
		if (interParts.length > 1) {
			for (const [aStart, aEnd] of interParts) visitRange(aStart, aEnd);
			return;
		}

		for (let i = start; i < end; i++) {
			const tok = tokens[i]!;
			if (tok.kind === SyntaxKind.OpenBraceToken) {
				const closeBrace = findMatchingClose(tokens, i);
				if (closeBrace > i && closeBrace < end) {
					const members = splitTopLevel(
						tokens,
						i + 1,
						closeBrace,
						SyntaxKind.SemicolonToken,
					);
					for (const [mStart, mEnd] of members) {
						if (mStart >= mEnd) continue;
						const mFn = findFunctionSignatureParts(tokens, mStart, mEnd);
						if (mFn) {
							scanParamRange(mFn.paramOpen + 1, mFn.paramClose);
							visitRange(mFn.retStart, mEnd);
							continue;
						}
						const colonIdx = findTopLevelToken(
							tokens,
							mStart,
							mEnd,
							SyntaxKind.ColonToken,
						);
						if (colonIdx >= 0 && colonIdx + 1 < mEnd) {
							visitRange(colonIdx + 1, mEnd);
						}
					}
					i = closeBrace;
					continue;
				}
			}
			if (
				tok.kind === SyntaxKind.OpenParenToken ||
				tok.kind === SyntaxKind.OpenBracketToken ||
				tok.kind === SyntaxKind.LessThanToken
			) {
				const close = findMatchingClose(tokens, i);
				if (close > i && close < end) {
					for (const [elemS, elemE] of splitTopLevel(
						tokens,
						i + 1,
						close,
						SyntaxKind.CommaToken,
					)) {
						visitRange(elemS, elemE);
					}
					i = close;
				}
			}
		}
	};

	visitRange(0, tokens.length);
	return offsets;
}

/**
 * Collect byte offsets of `Omit<...>` / `Pick<...>` utility-type identifiers that
 * appear in function or method return positions (excluding function parameter lists
 * and `type Name<...> = ...` alias definitions).
 */
function collectReturnUtilityOffsets(tokens: readonly Token[]): Set<number> {
	const offsets = new Set<number>();
	if (tokens.length === 0 || tokens[0]!.text === "type") return offsets;

	const visitRange = (rawStart: number, rawEnd: number, inReturn: boolean): void => {
		const [start, end] = unwrapParens(tokens, rawStart, rawEnd);
		if (start >= end) return;

		// Standalone function / arrow / method signature: skip parameter list, inspect return type
		const retStart = findFunctionReturnStart(tokens, start, end);
		if (retStart !== undefined) {
			visitRange(retStart, end, true);
			return;
		}

		// Split top-level unions (`|`) and intersections (`&`) so each branch is checked cleanly
		const unionParts = splitTopLevel(tokens, start, end, SyntaxKind.BarToken);
		if (unionParts.length > 1) {
			for (const [uStart, uEnd] of unionParts) visitRange(uStart, uEnd, inReturn);
			return;
		}
		const interParts = splitTopLevel(tokens, start, end, SyntaxKind.AmpersandToken);
		if (interParts.length > 1) {
			for (const [aStart, aEnd] of interParts) visitRange(aStart, aEnd, inReturn);
			return;
		}

		for (let i = start; i < end; i++) {
			const tok = tokens[i]!;

			if (tok.kind === SyntaxKind.OpenBraceToken) {
				const closeBrace = findMatchingClose(tokens, i);
				if (closeBrace > i && closeBrace < end) {
					const members = splitTopLevel(
						tokens,
						i + 1,
						closeBrace,
						SyntaxKind.SemicolonToken,
					);
					for (const [mStart, mEnd] of members) {
						if (mStart >= mEnd) continue;
						const mRet = findFunctionReturnStart(tokens, mStart, mEnd);
						if (mRet !== undefined) {
							visitRange(mRet, mEnd, true);
							continue;
						}
						const colonIdx = findTopLevelToken(
							tokens,
							mStart,
							mEnd,
							SyntaxKind.ColonToken,
						);
						if (colonIdx >= 0 && colonIdx + 1 < mEnd) {
							visitRange(colonIdx + 1, mEnd, inReturn);
						}
					}
					i = closeBrace;
					continue;
				}
			}

			if (
				tok.kind === SyntaxKind.Identifier &&
				tokens[i + 1]?.kind === SyntaxKind.LessThanToken
			) {
				const closeAngle = findMatchingClose(tokens, i + 1);
				if (closeAngle > i + 1 && closeAngle < end) {
					if (inReturn && RETURN_GENERIC_UTILITIES.has(tok.text)) {
						offsets.add(tok.start);
					}
					for (const [argS, argE] of splitTopLevel(
						tokens,
						i + 2,
						closeAngle,
						SyntaxKind.CommaToken,
					)) {
						visitRange(argS, argE, inReturn);
					}
					i = closeAngle;
					continue;
				}
			}

			if (
				tok.kind === SyntaxKind.OpenParenToken ||
				tok.kind === SyntaxKind.OpenBracketToken
			) {
				const close = findMatchingClose(tokens, i);
				if (close > i && close < end) {
					for (const [elemS, elemE] of splitTopLevel(
						tokens,
						i + 1,
						close,
						SyntaxKind.CommaToken,
					)) {
						visitRange(elemS, elemE, inReturn);
					}
					i = close;
				}
			}
		}
	};

	visitRange(0, tokens.length, false);
	return offsets;
}

const MAX_ANY_EXCERPT_CHARS = 80;

const CLOSE_TO_OPEN = new Map<SyntaxKind, SyntaxKind>([
	[SyntaxKind.CloseBraceToken, SyntaxKind.OpenBraceToken],
	[SyntaxKind.CloseParenToken, SyntaxKind.OpenParenToken],
	[SyntaxKind.CloseBracketToken, SyntaxKind.OpenBracketToken],
	[SyntaxKind.GreaterThanToken, SyntaxKind.LessThanToken],
]);

/**
 * Build a compact surrounding context excerpt (~40-80 chars) around an `any` token
 * so agents immediately see which property, parameter, or generic argument leaked `any`.
 */
function formatAnyLeakExcerpt(
	printed: string,
	tokens: readonly Token[],
	anyIdx: number,
): string | undefined {
	const anyTok = tokens[anyIdx]!;
	let startIdx = anyIdx;
	let sawColon = false;
	const backStack: SyntaxKind[] = [];
	const openedUnmatched: SyntaxKind[] = [];

	for (let i = anyIdx - 1; i >= 0; i--) {
		const tok = tokens[i]!;
		if (anyTok.start - tok.start > 96 && sawColon) break;
		const matchingOpen = CLOSE_TO_OPEN.get(tok.kind);
		if (matchingOpen !== undefined) {
			backStack.push(matchingOpen);
			startIdx = i;
			continue;
		}
		if (backStack.length > 0) {
			if (tok.kind === backStack.at(-1)) backStack.pop();
			startIdx = i;
			continue;
		}
		if (tok.kind === SyntaxKind.SemicolonToken || tok.kind === SyntaxKind.CloseBraceToken) {
			break;
		}
		if (tok.kind === SyntaxKind.OpenBraceToken) {
			break;
		}
		if (tok.kind === SyntaxKind.ColonToken) {
			sawColon = true;
			startIdx = i;
			continue;
		}
		if (tok.kind === SyntaxKind.CommaToken) {
			if (sawColon) break;
			startIdx = i;
			continue;
		}
		const matchingClose = OPEN_TO_CLOSE.get(tok.kind);
		if (matchingClose !== undefined) {
			if (sawColon) break;
			// Include enclosing generic wrapper like `Record<string, any>` or `Array<any>`
			if (tok.kind === SyntaxKind.LessThanToken) {
				openedUnmatched.push(matchingClose);
				startIdx = i;
				if (i > 0 && tokens[i - 1]!.kind === SyntaxKind.Identifier) {
					startIdx = i - 1;
				}
				continue;
			}
			break;
		}
		if (tok.kind === SyntaxKind.EqualsToken && sawColon) break;
		startIdx = i;
	}

	let endIdx = anyIdx;
	const fwdStack: SyntaxKind[] = [...openedUnmatched];
	for (let i = anyIdx + 1; i < tokens.length; i++) {
		const tok = tokens[i]!;
		if (tok.end - anyTok.end > 64 && fwdStack.length === 0) break;
		const closeKind = OPEN_TO_CLOSE.get(tok.kind);
		if (closeKind !== undefined) {
			fwdStack.push(closeKind);
			endIdx = i;
			continue;
		}
		if (fwdStack.length > 0 && tok.kind === fwdStack.at(-1)) {
			fwdStack.pop();
			endIdx = i;
			continue;
		}
		if (
			fwdStack.length === 0 &&
			(tok.kind === SyntaxKind.SemicolonToken ||
				tok.kind === SyntaxKind.CommaToken ||
				tok.kind === SyntaxKind.CloseBraceToken ||
				tok.kind === SyntaxKind.CloseParenToken ||
				tok.kind === SyntaxKind.CloseBracketToken ||
				tok.kind === SyntaxKind.GreaterThanToken)
		) {
			break;
		}
		endIdx = i;
	}

	const rawSpan = singleLine(printed.slice(tokens[startIdx]!.start, tokens[endIdx]!.end));
	if (rawSpan.length === 0 || rawSpan === "any") return undefined;
	if (rawSpan.length <= MAX_ANY_EXCERPT_CHARS) return rawSpan;

	// Window around `any` so the leaked keyword stays visible inside long clauses
	const relOffset = singleLine(printed.slice(tokens[startIdx]!.start, anyTok.start)).length;
	const beforeBudget = 44;
	const afterBudget = MAX_ANY_EXCERPT_CHARS - beforeBudget - 5;
	const sliceStart = Math.max(0, relOffset - beforeBudget);
	const sliceEnd = Math.min(rawSpan.length, relOffset + 3 + afterBudget);
	const prefix = sliceStart > 0 ? "…" : "";
	const suffix = sliceEnd < rawSpan.length ? "…" : "";
	return `${prefix}${rawSpan.slice(sliceStart, sliceEnd).trim()}${suffix}`;
}

function formatIssueExcerpt(spanText: string): string {
	const flat = singleLine(spanText);
	if (flat.length <= MAX_ISSUE_EXCERPT_CHARS) return flat;
	return `${flat.slice(0, MAX_ISSUE_EXCERPT_CHARS - 1).trimEnd()}…`;
}

/**
 * Find every readability & anti-entropy issue in printed TypeScript type text.
 * Uses TS7's scanner, so string/template literals are never mistaken for type syntax.
 */
export function typeReadabilityIssues(
	printed: string,
	rules: ReadabilityRules = {},
): ReadabilityIssue[] {
	const {
		utilityTypes = DEFAULT_UTILITY_TYPES,
		objectIntersections = true,
		truncation = true,
		noAny = false,
		maxChars,
		allow = [],
	} = rules;

	const tokens = scanTypeTokens(printed);
	const issues: ReadabilityIssue[] = truncation ? findTruncationIssues(printed, tokens) : [];
	const flaggedUtilities = new Set(utilityTypes === false ? [] : utilityTypes);
	const typeParams = collectTypeParameters(tokens);
	const taggedErrorReadonlyOffsets = collectTaggedErrorReadonlyOffsets(tokens);
	const returnUtilityOffsets = collectReturnUtilityOffsets(tokens);
	const conciseParamPickOffsets = collectConciseParamPickOffsets(tokens, flaggedUtilities);

	// Track flagged byte ranges per rule so nested duplicates aren't double-reported
	const utilityRanges: Array<readonly [number, number]> = [];
	const intersectionRanges: Array<readonly [number, number]> = [];
	const insideRange = (ranges: ReadonlyArray<readonly [number, number]>, pos: number) =>
		ranges.some(([s, e]) => pos >= s && pos < e);

	// 1. Utility types + explicit `any` leaks
	const hitPrinterCapScale =
		printed.length >= PRINTER_CAP_MIN_CHARS || tokens.length >= PRINTER_CAP_MIN_TOKENS;
	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i]!;

		if (noAny && tok.kind === SyntaxKind.AnyKeyword) {
			const excerpt = formatAnyLeakExcerpt(printed, tokens, i);
			const likelyPrinterCap =
				hitPrinterCapScale &&
				(tok.start >= printed.length * 0.85 || i >= PRINTER_CAP_TAIL_TOKEN);
			const sizeStr = printed.length.toLocaleString("en-US");
			const message = likelyPrinterCap
				? excerpt
					? `Likely TS7 printer-cap \`any\` placeholder in \`${excerpt}\` (printed type is ${sizeStr} chars — annotate boundary with a named type; verify before hunting source \`any\`).`
					: `Likely TS7 printer-cap \`any\` placeholder (printed type is ${sizeStr} chars — annotate boundary with a named type; verify before hunting source \`any\`).`
				: excerpt
					? `Printed type leaks \`any\` in \`${excerpt}\`, weakening type safety.`
					: "Printed type leaks `any`, weakening type safety.";
			issues.push({
				rule: "any-leak",
				text: "any",
				offset: tok.start,
				message,
				...(likelyPrinterCap ? { printerCap: true } : {}),
			});
		}

		if (
			tok.kind === SyntaxKind.Identifier &&
			tokens[i + 1]?.kind === SyntaxKind.LessThanToken
		) {
			const close = findMatchingClose(tokens, i + 1);
			if (close < 0) continue;

			// Utility type check
			const mentionsTypeParam = spanMentionsTypeParam(tokens, i + 2, close, typeParams);
			const exemptGenericParam =
				mentionsTypeParam &&
				!(RETURN_GENERIC_UTILITIES.has(tok.text) && returnUtilityOffsets.has(tok.start));
			if (
				flaggedUtilities.has(tok.text) &&
				!insideRange(utilityRanges, tok.start) &&
				tokens[i - 1]?.kind !== SyntaxKind.DotToken &&
				!exemptGenericParam &&
				!isReadonlyBroadRecord(tokens, i, close) &&
				!taggedErrorReadonlyOffsets.has(tok.start) &&
				!conciseParamPickOffsets.has(tok.start)
			) {
				const spanText = printed.slice(tok.start, tokens[close]!.end);
				issues.push({
					rule: "utility-type",
					text: spanText,
					offset: tok.start,
					message: `${formatIssueExcerpt(spanText)} is unresolved: TypeScript printed ${tok.text}<...> instead of the type it produces.`,
				});
				utilityRanges.push([tok.start, tokens[close]!.end]);
			}
		}
	}

	// 2. Object intersection checks across every syntactic container
	if (objectIntersections) {
		const checkIntersectionSlice = (start: number, end: number): void => {
			if (start >= end) return;
			// First split by statement/member/param separators and unions at this level
			const clauses = splitAtSeparators(tokens, start, end);
			for (const [cStart, cEnd] of clauses) {
				const parts = splitTopLevel(tokens, cStart, cEnd, SyntaxKind.AmpersandToken);
				if (
					parts.length >= 2 &&
					!isEffectTaggedErrorIntersection(tokens, parts) &&
					!isEffectMarkerIntersection(tokens, parts) &&
					!isPrimitiveBrandIntersection(tokens, parts)
				) {
					const firstTok = tokens[cStart];
					const lastTok = tokens[cEnd - 1];
					if (
						firstTok &&
						lastTok &&
						!insideRange(intersectionRanges, firstTok.start) &&
						parts.some(([pS, pE]) => isNonEmptyObjectLiteral(tokens, pS, pE))
					) {
						const spanText = printed.slice(firstTok.start, lastTok.end);
						issues.push({
							rule: "object-intersection",
							text: spanText,
							offset: firstTok.start,
							message: `${formatIssueExcerpt(spanText)} intersects an object type; a single flattened object type reads better.`,
						});
						intersectionRanges.push([firstTok.start, lastTok.end]);
					}
				}
				// Recurse into bracketed sub-expressions inside this clause
				for (let i = cStart; i < cEnd; i++) {
					const close = findMatchingClose(tokens, i);
					if (close > i) {
						checkIntersectionSlice(i + 1, close);
						i = close;
					}
				}
			}
		};
		checkIntersectionSlice(0, tokens.length);
	}

	// 3. Oversized printed type wall check (explicit maxChars, or default 16 KB hover-wall guard unless maxChars === 0)
	if (maxChars !== undefined) {
		if (maxChars > 0 && printed.length > maxChars) {
			issues.push({
				rule: "oversized",
				text: `${printed.slice(0, 48)}...`,
				offset: 0,
				message: `Printed type is ${printed.length} chars, exceeding maxChars limit ${maxChars}.`,
			});
		}
	} else if (printed.length > DEFAULT_MAX_READABLE_CHARS) {
		issues.push({
			rule: "oversized",
			text: `${printed.slice(0, 48)}...`,
			offset: 0,
			message: `Printed type is ${printed.length.toLocaleString("en-US")} chars (hover wall > ${DEFAULT_MAX_READABLE_CHARS.toLocaleString("en-US")} chars); simplify or annotate with a named type/interface (override via --max-type-chars).`,
		});
	}

	const allowed = new Set(allow);
	return issues
		.filter((issue) => !allowed.has(issue.text))
		.sort((left, right) => left.offset - right.offset || left.rule.localeCompare(right.rule));
}

/**
 * Split a token slice at type-clause boundaries (`,`, `;`, `:`, `=`, `=>`, `|`, `?`)
 * at depth 0 so intersection chains like `a: User & { id: string } | null` isolate
 * `User & { id: string }` cleanly without swallowing `a:` or `| null`.
 */
function splitAtSeparators(
	tokens: readonly Token[],
	start: number,
	end: number,
): Array<readonly [number, number]> {
	const CLAUSE_SEPS = new Set<SyntaxKind>([
		SyntaxKind.CommaToken,
		SyntaxKind.SemicolonToken,
		SyntaxKind.ColonToken,
		SyntaxKind.EqualsToken,
		SyntaxKind.EqualsGreaterThanToken,
		SyntaxKind.BarToken,
		SyntaxKind.QuestionToken,
	]);
	const result: Array<readonly [number, number]> = [];
	const stack: SyntaxKind[] = [];
	let segStart = start;

	for (let i = start; i < end; i++) {
		const kind = tokens[i]!.kind;
		const close = OPEN_TO_CLOSE.get(kind);
		if (close !== undefined) {
			stack.push(close);
			continue;
		}
		if (stack.length > 0 && kind === stack.at(-1)) {
			stack.pop();
			continue;
		}
		if (stack.length === 0 && CLAUSE_SEPS.has(kind)) {
			if (i > segStart) result.push([segStart, i]);
			segStart = i + 1;
		}
	}
	if (end > segStart) result.push([segStart, end]);
	return result;
}

/**
 * Deterministic structural complexity metrics computed from printed type text.
 */
export function computeTypeMetrics(printed: string, checkerUnionMembers?: number): TypeMetrics {
	const tokens = scanTypeTokens(printed);
	let depth = 0;
	let maxDepth = 0;
	let nodes = 0;
	let intersections = 0;

	for (const tok of tokens) {
		if (OPEN_TO_CLOSE.has(tok.kind)) {
			depth++;
			if (depth > maxDepth) maxDepth = depth;
			nodes++;
		} else if (
			tok.kind === SyntaxKind.CloseBraceToken ||
			tok.kind === SyntaxKind.CloseParenToken ||
			tok.kind === SyntaxKind.CloseBracketToken ||
			tok.kind === SyntaxKind.GreaterThanToken
		) {
			depth = Math.max(0, depth - 1);
		} else if (tok.kind === SyntaxKind.AmpersandToken) {
			intersections++;
			nodes++;
		} else if (
			tok.kind === SyntaxKind.BarToken ||
			tok.kind === SyntaxKind.EqualsGreaterThanToken ||
			tok.kind === SyntaxKind.Identifier ||
			tok.kind === SyntaxKind.StringLiteral ||
			tok.kind === SyntaxKind.NumericLiteral ||
			tok.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
			(tok.kind >= SyntaxKind.FirstKeyword && tok.kind <= SyntaxKind.LastKeyword)
		) {
			nodes++;
		}
	}

	const unionMembers = checkerUnionMembers ?? countUnionMembersFromText(printed) ?? 0;
	return {
		chars: printed.length,
		nodes,
		depth: maxDepth,
		unionMembers,
		intersections,
	};
}

/** Count top-level union members from printed text (undefined if not a union). */
export function countUnionMembersFromText(signature: string): number | undefined {
	const tokens = scanTypeTokens(signature);
	// Skip leading `type Name<...> = ` for type aliases
	let start = 0;
	if (tokens[0]?.text === "type") {
		const eqIdx = findTopLevelToken(tokens, 1, tokens.length, SyntaxKind.EqualsToken);
		if (eqIdx >= 0) start = eqIdx + 1;
	}
	// Functions / arrow functions are not unions at top level
	if (findTopLevelToken(tokens, start, tokens.length, SyntaxKind.EqualsGreaterThanToken) >= 0) {
		return undefined;
	}
	if (
		tokens[start]?.kind === SyntaxKind.OpenParenToken ||
		tokens[start]?.kind === SyntaxKind.LessThanToken
	) {
		const colonIdx = findTopLevelToken(tokens, start, tokens.length, SyntaxKind.ColonToken);
		if (colonIdx >= 0) return undefined;
	}
	const parts = splitTopLevel(tokens, start, tokens.length, SyntaxKind.BarToken).filter(
		([s, e]) => s < e,
	);
	if (parts.length < 2) return undefined;
	let count = 0;
	for (const [s, e] of parts) {
		if (
			e - s === 4 &&
			tokens[s]!.kind === SyntaxKind.DotDotDotToken &&
			tokens[s + 1]!.kind === SyntaxKind.NumericLiteral &&
			tokens[s + 2]!.text === "more" &&
			tokens[s + 3]!.kind === SyntaxKind.DotDotDotToken
		) {
			count += Number(tokens[s + 1]!.text);
		} else {
			count += 1;
		}
	}
	return count;
}

function findTopLevelToken(
	tokens: readonly Token[],
	start: number,
	end: number,
	target: SyntaxKind,
): number {
	const stack: SyntaxKind[] = [];
	for (let i = start; i < end; i++) {
		const kind = tokens[i]!.kind;
		const close = OPEN_TO_CLOSE.get(kind);
		if (close !== undefined) {
			stack.push(close);
			continue;
		}
		if (stack.length > 0 && kind === stack.at(-1)) {
			stack.pop();
			continue;
		}
		if (stack.length === 0 && kind === target) return i;
	}
	return -1;
}

/**
 * Deterministically sort every union's members at any nesting depth:
 * members ordered by UTF-16 code units, with `null` then `undefined` last.
 * Leaves truncated types untouched.
 */
export function sortUnionMembers(printed: string): string {
	const tokens = scanTypeTokens(printed);
	if (findTruncationIssues(printed, tokens).length > 0) return printed;

	// Preserve `type Foo<...> = ` prefix
	if (tokens[0]?.text === "type") {
		const eqIdx = findTopLevelToken(tokens, 1, tokens.length, SyntaxKind.EqualsToken);
		if (eqIdx >= 0) {
			const eqTok = tokens[eqIdx]!;
			const lhs = printed.slice(0, eqTok.end);
			const rhs = printed.slice(eqTok.end).trimStart();
			return `${lhs} ${sortUnionMembers(rhs)}`;
		}
	}

	return sortRange(printed, tokens, 0, tokens.length);
}

function sortRange(text: string, tokens: readonly Token[], start: number, end: number): string {
	if (start >= end) return "";
	const rangeStart = tokens[start]!.start;
	const rangeEnd = tokens[end - 1]!.end;

	// If this slice contains top-level `;`, `,`, `:`, `=>` (e.g. object body, params, function sig),
	// recurse inside each sub-segment rather than splitting across them.
	const structSeps = new Set<SyntaxKind>([
		SyntaxKind.SemicolonToken,
		SyntaxKind.CommaToken,
		SyntaxKind.ColonToken,
		SyntaxKind.EqualsGreaterThanToken,
	]);
	const sepPositions: number[] = [];
	{
		const stack: SyntaxKind[] = [];
		for (let i = start; i < end; i++) {
			const kind = tokens[i]!.kind;
			const close = OPEN_TO_CLOSE.get(kind);
			if (close !== undefined) {
				stack.push(close);
				continue;
			}
			if (stack.length > 0 && kind === stack.at(-1)) {
				stack.pop();
				continue;
			}
			if (stack.length === 0 && structSeps.has(kind)) {
				sepPositions.push(i);
			}
		}
	}

	if (sepPositions.length > 0) {
		let out = "";
		let cursorOffset = rangeStart;
		let segStart = start;
		for (const sepIdx of sepPositions) {
			if (sepIdx > segStart) {
				const segEndOffset = tokens[sepIdx - 1]!.end;
				const segStartOffset = tokens[segStart]!.start;
				out += text.slice(cursorOffset, segStartOffset);
				out += sortRange(text, tokens, segStart, sepIdx);
				cursorOffset = segEndOffset;
			}
			segStart = sepIdx + 1;
		}
		if (end > segStart) {
			const segStartOffset = tokens[segStart]!.start;
			out += text.slice(cursorOffset, segStartOffset);
			out += sortRange(text, tokens, segStart, end);
			cursorOffset = rangeEnd;
		}
		out += text.slice(cursorOffset, rangeEnd);
		return out;
	}

	// Check for top-level union (`|`)
	const unionParts = splitTopLevel(tokens, start, end, SyntaxKind.BarToken).filter(
		([s, e]) => s < e,
	);
	if (unionParts.length >= 2) {
		const rendered = unionParts.map(([s, e]) => sortRange(text, tokens, s, e).trim());
		rendered.sort(compareUnionMember);
		return rendered.join(" | ");
	}

	// Recurse inside any nested bracketed groups (`{}`, `()`, `[]`, `<>`)
	let out = "";
	let cursorOffset = rangeStart;
	for (let i = start; i < end; i++) {
		const close = findMatchingClose(tokens, i);
		if (close > i + 1) {
			const openTok = tokens[i]!;
			const innerStart = tokens[i + 1]!.start;
			const innerEnd = tokens[close - 1]!.end;
			out += text.slice(cursorOffset, innerStart);
			out += sortRange(text, tokens, i + 1, close);
			cursorOffset = innerEnd;
			// Ensure we advance past the close token
			void openTok;
			i = close;
		}
	}
	out += text.slice(cursorOffset, rangeEnd);
	return out;
}

function compareUnionMember(left: string, right: string): number {
	const rank = (s: string) => (s === "undefined" ? 2 : s === "null" ? 1 : 0);
	const diff = rank(left) - rank(right);
	if (diff !== 0) return diff;
	return left < right ? -1 : left > right ? 1 : 0;
}

/** Collapse multi-line printed type text onto one clean line while preserving string literals. */
export function singleLine(text: string): string {
	const trimmed = text.trim();
	if (!trimmed.includes("\n") && !trimmed.includes("\r")) return trimmed;
	let out = "";
	let inQuote: string | undefined;
	let pendingSpace = false;

	for (let i = 0; i < trimmed.length; i++) {
		const ch = trimmed[i]!;
		if (inQuote) {
			out += ch;
			if (ch === "\\" && i + 1 < trimmed.length) {
				out += trimmed[++i]!;
			} else if (ch === inQuote) {
				inQuote = undefined;
			}
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			if (pendingSpace) {
				out += " ";
				pendingSpace = false;
			}
			inQuote = ch;
			out += ch;
			continue;
		}
		if (ch === "\n" || ch === "\r" || ch === "\t" || ch === " ") {
			pendingSpace = out.length > 0;
			continue;
		}
		if (pendingSpace) {
			out += " ";
			pendingSpace = false;
		}
		out += ch;
	}
	return out;
}

export function hasAnyLeak(printed: string): boolean {
	return scanTypeTokens(printed).some((tok) => tok.kind === SyntaxKind.AnyKeyword);
}
