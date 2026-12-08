import { escapeHtml, highlightCode } from "./highlight.ts";
import { renderInline } from "./markdown.ts";
import type { TocItem } from "./types.ts";

export const HOME_SKIP_SECTIONS: readonly string[] = [
	"empirical-study-better-gh-effect-v4-graphql-schema",
	"the-6-commands",
	"documentation",
];

export const HOME_EXTRA_TOC: readonly TocItem[] = [
	{
		level: 2,
		id: "empirical-study-better-gh-effect-v4-graphql-schema",
		text: "Empirical Study: better-gh Effect v4 GraphQL Schema",
	},
	{
		level: 2,
		id: "the-6-commands",
		text: "The 6 Commands",
	},
	{
		level: 2,
		id: "documentation",
		text: "Documentation",
	},
];

const COPY_ICON =
	'<svg class="icon-copy" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3A1.5 1.5 0 0 1 1.5 9V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>';
const CHECK_ICON =
	'<svg class="icon-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>';

const QUICK_CMD = "typeprobe audit packages/my-lib --readable --no-any --cost";

function edLine(num: number, tsCode: string): string {
	const highlighted = tsCode ? highlightCode(tsCode, "ts") : " ";
	return `<div class="ed-line"><span class="ed-ln" aria-hidden="true">${num}</span><span class="ed-lc">${highlighted}</span></div>`;
}

function renderInspector(): string {
	const beforePopLines = [
		'<span class="pop-line"><span class="tok-keyword">const</span> IssueSchema: S.<span class="tok-type">Struct</span>&lt;{ <span class="tok-keyword">readonly</span> id: S.<span class="tok-type">String</span>; <span class="tok-keyword">readonly</span> number: S.<span class="tok-type">Int</span>;</span>',
		'<span class="pop-line">  <span class="tok-keyword">readonly</span> state: S.<span class="tok-type">Literals</span>&lt;<span class="tok-keyword">readonly</span> [<span class="tok-string">"OPEN"</span>, <span class="tok-string">"CLOSED"</span>]&gt;; <span class="tok-keyword">readonly</span> author: S.<span class="tok-type">Struct</span>&lt;{</span>',
		'<span class="pop-line">  <span class="tok-keyword">readonly</span> login: S.<span class="tok-type">String</span>; <span class="tok-keyword">readonly</span> avatarUrl: S.<span class="tok-type">String</span>; <span class="tok-keyword">readonly</span> labels: S.<span class="tok-type">Array</span>&lt;...&gt;;</span>',
		'<span class="pop-line"><span class="pop-trunc">  ... 39,412 more characters truncated by TypeScript ...</span> }&gt;</span>',
	].join("");

	const afterPopLines =
		'<span class="pop-line"><span class="tok-keyword">const</span> IssueSchema: <span class="tok-type">CodecLike</span>&lt;<span class="tok-type">Issue</span>, <span class="tok-type">IssueEncoded</span>&gt;</span>';

	const topLines = [
		edLine(1, 'import * as S from "effect/Schema"'),
		edLine(2, 'import type { CodecLike } from "./codec.ts"'),
		edLine(3, 'import { LabelSchema, UserSchema } from "./nodes.ts"'),
		edLine(4, ""),
		edLine(5, 'export interface Issue { readonly id: string; readonly state: "OPEN" | "CLOSED" }'),
		edLine(6, "export interface IssueEncoded { readonly id: string; readonly state: string }"),
		edLine(7, ""),
	].join("");

	const hotLine = [
		'<div class="ed-hot">',
		'<div class="hover-pop-wrap">',
		`<div class="hover-pop when-before"><div class="pop-sig">${beforePopLines}</div><div class="pop-foot"><span class="badge badge-danger">65,986 surface inst</span><span class="badge badge-danger">39,627 chars</span><span>readability: fail</span></div></div>`,
		`<div class="hover-pop when-after"><div class="pop-sig">${afterPopLines}</div><div class="pop-foot"><span class="badge badge-mint">200 surface inst</span><span class="badge badge-mint">26 chars &middot; d2</span><span>readability: pass</span></div></div>`,
		"</div>",
		'<div class="ed-line"><span class="ed-ln" aria-hidden="true">8</span><span class="ed-lc">',
		'<span class="tok-keyword">export</span> <span class="tok-keyword">const</span> ',
		'<span class="hover-target">IssueSchema</span>',
		'<span class="when-before"> <span class="tok-op">=</span> S.<span class="tok-type">Struct</span>({</span>',
		'<span class="when-after"><span class="tok-op">:</span> <span class="tok-type">CodecLike</span><span class="tok-op">&lt;</span><span class="tok-type">Issue</span>, <span class="tok-type">IssueEncoded</span><span class="tok-op">&gt;</span> <span class="tok-op">=</span> S.<span class="tok-type">Struct</span>({</span>',
		"</span></div>",
		"</div>",
	].join("");

	const bottomLines = [
		edLine(9, '  id: S.String, state: S.Literals(["OPEN", "CLOSED"]),'),
		edLine(10, "  author: UserSchema, labels: S.Array(LabelSchema),"),
		edLine(11, "})"),
	].join("");

	return [
		'<section class="inspector tp-vesper" data-state="after" aria-label="Before and after hover readability comparison">',
		'<div class="inspector-head">',
		'<div class="inspector-dots" aria-hidden="true"><span></span><span></span><span></span></div>',
		'<div class="inspector-file"><span class="ts-badge">TS</span><span>packages/gh/src/graphql/issue.schema.ts</span></div>',
		'<div class="seg" role="group" aria-label="Hover comparison state">',
		'<button class="seg-btn" type="button" data-inspect="before" aria-pressed="false">Before <span class="seg-meta">39,627c</span></button>',
		'<button class="seg-btn" type="button" data-inspect="after" aria-pressed="true">After <span class="seg-meta">26c</span></button>',
		"</div>",
		"</div>",
		`<div class="inspector-stage">${topLines}${hotLine}${bottomLines}</div>`,
		'<div class="inspector-caption"><span>Measured on <code>better-gh</code> with <code>typeprobe audit --readable --cost</code></span><span>Flip <code>Before</code> / <code>After</code> to inspect boundary cost</span></div>',
		"</section>",
	].join("");
}

