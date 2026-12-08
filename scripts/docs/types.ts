export interface PageDef {
	readonly slug: string;
	readonly source: string;
	readonly navLabel: string;
	readonly section: string;
	readonly title: string;
	readonly description: string;
	readonly isHome?: boolean;
	readonly subItems?: readonly SidebarSubItem[];
}

export interface SidebarSubItem {
	readonly label: string;
	readonly href: string;
}

export interface NavGroup {
	readonly label: string;
	readonly slugs: readonly string[];
}

export interface TocItem {
	readonly level: number;
	readonly id: string;
	readonly text: string;
	readonly parentText?: string;
}

export interface RenderedMarkdown {
	readonly html: string;
	readonly toc: readonly TocItem[];
	readonly h1Title?: string;
	readonly lead?: string;
	readonly sections: readonly SearchSection[];
}

export interface SearchSection {
	readonly id: string;
	readonly heading: string;
	readonly parentHeading?: string;
	readonly snippet: string;
}

export interface SearchEntry {
	readonly pageSlug: string;
	readonly pageTitle: string;
	readonly sectionLabel: string;
	readonly heading: string;
	readonly parentHeading?: string;
	readonly href: string;
	readonly snippet: string;
}
