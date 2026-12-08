import { CLIENT_SCRIPT, INLINE_THEME_INIT } from "./client.ts";
import { NAV_GROUPS, PAGES, REPO_URL, SITE_URL } from "./config.ts";
import { escapeHtml } from "./highlight.ts";
import { HOME_EXTRA_TOC, renderHomeHero, renderHomeShowcase } from "./home.ts";
import { CSS } from "./styles.ts";
import type { PageDef, RenderedMarkdown, SearchEntry, TocItem } from "./types.ts";

export interface RenderPageInput {
	readonly page: PageDef;
	readonly index: number;
	readonly version: string;
	readonly rendered: RenderedMarkdown;
	readonly searchIndex: readonly SearchEntry[];
}

const MENU_ICON =
	'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13"/></svg>';
const SEARCH_ICON =
	'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="m13.2 13.2 3.3 3.3"/></svg>';
const CLOSE_ICON =
	'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>';
const GITHUB_ICON =
	'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.59 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.38 9.38 0 0 1 12 6.84c.85 0 1.7.12 2.5.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.22 10.22 0 0 0 22 12.25C22 6.59 17.52 2 12 2Z"/></svg>';
const SUN_ICON =
	'<svg class="icon-sun" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="3.5"/><path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7l1.3 1.3M14 14l1.3 1.3M15.3 4.7 14 6M6 14l-1.3 1.3"/></svg>';
const MOON_ICON =
	'<svg class="icon-moon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 11.9A6.8 6.8 0 0 1 8.1 3.5a6.8 6.8 0 1 0 8.4 8.4Z"/></svg>';
const EDIT_ICON =
	'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.2 2.3 13.7 4.8 5.2 13.3 2.2 13.8 2.7 10.8 11.2 2.3Z"/></svg>';

function renderSidebar(currentSlug: string, version: string): string {
	const pageBySlug = new Map(PAGES.map((p) => [p.slug, p]));

	const groupsHtml = NAV_GROUPS.map((group) => {
		const itemsHtml = group.slugs
			.map((slug) => {
				const p = pageBySlug.get(slug);
				if (!p) return "";
				const isCurrent = p.slug === currentSlug;
				const cls = isCurrent ? "nav-link is-active" : "nav-link";
				const aria = isCurrent ? ' aria-current="page"' : "";
				const subHtml =
					p.subItems && p.subItems.length > 0
						? `<ul class="nav-sub">${p.subItems
								.map((sub) => {
									const isCodeLabel = p.slug === "cli";
									const labelHtml = isCodeLabel
										? `<span class="nav-sub-code">${escapeHtml(sub.label)}</span>`
										: escapeHtml(sub.label);
									return `<li><a href="${escapeHtml(sub.href)}">${labelHtml}</a></li>`;
								})
								.join("")}</ul>`
						: "";
				return `<li><a class="${cls}" href="./${p.slug}.html"${aria}>${escapeHtml(p.navLabel)}</a>${subHtml}</li>`;
			})
			.join("");

		return `<div class="nav-group"><p class="nav-group-label">${escapeHtml(group.label)}</p><ul class="nav-list">${itemsHtml}</ul></div>`;
	}).join("");

	return [
		'<aside class="sidebar" aria-label="Documentation navigation">',
		groupsHtml,
		`<div class="sidebar-foot"><a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">typeprobe v${escapeHtml(version)} on GitHub &rarr;</a></div>`,
		"</aside>",
	].join("");
}

function renderToc(toc: readonly TocItem[], sourcePath: string): string {
	const listHtml =
		toc.length > 0
			? `<ul class="toc-list">${toc
					.map(
						(item) =>
							`<li class="toc-h${item.level}"><a href="#${item.id}">${escapeHtml(item.text)}</a></li>`,
					)
					.join("")}</ul>`
			: "";

	const editUrl = `${REPO_URL}/blob/master/${sourcePath}`;

	return [
		'<aside class="toc" aria-label="On this page">',
		toc.length > 0 ? '<p class="toc-title">On this page</p>' : "",
		listHtml,
		`<a class="toc-edit" href="${escapeHtml(editUrl)}" target="_blank" rel="noopener noreferrer">${EDIT_ICON}<span>Edit this page</span></a>`,
		'<a class="toc-top" href="#tp-top">&uarr; Back to top</a>',
		"</aside>",
	].join("");
}

function renderPager(index: number): string {
	const prev = index > 0 ? PAGES[index - 1] : undefined;
	const next = index + 1 < PAGES.length ? PAGES[index + 1] : undefined;

	const prevHtml = prev
		? `<a class="pager-link" href="./${prev.slug}.html"><span class="pager-dir">&larr; Previous</span><span class="pager-name">${escapeHtml(prev.navLabel)}</span></a>`
		: "";
	const nextHtml = next
		? `<a class="pager-link pager-next" href="./${next.slug}.html"><span class="pager-dir">Next &rarr;</span><span class="pager-name">${escapeHtml(next.navLabel)}</span></a>`
		: "";

	return `<nav class="pager" aria-label="Pagination">${prevHtml}${nextHtml}</nav>`;
}