export function renderHomeHero(version: string, lead?: string): string {
	const leadText =
		lead ??
		"A TypeScript 7+ and Effect 4+ type-surface testguard CLI and async testing library. Catch unreadable hovers, silent union widening, broken autocomplete, and runaway instantiation counts before they merge.";

	return [
		'<section class="home-hero">',
		'<div class="hero-brand">',
		'<img class="hero-logo" src="./typeprobe-logo.svg" alt="typeprobe logo" width="44" height="44" />',
		`<span class="version-pill"><span class="dot" aria-hidden="true"></span>v${escapeHtml(version)} &middot; TS7 + Effect v4</span>`,
		"</div>",
		'<h1 class="hero-title">typeprobe</h1>',
		`<p class="hero-lead">${renderInline(leadText)}</p>`,
		'<div class="hero-actions">',
		'<a class="btn btn-primary" href="./cli.html">CLI Reference <span class="arrow" aria-hidden="true">&rarr;</span></a>',
		'<a class="btn" href="./testing.html">Testing Library</a>',
		'<a class="btn btn-ghost" href="./type-craft.html">Type-Craft Guide</a>',
		"</div>",
		`<button class="quick-pill" type="button" data-copy="${escapeHtml(QUICK_CMD)}" aria-label="Copy typeprobe audit command">`,
		'<span class="prompt" aria-hidden="true">$</span>',
		'<span class="pill-text">typeprobe audit packages/my-lib <span class="pill-op">--readable --no-any --cost</span></span>',
		`<span class="pill-copy">${COPY_ICON}${CHECK_ICON}<span class="copy-label">Copy</span></span>`,
		"</button>",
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

const CLI_PREVIEWS: readonly CliPreview[] = [
	{
		id: "audit",
		name: "audit",
		desc: "Gate exported readability, <code>any</code> leaks, and <code>surface</code> + <code>check</code> instantiation budgets.",
		cmd: "typeprobe audit packages/gh/src/graphql --readable --no-any --cost",
		lines: [
			'<span class="o-head">packages/gh/src/graphql/issue.schema.ts</span> <span class="o-dim">(surface: 200 inst | check: 17,249 inst)</span>',
			'  <span class="o-ok">ok</span>  <span class="o-head">IssueSchema</span>: <span class="o-type">CodecLike&lt;Issue, IssueEncoded&gt;</span> <span class="o-dim">[42 inst | 26c, d2]</span>',
			'  <span class="o-ok">ok</span>  <span class="o-head">IssueState</span>: <span class="o-str">"OPEN"</span> | <span class="o-str">"CLOSED"</span> <span class="o-dim">[2 inst | 17c, d1]</span>',
			'  <span class="o-ok">ok</span>  <span class="o-head">decodeIssue</span>: (input: unknown) =&gt; <span class="o-type">Effect&lt;Issue, SchemaError&gt;</span> <span class="o-dim">[18 inst | 44c, d2]</span>',
			"",
			'<span class="o-ok">PASS</span> <span class="o-dim">1 file, 12 exports, 0 readability issues, 0 any-leaks</span>',
		],
	},
	{
		id: "diff",
		name: "diff",
		desc: "Semantic diff of exported type surfaces against a git ref in memory via TS7 virtual FS.",
		cmd: "typeprobe diff HEAD --fail-on-regressions --no-any",
		lines: [
			'<span class="o-head">src/api.ts</span> <span class="o-dim">(vs HEAD, in-memory overlay)</span>',
			'  <span class="o-warn">~</span> <span class="o-head">createClient</span> <span class="o-dim">[changed]</span>',
			'    <span class="o-bad">-</span> (opts: <span class="o-type">ClientOptions</span>) =&gt; <span class="o-type">Client</span>',
			'    <span class="o-ok">+</span> (opts: <span class="o-type">Omit&lt;ClientOptions, "token"&gt;</span>) =&gt; <span class="o-type">Client</span>',
			'    <span class="o-bad">! regression: utility-type (Omit&lt;...&gt;)</span>',
			"",
			'<span class="o-bad">FAIL</span> <span class="o-dim">1 readability regression introduced since HEAD (exit 1)</span>',
		],
	},
	{
		id: "hover",
		name: "hover",
		desc: "Inspect exact hover signatures, metrics, or LSP cursor completions in one warm TS7 session.",
		cmd: "typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED",
		lines: [
			'<span class="o-head">src/fixture.ts:12:33</span> <span class="o-dim">(completions at cursor)</span>',
			'  <span class="o-ok">match</span> <span class="o-str">"OPEN"</span>, <span class="o-str">"CLOSED"</span> <span class="o-dim">(2/2 required completions present)</span>',
			'  <span class="o-dim">entries (2):</span> <span class="o-str">CLOSED</span>, <span class="o-str">OPEN</span>',
			"",
			'<span class="o-ok">PASS</span> <span class="o-dim">all --contains completion locks satisfied</span>',
		],
	},
	{
		id: "api",
		name: "api",
		desc: "Explore TS7-resolved exports of installed packages without grepping <code>node_modules/**/*.d.ts</code>.",
		cmd: "typeprobe api effect/Schema Codec Struct.Fields -p tsconfig.json",
		lines: [
			'<span class="o-head">effect/Schema</span> <span class="o-dim">(node_modules/effect/dist/Schema.d.ts)</span>',
			'  <span class="o-type">interface Codec&lt;T, E = T, RD = never, RE = never&gt;</span> <span class="o-dim">extends Top&lt;T, E, RD, RE&gt;  :418</span>',
			'    <span class="o-dim">own members:</span> Type, Encoded, DecodingServices, EncodingServices, ast, pipe <span class="o-dim">(+20 overloads, --full)</span>',
			'  <span class="o-type">type Struct.Fields</span> = { readonly [x: PropertyKey]: <span class="o-type">Top</span> }  <span class="o-dim">:1892</span>',
		],
	},
	{
		id: "eval",
		name: "eval",
		desc: "Type-check, infer, or lock <code>/*|*/</code> cursor completions on an in-memory snippet.",
		cmd: "typeprobe eval --cost 'import * as S from \"effect/Schema\"; export const Role = S.Literals([\"admin\", \"member\"])'",
		lines: [
			'<span class="o-head">__typeprobe_eval__.ts</span> <span class="o-dim">(0 diagnostics | surface: 31 inst | check: 64 inst)</span>',
			'  <span class="o-ok">ok</span>  <span class="o-head">Role</span>: <span class="o-type">S.Literals&lt;readonly ["admin", "member"]&gt;</span> <span class="o-dim">[31 inst, 28 types | 40c, d2]</span>',
		],
	},
	{
		id: "guide",
		name: "guide",
		desc: "Print the built-in cheat sheet, copy-paste <code>typeprobe/testing</code> reference, or 3-line <code>AGENTS.md</code> block.",
		cmd: "typeprobe guide --agents-md",
		lines: [
			'<span class="o-head">## Type Surface &amp; API Inspection</span>',
			'Use <span class="o-warn">typeprobe api &lt;pkg&gt;</span> instead of reading <span class="o-dim">node_modules/**/*.d.ts</span>,',
			'<span class="o-warn">typeprobe eval</span> instead of scratch <span class="o-dim">.ts</span> files, and <span class="o-warn">typeprobe audit --readable --cost</span>',
			"before merging public exports. Run <span class=\"o-warn\">typeprobe guide</span> for the full rule set.",
		],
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
		desc: "Audit files, globs, directories, and package.json conditional exports for readability, any-leaks, and instantiation budgets.",
	},
	{
		sub: "diff",
		href: "./cli.html#typeprobe-diff",
		desc: "Diff exported types against a git ref in memory via TS7 virtual FS overlays without touching your working tree.",
	},
	{
		sub: "hover",
		href: "./cli.html#typeprobe-hover",
		desc: "Inspect one or more symbols, expressions, or cursor completions in a single warm TS7 session.",
	},
	{
		sub: "api",
		href: "./cli.html#typeprobe-api",
		desc: "Explore TS7-resolved exports of installed packages, workspace directories, or local files — own members by default.",
	},
	{
		sub: "eval",
		href: "./cli.html#typeprobe-eval",
		desc: "Type-check, inspect, or test /*|*/ cursor completions on an in-memory snippet with your real tsconfig.json.",
	},
	{
		sub: "guide",
		href: "./cli.html#typeprobe-guide",
		desc: "Print the 6-command cheat sheet, Type-Craft rules, testing reference (--testing), or AGENTS.md block (--agents-md).",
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
		desc: "Every command, flag, smart default, exit code, and compact vs JSON output contract.",
	},
	{
		kicker: "Reference",
		title: "Testing Library (typeprobe/testing)",
		href: "./testing.html",
		desc: "Async bun:test assertions, completion locks, readability rules, and Effect v4 Typeprobe service usage.",
	},
	{
		kicker: "Guide",
		title: "Type-Craft & Monorepo Guide",
		href: "./type-craft.html",
		desc: "The 5 stopping rules, CodecLike wrappers, Bun workspaces, conditional exports, @effect/tsgo, and CI gates.",
	},
	{
		kicker: "Internals",
		title: "Architecture & Compiler Model",
		href: "./architecture.html",
		desc: "TS7 virtual FS overlays, binary resolution order, lazy TS6 fresh-checker cost counting, and single-binary builds.",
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

export function renderHomeShowcase(): string {
	const studySection = [
		'<section class="home-section">',
		'<h2 id="empirical-study-better-gh-effect-v4-graphql-schema">Empirical Study: <code>better-gh</code> Effect v4 GraphQL Schema<a class="heading-anchor" href="#empirical-study-better-gh-effect-v4-graphql-schema" aria-label="Link to Empirical Study: better-gh Effect v4 GraphQL Schema">#</a></h2>',
		"<p>Measured on an Effect v4 GraphQL schema module in <code>better-gh</code> using <code>typeprobe audit --readable --cost</code>, <code>typeprobe api</code>, and <code>typeprobe eval</code>:</p>",
		'<div class="metric-grid">',
		'<div class="metric"><span class="metric-label">Exported <code>surface</code> instantiations</span><span class="metric-delta">-99.7%</span><span class="metric-values"><span class="from">65,986</span><span>&rarr;</span><span class="to">200</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 99.7%"></span></span><span class="metric-note">Explicit boundary annotation collapses importer cost.</span></div>',
		'<div class="metric"><span class="metric-label">Printed hover length</span><span class="metric-delta">-99.9%</span><span class="metric-values"><span class="from">39,627c</span><span>&rarr;</span><span class="to">26c</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 99.9%"></span></span><span class="metric-note">Replaces 40 KB <code>Schema.Struct</code> walls with one line.</span></div>',
		'<div class="metric"><span class="metric-label">Implementation <code>check</code> cost</span><span class="metric-delta">-56.1%</span><span class="metric-values"><span class="from">39,295</span><span>&rarr;</span><span class="to">17,249</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 56.1%"></span></span><span class="metric-note">Strictly checked initializer bodies with zero casts.</span></div>',
		'<div class="metric"><span class="metric-label"><code>.d.ts</code> reads &amp; scratch files</span><span class="metric-delta">0</span><span class="metric-values"><span class="from">Multiple</span><span>&rarr;</span><span class="to">0</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 100%"></span></span><span class="metric-note">Replaced by <code>typeprobe api</code> and <code>typeprobe eval</code>.</span></div>',
		"</div>",
		'<blockquote class="callout"><p><strong>Why both <code>surface</code> and <code>check</code> matter:</strong> An explicit boundary annotation collapses <code>surface</code> cost for every downstream importer, while <code>check</code> cost still catches runaway initializer bodies without letting anyone cheat with <code>as unknown as</code>.</p></blockquote>',
		"</section>",
	].join("");

	const cmdCards = COMMAND_CARDS.map(
		(card) =>
			`<a class="cmd-card" href="${card.href}"><div class="cmd-card-top"><span class="cmd-name"><span class="cmd-pre">typeprobe </span>${escapeHtml(card.sub)}</span><span class="card-arrow" aria-hidden="true">&rarr;</span></div><span class="cmd-desc">${escapeHtml(card.desc)}</span></a>`,
	).join("");

	const commandsSection = [
		'<section class="home-section">',
		'<h2 id="the-6-commands">The 6 Commands<a class="heading-anchor" href="#the-6-commands" aria-label="Link to The 6 Commands">#</a></h2>',
		"<p>Six commands in one standalone Effect v4 binary, sharing a single warm TS7 engine. Switch tabs to preview compact output or jump straight to the flag reference.</p>",
		renderCliExplorer(),
		`<div class="cmd-grid">${cmdCards}</div>`,
		"</section>",
	].join("");

	const readCards = READ_CARDS.map(
		(card) =>
			`<a class="read-card" href="${card.href}"><div class="read-card-top"><span class="read-kicker">${escapeHtml(card.kicker)}</span><span class="card-arrow" aria-hidden="true">&rarr;</span></div><span class="read-title">${escapeHtml(card.title)}</span><span class="read-desc">${escapeHtml(card.desc)}</span></a>`,
	).join("");

	const docsSection = [
		'<section class="home-section">',
		'<h2 id="documentation">Documentation<a class="heading-anchor" href="#documentation" aria-label="Link to Documentation">#</a></h2>',
		`<div class="read-grid">${readCards}</div>`,
		"</section>",
	].join("");

	return `${studySection}\n${commandsSection}\n${docsSection}`;
}
