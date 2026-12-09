import {
	type CallExpression,
	type Node,
	NodeFlags,
	type SourceFile,
	SyntaxKind,
} from "typescript/unstable/ast";
import {
	isArrowFunction,
	isBindingElement,
	isCallExpression,
	isClassDeclaration,
	isEnumDeclaration,
	isEnumMember,
	isExportAssignment,
	isExportDeclaration,
	isExpressionWithTypeArguments,
	isFunctionDeclaration,
	isFunctionExpression,
	isGetAccessorDeclaration,
	isHeritageClause,
	isIdentifier,
	isImportTypeNode,
	isInterfaceDeclaration,
	isMethodDeclaration,
	isMethodSignatureDeclaration,
	isModuleDeclaration,
	isNumericLiteral,
	isParameterDeclaration,
	isPropertyAccessExpression,
	isPropertyAssignment,
	isPropertyDeclaration,
	isPropertySignatureDeclaration,
	isQualifiedName,
	isSetAccessorDeclaration,
	isShorthandPropertyAssignment,
	isStringLiteral,
	isTypeAliasDeclaration,
	isTypeNode,
	isTypeQueryNode,
	isVariableDeclaration,
	isVariableStatement,
} from "typescript/unstable/ast/is";
import { SymbolNotFoundError } from "../errors.ts";
import type { HoverAlternative } from "../schema.ts";
import { lineStarts, positionAt } from "./lines.ts";

export const MAX_ALTERNATIVES = 10;
const MAX_LISTED = 20;

export function getLineAndColumn(
	sourceFile: SourceFile,
	starts: readonly number[],
	node: Node,
): { readonly line: number; readonly column: number } {
	const pos = positionAt(starts, node.getStart(sourceFile));
	return { line: pos.line + 1, column: pos.character + 1 };
}

export function getSymbolKind(node: Node): string {
	switch (node.kind) {
		case SyntaxKind.FunctionDeclaration:
		case SyntaxKind.FunctionExpression:
		case SyntaxKind.ArrowFunction:
			return "function";
		case SyntaxKind.MethodDeclaration:
		case SyntaxKind.MethodSignature:
			return "method";
		case SyntaxKind.Constructor:
			return "constructor";
		case SyntaxKind.VariableDeclaration:
			return variableKind(node);
		case SyntaxKind.Parameter:
			return "parameter";
		case SyntaxKind.PropertyDeclaration:
		case SyntaxKind.PropertySignature:
		case SyntaxKind.PropertyAssignment:
		case SyntaxKind.ShorthandPropertyAssignment:
		case SyntaxKind.PropertyAccessExpression:
			return "property";
		case SyntaxKind.CallExpression:
			return "call";
		case SyntaxKind.TypeAliasDeclaration:
			return "type";
		case SyntaxKind.InterfaceDeclaration:
			return "interface";
		case SyntaxKind.ClassDeclaration:
		case SyntaxKind.ClassExpression:
			return "class";
		case SyntaxKind.EnumDeclaration:
			return "enum";
		case SyntaxKind.EnumMember:
			return "enum member";
		case SyntaxKind.GetAccessor:
		case SyntaxKind.SetAccessor:
			return "accessor";
		case SyntaxKind.ModuleDeclaration:
			return "namespace";
		case SyntaxKind.TypeParameter:
			return "type parameter";
		case SyntaxKind.BindingElement: {
			let root: Node = node;
			while (
				root.kind === SyntaxKind.BindingElement ||
				root.kind === SyntaxKind.ObjectBindingPattern ||
				root.kind === SyntaxKind.ArrayBindingPattern
			) {
				if (!root.parent || root.parent === root) break;
				root = root.parent;
			}
			return root.kind === SyntaxKind.Parameter
				? "parameter"
				: root.kind === SyntaxKind.VariableDeclaration
					? variableKind(root)
					: "const";
		}
		case SyntaxKind.Identifier:
			return "identifier";
		default:
			return "symbol";
	}
}

