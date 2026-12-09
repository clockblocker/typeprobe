import { AGENTS_MD_SNIPPET } from "../../src/guide-snippets.ts";
import { escapeHtml, highlightCode } from "./highlight.ts";
import { renderInline } from "./markdown.ts";

const COPY_ICON =
	'<svg class="icon-copy" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3A1.5 1.5 0 0 1 1.5 9V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>';
const CHECK_ICON =
	'<svg class="icon-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>';

const AUDIT_CMD = "typeprobe audit src --readable --no-any --cost";
const AGENTS_CMD = "typeprobe guide --agents-md";

function edLine(num: number, tsCode: string): string {
	const highlighted = tsCode ? highlightCode(tsCode, "ts") : " ";
	return `<div class="ed-line"><span class="ed-ln" aria-hidden="true">${num}</span><span class="ed-lc">${highlighted}</span></div>`;
}

function renderInspector(): string {
	const beforePopLines = [
		'<span class="pop-line"><span class="tok-keyword">const</span> OrderSchema: S.<span class="tok-type">Struct</span>&lt;{ <span class="tok-keyword">readonly</span> id: S.<span class="tok-type">String</span>; <span class="tok-keyword">readonly</span> customer: S.<span class="tok-type">Struct</span>&lt;{</span>',
		'<span class="pop-line">  <span class="tok-keyword">readonly</span> id: S.<span class="tok-type">String</span>; <span class="tok-keyword">readonly</span> email: S.<span class="tok-type">String</span>; <span class="tok-keyword">readonly</span> billing: S.<span class="tok-type">Struct</span>&lt;{ ... }&gt;;</span>',
		'<span class="pop-line">  <span class="tok-keyword">readonly</span> shipping: S.<span class="tok-type">Struct</span>&lt;{ ... }&gt;; }&gt;; <span class="tok-keyword">readonly</span> items: S.<span class="tok-type">$Array</span>&lt;S.<span class="tok-type">Struct</span>&lt;{</span>',
		'<span class="pop-line">  <span class="tok-keyword">readonly</span> sku: S.<span class="tok-type">String</span>; <span class="tok-keyword">readonly</span> qty: S.<span class="tok-type">Number</span>; <span class="tok-keyword">readonly</span> meta: S.<span class="tok-type">Any</span>; }&gt;&gt;; }&gt;</span>',
	].join("");

	const afterPopLines =
		'<span class="pop-line"><span class="tok-keyword">const</span> OrderSchema: S.<span class="tok-type">Decoder</span>&lt;<span class="tok-type">Order</span>, <span class="tok-type">never</span>&gt;</span>';

	const topLines = [
		edLine(1, 'import * as S from "effect/Schema"'),
		edLine(2, 'import type { Customer, LineItem } from "./types.ts"'),
		edLine(3, ""),
		edLine(4, "export interface Order {"),
		edLine(
			5,
			"  readonly id: string; readonly customer: Customer; readonly items: readonly LineItem[];",
		),
		edLine(6, "}"),
		edLine(7, ""),
	].join("");

	const hotLine = [
		'<div class="ed-hot">',
		'<div class="hover-pop-wrap">',
		`<div class="hover-pop when-before"><div class="pop-sig">${beforePopLines}</div><div class="pop-foot"><span class="badge badge-danger">305 inst</span><span class="badge badge-danger">453c</span><span class="badge badge-danger">depth 6</span><span>module: 872 surface &middot; 1 any-leak</span></div></div>`,
		`<div class="hover-pop when-after"><div class="pop-sig">${afterPopLines}</div><div class="pop-foot"><span class="badge badge-mint">0 inst</span><span class="badge badge-mint">23c</span><span class="badge badge-mint">depth 1</span><span>module: 4 surface &middot; 0 issues</span></div></div>`,
		"</div>",
		'<div class="ed-line"><span class="ed-ln" aria-hidden="true">8</span><span class="ed-lc">',
		'<span class="tok-keyword">export</span> <span class="tok-keyword">const</span> ',
		'<span class="hover-target">OrderSchema</span>',
		'<span class="when-before"> <span class="tok-op">=</span> S.<span class="tok-type">Struct</span>({</span>',
		'<span class="when-after"><span class="tok-op">:</span> S.<span class="tok-type">Decoder</span>&lt;<span class="tok-type">Order</span>&gt; <span class="tok-op">=</span> S.<span class="tok-type">Struct</span>({</span>',
		"</span></div>",
		"</div>",
	].join("");

	const bottomLines = [
		edLine(9, "  id: S.String, customer: CustomerSchema,"),
		edLine(10, "  items: S.Array(LineItemSchema),"),
		edLine(11, "})"),
	].join("");

	return [
		'<section class="inspector tp-vesper" data-state="before" aria-label="Before and after hover readability comparison">',
		'<div class="inspector-head">',
		'<div class="inspector-dots" aria-hidden="true"><span></span><span></span><span></span></div>',
		'<div class="inspector-file"><span class="ts-badge">TS</span><span>src/orders/schema.ts</span></div>',
		'<div class="seg" role="group" aria-label="Hover comparison state">',
		'<button class="seg-btn" type="button" data-inspect="before" aria-pressed="true">Before <span class="seg-meta">453c</span></button>',
		'<button class="seg-btn" type="button" data-inspect="after" aria-pressed="false">After <span class="seg-meta">23c</span></button>',
		"</div>",
		"</div>",
		`<div class="inspector-stage">${topLines}${hotLine}${bottomLines}</div>`,
		'<div class="inspector-caption"><span>Unannotated combinator export vs. explicit module boundary &middot; <a href="./type-craft.html#interface-patterns">Type-Craft Guide &rarr;</a></span><span>Click <code>After</code> to compare</span></div>',
		"</section>",
	].join("");
}