function renderSearchModal(): string {
	return [
		'<div class="search-modal" id="tp-search-modal" role="dialog" aria-modal="true" aria-label="Search documentation" hidden>',
		'<div class="search-panel">',
		'<div class="search-field">',
		SEARCH_ICON,
		'<input class="search-input" id="tp-search-input" type="search" placeholder="Search commands, flags, rules, helpers..." autocomplete="off" spellcheck="false" aria-label="Search documentation" />',
		`<button class="icon-btn search-close" id="tp-search-close" type="button" aria-label="Close search">${CLOSE_ICON}</button>`,
		"</div>",
		'<ul class="search-results" id="tp-search-results" role="listbox" aria-label="Search results"></ul>',
		'<p class="search-empty" id="tp-search-empty" hidden></p>',
		'<div class="search-foot">',
		'<span><kbd>&uarr;</kbd><kbd>&darr;</kbd> Navigate</span>',
		'<span><kbd>&crarr;</kbd> Open</span>',
		'<span><kbd>Esc</kbd> Close</span>',
		"</div>",
		"</div>",
		"</div>",
	].join("");
}

export function renderPage(input: RenderPageInput): string {
	const { page, index, version, rendered, searchIndex } = input;
	const canonicalUrl = `${SITE_URL}${page.slug === "index" ? "" : `${page.slug}.html`}`;
	const seenToc = new Set<string>();
	const toc: readonly TocItem[] = (
		page.isHome ? [...rendered.toc, ...HOME_EXTRA_TOC] : rendered.toc
	).filter((item) => {
		if (seenToc.has(item.id)) return false;
		seenToc.add(item.id);
		return true;
	});

	const mainBodyHtml = page.isHome
		? `${renderHomeHero(version, rendered.lead)}<div class="prose">${rendered.html}\n${renderHomeShowcase()}</div>`
		: `<p class="eyebrow">${escapeHtml(page.section)}</p><div class="prose">${rendered.html}</div>`;

	const embeddedSearchJson = JSON.stringify(searchIndex).replaceAll("<", "\\u003c");

	return `<!doctype html>
<html lang="en" id="tp-top">
<head>
	<meta charset="utf-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1" />
	<title>${escapeHtml(page.title)}</title>
	<meta name="description" content="${escapeHtml(page.description)}" />
	<meta property="og:title" content="${escapeHtml(page.title)}" />
	<meta property="og:description" content="${escapeHtml(page.description)}" />
	<meta property="og:type" content="website" />
	<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
	<link rel="icon" type="image/svg+xml" href="./typeprobe-logo.svg" />
	<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
	<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" />
	${INLINE_THEME_INIT}
	<style>${CSS}</style>
</head>
<body>
	<a class="skip-link" href="#tp-main">Skip to content</a>
	<header class="topbar">
		<div class="topbar-inner">
			<button class="icon-btn menu-btn" id="tp-menu-btn" type="button" aria-label="Toggle navigation" aria-expanded="false">${MENU_ICON}</button>
			<a class="brand" href="./index.html">
				<img src="./typeprobe-logo.svg" alt="typeprobe" width="26" height="26" />
				<span class="brand-name">typeprobe</span>
				<span class="brand-version">v${escapeHtml(version)}</span>
			</a>
			<div class="topbar-search">
				<button class="search-trigger" id="tp-search-trigger" type="button" aria-label="Search documentation">
					${SEARCH_ICON}
					<span class="search-trigger-label">Search docs...</span>
					<kbd id="tp-search-kbd">&#8984;K</kbd>
				</button>
			</div>
			<div class="topbar-actions">
				<a class="icon-btn" href="${REPO_URL}" target="_blank" rel="noopener noreferrer" aria-label="typeprobe on GitHub" title="GitHub">${GITHUB_ICON}</a>
				<button class="icon-btn theme-toggle" id="tp-theme-toggle" type="button" aria-label="Switch color theme">${SUN_ICON}${MOON_ICON}</button>
			</div>
		</div>
	</header>
	<div class="layout">
		${renderSidebar(page.slug, version)}
		<div class="backdrop" id="tp-backdrop" aria-hidden="true"></div>
		<main class="main" id="tp-main">
			<div class="content">
				${mainBodyHtml}
				${renderPager(index)}
				<footer class="footer">
					<span class="footer-brand">
						<img src="./typeprobe-logo.svg" alt="" width="18" height="18" />
						<span>typeprobe v${escapeHtml(version)} &mdash; TS7 + Effect v4 type-surface testguard</span>
					</span>
					<nav class="footer-links" aria-label="Footer">
						<a href="./cli.html">CLI</a>
						<a href="./testing.html">Testing</a>
						<a href="./type-craft.html">Type-Craft</a>
						<a href="./architecture.html">Architecture</a>
						<a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub</a>
					</nav>
				</footer>
			</div>
		</main>
		${renderToc(toc, page.source)}
	</div>
	${renderSearchModal()}
	<script id="tp-search-data" type="application/json">${embeddedSearchJson}</script>
	${CLIENT_SCRIPT}
</body>
</html>
`;
}
