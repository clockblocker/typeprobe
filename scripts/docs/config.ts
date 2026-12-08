import type { NavGroup, PageDef } from "./types.ts";

export const REPO_URL = "https://github.com/clockblocker/typeprobe";
export const SITE_URL = "https://clockblocker.github.io/typeprobe/";

export const PAGES: readonly PageDef[] = [
	{
		slug: "index",
		source: "docs/index.md",
		navLabel: "Overview",
		section: "Start Here",
		title: "typeprobe — TypeScript 7 Type-Surface Toolkit for Humans & Coding Agents",
		description:
			"Inspect, benchmark, and gate TypeScript exported type surfaces — catch 40 KB hover walls, silent any leaks, broken autocomplete, and runaway instantiations.",
		isHome: true,
		subItems: [
			{ label: "Quick Start", href: "./index.html#quick-start" },
			{ label: "The 7 Commands", href: "./index.html#the-7-commands" },
			{ label: "Evidence & ROI", href: "./index.html#evidence-roi" },
			{ label: "For Coding Agents", href: "./index.html#for-coding-agents" },
		],
	},
	{
		slug: "cli",
		source: "docs/cli.md",
		navLabel: "CLI Reference",
		section: "Reference",
		title: "CLI Reference — typeprobe v5",
		description:
			"Complete reference for audit, diff, hover, api, eval, trace, and guide commands, flags, smart defaults, watchdog timeouts, and JSON contracts.",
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
		title: "Testing Library (typeprobe/testing) — typeprobe v5",
		description:
			"Async type-surface assertions for bun:test and Vitest, cursor completion locks, readability rules, fixture patterns, and Effect v4 Typeprobe service usage.",
		subItems: [
			{ label: "Target Selectors", href: "./testing.html#target-selectors" },
			{ label: "Core Helpers", href: "./testing.html#core-helpers" },
			{ label: "Readability Rules", href: "./testing.html#readability-rules-built-in-exemptions" },
			{ label: "Effect v4 Service", href: "./testing.html#consuming-typeprobe-directly-in-effect-v4" },
		],
	},
	{
		slug: "benchmarks",
		source: "docs/benchmarks.md",
		navLabel: "Benchmarks & Field Notes",
		section: "Evidence",
		title: "Benchmarks & Field Notes — typeprobe v5",
		description:
			"Blinded A/B protocol, verified better-gh and texteater monorepo case studies, honest tradeoffs, and real failure modes that shaped typeprobe v5.",
		subItems: [
			{ label: "Evaluation Protocol", href: "./benchmarks.html#evaluation-protocol" },
			{
				label: "better-gh Case Study",
				href: "./benchmarks.html#case-study-1-better-gh-effect-v4-graphql-schema-codegen-client-wiring",
			},
			{
				label: "texteater Case Study",
				href: "./benchmarks.html#case-study-2-texteater-137-route-generated-unit-type-algebra",
			},
			{
				label: "Field Notes",
				href: "./benchmarks.html#field-notes-real-failure-modes-that-shaped-typeprobe-v5",
			},
			{
				label: "When It Pays Off",
				href: "./benchmarks.html#when-typeprobe-pays-off-and-when-plain-tsc-is-enough",
			},
		],
	},
	{
		slug: "type-craft",
		source: "docs/type-craft.md",
		navLabel: "Type-Craft Guide",
		section: "Guides",
		title: "Type-Craft & Monorepo Guide — typeprobe v5",
		description:
			"Type-craft patterns, stopping rules, CodecLike wrappers, Bun workspaces, conditional package exports, @effect/tsgo, and CI gates.",
		subItems: [
			{ label: "The 6 Rules", href: "./type-craft.html#the-6-type-craft-stopping-rules" },
			{
				label: "Verification Patterns",
				href: "./type-craft.html#verification-patterns-typeprobe-eval",
			},
			{ label: "Monorepo Integration", href: "./type-craft.html#monorepo-integration" },
		],
	},
	{
		slug: "architecture",
		source: "docs/architecture.md",
		navLabel: "Architecture",
		section: "Internals",
		title: "Architecture & Compiler Model — typeprobe v5",
		description:
			"TS7-primary engine, virtual FS overlays, compiler binary resolution, lazy shared-worker TS6 cost counting, watchdog timeouts, and single-binary compilation.",
	},
];

export const NAV_GROUPS: readonly NavGroup[] = [
	{ label: "Start Here", slugs: ["index"] },
	{ label: "Reference", slugs: ["cli", "testing"] },
	{ label: "Evidence & Guides", slugs: ["benchmarks", "type-craft"] },
	{ label: "Internals", slugs: ["architecture"] },
];