export function renderHomeHero(version: string, lead?: string): string {
	const rawLead =
		lead ??
		"Audit, diff, and gate TypeScript exported type surfaces — built on TypeScript 7.\n\n`tsc --noEmit` proves code compiles, not that module boundaries stay clean. `typeprobe` catches hover walls, silent `any` leaks, broken autocomplete, and runaway instantiations when cleaning up a codebase or designing deep modules behind thin interfaces.";
	const paragraphs = rawLead
		.split(/\n\n+/)
		.map((p) => p.trim())
		.filter(Boolean);
	const leadHtml = paragraphs
		.map((p, idx) => `<p class="${idx === 0 ? "hero-lead" : "hero-sub"}">${renderInline(p)}</p>`)
		.join("");

	return [
		'<section class="home-hero">',
		'<div class="hero-brand">',
		'<img class="hero-logo" src="./typeprobe-logo.svg" alt="typeprobe logo" width="44" height="44" />',
		`<span class="version-pill"><span class="dot" aria-hidden="true"></span>v${escapeHtml(version)} &middot; TS7 + Effect v4</span>`,
		"</div>",
		'<h1 class="hero-title">typeprobe</h1>',
		leadHtml,
		'<div class="hero-actions">',
		'<a class="btn btn-primary" href="#quick-start">Quick Start <span class="arrow" aria-hidden="true">&rarr;</span></a>',
		'<a class="btn" href="./cli.html">CLI Reference</a>',
		'<a class="btn btn-ghost" href="./type-craft.html">Type-Craft Guide</a>',
		"</div>",
		'<div class="quick-pills">',
		`<button class="quick-pill" type="button" data-copy="${escapeHtml(AUDIT_CMD)}" aria-label="Copy typeprobe audit command">`,
		'<span class="prompt" aria-hidden="true">$</span>',
		'<span class="pill-text">typeprobe audit src <span class="pill-op">--readable --no-any --cost</span></span>',
		`<span class="pill-copy">${COPY_ICON}${CHECK_ICON}<span class="copy-label">Copy</span></span>`,
		"</button>",
		`<button class="quick-pill" type="button" data-copy="${escapeHtml(AGENTS_CMD)}" aria-label="Copy AGENTS.md setup command">`,
		'<span class="prompt" aria-hidden="true">$</span>',
		'<span class="pill-text">typeprobe guide <span class="pill-op">--agents-md</span></span>',
		`<span class="pill-copy">${COPY_ICON}${CHECK_ICON}<span class="copy-label">Copy</span></span>`,
		"</button>",
		"</div>",
		renderInspector(),
		"</section>",
	].join("");
}

interface CliPreview {
	readonly id: string;
	readonly name: string;
	readonly desc: string;
	readonly cmd: string;
	readonly lines: readonly string[];
}

