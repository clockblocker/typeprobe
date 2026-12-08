import { escapeHtml, renderCodeBlock } from "./highlight.ts";
import type { RenderedMarkdown, SearchSection, TocItem } from "./types.ts";

export interface RenderMarkdownOptions {
	readonly stripFirstH1?: boolean;
	readonly skipSections?: readonly string[];
	readonly replaceSections?: Readonly<Record<string, string>>;
}

export function stripInlineMarkdown(text: string): string {
	return text
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.trim();
}

export function slugify(text: string, seen: Map<string, number>): string {
	const base =
		stripInlineMarkdown(text)
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "") || "section";
	const count = seen.get(base) ?? 0;
	seen.set(base, count + 1);
	return count === 0 ? base : `${base}-${count}`;
}

export function rewriteHref(href: string): string {
	if (/^(https?:|mailto:|#)/i.test(href)) return href;
	const [filePart, hashPart] = href.split("#");
	let out = filePart ?? "";
	if (out.endsWith(".md")) {
		out = `${out.slice(0, -3)}.html`;
	}
	if (out && !out.startsWith("./") && !out.startsWith("../") && !out.startsWith("/")) {
		out = `./${out}`;
	}
	return hashPart !== undefined ? `${out}#${hashPart}` : out;
}

export function renderInline(text: string): string {
	const tokenRe =
		/`([^`]+)`|\[((?:[^\]`]|`[^`]+`)+)\]\(([^)]+)\)|\*\*((?:(?!\*\*).)+)\*\*|(?<!\*)\*([^*\s][^*]*?[^*\s]|[^*\s])\*(?!\*)/g;
	let out = "";
	let last = 0;

	for (const match of text.matchAll(tokenRe)) {
		const idx = match.index ?? 0;
		if (idx > last) {
			out += escapeHtml(text.slice(last, idx));
		}
		if (match[1] !== undefined) {
			out += `<code>${escapeHtml(match[1])}</code>`;
		} else if (match[2] !== undefined && match[3] !== undefined) {
			const href = rewriteHref(match[3]);
			const isExternal = /^https?:\/\//i.test(href);
			const externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
			out += `<a href="${escapeHtml(href)}"${externalAttrs}>${renderInline(match[2])}</a>`;
		} else if (match[4] !== undefined) {
			out += `<strong>${renderInline(match[4])}</strong>`;
		} else if (match[5] !== undefined) {
			out += `<em>${renderInline(match[5])}</em>`;
		}
		last = idx + match[0].length;
	}

	if (last < text.length) {
		out += escapeHtml(text.slice(last));
	}
	return out;
}

function splitTableRow(line: string): string[] {
	const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
	const cells: string[] = [];
	let cur = "";
	let escaped = false;
	for (let i = 0; i < trimmed.length; i++) {
		const ch = trimmed[i]!;
		if (escaped) {
			cur += ch;
			escaped = false;
			continue;
		}
		if (ch === "\\" && trimmed[i + 1] === "|") {
			escaped = true;
			continue;
		}
		if (ch === "|") {
			cells.push(cur.trim());
			cur = "";
			continue;
		}
		cur += ch;
	}
	cells.push(cur.trim());
	return cells;
}

function isTableSeparator(line: string): boolean {
	const trimmed = line.trim();
	if (!trimmed.includes("|")) return false;
	const cells = splitTableRow(trimmed);
	return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function isCodeCell(cell: string): boolean {
	const t = cell.trim();
	return (
		/^`[^`]+`$/.test(t) ||
		/^\[`[^`]+`\]\([^)]+\)$/.test(t) ||
		/^\*\*`[^`]+`\*\*$/.test(t)
	);
}

interface ListMarker {
	readonly indent: number;
	readonly kind: "ul" | "ol";
	readonly content: string;
}

function measureIndent(prefix: string): number {
	let cols = 0;
	for (let i = 0; i < prefix.length; i++) {
		cols += prefix[i] === "\t" ? 4 : 1;
	}
	return cols;
}

function parseListMarker(line: string): ListMarker | undefined {
	const ul = /^([ \t]*)[-*+]\s+(.*)$/.exec(line);
	if (ul) {
		return { indent: measureIndent(ul[1] ?? ""), kind: "ul", content: ul[2] ?? "" };
	}
	const ol = /^([ \t]*)\d+\.\s+(.*)$/.exec(line);
	if (ol) {
		return { indent: measureIndent(ol[1] ?? ""), kind: "ol", content: ol[2] ?? "" };
	}
	return undefined;
}

function buildSnippet(parts: readonly string[], maxLen = 180): string {
	const text = parts
		.map((part) => part.trim())
		.filter((part) => part.length > 0)
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
	if (text.length <= maxLen) return text;
	const sliced = text.slice(0, maxLen);
	const cut = sliced.lastIndexOf(" ");
	const best = cut > Math.floor(maxLen * 0.6) ? sliced.slice(0, cut) : sliced;
	return `${best.replace(/[,:;\-\s]+$/, "")}…`;
}