function variableKind(declaration: Node): string {
	const list = declaration.parent;
	const flags = list && list.kind === SyntaxKind.VariableDeclarationList ? list.flags & 7 : 0;
	switch (flags) {
		case NodeFlags.Const:
			return "const";
		case NodeFlags.Let:
			return "let";
		case NodeFlags.Using:
			return "using";
		case NodeFlags.AwaitUsing:
			return "await using";
		default:
			return "var";
	}
}

export function nodeName(node: Node): Node | undefined {
	return (node as Node & { readonly name?: Node }).name;
}

export function nodeNameText(node: Node | undefined): string | undefined {
	if (!node) return undefined;
	if (isIdentifier(node)) return node.text;
	if (isStringLiteral(node) || isNumericLiteral(node)) return node.text;
	if (isCallExpression(node)) {
		if (isIdentifier(node.expression)) return node.expression.text;
		if (isPropertyAccessExpression(node.expression)) return node.expression.name.text;
	}
	if (isPropertyAccessExpression(node)) return node.name.text;
	const name = nodeName(node);
	if (name && (isIdentifier(name) || isStringLiteral(name) || isNumericLiteral(name))) {
		return name.text;
	}
	return undefined;
}

export function getNameNode(node: Node): Node {
	if (isCallExpression(node)) {
		if (isPropertyAccessExpression(node.expression)) return node.expression.name;
		return node.expression;
	}
	if (isPropertyAccessExpression(node)) return node.name;
	const name = nodeName(node);
	return name ?? node;
}

export function tokenAtPosition(sourceFile: SourceFile, position: number): Node | undefined {
	let found: Node | undefined;
	const visit = (node: Node): void => {
		if (position < node.getStart(sourceFile) || position >= node.getEnd()) return;
		found = node;
		node.forEachChild(visit);
	};
	visit(sourceFile);
	return found;
}

export function isSupportedDeclaration(node: Node): boolean {
	return (
		isVariableDeclaration(node) ||
		isFunctionDeclaration(node) ||
		isMethodDeclaration(node) ||
		isMethodSignatureDeclaration(node) ||
		isPropertyDeclaration(node) ||
		isPropertySignatureDeclaration(node) ||
		isPropertyAssignment(node) ||
		isShorthandPropertyAssignment(node) ||
		isParameterDeclaration(node) ||
		isBindingElement(node) ||
		isTypeAliasDeclaration(node) ||
		isInterfaceDeclaration(node) ||
		isClassDeclaration(node) ||
		isEnumDeclaration(node) ||
		isEnumMember(node) ||
		isGetAccessorDeclaration(node) ||
		isSetAccessorDeclaration(node) ||
		isModuleDeclaration(node)
	);
}

/**
 * Find the semantic node at `position`:
 * - declaration if cursor is on its name token
 * - call expression if cursor is on its callee identifier/property name
 * - property access if cursor is on the property name
 * - otherwise innermost token
 */
export function findNodeAtPosition(sourceFile: SourceFile, position: number): Node | undefined {
	const found = tokenAtPosition(sourceFile, position);
	if (!found) return undefined;

	for (
		let current: Node | undefined = found;
		current && current !== sourceFile;
		current = current.parent
	) {
		if (isSupportedDeclaration(current)) {
			const name = nodeName(current);
			if (name && position >= name.getStart(sourceFile) && position < name.getEnd()) {
				return current;
			}
		}
		if (isCallExpression(current)) {
			const callee = isPropertyAccessExpression(current.expression)
				? current.expression.name
				: current.expression;
			if (position >= callee.getStart(sourceFile) && position < callee.getEnd()) {
				return current;
			}
		}
		if (isPropertyAccessExpression(current)) {
			if (
				position >= current.name.getStart(sourceFile) &&
				position < current.name.getEnd() &&
				!(
					current.parent &&
					isCallExpression(current.parent) &&
					current.parent.expression === current
				)
			) {
				return current;
			}
		}
	}
	return found;
}

export function enclosingCall(node: Node | undefined): CallExpression | undefined {
	for (let current = node; current; current = current.parent) {
		if (isCallExpression(current)) return current;
		if (!current.parent || current.parent === current) return undefined;
	}
	return undefined;
}