function renderAgentsMdLines(): readonly string[] {
	return AGENTS_MD_SNIPPET.trimEnd()
		.split("\n")
		.map((line) => {
			if (line.startsWith("## ")) {
				return `<span class="o-head">${escapeHtml(line)}</span>`;
			}
			return escapeHtml(line).replace(/`([^`]+)`/g, '<span class="o-warn">`$1`</span>');
		});
}

const CLI_PREVIEWS: readonly CliPreview[] = [
	{
		id: "audit",
		name: "audit",
		desc: "Readability issues, <code>any</code> leaks, and <code>surface</code> + <code>check</code> costs across a module.",
		cmd: "typeprobe audit src/orders/users.ts --readable --no-any --cost",
		lines: [
			'<span class="o-head">## src/orders/users.ts (3 symbols | 4 issues | 150 chars | max-depth 1 | surface: 22 inst, 26 types | check: 20 inst, 25 types)</span>',
			'- <span class="o-head">PublicUser</span> <span class="o-dim">(type, L2) [22 inst, 24 types | 67c, d1]</span>: <span class="o-type">type PublicUser = Omit&lt;Base, "secret"&gt; &amp; { readonly role: string; }</span>',
			'    <span class="o-warn">! [object-intersection]</span> Omit&lt;Base, "secret"&gt; &amp; { readonly role: string; } intersects an object type; a single flattened object type reads better.',
			'    <span class="o-warn">! [utility-type]</span> Omit&lt;Base, "secret"&gt; is unresolved: TypeScript printed Omit&lt;...&gt; instead of the type it produces.',
			'- <span class="o-head">parseMeta</span> <span class="o-dim">(const, L3) [0 inst, 1 types | 17c, d1]</span>: <span class="o-bad">(raw: any) =&gt; any</span>',
			'    <span class="o-bad">! [any-leak]</span> Printed type leaks `any`, weakening type safety. <span class="o-dim">(&times;2)</span>',
			'- <span class="o-head">CleanUser</span> <span class="o-dim">(interface, L4) [0 inst, 1 types | 66c, d1]</span>: <span class="o-type">interface CleanUser { readonly id: string; readonly role: string }</span>',
		],
	},
	{
		id: "diff",
		name: "diff",
		desc: "In-memory semantic type diff against a git ref with regression gating.",
		cmd: "typeprobe diff HEAD src/api.ts --fail-on-regressions",
		lines: [
			'<span class="o-head"># Type Surface Diff vs HEAD (1 files | +0 -0 ~1 | 1 regression)</span>',
			'<span class="o-warn">~</span> src/api.ts:12 <span class="o-head">createClient</span> <span class="o-dim">(function)</span> <span class="o-bad">[REGRESSION: Omit]</span>',
			'    <span class="o-dim">-</span> (opts: <span class="o-type">ClientOptions</span>) =&gt; <span class="o-type">Client</span>',
			'    <span class="o-ok">+</span> (opts: <span class="o-type">Omit&lt;ClientOptions, "token"&gt;</span>) =&gt; <span class="o-type">Client</span>',
			'    <span class="o-bad">! [utility-type]</span> Omit&lt;ClientOptions, "token"&gt; is unresolved: TypeScript printed Omit&lt;...&gt; instead of the type it produces.',
		],
	},
	{
		id: "hover",
		name: "hover",
		desc: "Symbol hovers, expandable LSP tooltips (<code>--verbosity</code>), or cursor completion checks.",
		cmd: "typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED",
		lines: [
			'<span class="o-head"># src/fixture.ts:12:33 (2 completions)</span>',
			'<span class="o-str">CLOSED</span>, <span class="o-str">OPEN</span>',
			'<span class="o-ok">contains: ok (OPEN, CLOSED)</span>',
		],
	},
	{
		id: "api",
		name: "api",
		desc: "TS7-resolved package exports and filtered members without grepping <code>.d.ts</code> files.",
		cmd: 'typeprobe api typescript/unstable/async Checker --grep "Export|Alias" -p tsconfig.json',
		lines: [
			'<span class="o-head"># typescript/unstable/async (1/92 exports)</span>',
			'- <span class="o-head">Checker</span> <span class="o-dim">(class &mdash; node_modules/typescript/dist/api/async/api.d.ts:207)</span>: <span class="o-type">class Checker</span> { getExportSpecifierLocalTargetSymbol(node: <span class="o-type">Node</span>): <span class="o-type">Promise&lt;Symbol | undefined&gt;</span>; getAliasedSymbol(symbol: <span class="o-type">Symbol</span>): <span class="o-type">Promise&lt;Symbol&gt;</span>; getImmediateAliasedSymbol(symbol: <span class="o-type">Symbol</span>): <span class="o-type">Promise&lt;Symbol | undefined&gt;</span>; getExportsOfModule(symbol: <span class="o-type">Symbol</span>): <span class="o-type">Promise&lt;readonly Symbol[]&gt;</span>; getMemberInModuleExports(symbol: <span class="o-type">Symbol</span>, name: <span class="o-type">string</span>): <span class="o-type">Promise&lt;Symbol | undefined&gt;</span>; <span class="o-dim">/* 5/71 members matching /Export|Alias/ */</span> }',
		],
	},
	{
		id: "eval",
		name: "eval",
		desc: "Benchmark candidate types or <code>/*|*/</code> completions via stdin with zero scratch files.",
		cmd: "typeprobe eval -p tsconfig.json --cost --no-any <<< 'import * as S from \"effect/Schema\"; export const Raw = S.Struct({ id: S.String }); export const Boundary: S.Decoder<{ readonly id: string }> = Raw;'",
		lines: [
			'<span class="o-head">## Inferred Types (surface: 45 inst, 131 types | check: 545 inst, 502 types)</span>',
			'- <span class="o-head">Raw</span> <span class="o-dim">(const, L1) [45 inst, 125 types | 36c, d2]</span>: <span class="o-type">S.Struct&lt;{ readonly id: S.String; }&gt;</span>',
			'- <span class="o-head">Boundary</span> <span class="o-dim">(const, L1) [0 inst, 27 types | 42c, d2]</span>: <span class="o-type">S.Decoder&lt;{ readonly id: string; }, never&gt;</span>',
		],
	},
	{
		id: "trace",
		name: "trace",
		desc: "TS7 check-time breakdown by directory, file, and hot expression.",
		cmd: "typeprobe trace -p tsconfig.json --top 15",
		lines: [
			'<span class="o-head"># TS7 Typecheck Trace (tsconfig.json | wall 337.6ms | cpu 835.2ms | 46 files)</span>',
			'<span class="o-warn">! limit events:</span> typeRelatedToDiscriminatedType_DepthLimit &times;1',
			'<span class="o-head">## Directories (depth 3)</span>',
			'- <span class="o-head">src/services</span>: 171.7ms (20.6%, 1 file)',
			'- <span class="o-head">src/core</span>: 164.3ms (19.7%, 11 files)',
			'<span class="o-head">## Hot Expressions &amp; Declarations (15/30)</span>',
			'- <span class="o-head">src/services/Typeprobe.ts:1174:23</span> <span class="o-dim">[checkExpression, 89.4ms]</span>: <span class="o-type">Effect.gen(function* () { ... })</span>',
		],
	},
	{
		id: "guide",
		name: "guide",
		desc: "Built-in CLI cheat sheet, <code>--testing</code> reference, and <code>--agents-md</code> snippet.",
		cmd: "typeprobe guide --agents-md",
		lines: renderAgentsMdLines(),
	},
];

interface CommandCard {
	readonly sub: string;
	readonly href: string;
	readonly desc: string;
}

const COMMAND_CARDS: readonly CommandCard[] = [
	{
		sub: "audit",
		href: "./cli.html#typeprobe-audit",
		desc: "Readability, any-leak, and cost gates",
	},
	{
		sub: "diff",
		href: "./cli.html#typeprobe-diff",
		desc: "Exported type diffs against git refs",
	},
	{
		sub: "hover",
		href: "./cli.html#typeprobe-hover",
		desc: "Hovers, LSP tooltips, and completions",
	},
	{
		sub: "api",
		href: "./cli.html#typeprobe-api",
		desc: "Package and module export lookup",
	},
	{
		sub: "eval",
		href: "./cli.html#typeprobe-eval",
		desc: "In-memory snippet probes and benchmarks",
	},
	{
		sub: "trace",
		href: "./cli.html#typeprobe-trace",
		desc: "Whole-project TS7 check profiling",
	},
	{
		sub: "guide",
		href: "./cli.html#typeprobe-guide",
		desc: "Cheat sheet and AGENTS.md output",
	},
];

interface ReadCard {
	readonly kicker: string;
	readonly title: string;
	readonly href: string;
	readonly desc: string;
}

const READ_CARDS: readonly ReadCard[] = [
	{
		kicker: "Reference",
		title: "CLI Reference",
		href: "./cli.html",
		desc: "Every command, flag, default, exit code, and usage example.",
	},
	{
		kicker: "Reference",
		title: "Testing Library",
		href: "./testing.html",
		desc: "Async bun:test / Vitest assertions, completion locks, readability rules, and Effect v4 service.",
	},
	{
		kicker: "Guide",
		title: "Type-Craft Guide",
		href: "./type-craft.html",
		desc: "Patterns for deep modules behind thin interfaces, eval probes, and monorepo CI gates.",
	},
	{
		kicker: "Internals",
		title: "Architecture",
		href: "./architecture.html",
		desc: "TS7 virtual FS overlays, binary resolution, lazy TS6 cost checking, and single-binary builds.",
	},
];

function renderCliExplorer(): string {
	const tabs = CLI_PREVIEWS.map((item, idx) => {
		const selected = idx === 0 ? "true" : "false";
		const tabindex = idx === 0 ? "0" : "-1";
		return `<button class="cli-tab" type="button" role="tab" id="tp-cli-tab-${item.id}" aria-controls="tp-cli-panel-${item.id}" aria-selected="${selected}" tabindex="${tabindex}" data-cli-tab="${item.id}">${item.name}</button>`;
	}).join("");

	const panels = CLI_PREVIEWS.map((item, idx) => {
		const hidden = idx === 0 ? "" : " hidden";
		const cmdHtml = highlightCode(item.cmd, "bash");
		const outHtml = item.lines
			.map((line) =>
				line === ""
					? '<span class="code-line term-gap"></span>'
					: `<span class="code-line"><span class="out">${line}</span></span>`,
			)
			.join("");

		return [
			`<div class="cli-panel code-block" role="tabpanel" id="tp-cli-panel-${item.id}" aria-labelledby="tp-cli-tab-${item.id}" data-cli-panel="${item.id}"${hidden}>`,
			'<div class="code-head">',
			`<span class="cli-panel-desc">${item.desc}</span>`,
			`<button class="copy-btn" type="button" data-copy="${escapeHtml(item.cmd)}" aria-label="Copy ${escapeHtml(item.name)} command">${COPY_ICON}${CHECK_ICON}<span class="copy-label">Copy</span></button>`,
			"</div>",
			'<div class="code-body"><pre class="term"><code>',
			`<span class="code-line term-cmd"><span class="prompt" aria-hidden="true">$</span><span class="lc">${cmdHtml}</span></span>`,
			outHtml,
			"</code></pre></div>",
			"</div>",
		].join("");
	}).join("");

	return `<div class="cli-explorer"><div class="cli-tabs" role="tablist" aria-label="CLI commands">${tabs}</div>${panels}</div>`;
}

function renderCommandsSection(): string {
	const cmdCards = COMMAND_CARDS.map(
		(card) =>
			`<a class="cmd-card" href="${card.href}"><div class="cmd-card-top"><span class="cmd-name"><span class="cmd-pre">typeprobe </span>${escapeHtml(card.sub)}</span><span class="card-arrow" aria-hidden="true">&rarr;</span></div><span class="cmd-desc">${escapeHtml(card.desc)}</span></a>`,
	).join("");

	return [
		'<section class="home-section">',
		'<h2 id="commands">Commands<a class="heading-anchor" href="#commands" aria-label="Link to Commands">#</a></h2>',
		"<p>Seven commands in one binary, sharing a warm TS7 engine and a built-in <code>--timeout</code> watchdog:</p>",
		renderCliExplorer(),
		`<div class="cmd-grid">${cmdCards}</div>`,
		"</section>",
	].join("");
}

function renderDocsSection(): string {
	const readCards = READ_CARDS.map(
		(card) =>
			`<a class="read-card" href="${card.href}"><div class="read-card-top"><span class="read-kicker">${escapeHtml(card.kicker)}</span><span class="card-arrow" aria-hidden="true">&rarr;</span></div><span class="read-title">${escapeHtml(card.title)}</span><span class="read-desc">${escapeHtml(card.desc)}</span></a>`,
	).join("");

	return [
		'<section class="home-section">',
		'<h2 id="documentation">Documentation<a class="heading-anchor" href="#documentation" aria-label="Link to Documentation">#</a></h2>',
		`<div class="read-grid">${readCards}</div>`,
		"</section>",
	].join("");
}

export function getHomeSectionReplacements(): Readonly<Record<string, string>> {
	return {
		commands: renderCommandsSection(),
		documentation: renderDocsSection(),
	};
}
