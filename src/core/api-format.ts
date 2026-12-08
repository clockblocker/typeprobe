import path from "node:path";
import {
	type ClassDeclaration,
	type InterfaceDeclaration,
	type Node,
	type SourceFile,
	SyntaxKind,
	type TypeAliasDeclaration,
} from "typescript/unstable/ast";
import {
	isCallSignatureDeclaration,
	isClassDeclaration,
	isConstructorDeclaration,
	isConstructSignatureDeclaration,
	isEnumDeclaration,
	isFunctionDeclaration,
	isGetAccessorDeclaration,
	isIndexSignatureDeclaration,
	isInterfaceDeclaration,
	isMethodDeclaration,
	isMethodSignatureDeclaration,
	isModuleDeclaration,
	isPrivateIdentifier,
	isPropertyDeclaration,
	isPropertySignatureDeclaration,
	isSetAccessorDeclaration,
	isTypeAliasDeclaration,
	isTypeLiteralNode,
} from "typescript/unstable/ast/is";
import {
	NodeBuilderFlags,
	type Project,
	SignatureKind,
	SymbolFlags,
	type Symbol as TsSymbol,
	type Type,
} from "typescript/unstable/async";
import type { ApiExport } from "../schema.ts";
import { lineStarts, positionAt } from "./lines.ts";
import { nodeNameText } from "./ts7-ast.ts";
import { singleLine } from "./type-analysis.ts";

const OVERLOAD_COLLAPSE_THRESHOLD = 3;
const OVERLOAD_PREVIEW_COUNT = 2;

export interface FormatApiExportOptions {
	readonly displayName?: string;
	readonly full: boolean;
	readonly targeted?: boolean;
	readonly includeDocs: boolean;
	readonly inherited: boolean;
	readonly expandAllOverloads: boolean;
	readonly memberGrep?: string;
	readonly sourceFileCache: Map<string, SourceFile | undefined>;
	readonly baseDir: string;
}

function makeGrepMatcher(pattern: string): (text: string) => boolean {
	try {
		const re = new RegExp(pattern, "i");
		return (text) => re.test(text);
	} catch {
		const lower = pattern.toLowerCase();
		return (text) => text.toLowerCase().includes(lower);
	}
}

interface ResolvedDecl {
	readonly node: Node;
	readonly sf: SourceFile;
	readonly filePath: string;
}

function sliceNodeText(sf: SourceFile, node: Node): string {
	return singleLine(sf.text.slice(node.getStart(sf), node.getEnd()));
}

function stripTrailingSemi(text: string): string {
	return text.replace(/;\s*$/, "").trim();
}

function formatRelLocation(filePath: string, sf: SourceFile, node: Node, baseDir: string): string {
	const starts = lineStarts(sf.text);
	const line = positionAt(starts, node.getStart(sf)).line + 1;
	const rel = path.relative(baseDir, filePath).replace(/\\/g, "/");
	const display =
		rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : filePath.replace(/\\/g, "/");
	return `${display}:${line}`;
}

async function getCachedSourceFile(
	project: Project,
	cache: Map<string, SourceFile | undefined>,
	filePath: string,
): Promise<SourceFile | undefined> {
	if (cache.has(filePath)) return cache.get(filePath);
	const sf = await project.program.getSourceFile(filePath);
	cache.set(filePath, sf);
	return sf;
}

async function formatCallSignature(
	project: Project,
	signature: Awaited<ReturnType<Project["checker"]["getSignaturesOfType"]>>[number],
	flags: number,
): Promise<string> {
	const decl = await project.checker.signatureToSignatureDeclaration(
		signature,
		SyntaxKind.CallSignature,
		undefined,
		flags,
	);
	if (!decl) return "";
	return stripTrailingSemi(singleLine(await project.emitter.printNode(decl)));
}

function collapseOverloadedTypeLiteral(sf: SourceFile, node: Node): string | undefined {
	if (!isTypeLiteralNode(node)) return undefined;
	const callSigs = node.members.filter(isCallSignatureDeclaration);
	if (callSigs.length <= OVERLOAD_COLLAPSE_THRESHOLD) return undefined;
	if (callSigs.length !== node.members.length) return undefined;
	const head = callSigs
		.slice(0, OVERLOAD_PREVIEW_COUNT)
		.map((s) => stripTrailingSemi(sliceNodeText(sf, s)));
	const more = callSigs.length - OVERLOAD_PREVIEW_COUNT;
	return `{ ${head.join("; ")}; /* +${more} more overloads */ }`;
}

