import { stripInlineMarkdown } from "./markdown.ts";
import type { PageDef, RenderedMarkdown, SearchEntry } from "./types.ts";

function truncateSnippet(text: string, maxLen = 180): string {
	const normalized = text.replace(/\s+/g, " ").trim();
	if (normalized.length <= maxLen) return normalized;
	const sliced = normalized.slice(0, maxLen);
	const cut = sliced.lastIndexOf(" ");
	const best = cut > Math.floor(maxLen * 0.6) ? sliced.slice(0, cut) : sliced;
	return `${best.replace(/[,:;\-\s]+$/, "")}…`;
}

export function buildSearchIndex(
	pages: readonly { readonly page: PageDef; readonly rendered: RenderedMarkdown }[],
): SearchEntry[] {
	const entries: SearchEntry[] = [];
	const seenHrefs = new Set<string>();

	for (const { page, rendered } of pages) {
		const pageHref = `./${page.slug}.html`;
		if (!seenHrefs.has(pageHref)) {
			seenHrefs.add(pageHref);
			const rawLead = rendered.lead ? stripInlineMarkdown(rendered.lead) : page.description;
			entries.push({
				pageSlug: page.slug,
				pageTitle: page.navLabel,
				sectionLabel: page.section,
				heading: rendered.h1Title ?? page.navLabel,
				href: pageHref,
				snippet: truncateSnippet(rawLead || page.description),
			});
		}

		for (const section of rendered.sections) {
			if (!section.id) continue;
			const href = `./${page.slug}.html#${section.id}`;
			if (seenHrefs.has(href)) continue;
			seenHrefs.add(href);

			entries.push(
				section.parentHeading
					? {
							pageSlug: page.slug,
							pageTitle: page.navLabel,
							sectionLabel: page.section,
							heading: section.heading,
							parentHeading: section.parentHeading,
							href,
							snippet: truncateSnippet(section.snippet || page.description),
						}
					: {
							pageSlug: page.slug,
							pageTitle: page.navLabel,
							sectionLabel: page.section,
							heading: section.heading,
							href,
							snippet: truncateSnippet(section.snippet || page.description),
						},
			);
		}
	}

	return entries;
}