/** Whether `name` refers to a type in a type position (interface/type alias reference). */
export function isTypeReferenceName(name: Node): boolean {
	if (!isIdentifier(name)) return false;
	let node: Node = name;
	const { parent } = node;
	if (
		parent &&
		((isQualifiedName(parent) && parent.right === node) ||
			(isPropertyAccessExpression(parent) && parent.name === node))
	) {
		node = parent;
	}
	const container = node.parent;
	if (!container || isTypeQueryNode(container)) return false;
	if (isImportTypeNode(container)) return !container.isTypeOf;
	if (isExpressionWithTypeArguments(container)) {
		const clause = container.parent;
		return (
			clause !== undefined &&
			isHeritageClause(clause) &&
			!(
				clause.token === SyntaxKind.ExtendsKeyword &&
				(clause.parent.kind === SyntaxKind.ClassDeclaration ||
					clause.parent.kind === SyntaxKind.ClassExpression)
			)
		);
	}
	return isTypeNode(container);
}

function isNamedDeclaration(node: Node, name: string): boolean {
	if (!isSupportedDeclaration(node)) return false;
	const n = nodeName(node);
	if (!n) return false;
	if (n.kind === SyntaxKind.ObjectBindingPattern || n.kind === SyntaxKind.ArrayBindingPattern) {
		return false;
	}
	return nodeNameText(n) === name;
}

export function findDeclarationsByName(sourceFile: SourceFile, name: string): Node[] {
	const found: Node[] = [];
	const visit = (node: Node): void => {
		if (isNamedDeclaration(node, name)) found.push(node);
		node.forEachChild(visit);
	};
	visit(sourceFile);
	return found;
}

function isPrimaryDeclaration(node: Node): boolean {
	return (
		isFunctionDeclaration(node) ||
		isVariableDeclaration(node) ||
		isTypeAliasDeclaration(node) ||
		isInterfaceDeclaration(node) ||
		isClassDeclaration(node) ||
		isEnumDeclaration(node) ||
		isMethodDeclaration(node) ||
		isMethodSignatureDeclaration(node)
	);
}

function sameSymbolDeclaration(left: Node, right: Node): boolean {
	if (left.parent !== right.parent) return false;
	const kind = mergeableKind(left);
	return kind !== undefined && kind === mergeableKind(right);
}

function mergeableKind(node: Node): string | undefined {
	if (isFunctionDeclaration(node)) return "function";
	if (isMethodDeclaration(node) || isMethodSignatureDeclaration(node)) return "method";
	if (isInterfaceDeclaration(node)) return "interface";
	if (isModuleDeclaration(node)) return "namespace";
	if (isEnumDeclaration(node)) return "enum";
	return undefined;
}

export interface NameLookupResult {
	readonly node: Node;
	readonly alternatives?: HoverAlternative[];
}

export type CandidateProvider = readonly string[] | (() => readonly string[] | undefined);

/**
 * Look up a symbol by name (and optional 1-based line hint) in a TS7 `SourceFile`.
 * Prefers declarations over usages; when `line` targets a usage site (e.g. narrowed variable
 * or call), matches that usage on `line`.
 */