function formatAstInterfaceHeader(
	name: string,
	decls: readonly { readonly node: InterfaceDeclaration; readonly sf: SourceFile }[],
): string {
	const withParams = decls.find((d) => (d.node.typeParameters?.length ?? 0) > 0) ?? decls[0]!;
	const tp = withParams.node.typeParameters?.length
		? `<${withParams.node.typeParameters.map((p) => sliceNodeText(withParams.sf, p)).join(", ")}>`
		: "";

	const extendsTypes: string[] = [];
	const seenExtends = new Set<string>();
	for (const { node, sf } of decls) {
		for (const clause of node.heritageClauses ?? []) {
			for (const t of clause.types) {
				const text = sliceNodeText(sf, t);
				if (!seenExtends.has(text)) {
					seenExtends.add(text);
					extendsTypes.push(text);
				}
			}
		}
	}
	const heritage = extendsTypes.length > 0 ? ` extends ${extendsTypes.join(", ")}` : "";
	return `interface ${name}${tp}${heritage}`;
}

function formatOwnInterfaceMembers(
	decls: readonly { readonly node: InterfaceDeclaration; readonly sf: SourceFile }[],
	options: {
		readonly maxMembers: number;
		readonly expandAllOverloads: boolean;
		readonly memberGrep?: string;
	},
): string {
	// Group repeated method/call signatures so >3 overloads collapse cleanly
	type Group =
		| { readonly kind: "single"; readonly text: string }
		| { readonly kind: "overloaded"; readonly texts: string[] };

	const groups: Group[] = [];
	const methodGroups = new Map<
		string,
		{ readonly kind: "overloaded"; readonly texts: string[] }
	>();

	for (const { node, sf } of decls) {
		for (const member of node.members) {
			if (isMethodSignatureDeclaration(member)) {
				const mName = nodeNameText(member.name) ?? sliceNodeText(sf, member.name);
				const text = stripTrailingSemi(sliceNodeText(sf, member));
				let grp = methodGroups.get(`m:${mName}`);
				if (!grp) {
					grp = { kind: "overloaded", texts: [] };
					methodGroups.set(`m:${mName}`, grp);
					groups.push(grp);
				}
				grp.texts.push(text);
				continue;
			}
			if (isCallSignatureDeclaration(member)) {
				const text = stripTrailingSemi(sliceNodeText(sf, member));
				let grp = methodGroups.get("call:");
				if (!grp) {
					grp = { kind: "overloaded", texts: [] };
					methodGroups.set("call:", grp);
					groups.push(grp);
				}
				grp.texts.push(text);
				continue;
			}
			if (isConstructSignatureDeclaration(member)) {
				const text = stripTrailingSemi(sliceNodeText(sf, member));
				let grp = methodGroups.get("new:");
				if (!grp) {
					grp = { kind: "overloaded", texts: [] };
					methodGroups.set("new:", grp);
					groups.push(grp);
				}
				grp.texts.push(text);
				continue;
			}
			if (isPropertySignatureDeclaration(member) && member.type) {
				const collapsed = collapseOverloadedTypeLiteral(sf, member.type);
				if (collapsed && !options.expandAllOverloads) {
					const mods = member.modifiers?.map((m) => sliceNodeText(sf, m)).join(" ");
					const prefix = mods ? `${mods} ` : "";
					const q = member.postfixToken ? "?" : "";
					groups.push({
						kind: "single",
						text: `${prefix}${sliceNodeText(sf, member.name)}${q}: ${collapsed}`,
					});
					continue;
				}
			}
			groups.push({ kind: "single", text: stripTrailingSemi(sliceNodeText(sf, member)) });
		}
	}

	const rendered: string[] = [];
	for (const grp of groups) {
		if (grp.kind === "single") {
			rendered.push(grp.text);
		} else if (grp.texts.length > OVERLOAD_COLLAPSE_THRESHOLD && !options.expandAllOverloads) {
			for (const t of grp.texts.slice(0, OVERLOAD_PREVIEW_COUNT)) rendered.push(t);
			rendered.push(`/* +${grp.texts.length - OVERLOAD_PREVIEW_COUNT} more overloads */`);
		} else {
			for (const t of grp.texts) rendered.push(t);
		}
	}

	if (rendered.length === 0) return "{}";
	if (options.memberGrep) {
		const matcher = makeGrepMatcher(options.memberGrep);
		const total = rendered.length;
		const filtered = rendered.filter((entry) => matcher(entry));
		if (filtered.length === 0) {
			return `{ /* 0/${total} members matching /${options.memberGrep}/ */ }`;
		}
		const capped =
			options.maxMembers > 0 && filtered.length > options.maxMembers
				? [
						...filtered.slice(0, options.maxMembers),
						`... ${filtered.length - options.maxMembers} more matching ...`,
					]
				: filtered;
		return `{ ${capped.join("; ")}; /* ${filtered.length}/${total} members matching /${options.memberGrep}/ */ }`;
	}
	if (options.maxMembers > 0 && rendered.length > options.maxMembers) {
		const head = rendered.slice(0, options.maxMembers);
		head.push(`... ${rendered.length - options.maxMembers} more; pass --grep <re> or --full`);
		return `{ ${head.join("; ")} }`;
	}
	return `{ ${rendered.join("; ")} }`;
}