interface PendingSection {
	readonly id: string;
	readonly heading: string;
	readonly parentHeading?: string;
	readonly textParts: string[];
}

export function renderMarkdown(
	md: string,
	options: RenderMarkdownOptions = {},
): RenderedMarkdown {
	const lines = md.replace(/\r\n/g, "\n").split("\n");
	const toc: TocItem[] = [];
	const sections: SearchSection[] = [];
	const seenIds = new Map<string, number>();
	const skipSet = new Set(options.skipSections ?? []);
	const replaceMap = options.replaceSections ?? {};
	const chunks: string[] = [];

	let i = 0;
	let h1Title: string | undefined;
	let lead: string | undefined;
	let currentH2Text: string | undefined;
	let skipCurrentSection = false;
	let activeSection: PendingSection | undefined;

	const flushSection = (): void => {
		if (!activeSection) return;
		const snippet = buildSnippet(activeSection.textParts);
		sections.push(
			activeSection.parentHeading
				? {
						id: activeSection.id,
						heading: activeSection.heading,
						parentHeading: activeSection.parentHeading,
						snippet,
					}
				: {
						id: activeSection.id,
						heading: activeSection.heading,
						snippet,
					},
		);
		activeSection = undefined;
	};

	const pushExcerpt = (rawText: string): void => {
		if (!activeSection) return;
		const clean = stripInlineMarkdown(rawText);
		if (clean) activeSection.textParts.push(clean);
	};

	const isBlockStart = (idx: number): boolean => {
		const line = lines[idx];
		if (line === undefined) return true;
		const t = line.trim();
		if (t === "") return true;
		if (/^```/.test(t)) return true;
		if (/^#{1,6}\s+/.test(t)) return true;
		if (/^(-{3,}|\*{3,})$/.test(t)) return true;
		if (/^>\s?/.test(t)) return true;
		if (parseListMarker(line) !== undefined) return true;
		if (t.includes("|") && idx + 1 < lines.length && isTableSeparator(lines[idx + 1]!)) {
			return true;
		}
		return false;
	};

	const parseList = (
		startIdx: number,
	): { readonly html: string; readonly nextIndex: number; readonly plainTexts: string[] } => {
		const first = parseListMarker(lines[startIdx]!)!;
		const baseIndent = first.indent;
		const listKind = first.kind;
		const items: string[] = [];
		const plainTexts: string[] = [];
		let idx = startIdx;

		while (idx < lines.length) {
			const marker = parseListMarker(lines[idx]!);
			if (!marker || marker.indent !== baseIndent || marker.kind !== listKind) {
				break;
			}

			const itemLines = [marker.content.trim()];
			const nestedChunks: string[] = [];
			idx++;

			while (idx < lines.length) {
				const curLine = lines[idx]!;
				const curTrimmed = curLine.trim();

				if (curTrimmed === "") {
					// Peek past blank lines for an indented nested list belonging to this item
					let peek = idx;
					while (peek < lines.length && lines[peek]!.trim() === "") peek++;
					const nextMarker = peek < lines.length ? parseListMarker(lines[peek]!) : undefined;
					if (nextMarker && nextMarker.indent > baseIndent) {
						idx = peek;
						const nested = parseList(idx);
						nestedChunks.push(nested.html);
						plainTexts.push(...nested.plainTexts);
						idx = nested.nextIndex;
						continue;
					}
					break;
				}

				const subMarker = parseListMarker(curLine);
				if (subMarker) {
					if (subMarker.indent > baseIndent) {
						const nested = parseList(idx);
						nestedChunks.push(nested.html);
						plainTexts.push(...nested.plainTexts);
						idx = nested.nextIndex;
						continue;
					}
					break;
				}

				if (isBlockStart(idx)) {
					break;
				}

				itemLines.push(curTrimmed);
				idx++;
			}

			const joined = itemLines.join(" ");
			plainTexts.push(joined);
			items.push(`<li>${renderInline(joined)}${nestedChunks.join("")}</li>`);
		}

		return {
			html: `<${listKind}>${items.join("")}</${listKind}>`,
			nextIndex: idx,
			plainTexts,
		};
	};

	while (i < lines.length) {
		const raw = lines[i]!;
		const trimmed = raw.trim();

		if (trimmed === "") {
			i++;
			continue;
		}

		// Fenced code block
		const fenceMatch = /^```([^\s`]*)(?:\s+(.*))?$/.exec(trimmed);
		if (fenceMatch) {
			const lang = fenceMatch[1] ?? "";
			const meta = fenceMatch[2] ?? "";
			const titleMatch = /title="([^"]+)"/.exec(meta);
			const codeLines: string[] = [];
			i++;
			while (i < lines.length && !/^```/.test(lines[i]!.trim())) {
				codeLines.push(lines[i]!);
				i++;
			}
			if (i < lines.length) i++;
			if (!skipCurrentSection) {
				const codeText = codeLines.join("\n");
				chunks.push(
					renderCodeBlock(
						codeText,
						lang,
						titleMatch?.[1] ? { title: titleMatch[1] } : undefined,
					),
				);
			}
			continue;
		}

		// Heading
		const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
		if (headingMatch) {
			const level = headingMatch[1]!.length;
			const content = headingMatch[2]!.trim();
			const plainText = stripInlineMarkdown(content);
			i++;

			if (level === 1 && !h1Title) {
				h1Title = plainText;
				if (options.stripFirstH1) {
					const leadParas: string[] = [];
					while (i < lines.length) {
						while (i < lines.length && lines[i]!.trim() === "") i++;
						if (i >= lines.length || isBlockStart(i)) break;
						const para: string[] = [];
						while (i < lines.length && !isBlockStart(i)) {
							para.push(lines[i]!.trim());
							i++;
						}
						if (para.length > 0) leadParas.push(para.join(" "));
					}
					if (leadParas.length > 0) lead = leadParas.join("\n\n");
					continue;
				}
			}

			const id = slugify(content, seenIds);

			if (level === 1) {
				flushSection();
				currentH2Text = undefined;
				skipCurrentSection = false;
			} else if (level === 2) {
				flushSection();
				currentH2Text = plainText;
				const replacement = replaceMap[id];
				if (replacement !== undefined) {
					skipCurrentSection = true;
					activeSection = { id, heading: plainText, textParts: [] };
					toc.push({ level, id, text: plainText });
					chunks.push(replacement);
					continue;
				}
				skipCurrentSection = skipSet.has(id);
				activeSection = { id, heading: plainText, textParts: [] };
			} else if (level === 3) {
				flushSection();
				activeSection = currentH2Text
					? { id, heading: plainText, parentHeading: currentH2Text, textParts: [] }
					: { id, heading: plainText, textParts: [] };
			}

			if (!skipCurrentSection) {
				if (level === 2) {
					toc.push({ level, id, text: plainText });
				} else if (level === 3) {
					toc.push(
						currentH2Text
							? { level, id, text: plainText, parentText: currentH2Text }
							: { level, id, text: plainText },
					);
				}
				const anchor =
					level >= 2
						? `<a class="heading-anchor" href="#${id}" aria-label="Link to ${escapeHtml(plainText)}">#</a>`
						: "";
				chunks.push(`<h${level} id="${id}">${renderInline(content)}${anchor}</h${level}>`);
			}
			continue;
		}

		// Horizontal rule
		if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
			if (!skipCurrentSection) {
				chunks.push("<hr />");
			}
			i++;
			continue;
		}

		// Blockquote / callout
		if (/^>\s?/.test(trimmed)) {
			const quoteLines: string[] = [];
			while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) {
				quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
				i++;
			}
			const quoteText = quoteLines.join(" ");
			pushExcerpt(quoteText);
			if (!skipCurrentSection) {
				chunks.push(`<blockquote class="callout"><p>${renderInline(quoteText)}</p></blockquote>`);
			}
			continue;
		}

		// GFM Table
		if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]!)) {
			const headers = splitTableRow(raw);
			i += 2;
			const rows: string[][] = [];
			while (i < lines.length && lines[i]!.trim().includes("|") && lines[i]!.trim() !== "") {
				rows.push(splitTableRow(lines[i]!));
				i++;
			}
			for (const row of rows) {
				pushExcerpt(row.join(" — "));
			}
			if (!skipCurrentSection) {
				const hasCodeCol = rows.length > 0 && rows.every((r) => isCodeCell(r[0] ?? ""));
				const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
				const tbody = `<tbody>${rows
					.map(
						(r) =>
							`<tr>${r
								.map((c, colIdx) => {
									const tdAttr = colIdx === 0 && hasCodeCol ? ' class="col-code"' : "";
									return `<td${tdAttr}>${renderInline(c)}</td>`;
								})
								.join("")}</tr>`,
					)
					.join("")}</tbody>`;
				chunks.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
			}
			continue;
		}

		// Unordered / ordered lists (including nested sub-lists)
		if (parseListMarker(raw) !== undefined) {
			const parsed = parseList(i);
			i = parsed.nextIndex;
			for (const itemText of parsed.plainTexts) {
				pushExcerpt(itemText);
			}
			if (!skipCurrentSection) {
				chunks.push(parsed.html);
			}
			continue;
		}

		// Paragraph
		const paraLines: string[] = [];
		while (i < lines.length && !isBlockStart(i)) {
			paraLines.push(lines[i]!.trim());
			i++;
		}
		const paraText = paraLines.join(" ");
		pushExcerpt(paraText);
		if (!skipCurrentSection) {
			chunks.push(`<p>${renderInline(paraText)}</p>`);
		}
	}

	flushSection();

	return {
		html: chunks.join("\n"),
		toc,
		...(h1Title !== undefined ? { h1Title } : {}),
		...(lead !== undefined ? { lead } : {}),
		sections,
	};
}