export function lookupName(
	sourceFile: SourceFile,
	name: string,
	line: number | undefined,
	displayFile: string,
	candidates?: CandidateProvider,
): NameLookupResult {
	const starts = lineStarts(sourceFile.text);
	const declarations = findDeclarationsByName(sourceFile, name);

	if (line === undefined) {
		const primary = declarations.find(isPrimaryDeclaration) ?? declarations[0];
		if (!primary) {
			throw buildNameNotFoundError(
				sourceFile,
				starts,
				name,
				undefined,
				displayFile,
				candidates,
			);
		}
		const pickedName = getNameNode(primary);
		const alts = declarations
			.filter(
				(decl) =>
					decl !== primary &&
					getNameNode(decl) !== pickedName &&
					!sameSymbolDeclaration(decl, primary),
			)
			.slice(0, MAX_ALTERNATIVES)
			.map((decl) => {
				const loc = getLineAndColumn(sourceFile, starts, getNameNode(decl));
				const kind = getSymbolKind(decl);
				return {
					line: loc.line,
					column: loc.column,
					...(kind === "symbol" || kind === "identifier" ? {} : { kind }),
				};
			});
		return alts.length > 0 ? { node: primary, alternatives: alts } : { node: primary };
	}

	// Line hint given: check declarations on that line first
	const declOnLine = declarations.find(
		(decl) => getLineAndColumn(sourceFile, starts, getNameNode(decl)).line === line,
	);
	if (declOnLine) return { node: declOnLine };

	// Otherwise check call expressions or identifier usages on that line
	let callOnLine: Node | undefined;
	let identOnLine: Node | undefined;
	const visitUsage = (node: Node): void => {
		if (callOnLine) return;
		if (isCallExpression(node)) {
			const callee = isPropertyAccessExpression(node.expression)
				? node.expression.name
				: node.expression;
			if (
				isIdentifier(callee) &&
				callee.text === name &&
				getLineAndColumn(sourceFile, starts, callee).line === line
			) {
				callOnLine = node;
				return;
			}
		}
		if (!identOnLine && isIdentifier(node) && node.text === name) {
			if (getLineAndColumn(sourceFile, starts, node).line === line) {
				identOnLine =
					node.parent &&
					isPropertyAccessExpression(node.parent) &&
					node.parent.name === node
						? node.parent
						: node;
			}
		}
		node.forEachChild(visitUsage);
	};
	visitUsage(sourceFile);

	const picked = callOnLine ?? identOnLine;
	if (picked) return { node: picked };

	throw buildNameNotFoundError(sourceFile, starts, name, line, displayFile, candidates);
}

function buildNameNotFoundError(
	sourceFile: SourceFile,
	starts: readonly number[],
	name: string,
	line: number | undefined,
	displayFile: string,
	candidates?: CandidateProvider,
): SymbolNotFoundError {
	const lineInfo = line !== undefined ? ` at line ${line}` : "";
	const message = `No symbol named "${name}"${lineInfo} found in ${displayFile}.`;

	if (line !== undefined) {
		const declaredAt = findDeclarationsByName(sourceFile, name).map((decl) => {
			const loc = getLineAndColumn(sourceFile, starts, getNameNode(decl));
			const kind = getSymbolKind(decl);
			return {
				line: loc.line,
				column: loc.column,
				...(kind === "symbol" || kind === "identifier" ? {} : { kind }),
			};
		});
		if (declaredAt.length > 0) {
			const lines = [...new Set(declaredAt.map((d) => d.line))].slice(0, MAX_LISTED);
			return new SymbolNotFoundError({
				file: displayFile,
				query: name,
				line,
				message,
				declaredAt: declaredAt.slice(0, MAX_LISTED),
				hint: `"${name}" is declared on ${lines.length === 1 ? "line" : "lines"} ${lines.join(", ")}; pass one of those lines or omit the line.`,
			});
		}
	}

	const resolvedCandidates = typeof candidates === "function" ? candidates() : candidates;
	return new SymbolNotFoundError({
		file: displayFile,
		query: name,
		...(line !== undefined ? { line } : {}),
		message,
		...(resolvedCandidates?.length ? { candidates: resolvedCandidates } : {}),
		hint: resolvedCandidates?.length
			? "Pass one of the candidate names, or use <file>:<line>:<text> copied from the source."
			: `Check the symbol spelling or inspect the file's exports with \`typeprobe audit ${displayFile}\`.`,
	});
}

export interface AuditableDeclaration {
	readonly name: string;
	readonly kind: string;
	readonly exported: boolean;
	readonly node: Node;
	readonly nameNode: Node;
	readonly line: number;
	readonly column: number;
	readonly position: number;
}

function hasExportModifier(node: Node): boolean {
	const modifiers = (node as Node & { readonly modifiers?: readonly Node[] }).modifiers;
	if (!modifiers) return false;
	return modifiers.some((m) => m.kind === SyntaxKind.ExportKeyword);
}

