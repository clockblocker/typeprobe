import fs from "node:fs";
import path from "node:path";

interface PageDef {
	readonly slug: string;
	readonly source: string;
	readonly navLabel: string;
	readonly title: string;
	readonly description: string;
	readonly isHome?: boolean;
}

interface TocItem {
	readonly level: number;
	readonly id: string;
	readonly text: string;
}

const REPO_URL = "https://github.com/clockblocker/typeprobe";
const SITE_URL = "https://clockblocker.github.io/typeprobe/";

const PAGES: readonly PageDef[] = [
	{
		slug: "index",
		source: "docs/index.md",
		navLabel: "Overview",
		title: "typeprobe v5 — TypeScript 7+ & Effect 4+ Type-Surface Testguard",
		description:
			"TypeScript 7+ & Effect 4+ type-surface testguard CLI and async testing library — audit hover readability, instantiation budgets, PR type drift, and package APIs.",
		isHome: true,
	},
	{
		slug: "cli",
		source: "docs/cli.md",
		navLabel: "CLI Reference",
		title: "CLI Reference — typeprobe v5",
		description:
			"Complete reference for audit, diff, hover, api, eval, and guide commands, flags, smart defaults, and JSON contracts.",
	},
	{
		slug: "testing",
		source: "docs/testing.md",
		navLabel: "Testing Library",
		title: "Testing Library (typeprobe/testing) — typeprobe v5",
		description:
			"Async bun:test assertions, completion locks, readability rules, fixture patterns, and Effect v4 Typeprobe service usage.",
	},
	{
		slug: "type-craft",
		source: "docs/type-craft.md",
		navLabel: "Type-Craft",
		title: "Type-Craft & Monorepo Guide — typeprobe v5",
		description:
			"Type-craft patterns, stopping rules, CodecLike wrappers, Bun workspaces, conditional package exports, @effect/tsgo, and CI gates.",
	},
	{
		slug: "architecture",
		source: "docs/architecture.md",
		navLabel: "Architecture",
		title: "Architecture & Compiler Model — typeprobe v5",
		description:
			"TS7-primary engine, virtual FS overlays, compiler binary resolution, lazy TS6 fresh-checker cost counting, and single-binary compilation.",
	},
];

function escapeHtml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function stripInlineMarkdown(text: string): string {
	return text
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.trim();
}

function slugify(text: string, seen: Map<string, number>): string {
	const base =
		stripInlineMarkdown(text)
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "") || "section";
	const count = seen.get(base) ?? 0;
	seen.set(base, count + 1);
	return count === 0 ? base : `${base}-${count}`;
}