function isPrivateMember(node: Node): boolean {
	const name = (node as Node & { readonly name?: Node }).name;
	if (name && isPrivateIdentifier(name)) return true;
	const mods = (node as Node & { readonly modifiers?: readonly Node[] }).modifiers;
	if (mods?.some((m) => m.kind === SyntaxKind.PrivateKeyword)) return true;
	return false;
}

async function formatAstClassHeader(
	project: Project,
	name: string,
	decl: { readonly node: ClassDeclaration; readonly sf: SourceFile },
	declType: Type | undefined,
	flags: number,
): Promise<string> {
	const { node, sf } = decl;
	const tp = node.typeParameters?.length
		? `<${node.typeParameters.map((p) => sliceNodeText(sf, p)).join(", ")}>`
		: "";

	let extendsStr = "";
	let implementsStr = "";
	for (const clause of node.heritageClauses ?? []) {
		if (clause.token === SyntaxKind.ExtendsKeyword) {
			const texts = clause.types.map((t) => sliceNodeText(sf, t));
			// If extends uses a factory call like `Context.Service<...>()("id")`, prefer checker's resolved base type
			const hasCallExpr = texts.some((t) => t.includes("("));
			if (hasCallExpr && declType?.isClassOrInterface()) {
				const bases = await project.checker.getBaseTypes(declType);
				if (bases.length > 0) {
					const resolvedBases = await Promise.all(
						bases.map(async (b) =>
							singleLine(await project.checker.typeToString(b, undefined, flags)),
						),
					);
					extendsStr = ` extends ${resolvedBases.join(", ")}`;
					continue;
				}
			}
			if (texts.length > 0) extendsStr = ` extends ${texts.join(", ")}`;
		} else if (clause.token === SyntaxKind.ImplementsKeyword) {
			const texts = clause.types.map((t) => sliceNodeText(sf, t));
			if (texts.length > 0) implementsStr = ` implements ${texts.join(", ")}`;
		}
	}

	return `class ${name}${tp}${extendsStr}${implementsStr}`;
}