function hasDefaultModifier(node: Node): boolean {
	const modifiers = (node as Node & { readonly modifiers?: readonly Node[] }).modifiers;
	if (!modifiers) return false;
	return modifiers.some((m) => m.kind === SyntaxKind.DefaultKeyword);
}

/**
 * Enumerate top-level declarations in a file for `audit` and `diff`.
 * When `includeAll` is false, returns only exported declarations (including
 * declarations referenced by `export { foo }` and `export default`).
 * Deduplicates merged/overloaded declarations (e.g. function overloads keep the
 * first signature or implementation cleanly).
 */
export function collectAuditableDeclarations(
	sourceFile: SourceFile,
	includeAll: boolean,
): AuditableDeclaration[] {
	const starts = lineStarts(sourceFile.text);

	// First pass: collect names exported via `export { a, b as c }` (local, non-module-specifier)
	const reExportedLocals = new Map<string, string>(); // localName -> exportedName
	for (const stmt of sourceFile.statements) {
		if (isExportDeclaration(stmt) && !stmt.moduleSpecifier && stmt.exportClause) {
			const elements = (
				stmt.exportClause as Node & {
					readonly elements?: readonly {
						readonly name: { readonly text: string };
						readonly propertyName?: { readonly text: string };
					}[];
				}
			).elements;
			if (elements) {
				for (const el of elements) {
					const local = el.propertyName?.text ?? el.name.text;
					reExportedLocals.set(local, el.name.text);
				}
			}
		}
	}

	const entries: AuditableDeclaration[] = [];
	const seenKey = new Set<string>();

	const pushDecl = (node: Node, rawName: string, exported: boolean, nameToken: Node): void => {
		if (!includeAll && !exported) return;
		const key = `${rawName}\0${mergeableKind(node) ?? node.kind}`;
		// Skip duplicate function overloads / merged declarations of the same symbol
		if (seenKey.has(key) && mergeableKind(node) !== undefined) return;
		seenKey.add(key);

		const pos = nameToken.getStart(sourceFile);
		const loc = positionAt(starts, pos);
		entries.push({
			name: rawName,
			kind: getSymbolKind(node),
			exported,
			node,
			nameNode: nameToken,
			line: loc.line + 1,
			column: loc.character + 1,
			position: pos,
		});
	};

	for (const stmt of sourceFile.statements) {
		if (isVariableStatement(stmt)) {
			const stmtExported = hasExportModifier(stmt);
			for (const decl of stmt.declarationList.declarations) {
				if (isIdentifier(decl.name)) {
					const exportedName = reExportedLocals.get(decl.name.text);
					const exported = stmtExported || exportedName !== undefined;
					pushDecl(decl, exportedName ?? decl.name.text, exported, decl.name);
				}
			}
			continue;
		}
		if (
			isFunctionDeclaration(stmt) ||
			isClassDeclaration(stmt) ||
			isInterfaceDeclaration(stmt) ||
			isTypeAliasDeclaration(stmt) ||
			isEnumDeclaration(stmt) ||
			isModuleDeclaration(stmt)
		) {
			const stmtExported = hasExportModifier(stmt);
			const isDef = hasDefaultModifier(stmt);
			const declName = nodeName(stmt);
			if (declName && isIdentifier(declName)) {
				const exportedName = reExportedLocals.get(declName.text);
				const exported = stmtExported || exportedName !== undefined;
				pushDecl(stmt, exportedName ?? declName.text, exported, declName);
			} else if (isDef && stmtExported) {
				pushDecl(stmt, "default", true, stmt);
			}
			continue;
		}
		if (isExportAssignment(stmt) && !stmt.isExportEquals) {
			const expr = stmt.expression;
			const target = isIdentifier(expr) ? expr : stmt;
			pushDecl(expr, "default", true, target);
		}
	}

	return entries;
}

export function isArrowOrFnExpr(node: Node | undefined): boolean {
	return node !== undefined && (isArrowFunction(node) || isFunctionExpression(node));
}
