import type { NavGroup, PageDef } from "./types.ts";

export const REPO_URL = "https://github.com/clockblocker/typeprobe";
export const SITE_URL = "https://clockblocker.github.io/typeprobe/";

export const PAGES: readonly PageDef[] = [
	{
		slug: "index",
		source: "docs/index.md",
		navLabel: "Overview",
		section: "Start Here",
		title: "typeprobe — TypeScript 7 Type-Surface CLI & Testing Library",
		description:
			"Audit, diff, and gate TypeScript exported type surfaces — catch hover walls, silent any leaks, broken autocomplete, and runaway instantiations.",
		isHome: true,
		subItems: [
			{ label: "Quick Start", href: "./index.html#quick-start" },
			{ label: "Commands", href: "./index.html#commands" },
			{ label: "For Coding Agents", href: "./index.html#for-coding-agents" },
		],
	},
	{
		slug: "cli",
		source: "docs/cli.md",
		navLabel: "CLI Reference",
		section: "Reference",
		title: "CLI Reference — typeprobe",
		description:
			"Commands, flags, exit codes, and examples for audit, diff, hover, api, eval, trace, and guide.",
		subItems: [
			{ label: "audit", href: "./cli.html#typeprobe-audit" },
			{ label: "diff", href: "./cli.html#typeprobe-diff" },
			{ label: "hover", href: "./cli.html#typeprobe-hover" },
			{ label: "api", href: "./cli.html#typeprobe-api" },
			{ label: "eval", href: "./cli.html#typeprobe-eval" },
			{ label: "trace", href: "./cli.html#typeprobe-trace" },
			{ label: "guide", href: "./cli.html#typeprobe-guide" },
		],
	},
	{
		slug: "testing",
		source: "docs/testing.md",
		navLabel: "Testing Library",
		section: "Reference",
		title: "Testing Library (typeprobe/testing) — typeprobe",
		description:
			"Async type-surface assertions for bun:test and Vitest, completion locks, readability rules, and Effect v4 service usage.",
		subItems: [
			{ label: "Target Selectors", href: "./testing.html#target-selectors" },
			{ label: "Core Helpers", href: "./testing.html#core-helpers" },
			{ label: "Readability Rules", href: "./testing.html#readability-rules" },
			{ label: "Effect v4 Service", href: "./testing.html#effect-v4-service" },
		],
	},
	{
		slug: "type-craft",
		source: "docs/type-craft.md",
		navLabel: "Type-Craft Guide",
		section: "Guides",
		title: "Type-Craft Guide — typeprobe",
		description:
			"Patterns for deep TypeScript modules behind thin, readable interfaces, eval verification probes, and monorepo CI gates.",
		subItems: [
			{ label: "Interface Patterns", href: "./type-craft.html#interface-patterns" },
			{ label: "Verification Patterns", href: "./type-craft.html#verification-patterns" },
			{ label: "Monorepo & CI", href: "./type-craft.html#monorepo-ci" },
		],
	},
	{
		slug: "architecture",
		source: "docs/architecture.md",
		navLabel: "Architecture",
		section: "Internals",
		title: "Architecture — typeprobe",
		description:
			"TypeScript 7 engine, virtual FS overlays, binary resolution, lazy TS6 cost checker, and single-binary build.",
	},
];

export const NAV_GROUPS: readonly NavGroup[] = [
	{ label: "Start Here", slugs: ["index"] },
	{ label: "Reference", slugs: ["cli", "testing"] },
	{ label: "Guides", slugs: ["type-craft"] },
	{ label: "Internals", slugs: ["architecture"] },
];