function formatOwnClassMembers(
	decl: { readonly node: ClassDeclaration; readonly sf: SourceFile },
	options: {
		readonly maxMembers: number;
		readonly expandAllOverloads: boolean;
		readonly memberGrep?: string;
	},
): string {
	const { node, sf } = decl;
	const methodGroups = new Map<string, string[]>();
	const order: Array<{ readonly key?: string; readonly text?: string }> = [];

	for (const member of node.members) {
		if (isPrivateMember(member)) continue;

		if (isConstructorDeclaration(member)) {
			const params = member.parameters.map((p) => sliceNodeText(sf, p)).join(", ");
			const text = `constructor(${params})`;
			let list = methodGroups.get("ctor:");
			if (!list) {
				list = [];
				methodGroups.set("ctor:", list);
				order.push({ key: "ctor:" });
			}
			list.push(text);
			continue;
		}
		if (isMethodDeclaration(member)) {
			const mName = nodeNameText(member.name) ?? sliceNodeText(sf, member.name);
			const mods = member.modifiers
				?.filter(
					(m) =>
						m.kind === SyntaxKind.StaticKeyword || m.kind === SyntaxKind.AsyncKeyword,
				)
				.map((m) => sliceNodeText(sf, m))
				.join(" ");
			const prefix = mods ? `${mods} ` : "";
			const tp = member.typeParameters?.length
				? `<${member.typeParameters.map((p) => sliceNodeText(sf, p)).join(", ")}>`
				: "";
			const params = member.parameters.map((p) => sliceNodeText(sf, p)).join(", ");
			const ret = member.type ? `: ${sliceNodeText(sf, member.type)}` : "";
			const text = `${prefix}${mName}${tp}(${params})${ret}`;
			let list = methodGroups.get(`m:${mName}`);
			if (!list) {
				list = [];
				methodGroups.set(`m:${mName}`, list);
				order.push({ key: `m:${mName}` });
			}
			list.push(text);
			continue;
		}
		if (
			isPropertyDeclaration(member) ||
			isGetAccessorDeclaration(member) ||
			isSetAccessorDeclaration(member) ||
			isIndexSignatureDeclaration(member)
		) {
			// For property/accessor declarations, omit initializer/body so output stays signature-only
			if (isPropertyDeclaration(member)) {
				const mods = member.modifiers
					?.filter(
						(m) =>
							m.kind === SyntaxKind.StaticKeyword ||
							m.kind === SyntaxKind.ReadonlyKeyword,
					)
					.map((m) => sliceNodeText(sf, m))
					.join(" ");
				const prefix = mods ? `${mods} ` : "";
				const q = member.postfixToken ? "?" : "";
				const ty = member.type ? `: ${sliceNodeText(sf, member.type)}` : "";
				order.push({ text: `${prefix}${sliceNodeText(sf, member.name)}${q}${ty}` });
			} else if (isIndexSignatureDeclaration(member)) {
				order.push({ text: stripTrailingSemi(sliceNodeText(sf, member)) });
			} else {
				const prefix = isGetAccessorDeclaration(member) ? "get " : "set ";
				const params = member.parameters.map((p) => sliceNodeText(sf, p)).join(", ");
				const ret = member.type ? `: ${sliceNodeText(sf, member.type)}` : "";
				order.push({ text: `${prefix}${sliceNodeText(sf, member.name)}(${params})${ret}` });
			}
		}
	}

	const rendered: string[] = [];
	for (const item of order) {
		if (item.text !== undefined) {
			rendered.push(item.text);
		} else if (item.key !== undefined) {
			const list = methodGroups.get(item.key) ?? [];
			if (list.length > OVERLOAD_COLLAPSE_THRESHOLD && !options.expandAllOverloads) {
				for (const t of list.slice(0, OVERLOAD_PREVIEW_COUNT)) rendered.push(t);
				rendered.push(`/* +${list.length - OVERLOAD_PREVIEW_COUNT} more overloads */`);
			} else {
				for (const t of list) rendered.push(t);
			}
		}
	}

	if (rendered.length === 0) return "";
	if (options.memberGrep) {
		const matcher = makeGrepMatcher(options.memberGrep);
		const total = rendered.length;
		const filtered = rendered.filter((entry) => matcher(entry));
		if (filtered.length === 0) {
			return ` { /* 0/${total} members matching /${options.memberGrep}/ */ }`;
		}
		const capped =
			options.maxMembers > 0 && filtered.length > options.maxMembers
				? [
						...filtered.slice(0, options.maxMembers),
						`... ${filtered.length - options.maxMembers} more matching ...`,
					]
				: filtered;
		return ` { ${capped.join("; ")}; /* ${filtered.length}/${total} members matching /${options.memberGrep}/ */ }`;
	}
	if (options.maxMembers > 0 && rendered.length > options.maxMembers) {
		const head = rendered.slice(0, options.maxMembers);
		head.push(`... ${rendered.length - options.maxMembers} more; pass --grep <re> or --full`);
		return ` { ${head.join("; ")} }`;
	}
	return ` { ${rendered.join("; ")} }`;
}