function rewriteHref(href: string): string {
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

function renderInline(text: string): string {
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

function highlightCode(code: string, rawLang: string): string {
	const lang = rawLang.trim().toLowerCase();
	if (!lang || lang === "text" || lang === "txt") {
		return escapeHtml(code);
	}

	let tokenRe: RegExp;
	let classify: (m: RegExpExecArray) => string | undefined;

	if (lang === "ts" || lang === "tsx" || lang === "typescript" || lang === "js") {
		tokenRe =
			/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(import|export|from|type|interface|extends|implements|const|let|var|function|async|await|return|readonly|declare|new|class|as|satisfies|keyof|typeof|infer|never|unknown|any|void|string|number|boolean|undefined|null|true|false|out|in|yield)\b|\b([A-Z][A-Za-z0-9_]*)\b|\b(\d[\d_]*(?:\.\d+)?)\b/g;
		classify = (m) => {
			if (m[1]) return "tok-comment";
			if (m[2]) return "tok-string";
			if (m[3]) return "tok-keyword";
			if (m[4]) return "tok-type";
			if (m[5]) return "tok-number";
			return undefined;
		};
	} else if (lang === "json") {
		tokenRe =
			/("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g;
		classify = (m) => {
			if (m[1]) return "tok-prop";
			if (m[2]) return "tok-string";
			if (m[3]) return "tok-keyword";
			if (m[4]) return "tok-number";
			return undefined;
		};
	} else if (lang === "bash" || lang === "sh" || lang === "zsh" || lang === "powershell" || lang === "pwsh") {
		tokenRe =
			/(#[^\n]*)|(@'[\s\S]*?'@|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|((?:^|[\s|])--?[a-zA-Z0-9-]+)|\b(typeprobe|bun|tsc|tsgo|oxlint|echo|git)\b/g;
		classify = (m) => {
			if (m[1]) return "tok-comment";
			if (m[2]) return "tok-string";
			if (m[3]) return "tok-flag";
			if (m[4]) return "tok-cmd";
			return undefined;
		};
	} else if (lang === "markdown" || lang === "md") {
		tokenRe = /^(#{1,6}\s+[^\n]*)|(`[^`]+`)|(\*\*[^*]+\*\*)/gm;
		classify = (m) => {
			if (m[1]) return "tok-keyword";
			if (m[2]) return "tok-string";
			if (m[3]) return "tok-type";
			return undefined;
		};
	} else {
		return escapeHtml(code);
	}

	let out = "";
	let last = 0;
	for (;;) {
		const m = tokenRe.exec(code);
		if (!m) break;
		if (m.index > last) {
			out += escapeHtml(code.slice(last, m.index));
		}
		const cls = classify(m);
		const raw = m[0];
		if (cls === "tok-flag" && raw.length > 0 && /^\s|^\|/.test(raw)) {
			out += `${escapeHtml(raw[0] ?? "")}<span class="${cls}">${escapeHtml(raw.slice(1))}</span>`;
		} else if (cls) {
			out += `<span class="${cls}">${escapeHtml(raw)}</span>`;
		} else {
			out += escapeHtml(raw);
		}
		last = m.index + raw.length;
	}
	if (last < code.length) {
		out += escapeHtml(code.slice(last));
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

function renderMarkdown(
	md: string,
	options: { readonly stripFirstH1?: boolean } = {},
): { readonly html: string; readonly toc: TocItem[]; readonly h1Title?: string; readonly lead?: string } {
	const lines = md.replace(/\r\n/g, "\n").split("\n");
	const toc: TocItem[] = [];
	const seenIds = new Map<string, number>();
	const chunks: string[] = [];

	let i = 0;
	let h1Title: string | undefined;
	let lead: string | undefined;
	let skippedH1 = false;

	const isBlockStart = (idx: number): boolean => {
		const line = lines[idx];
		if (line === undefined) return true;
		const t = line.trim();
		if (t === "") return true;
		if (/^```/.test(t)) return true;
		if (/^#{1,6}\s+/.test(t)) return true;
		if (/^(-{3,}|\*{3,})$/.test(t)) return true;
		if (/^>\s?/.test(t)) return true;
		if (/^[-*+]\s+/.test(t)) return true;
		if (/^\d+\.\s+/.test(t)) return true;
		if (t.includes("|") && idx + 1 < lines.length && isTableSeparator(lines[idx + 1]!)) {
			return true;
		}
		return false;
	};

	while (i < lines.length) {
		const raw = lines[i]!;
		const trimmed = raw.trim();

		if (trimmed === "") {
			i++;
			continue;
		}

		// Fenced code block
		const fenceMatch = /^```([^\s`]*)/.exec(trimmed);
		if (fenceMatch) {
			const lang = fenceMatch[1] ?? "";
			const codeLines: string[] = [];
			i++;
			while (i < lines.length && !/^```/.test(lines[i]!.trim())) {
				codeLines.push(lines[i]!);
				i++;
			}
			if (i < lines.length) i++;
			const codeText = codeLines.join("\n");
			const langLabel = lang ? lang : "text";
			const highlighted = highlightCode(codeText, lang);
			chunks.push(
				`<div class="code-block"><div class="code-head"><span class="code-lang">${escapeHtml(langLabel)}</span><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div><pre><code class="lang-${escapeHtml(langLabel)}">${highlighted}</code></pre></div>`,
			);
			continue;
		}

		// Heading
		const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
		if (headingMatch) {
			const level = headingMatch[1]!.length;
			const content = headingMatch[2]!.trim();
			i++;
			if (level === 1 && !h1Title) {
				h1Title = stripInlineMarkdown(content);
				if (options.stripFirstH1) {
					skippedH1 = true;
					// Capture immediate lead paragraph for hero display
					while (i < lines.length && lines[i]!.trim() === "") i++;
					if (i < lines.length && !isBlockStart(i)) {
						const leadLines: string[] = [];
						while (i < lines.length && !isBlockStart(i)) {
							leadLines.push(lines[i]!.trim());
							i++;
						}
						lead = leadLines.join(" ");
					}
					continue;
				}
			}
			const id = slugify(content, seenIds);
			if (level === 2 || level === 3) {
				toc.push({ level, id, text: stripInlineMarkdown(content) });
			}
			const anchor =
				level >= 2
					? `<a class="heading-anchor" href="#${id}" aria-label="Link to ${escapeHtml(stripInlineMarkdown(content))}">#</a>`
					: "";
			chunks.push(`<h${level} id="${id}">${renderInline(content)}${anchor}</h${level}>`);
			continue;
		}

		// Horizontal rule
		if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
			chunks.push("<hr />");
			i++;
			continue;
		}

		// Blockquote
		if (/^>\s?/.test(trimmed)) {
			const quoteLines: string[] = [];
			while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) {
				quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
				i++;
			}
			chunks.push(`<blockquote class="callout"><p>${renderInline(quoteLines.join(" "))}</p></blockquote>`);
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
			const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
			const tbody = `<tbody>${rows
				.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`)
				.join("")}</tbody>`;
			chunks.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
			continue;
		}

		// Unordered list
		if (/^[-*+]\s+/.test(trimmed)) {
			const items: string[] = [];
			while (i < lines.length && /^[-*+]\s+/.test(lines[i]!.trim())) {
				const itemLines = [lines[i]!.trim().replace(/^[-*+]\s+/, "")];
				i++;
				while (
					i < lines.length &&
					lines[i]!.trim() !== "" &&
					!/^[-*+]\s+/.test(lines[i]!.trim()) &&
					!isBlockStart(i)
				) {
					itemLines.push(lines[i]!.trim());
					i++;
				}
				items.push(`<li>${renderInline(itemLines.join(" "))}</li>`);
			}
			chunks.push(`<ul>${items.join("")}</ul>`);
			continue;
		}

		// Ordered list
		if (/^\d+\.\s+/.test(trimmed)) {
			const items: string[] = [];
			while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
				const itemLines = [lines[i]!.trim().replace(/^\d+\.\s+/, "")];
				i++;
				while (
					i < lines.length &&
					lines[i]!.trim() !== "" &&
					!/^\d+\.\s+/.test(lines[i]!.trim()) &&
					!isBlockStart(i)
				) {
					itemLines.push(lines[i]!.trim());
					i++;
				}
				items.push(`<li>${renderInline(itemLines.join(" "))}</li>`);
			}
			chunks.push(`<ol>${items.join("")}</ol>`);
			continue;
		}

		// Paragraph
		const paraLines: string[] = [];
		while (i < lines.length && !isBlockStart(i)) {
			paraLines.push(lines[i]!.trim());
			i++;
		}
		chunks.push(`<p>${renderInline(paraLines.join(" "))}</p>`);
	}

	void skippedH1;
	return { html: chunks.join("\n"), toc, h1Title, lead };
}

const CSS = `
:root {
	--bg: #ffffff;
	--bg-subtle: #f8fafc;
	--bg-code: #f4f6fa;
	--bg-code-head: #ebeef5;
	--text: #0f172a;
	--text-muted: #475569;
	--border: #e2e8f0;
	--accent: #2563eb;
	--accent-soft: #eff6ff;
	--accent-border: #bfdbfe;
	--shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
	--tok-comment: #64748b;
	--tok-string: #0f766e;
	--tok-keyword: #7c3aed;
	--tok-type: #1d4ed8;
	--tok-number: #b45309;
	--tok-prop: #0369a1;
	--tok-flag: #0369a1;
	--tok-cmd: #1d4ed8;
	--font-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
	--font-mono: ui-monospace, "Cascadia Code", "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
}

:root[data-theme="dark"] {
	--bg: #0b0f17;
	--bg-subtle: #111827;
	--bg-code: #111827;
	--bg-code-head: #192234;
	--text: #e2e8f0;
	--text-muted: #94a3b8;
	--border: #1e293b;
	--accent: #60a5fa;
	--accent-soft: rgba(59, 130, 246, 0.12);
	--accent-border: rgba(96, 165, 250, 0.35);
	--shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
	--tok-comment: #64748b;
	--tok-string: #5eead4;
	--tok-keyword: #c4b5fd;
	--tok-type: #93c5fd;
	--tok-number: #fcd34d;
	--tok-prop: #7dd3fc;
	--tok-flag: #7dd3fc;
	--tok-cmd: #93c5fd;
}

*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 76px; }

body {
	margin: 0;
	background: var(--bg);
	color: var(--text);
	font-family: var(--font-sans);
	font-size: 15.5px;
	line-height: 1.68;
	-webkit-font-smoothing: antialiased;
}

a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }

.topbar {
	position: sticky;
	top: 0;
	z-index: 40;
	background: color-mix(in srgb, var(--bg) 88%, transparent);
	backdrop-filter: blur(12px);
	border-bottom: 1px solid var(--border);
}

.topbar-inner {
	max-width: 1180px;
	margin: 0 auto;
	padding: 0 24px;
	height: 58px;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
}

.brand {
	display: inline-flex;
	align-items: center;
	gap: 10px;
	font-weight: 700;
	font-size: 16px;
	color: var(--text);
	letter-spacing: -0.015em;
	flex-shrink: 0;
}
.brand:hover { text-decoration: none; }
.brand img { width: 28px; height: 28px; border-radius: 6px; display: block; }
.badge {
	font-family: var(--font-mono);
	font-size: 11px;
	font-weight: 600;
	padding: 2px 7px;
	border-radius: 999px;
	background: var(--accent-soft);
	color: var(--accent);
	border: 1px solid var(--accent-border);
}

.nav {
	display: flex;
	align-items: center;
	gap: 4px;
	overflow-x: auto;
	scrollbar-width: none;
}
.nav::-webkit-scrollbar { display: none; }
.nav a {
	color: var(--text-muted);
	font-size: 14px;
	font-weight: 500;
	padding: 6px 10px;
	border-radius: 7px;
	white-space: nowrap;
	transition: background 120ms ease, color 120ms ease;
}
.nav a:hover { color: var(--text); background: var(--bg-subtle); text-decoration: none; }
.nav a[aria-current="page"] { color: var(--accent); background: var(--accent-soft); }

.top-actions {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-shrink: 0;
}
.icon-btn {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 32px;
	padding: 0 10px;
	border-radius: 7px;
	border: 1px solid var(--border);
	background: var(--bg);
	color: var(--text-muted);
	font-family: var(--font-sans);
	font-size: 13px;
	font-weight: 500;
	cursor: pointer;
}
.icon-btn:hover { color: var(--text); background: var(--bg-subtle); text-decoration: none; }

.shell {
	max-width: 1180px;
	margin: 0 auto;
	padding: 36px 24px 72px;
	display: grid;
	grid-template-columns: minmax(0, 1fr) 230px;
	gap: 48px;
	align-items: start;
}

.content { min-width: 0; max-width: 820px; }

.hero {
	display: flex;
	align-items: flex-start;
	gap: 20px;
	padding: 24px 26px;
	margin-bottom: 32px;
	border-radius: 14px;
	border: 1px solid var(--border);
	background: var(--bg-subtle);
	box-shadow: var(--shadow);
}
.hero img { width: 64px; height: 64px; border-radius: 14px; flex-shrink: 0; }
.hero h1 { margin: 0 0 8px; font-size: 28px; line-height: 1.2; letter-spacing: -0.025em; }
.hero p { margin: 0 0 16px; color: var(--text-muted); font-size: 15.5px; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.btn {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 7px 14px;
	border-radius: 8px;
	font-size: 13.5px;
	font-weight: 600;
	border: 1px solid var(--border);
	background: var(--bg);
	color: var(--text);
}
.btn:hover { background: var(--bg-subtle); text-decoration: none; }
.btn-primary {
	background: var(--accent);
	border-color: var(--accent);
	color: #ffffff;
}
.btn-primary:hover { filter: brightness(1.06); background: var(--accent); color: #ffffff; }

.content h1 {
	margin: 0 0 18px;
	font-size: 30px;
	line-height: 1.2;
	letter-spacing: -0.025em;
}
.content h2 {
	margin: 38px 0 14px;
	padding-bottom: 8px;
	border-bottom: 1px solid var(--border);
	font-size: 20px;
	line-height: 1.3;
	letter-spacing: -0.015em;
}
.content h3 {
	margin: 26px 0 10px;
	font-size: 16.5px;
	line-height: 1.35;
}
.content h4 { margin: 20px 0 8px; font-size: 15px; }

.heading-anchor {
	margin-left: 8px;
	color: var(--text-muted);
	opacity: 0;
	font-weight: 400;
	font-size: 0.85em;
	transition: opacity 120ms ease;
}
h2:hover .heading-anchor,
h3:hover .heading-anchor,
.heading-anchor:focus { opacity: 0.85; text-decoration: none; }

.content p { margin: 0 0 14px; }
.content ul, .content ol { margin: 0 0 16px; padding-left: 22px; }
.content li { margin: 5px 0; }
.content li strong { color: var(--text); }
.content hr { border: 0; border-top: 1px solid var(--border); margin: 32px 0; }

.content code {
	font-family: var(--font-mono);
	font-size: 0.87em;
	padding: 2px 5px;
	border-radius: 5px;
	background: var(--bg-code);
	border: 1px solid var(--border);
}

.code-block {
	margin: 16px 0 20px;
	border: 1px solid var(--border);
	border-radius: 10px;
	background: var(--bg-code);
	overflow: hidden;
	box-shadow: var(--shadow);
}
.code-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 6px 12px;
	background: var(--bg-code-head);
	border-bottom: 1px solid var(--border);
	font-family: var(--font-mono);
	font-size: 11.5px;
	color: var(--text-muted);
}
.copy-btn {
	font-family: var(--font-sans);
	font-size: 11.5px;
	font-weight: 500;
	padding: 2px 8px;
	border-radius: 5px;
	border: 1px solid var(--border);
	background: var(--bg);
	color: var(--text-muted);
	cursor: pointer;
}
.copy-btn:hover { color: var(--text); }
.code-block pre {
	margin: 0;
	padding: 14px 16px;
	overflow-x: auto;
	font-family: var(--font-mono);
	font-size: 13px;
	line-height: 1.58;
	tab-size: 4;
}
.code-block pre code {
	background: transparent;
	border: 0;
	padding: 0;
	font-size: inherit;
}

.tok-comment { color: var(--tok-comment); font-style: italic; }
.tok-string { color: var(--tok-string); }
.tok-keyword { color: var(--tok-keyword); font-weight: 500; }
.tok-type { color: var(--tok-type); }
.tok-number { color: var(--tok-number); }
.tok-prop { color: var(--tok-prop); }
.tok-flag { color: var(--tok-flag); }
.tok-cmd { color: var(--tok-cmd); font-weight: 600; }

.table-wrap {
	margin: 16px 0 22px;
	overflow-x: auto;
	border: 1px solid var(--border);
	border-radius: 10px;
}
table {
	width: 100%;
	border-collapse: collapse;
	font-size: 14px;
}
th, td {
	text-align: left;
	padding: 10px 13px;
	border-bottom: 1px solid var(--border);
	vertical-align: top;
}
th {
	background: var(--bg-subtle);
	font-weight: 600;
	font-size: 13px;
	color: var(--text);
	white-space: nowrap;
}
tbody tr:last-child td { border-bottom: 0; }

.callout {
	margin: 18px 0 22px;
	padding: 14px 18px;
	border-left: 3px solid var(--accent);
	border-radius: 0 10px 10px 0;
	background: var(--accent-soft);
}
.callout p { margin: 0; font-size: 14.5px; }

.toc {
	position: sticky;
	top: 82px;
	font-size: 13px;
	border-left: 1px solid var(--border);
	padding-left: 16px;
}
.toc-title {
	font-size: 11.5px;
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: var(--text-muted);
	margin: 0 0 10px;
}
.toc ul { list-style: none; margin: 0; padding: 0; }
.toc li { margin: 5px 0; }
.toc li.toc-h3 { padding-left: 12px; }
.toc a {
	color: var(--text-muted);
	display: block;
	line-height: 1.4;
}
.toc a:hover, .toc a.active { color: var(--accent); text-decoration: none; }

.pager {
	margin-top: 48px;
	padding-top: 22px;
	border-top: 1px solid var(--border);
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 14px;
}
.pager-link {
	display: flex;
	flex-direction: column;
	gap: 3px;
	padding: 12px 16px;
	border: 1px solid var(--border);
	border-radius: 10px;
	background: var(--bg-subtle);
	color: var(--text);
}
.pager-link:hover { border-color: var(--accent-border); text-decoration: none; }
.pager-link.next { text-align: right; }
.pager-dir { font-size: 11.5px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; }
.pager-name { font-weight: 600; color: var(--accent); }

.footer {
	border-top: 1px solid var(--border);
	padding: 22px 24px;
	font-size: 13px;
	color: var(--text-muted);
}
.footer-inner {
	max-width: 1180px;
	margin: 0 auto;
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	gap: 12px;
}

@media (max-width: 960px) {
	.shell { grid-template-columns: 1fr; gap: 28px; }
	.toc { display: none; }
}
@media (max-width: 640px) {
	.topbar-inner { padding: 0 14px; height: auto; flex-wrap: wrap; padding-top: 10px; padding-bottom: 10px; }
	.nav { order: 3; width: 100%; padding-top: 4px; }
	.shell { padding: 22px 16px 56px; }
	.hero { flex-direction: column; padding: 18px; }
	.pager { grid-template-columns: 1fr; }
}
`.trim();

const INLINE_THEME_INIT = `<script>(function(){try{var s=localStorage.getItem("tp-theme");var d=s||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=d;}catch(e){}})();</script>`;

const CLIENT_SCRIPT = `<script>
(function () {
	var toggle = document.getElementById("theme-toggle");
	function syncLabel() {
		if (!toggle) return;
		var dark = document.documentElement.dataset.theme === "dark";
		toggle.textContent = dark ? "Light" : "Dark";
		toggle.setAttribute("aria-pressed", String(dark));
	}
	syncLabel();
	if (toggle) {
		toggle.addEventListener("click", function () {
			var next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
			document.documentElement.dataset.theme = next;
			try { localStorage.setItem("tp-theme", next); } catch (e) {}
			syncLabel();
		});
	}
	document.querySelectorAll(".copy-btn").forEach(function (btn) {
		btn.addEventListener("click", function () {
			var code = btn.closest(".code-block") && btn.closest(".code-block").querySelector("pre code");
			if (!code || !navigator.clipboard) return;
			navigator.clipboard.writeText(code.textContent || "").then(function () {
				var prev = btn.textContent;
				btn.textContent = "Copied";
				setTimeout(function () { btn.textContent = prev; }, 1400);
			});
		});
	});
	var tocLinks = Array.from(document.querySelectorAll(".toc a"));
	if (tocLinks.length > 0 && "IntersectionObserver" in window) {
		var byId = new Map(tocLinks.map(function (a) { return [a.getAttribute("href").slice(1), a]; }));
		var obs = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				if (entry.isIntersecting) {
					tocLinks.forEach(function (a) { a.classList.remove("active"); });
					var link = byId.get(entry.target.id);
					if (link) link.classList.add("active");
				}
			});
		}, { rootMargin: "-70px 0px -72% 0px" });
		byId.forEach(function (_, id) {
			var el = document.getElementById(id);
			if (el) obs.observe(el);
		});
	}
})();
</script>`;

function renderPage(
	page: PageDef,
	index: number,
	version: string,
	bodyHtml: string,
	toc: readonly TocItem[],
	lead?: string,
): string {
	const navHtml = PAGES.map((p) => {
		const active = p.slug === page.slug ? ' aria-current="page"' : "";
		return `<a href="./${p.slug}.html"${active}>${escapeHtml(p.navLabel)}</a>`;
	}).join("");

	const tocHtml =
		toc.length > 0
			? `<aside class="toc" aria-label="On this page"><div class="toc-title">On this page</div><ul>${toc
					.map(
						(item) =>
							`<li class="toc-h${item.level}"><a href="#${item.id}">${escapeHtml(item.text)}</a></li>`,
					)
					.join("")}</ul></aside>`
			: `<aside class="toc" aria-hidden="true"></aside>`;

	const heroHtml = page.isHome
		? `<section class="hero"><img src="./typeprobe-logo.webp" alt="typeprobe logo" width="64" height="64" /><div><h1>typeprobe v5</h1><p>${renderInline(lead ?? page.description)}</p><div class="hero-actions"><a class="btn btn-primary" href="./cli.html">CLI Reference</a><a class="btn" href="./testing.html">Testing Library</a><a class="btn" href="./type-craft.html">Type-Craft Guide</a><a class="btn" href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub</a></div></div></section>`
		: "";

	const prev = index > 0 ? PAGES[index - 1] : undefined;
	const next = index + 1 < PAGES.length ? PAGES[index + 1] : undefined;
	const pagerHtml = `<nav class="pager" aria-label="Pagination">${
		prev
			? `<a class="pager-link prev" href="./${prev.slug}.html"><span class="pager-dir">&larr; Previous</span><span class="pager-name">${escapeHtml(prev.navLabel)}</span></a>`
			: "<span></span>"
	}${
		next
			? `<a class="pager-link next" href="./${next.slug}.html"><span class="pager-dir">Next &rarr;</span><span class="pager-name">${escapeHtml(next.navLabel)}</span></a>`
			: "<span></span>"
	}</nav>`;

	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1" />
	<title>${escapeHtml(page.title)}</title>
	<meta name="description" content="${escapeHtml(page.description)}" />
	<link rel="icon" type="image/webp" href="./typeprobe-logo.webp" />
	<link rel="canonical" href="${SITE_URL}${page.slug === "index" ? "" : `${page.slug}.html`}" />
	${INLINE_THEME_INIT}
	<style>${CSS}</style>
</head>
<body>
	<header class="topbar">
		<div class="topbar-inner">
			<a class="brand" href="./index.html">
				<img src="./typeprobe-logo.webp" alt="typeprobe" width="28" height="28" />
				<span>typeprobe</span>
				<span class="badge">v${escapeHtml(version)}</span>
			</a>
			<nav class="nav" aria-label="Primary">${navHtml}</nav>
			<div class="top-actions">
				<a class="icon-btn" href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub</a>
				<button class="icon-btn" id="theme-toggle" type="button" aria-label="Toggle color theme">Theme</button>
			</div>
		</div>
	</header>
	<main class="shell">
		<article class="content">
			${heroHtml}
			${bodyHtml}
			${pagerHtml}
		</article>
		${tocHtml}
	</main>
	<footer class="footer">
		<div class="footer-inner">
			<span>typeprobe v${escapeHtml(version)} — TypeScript 7+ &amp; Effect 4+ type-surface testguard</span>
			<span><a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub</a> &middot; <a href="./cli.html">CLI</a> &middot; <a href="./testing.html">Testing</a> &middot; <a href="./type-craft.html">Type-Craft</a> &middot; <a href="./architecture.html">Architecture</a></span>
		</div>
	</footer>
	${CLIENT_SCRIPT}
</body>
</html>
`;
}

function validateSiteLinks(siteDir: string): void {
	const htmlFiles = fs.readdirSync(siteDir).filter((f) => f.endsWith(".html"));
	const idsByFile = new Map<string, Set<string>>();

	for (const file of htmlFiles) {
		const html = fs.readFileSync(path.join(siteDir, file), "utf8");
		const ids = new Set<string>();
		for (const m of html.matchAll(/\sid="([^"]+)"/g)) {
			ids.add(m[1]!);
		}
		idsByFile.set(file, ids);
	}

	const errors: string[] = [];
	for (const file of htmlFiles) {
		const html = fs.readFileSync(path.join(siteDir, file), "utf8");
		// Strip <pre>...</pre> and <code>...</code> to verify no raw markdown leaked into prose
		const prose = html
			.replace(/<pre>[\s\S]*?<\/pre>/g, "")
			.replace(/<code>[\s\S]*?<\/code>/g, "")
			.replace(/<style>[\s\S]*?<\/style>/g, "")
			.replace(/<script>[\s\S]*?<\/script>/g, "");
		if (/\*\*[^*]+\*\*/.test(prose)) {
			errors.push(`${file}: unrendered bold markdown (**...**) found in prose`);
		}
		if (/\[[^\]]+\]\([^)]+\)/.test(prose)) {
			errors.push(`${file}: unrendered link markdown ([...](...)) found in prose`);
		}
		for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
			const target = m[1]!;
			if (/^(https?:|mailto:|data:)/i.test(target)) continue;
			const [rawPath, fragment] = target.split("#");
			const targetFile = rawPath ? path.posix.normalize(rawPath) : file;
			const absTarget = path.join(siteDir, targetFile);
			if (!fs.existsSync(absTarget)) {
				errors.push(`${file}: broken link target "${target}" (missing ${targetFile})`);
				continue;
			}
			if (fragment) {
				const ids = idsByFile.get(targetFile);
				if (!ids || !ids.has(fragment)) {
					errors.push(`${file}: broken anchor "${target}" (#${fragment} not found in ${targetFile})`);
				}
			}
		}
	}

	if (errors.length > 0) {
		console.error("Docs link validation failed:");
		for (const err of errors) console.error(`  - ${err}`);
		process.exit(1);
	}
}

const root = process.cwd();
const siteDir = path.join(root, "site");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
	version?: string;
};
const version = pkg.version ?? "5.0.0";

fs.rmSync(siteDir, { recursive: true, force: true });
fs.mkdirSync(siteDir, { recursive: true });
fs.writeFileSync(path.join(siteDir, ".nojekyll"), "");

const logoSrc = path.join(root, "typeprobe-logo.webp");
if (fs.existsSync(logoSrc)) {
	fs.copyFileSync(logoSrc, path.join(siteDir, "typeprobe-logo.webp"));
}

for (let idx = 0; idx < PAGES.length; idx++) {
	const page = PAGES[idx]!;
	const md = fs.readFileSync(path.join(root, page.source), "utf8");
	const rendered = renderMarkdown(md, { stripFirstH1: page.isHome });
	const html = renderPage(page, idx, version, rendered.html, rendered.toc, rendered.lead);
	fs.writeFileSync(path.join(siteDir, `${page.slug}.html`), html, "utf8");
}

validateSiteLinks(siteDir);
console.log(`Built ${PAGES.length} docs pages in ${path.relative(root, siteDir)}/ (all internal links & anchors verified).`);
