import fs from "node:fs";
import path from "node:path";
import { PAGES } from "./docs/config.ts";
import { getHomeSectionReplacements } from "./docs/home.ts";
import { renderMarkdown } from "./docs/markdown.ts";
import { buildSearchIndex } from "./docs/search.ts";
import { renderPage } from "./docs/template.ts";
import { validateSiteLinks } from "./docs/validate.ts";

const root = process.cwd();
const siteDir = path.join(root, "site");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
	version?: string;
};
const version = pkg.version ?? "5.0.0";

fs.rmSync(siteDir, { recursive: true, force: true });
fs.mkdirSync(siteDir, { recursive: true });
fs.writeFileSync(path.join(siteDir, ".nojekyll"), "");

const logoSrc = path.join(root, "typeprobe-logo.svg");
if (fs.existsSync(logoSrc)) {
	fs.copyFileSync(logoSrc, path.join(siteDir, "typeprobe-logo.svg"));
}

const renderedPages = PAGES.map((page) => {
	const md = fs.readFileSync(path.join(root, page.source), "utf8");
	const rendered = renderMarkdown(
		md,
		page.isHome
			? { stripFirstH1: true, replaceSections: getHomeSectionReplacements() }
			: {},
	);
	return { page, rendered };
});

const searchIndex = buildSearchIndex(renderedPages);
fs.writeFileSync(
	path.join(siteDir, "search-index.json"),
	`${JSON.stringify(searchIndex, null, "\t")}\n`,
	"utf8",
);

for (let idx = 0; idx < renderedPages.length; idx++) {
	const { page, rendered } = renderedPages[idx]!;
	const html = renderPage({
		page,
		index: idx,
		version,
		rendered,
		searchIndex,
	});
	fs.writeFileSync(path.join(siteDir, `${page.slug}.html`), html, "utf8");
}

validateSiteLinks(siteDir);
console.log(
	`Built ${PAGES.length} docs pages + search-index.json (${searchIndex.length} entries) in ${path.relative(root, siteDir)}/ (all internal links & anchors verified).`,
);