async function formatInheritedMembers(
	project: Project,
	declType: Type,
	flags: number,
	options: {
		readonly maxProps: number;
		readonly expandAllOverloads: boolean;
		readonly memberGrep?: string;
	},
): Promise<string> {
	const { checker } = project;
	const props = await checker.getPropertiesOfType(declType);
	const indexInfos = await checker.getIndexInfosOfType(declType);
	const callSigs = await checker.getSignaturesOfType(declType, SignatureKind.Call);

	const members: string[] = [];
	for (const idx of indexInfos) {
		const ro = idx.isReadonly ? "readonly " : "";
		const k = singleLine(await checker.typeToString(idx.keyType, undefined, flags));
		const v = singleLine(await checker.typeToString(idx.valueType, undefined, flags));
		members.push(`${ro}[key: ${k}]: ${v}`);
	}

	if (callSigs.length > OVERLOAD_COLLAPSE_THRESHOLD && !options.expandAllOverloads) {
		for (const sig of callSigs.slice(0, OVERLOAD_PREVIEW_COUNT)) {
			members.push(await formatCallSignature(project, sig, flags));
		}
		members.push(`/* +${callSigs.length - OVERLOAD_PREVIEW_COUNT} more overloads */`);
	} else {
		for (const sig of callSigs) {
			members.push(await formatCallSignature(project, sig, flags));
		}
	}

	const matcher = options.memberGrep ? makeGrepMatcher(options.memberGrep) : undefined;
	const matchingProps = matcher
		? props.filter((p) => matcher(p.name.replace(/^__@([^@]+)@\d+$/, "[$1]")))
		: props;
	const limit =
		options.maxProps > 0
			? Math.min(matchingProps.length, options.maxProps)
			: matchingProps.length;
	for (let i = 0; i < limit; i++) {
		const prop = matchingProps[i]!;
		const propType = await checker.getTypeOfSymbol(prop);
		const optional = (prop.flags & SymbolFlags.Optional) !== 0 ? "?" : "";
		let readonlyPrefix = "";
		const decl = await prop.valueDeclaration?.resolve();
		if (decl) {
			const mods = (decl as Node & { readonly modifiers?: readonly Node[] }).modifiers;
			if (mods?.some((m) => m.kind === SyntaxKind.ReadonlyKeyword)) {
				readonlyPrefix = "readonly ";
			}
		}

		let typeStr = "unknown";
		if (propType) {
			const propCalls = await checker.getSignaturesOfType(propType, SignatureKind.Call);
			const propOwnProps = await checker.getPropertiesOfType(propType);
			if (
				propCalls.length > OVERLOAD_COLLAPSE_THRESHOLD &&
				propOwnProps.length === 0 &&
				!options.expandAllOverloads
			) {
				const head = await Promise.all(
					propCalls
						.slice(0, OVERLOAD_PREVIEW_COUNT)
						.map((s) => formatCallSignature(project, s, flags)),
				);
				typeStr = `{ ${head.join("; ")}; /* +${propCalls.length - OVERLOAD_PREVIEW_COUNT} more overloads */ }`;
			} else {
				typeStr = singleLine(await checker.typeToString(propType, undefined, flags));
			}
		}

		const propName = prop.name.replace(/^__@([^@]+)@\d+$/, "[$1]");
		members.push(`${readonlyPrefix}${propName}${optional}: ${typeStr}`);
	}
	if (matcher) {
		const total = props.length;
		const filtered = members.filter((entry) => matcher(entry));
		if (filtered.length === 0) {
			return `{ /* 0/${total} members matching /${options.memberGrep}/ */ }`;
		}
		if (matchingProps.length > limit) {
			filtered.push(`... ${matchingProps.length - limit} more matching ...`);
		}
		return `{ ${filtered.join("; ")}; /* ${matchingProps.length}/${total} members matching /${options.memberGrep}/ */ }`;
	}
	if (matchingProps.length > limit) {
		members.push(`... ${matchingProps.length - limit} more; pass --grep <re> or --full`);
	}
	return members.length === 0 ? "{}" : `{ ${members.join("; ")} }`;
}

function shortExportKind(flags: SymbolFlags): string {
	if (flags & SymbolFlags.TypeAlias) return "type";
	if (flags & SymbolFlags.Interface) return "interface";
	if (flags & SymbolFlags.Function) return "fn";
	if (flags & SymbolFlags.Class) return "class";
	if (flags & SymbolFlags.Enum) return "enum";
	if (flags & SymbolFlags.Module) return "ns";
	if (flags & SymbolFlags.Variable) return "const";
	return "";
}

/**
 * Format an exported symbol (including merged function + interface + namespace
 * declarations, exact AST `<TypeParams>` & `extends` headers, own members by
 * default, >3-overload collapsing, and source `file:line` location).
 */
export async function formatApiExport(
	project: Project,
	sym: TsSymbol,
	options: FormatApiExportOptions,
): Promise<ApiExport> {
	const { checker } = project;
	const flags = options.full ? NodeBuilderFlags.NoTruncation : NodeBuilderFlags.None;
	const displayName = options.displayName ?? sym.name;
	const shortName = sym.name;

	let resolved = sym;
	if (resolved.flags & SymbolFlags.Alias) {
		const aliased = await checker.getAliasedSymbol(resolved);
		if (!(await checker.isUnknownSymbol(aliased))) resolved = aliased;
	}

	// Resolve all AST declarations & their cached SourceFiles
	const resolvedDecls: ResolvedDecl[] = [];
	for (const handle of resolved.declarations) {
		const [node, sf] = await Promise.all([
			handle.resolve(),
			getCachedSourceFile(project, options.sourceFileCache, handle.path),
		]);
		if (node && sf) {
			resolvedDecls.push({ node, sf, filePath: handle.path });
		}
	}

	// Primary source location (prefer non-namespace declaration when merged)
	const primaryDecl = resolvedDecls.find((d) => !isModuleDeclaration(d.node)) ?? resolvedDecls[0];
	const location = primaryDecl
		? formatRelLocation(primaryDecl.filePath, primaryDecl.sf, primaryDecl.node, options.baseDir)
		: undefined;

	const ifaceDecls = resolvedDecls.filter(
		(d): d is ResolvedDecl & { node: InterfaceDeclaration } => isInterfaceDeclaration(d.node),
	);
	const classDecl = resolvedDecls.find((d): d is ResolvedDecl & { node: ClassDeclaration } =>
		isClassDeclaration(d.node),
	);
	const typeAliasDecl = resolvedDecls.find(
		(d): d is ResolvedDecl & { node: TypeAliasDeclaration } => isTypeAliasDeclaration(d.node),
	);
	const enumDecl = resolvedDecls.find((d) => isEnumDeclaration(d.node));

	const hasValue = (resolved.flags & SymbolFlags.Value) !== 0;
	const hasType = (resolved.flags & SymbolFlags.Type) !== 0;
	const hasClass = classDecl !== undefined || (resolved.flags & SymbolFlags.Class) !== 0;
	const hasInterface =
		ifaceDecls.length > 0 || ((resolved.flags & SymbolFlags.Interface) !== 0 && !hasClass);
	const hasTypeAlias =
		typeAliasDecl !== undefined || (resolved.flags & SymbolFlags.TypeAlias) !== 0;
	const hasModuleFlag =
		(resolved.flags & SymbolFlags.Module) !== 0 ||
		resolvedDecls.some((d) => isModuleDeclaration(d.node));

	// 1. Value / Callable facet
	let callSignature: string | undefined;
	let overloads: string[] | undefined;
	let hiddenOverloads: number | undefined;
	let valueSignature: string | undefined;
	let isFunctionValue = false;

	if (hasValue && !hasClass) {
		const valType = await checker.getTypeOfSymbol(resolved);
		if (valType && !valType.isErrorType()) {
			const callSigs = await checker.getSignaturesOfType(valType, SignatureKind.Call);
			if (callSigs.length > 0) {
				isFunctionValue = true;
				callSignature = await formatCallSignature(project, callSigs[0]!, flags);
				if (callSigs.length > OVERLOAD_COLLAPSE_THRESHOLD && !options.expandAllOverloads) {
					overloads = await Promise.all(
						callSigs
							.slice(1, OVERLOAD_PREVIEW_COUNT)
							.map((s) => formatCallSignature(project, s, flags)),
					);
					hiddenOverloads = callSigs.length - OVERLOAD_PREVIEW_COUNT;
				} else if (callSigs.length > 1) {
					overloads = await Promise.all(
						callSigs.slice(1).map((s) => formatCallSignature(project, s, flags)),
					);
				}
			} else if (!(resolved.flags & SymbolFlags.Module)) {
				valueSignature = singleLine(await checker.typeToString(valType, undefined, flags));
			}
		}
	}

	// 2. Interface facet (exact AST <TypeParams> + extends + own members by default)
	let interfaceSignature: string | undefined;
	if (hasInterface) {
		const maxMembers = options.full || options.memberGrep ? 0 : options.targeted ? 40 : 16;
		const inheritedMaxProps = options.full
			? 0
			: options.memberGrep
				? 200
				: options.targeted
					? 40
					: 20;
		if (ifaceDecls.length > 0) {
			const header = formatAstInterfaceHeader(shortName, ifaceDecls);
			if (options.inherited) {
				const declType = await checker.getDeclaredTypeOfSymbol(resolved);
				const body = !declType.isErrorType()
					? await formatInheritedMembers(project, declType, flags, {
							maxProps: inheritedMaxProps,
							expandAllOverloads: options.expandAllOverloads,
							memberGrep: options.memberGrep,
						})
					: formatOwnInterfaceMembers(ifaceDecls, {
							maxMembers,
							expandAllOverloads: options.expandAllOverloads,
							memberGrep: options.memberGrep,
						});
				interfaceSignature = `${header} ${body}`;
			} else {
				const body = formatOwnInterfaceMembers(ifaceDecls, {
					maxMembers,
					expandAllOverloads: options.expandAllOverloads,
					memberGrep: options.memberGrep,
				});
				interfaceSignature = `${header} ${body}`;
			}
		} else if (hasType) {
			const declType = await checker.getDeclaredTypeOfSymbol(resolved);
			if (!declType.isErrorType()) {
				const body = await formatInheritedMembers(project, declType, flags, {
					maxProps: options.full
						? 0
						: options.memberGrep
							? 200
							: options.targeted
								? 40
								: 16,
					expandAllOverloads: options.expandAllOverloads,
					memberGrep: options.memberGrep,
				});
				interfaceSignature = `interface ${shortName} ${body}`;
			}
		}
	}

	// 3. Class facet
	let classSignature: string | undefined;
	if (hasClass) {
		const declType = hasType ? await checker.getDeclaredTypeOfSymbol(resolved) : undefined;
		if (classDecl) {
			const header = await formatAstClassHeader(
				project,
				shortName,
				classDecl,
				declType && !declType.isErrorType() ? declType : undefined,
				flags,
			);
			if (options.inherited && declType && !declType.isErrorType()) {
				const body = await formatInheritedMembers(project, declType, flags, {
					maxProps: options.full
						? 0
						: options.memberGrep
							? 200
							: options.targeted
								? 40
								: 20,
					expandAllOverloads: options.expandAllOverloads,
					memberGrep: options.memberGrep,
				});
				classSignature = `${header} ${body}`;
			} else {
				const body = formatOwnClassMembers(classDecl, {
					maxMembers: options.full || options.memberGrep ? 0 : options.targeted ? 40 : 16,
					expandAllOverloads: options.expandAllOverloads,
					memberGrep: options.memberGrep,
				});
				classSignature = `${header}${body}`;
			}
		} else if (declType && !declType.isErrorType()) {
			const bases = declType.isClassOrInterface() ? await checker.getBaseTypes(declType) : [];
			const baseStrs = await Promise.all(
				bases.map(async (b) => singleLine(await checker.typeToString(b, undefined, flags))),
			);
			const ext = baseStrs.length > 0 ? ` extends ${baseStrs.join(", ")}` : "";
			classSignature = `class ${shortName}${ext}`;
		}
	}

	// 4. Type Alias facet (preserves exact AST <TypeParams>)
	let typeSignature: string | undefined;
	if (hasTypeAlias) {
		if (typeAliasDecl) {
			const { node, sf } = typeAliasDecl;
			const tp = node.typeParameters?.length
				? `<${node.typeParameters.map((p) => sliceNodeText(sf, p)).join(", ")}>`
				: "";
			if (node.typeParameters?.length) {
				typeSignature = `type ${shortName}${tp} = ${sliceNodeText(sf, node.type)}`;
			} else {
				const declType = await checker.getDeclaredTypeOfSymbol(resolved);
				const rhs = !declType.isErrorType()
					? singleLine(
							await checker.typeToString(
								declType,
								undefined,
								flags | NodeBuilderFlags.InTypeAlias,
							),
						)
					: sliceNodeText(sf, node.type);
				typeSignature = `type ${shortName} = ${rhs}`;
			}
		} else if (hasType) {
			const declType = await checker.getDeclaredTypeOfSymbol(resolved);
			if (!declType.isErrorType()) {
				typeSignature = `type ${shortName} = ${singleLine(
					await checker.typeToString(
						declType,
						undefined,
						flags | NodeBuilderFlags.InTypeAlias,
					),
				)}`;
			}
		}
	}

	// 5. Enum facet
	let enumSignature: string | undefined;
	if (enumDecl && isEnumDeclaration(enumDecl.node)) {
		const members = enumDecl.node.members
			.map((m) => stripTrailingSemi(sliceNodeText(enumDecl.sf, m)))
			.join(", ");
		enumSignature = `enum ${shortName} { ${members} }`;
	}

	// 6. Namespace / merged module facet
	let namespaceSummary: string | undefined;
	let namespaceMembers: string[] | undefined;
	if (hasModuleFlag) {
		const nsExports = await checker.getExportsOfModule(resolved);
		if (nsExports.length > 0) {
			const allSorted = [...nsExports].sort((a, b) => a.name.localeCompare(b.name));
			const filtered = options.memberGrep
				? allSorted.filter((e) => makeGrepMatcher(options.memberGrep!)(e.name))
				: allSorted;
			namespaceMembers = filtered.map((e) => e.name);
			const previewCount =
				options.full || options.memberGrep ? filtered.length : options.targeted ? 20 : 10;
			const previewItems = filtered.slice(0, previewCount).map((e) => {
				const k = shortExportKind(e.flags);
				return k ? `${k} ${e.name}` : e.name;
			});
			const more =
				filtered.length > previewCount ? `, … +${filtered.length - previewCount} more` : "";
			const countLabel = options.memberGrep
				? `${filtered.length}/${allSorted.length} exports matching /${options.memberGrep}/ — drill via ${displayName}.<member>`
				: `${allSorted.length} exports — drill via ${displayName}.<member>`;
			namespaceSummary = `namespace ${shortName} { ${previewItems.join(", ")}${more} } (${countLabel})`;
		}
	}

	// Build merged kind string
	const kindParts: string[] = [];
	if (isFunctionValue) {
		const isFnDecl = resolvedDecls.some((d) => isFunctionDeclaration(d.node));
		kindParts.push(
			resolved.flags & SymbolFlags.Method
				? "method"
				: resolved.flags & SymbolFlags.Property
					? "property"
					: isFnDecl || (resolved.flags & SymbolFlags.Function) !== 0
						? "function"
						: "const",
		);
	}
	if (hasClass) kindParts.push("class");
	if (hasInterface) kindParts.push("interface");
	if (hasTypeAlias) kindParts.push("type");
	if (enumSignature) kindParts.push("enum");
	if (namespaceSummary) kindParts.push("namespace");
	if (kindParts.length === 0) {
		if (resolved.flags & SymbolFlags.Property) kindParts.push("property");
		else if (resolved.flags & SymbolFlags.Method) kindParts.push("method");
		else if (resolved.flags & SymbolFlags.Variable) kindParts.push("const");
		else kindParts.push("export");
	}
	const kind = kindParts.join(" + ");

	// Primary signature + secondary merged facets (never duplicated!)
	const primarySignature =
		callSignature ??
		interfaceSignature ??
		classSignature ??
		typeSignature ??
		enumSignature ??
		valueSignature ??
		namespaceSummary ??
		shortName;

	const extraInterface =
		interfaceSignature && interfaceSignature !== primarySignature
			? interfaceSignature
			: undefined;
	const extraClass =
		classSignature && classSignature !== primarySignature ? classSignature : undefined;
	const extraType =
		typeSignature && typeSignature !== primarySignature ? typeSignature : undefined;
	const extraNamespace =
		namespaceSummary && namespaceSummary !== primarySignature ? namespaceSummary : undefined;

	let documentation: string | undefined;
	if (options.includeDocs) {
		const doc =
			(await checker.getDocumentationCommentOfSymbol(resolved)) ||
			(await checker.getDocumentationCommentOfSymbol(sym));
		if (doc) documentation = doc;
	}

	return {
		name: displayName,
		kind,
		signature: primarySignature,
		...(overloads?.length ? { overloads } : {}),
		...(hiddenOverloads !== undefined && hiddenOverloads > 0 ? { hiddenOverloads } : {}),
		...(extraInterface ? { interfaceSignature: extraInterface } : {}),
		...(extraClass ? { classSignature: extraClass } : {}),
		...(extraType ? { typeSignature: extraType } : {}),
		...(extraNamespace ? { namespaceSummary: extraNamespace } : {}),
		...(namespaceMembers?.length ? { namespaceMembers } : {}),
		...(location ? { location } : {}),
		...(documentation ? { documentation } : {}),
	};
}
