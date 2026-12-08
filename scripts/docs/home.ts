import { AGENTS_MD_SNIPPET } from "../../src/guide-snippets.ts";
import { escapeHtml, highlightCode } from "./highlight.ts";
import { renderInline } from "./markdown.ts";

const COPY_ICON =
	'<svg class="icon-copy" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3A1.5 1.5 0 0 1 1.5 9V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>';
const CHECK_ICON =
	'<svg class="icon-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>';

const AGENTS_CMD = "typeprobe guide --agents-md";
const AUDIT_CMD = "typeprobe audit packages/my-lib --readable --no-any --cost";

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
		'<span class="pop-line"><span class="tok-keyword">const</span> IssueSchema: <span class="tok-type">CodecLike</span>&lt;<span class="tok-type">Issue</span>&gt;</span>';

	const topLines = [
		edLine(1, 'import * as S from "effect/Schema"'),
		edLine(2, 'import { defineStruct, type CodecLike } from "./codec.ts"'),
		edLine(3, 'import { LabelSchema, UserSchema } from "./nodes.ts"'),
		edLine(4, ""),
		edLine(5, 'export interface Issue { readonly id: string; readonly state: "OPEN" | "CLOSED" }'),
		edLine(6, "  // Every field stays statically checked against Issue — zero casts"),
		edLine(7, ""),
	].join("");

	const hotLine = [
		'<div class="ed-hot">',
		'<div class="hover-pop-wrap">',
		`<div class="hover-pop when-before"><div class="pop-sig">${beforePopLines}</div><div class="pop-foot"><span class="badge badge-danger">65,986 surface</span><span class="badge badge-danger">39,295 check</span><span class="badge badge-danger">39,627c</span><span>readability: fail</span></div></div>`,
		`<div class="hover-pop when-after"><div class="pop-sig">${afterPopLines}</div><div class="pop-foot"><span class="badge badge-mint">200 surface</span><span class="badge badge-mint">17,249 check</span><span class="badge badge-mint">26c &middot; d2</span><span>readability: pass</span></div></div>`,
		"</div>",
		'<div class="ed-line"><span class="ed-ln" aria-hidden="true">8</span><span class="ed-lc">',
		'<span class="tok-keyword">export</span> <span class="tok-keyword">const</span> ',
		'<span class="hover-target">IssueSchema</span>',
		'<span class="when-before"> <span class="tok-op">=</span> S.<span class="tok-type">Struct</span>({</span>',
		'<span class="when-after"><span class="tok-op">:</span> <span class="tok-type">CodecLike</span><span class="tok-op">&lt;</span><span class="tok-type">Issue</span><span class="tok-op">&gt;</span> <span class="tok-op">=</span> <span class="tok-fn">defineStruct</span><span class="tok-op">&lt;</span><span class="tok-type">Issue</span><span class="tok-op">&gt;</span>({</span>',
		"</span></div>",
		"</div>",
	].join("");

	const bottomLines = [
		edLine(9, '  id: S.String, state: S.Literals(["OPEN", "CLOSED"]),'),
		edLine(10, "  author: UserSchema, labels: S.Array(LabelSchema),"),
		edLine(11, "})"),
	].join("");

	return [
		'<section class="inspector tp-vesper" data-state="before" aria-label="Before and after hover readability comparison">',
		'<div class="inspector-head">',
		'<div class="inspector-dots" aria-hidden="true"><span></span><span></span><span></span></div>',
		'<div class="inspector-file"><span class="ts-badge">TS</span><span>packages/gh/src/graphql/issue.schema.ts</span></div>',
		'<div class="seg" role="group" aria-label="Hover comparison state">',
		'<button class="seg-btn" type="button" data-inspect="before" aria-pressed="true">Before <span class="seg-meta">39,627c</span></button>',
		'<button class="seg-btn" type="button" data-inspect="after" aria-pressed="false">After <span class="seg-meta">26c</span></button>',
		"</div>",
		"</div>",
		`<div class="inspector-stage">${topLines}${hotLine}${bottomLines}</div>`,
		'<div class="inspector-caption"><span>Measured on <code>better-gh</code> with <code>typeprobe audit --readable --cost</code></span><span>Click <code>After</code> to see the Type-Craft boundary pass</span></div>',
		"</section>",
	].join("");
}

export function renderHomeHero(version: string, lead?: string): string {
	const rawLead =
		lead ??
		"A TypeScript 7 type-surface toolkit for humans and coding agents.\n\nBenchmark type designs in memory, inspect package APIs without reading `.d.ts` walls, and catch hover explosions, silent `any` leaks, broken autocomplete, and runaway instantiations.";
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
		'<a class="btn btn-primary" href="#for-coding-agents-30-second-setup">Agent Setup <span class="arrow" aria-hidden="true">&rarr;</span></a>',
		'<a class="btn" href="./cli.html">CLI Reference</a>',
		'<a class="btn btn-ghost" href="./type-craft.html">Type-Craft Guide</a>',
		"</div>",
		'<div class="quick-pills">',
		`<button class="quick-pill" type="button" data-copy="${escapeHtml(AGENTS_CMD)}" aria-label="Copy AGENTS.md setup command">`,
		'<span class="prompt" aria-hidden="true">$</span>',
		'<span class="pill-text">typeprobe guide <span class="pill-op">--agents-md</span></span>',
		`<span class="pill-copy">${COPY_ICON}${CHECK_ICON}<span class="copy-label">Copy</span></span>`,
		"</button>",
		`<button class="quick-pill" type="button" data-copy="${escapeHtml(AUDIT_CMD)}" aria-label="Copy typeprobe audit command">`,
		'<span class="prompt" aria-hidden="true">$</span>',
		'<span class="pill-text">typeprobe audit packages/my-lib <span class="pill-op">--readable --no-any --cost</span></span>',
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
			return escapeHtml(line).replace(
				/`([^`]+)`/g,
				'<span class="o-warn">`$1`</span>',
			);
		});
}

const CLI_PREVIEWS: readonly CliPreview[] = [
	{
		id: "api",
		name: "api",
		desc: "Explore TS7-resolved package exports and filter members with <code>--grep</code> — zero <code>node_modules/**/*.d.ts</code> reads.",
		cmd: 'typeprobe api typescript/unstable/async Checker --grep "Export|Alias" -p tsconfig.json',
		lines: [
			'<span class="o-head"># typescript/unstable/async (1/92 exports)</span>',
			'- <span class="o-head">Checker</span> <span class="o-dim">(class &mdash; node_modules/typescript/dist/api/async/api.d.ts:207)</span>: <span class="o-type">class Checker</span> {',
			'    getExportSpecifierLocalTargetSymbol(node: <span class="o-type">Node</span>): <span class="o-type">Promise&lt;Symbol | undefined&gt;</span>;',
			'    getAliasedSymbol(symbol: <span class="o-type">Symbol</span>): <span class="o-type">Promise&lt;Symbol&gt;</span>;',
			'    getExportsOfModule(symbol: <span class="o-type">Symbol</span>): <span class="o-type">Promise&lt;readonly Symbol[]&gt;</span>;',
			'    <span class="o-dim">/* 5/71 members matching /Export|Alias/ */</span> }',
		],
	},
	{
		id: "eval",
		name: "eval",
		desc: "A/B-benchmark candidate type designs in memory with <code>--cost --no-any</code> (or <code>/*|*/ --completions</code>) — zero scratch <code>.ts</code> files.",
		cmd: "typeprobe eval --cost --no-any -p tsconfig.json < candidate-ab.ts",
		lines: [
			'<span class="o-head">## Inferred Types (surface: 214 inst, 162 types | check: 842 inst, 391 types)</span>',
			'- <span class="o-head">RawIssue</span> <span class="o-dim">(const, L3) [196 inst, 140 types | 184c, d4]</span>: <span class="o-type">S.Struct&lt;{ readonly id: S.String; readonly state: S.Literals&lt;readonly ["OPEN", "CLOSED"]&gt;; }&gt;</span>',
			'- <span class="o-head">WrappedIssue</span> <span class="o-dim">(const, L4) [18 inst, 22 types | 16c, d2]</span>: <span class="o-type">CodecLike&lt;Issue&gt;</span>',
		],
	},
	{
		id: "audit",
		name: "audit",
		desc: "Gate readability, silent <code>any</code> leaks, and <code>surface</code> + <code>check</code> budgets — huge violation walls collapse into one summary.",
		cmd: "typeprobe audit packages/gh/src/graphql --readable --no-any --cost",
		lines: [
			'<span class="o-head">## packages/gh/src/graphql/issue.schema.ts (12 symbols | 27 issues | 148 nodes | max-depth 7 | surface: 200 inst, 148 types | check: 17,249 inst, 4,102 types)</span>',
			'- <span class="o-head">workflow</span> <span class="o-dim">(const, L19) [1 inst, 2 types | 3c, d1]</span>: <span class="o-bad">any</span>',
			'    <span class="o-bad">! [any-leak]</span> Type leaks `any`.',
			'- <span class="o-head">LegacyNode</span> <span class="o-dim">(type, L34) [88 inst, 64 types | 66,120c, d7]</span>: <span class="o-type">Pick&lt;Node, "id"&gt; &amp; { ... }</span> <span class="o-dim">&hellip; (66,120 chars)</span>',
			'    <span class="o-warn">! [utility-type]</span> Unresolved utility type `Pick&lt;Node, "id"&gt;` <span class="o-dim">(&times;4)</span>',
			'    <span class="o-dim">&hellip; and 22 more issues on LegacyNode (pass --format json for all)</span>',
			'- <span class="o-head">IssueSchema</span> <span class="o-dim">(const, L8) [42 inst, 31 types | 26c, d2]</span>: <span class="o-type">CodecLike&lt;Issue&gt;</span>',
			"",
			'<span class="o-head">## Gate Violations (27: 26 utility-type, 1 any-leak)</span>',
			'- <span class="o-bad">[any-leak]</span> packages/gh/src/graphql/issue.schema.ts:19 (workflow): Type leaks `any`.',
			'- <span class="o-warn">[utility-type]</span> packages/gh/src/graphql/issue.schema.ts:34 (LegacyNode): Unresolved utility type `Pick&lt;Node, "id"&gt;` <span class="o-dim">(&times;26)</span>',
		],
	},
	{
		id: "diff",
		name: "diff",
		desc: "Semantic diff of exported type surfaces against a git ref in memory via TS7 virtual FS — zero repo mutations.",
		cmd: "typeprobe diff HEAD --fail-on-regressions --no-any",
		lines: [
			'<span class="o-head"># Type Surface Diff vs HEAD (1 files | +0 -0 ~1 | 1 regression)</span>',
			'<span class="o-warn">~</span> src/api.ts:12 <span class="o-head">createClient</span> <span class="o-dim">(function)</span> <span class="o-bad">[REGRESSION]</span>',
			'    <span class="o-dim">-</span> (opts: <span class="o-type">ClientOptions</span>) =&gt; <span class="o-type">Client</span>',
			'    <span class="o-ok">+</span> (opts: <span class="o-type">Omit&lt;ClientOptions, "token"&gt;</span>) =&gt; <span class="o-type">Client</span>',
			'    <span class="o-bad">! [utility-type]</span> Unresolved utility type `Omit&lt;ClientOptions, "token"&gt;`',
		],
	},
	{
		id: "hover",
		name: "hover",
		desc: "Inspect exact hover signatures, metrics, or LSP cursor completions in one warm TS7 session.",
		cmd: "typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED",
		lines: [
			'<span class="o-head"># src/fixture.ts:12:33 (2 completions)</span>',
			'<span class="o-str">CLOSED</span>, <span class="o-str">OPEN</span>',
			'<span class="o-ok">contains: ok (OPEN, CLOSED)</span>',
		],
	},
	{
		id: "guide",
		name: "guide",
		desc: "Emit the exact 3-line <code>AGENTS.md</code> block (synced directly from <code>src/guide-snippets.ts</code>), full cheat sheet, or <code>--testing</code> reference.",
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
		sub: "api",
		href: "./cli.html#typeprobe-api",
		desc: "Explore TS7-resolved package exports, own members, and --grep member filters — zero node_modules/**/*.d.ts reads.",
	},
	{
		sub: "eval",
		href: "./cli.html#typeprobe-eval",
		desc: "Benchmark candidate types (--cost --no-any) or lock /*|*/ cursor completions in memory — zero scratch .ts files.",
	},
	{
		sub: "audit",
		href: "./cli.html#typeprobe-audit",
		desc: "Audit files, barrels, and deduplicated package.json exports for readability, silent any leaks, and surface + check budgets.",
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
		sub: "guide",
		href: "./cli.html#typeprobe-guide",
		desc: "Print the 6-command cheat sheet, Type-Craft stopping rules, testing reference (--testing), or AGENTS.md block (--agents-md).",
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
		desc: "The 5 stopping rules, CodecLike wrappers, Bun workspaces, deduplicated conditional exports, @effect/tsgo, and CI gates.",
	},
	{
		kicker: "Internals",
		title: "Architecture & Compiler Model",
		href: "./architecture.html",
		desc: "TS7 virtual FS overlays, 6-step binary resolution, lazy TS6 fresh-checker cost counting, and single-binary builds.",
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

function renderEmpiricalSection(): string {
	return [
		'<section class="home-section">',
		'<h2 id="empirical-results">Empirical Results<a class="heading-anchor" href="#empirical-results" aria-label="Link to Empirical Results">#</a></h2>',
		"<p>Measured across controlled coding-agent runs on <code>better-gh</code> (Effect v4 GraphQL schemas), <code>texteater</code>, and <code>typeprobe</code> self-audits:</p>",
		'<div class="metric-grid">',
		'<div class="metric"><span class="metric-label">Exported <code>surface</code> cost</span><span class="metric-delta">-99.7%</span><span class="metric-values"><span class="from">65,986</span><span>&rarr;</span><span class="to">200</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 99.7%"></span></span><span class="metric-note">Body <code>check</code> cost dropped <code>39,295 &rarr; 17,249</code> (<code>-56.1%</code>) with zero casts.</span></div>',
		'<div class="metric"><span class="metric-label">Hover &amp; violation walls</span><span class="metric-delta">-99.9%</span><span class="metric-values"><span class="from">39,627c</span><span>&rarr;</span><span class="to">26c</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 99.9%"></span></span><span class="metric-note">66k-char hovers &amp; 548 <code>Pick</code>/<code>&amp;</code> leaks collapsed from <code>1.35 MB</code> to one summary.</span></div>',
		'<div class="metric"><span class="metric-label">Scratch <code>.ts</code> &amp; <code>.d.ts</code> churn</span><span class="metric-delta">0</span><span class="metric-values"><span class="from">29 files</span><span>&rarr;</span><span class="to">0</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 100%"></span></span><span class="metric-note"><code>29</code> scratch files &rarr; <code>0</code> via <code>eval</code>; <code>4&ndash;5</code> giant <code>.d.ts</code> grep loops &rarr; <code>0</code> via <code>api</code>.</span></div>',
		'<div class="metric"><span class="metric-label">Silent <code>any</code> leaks caught</span><span class="metric-delta">Caught</span><span class="metric-values"><span class="from">Missed</span><span>&rarr;</span><span class="to">Blocked</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 100%"></span></span><span class="metric-note">Caught a TS recursion-depth <code>workflow: any</code> leak that the control run missed.</span></div>',
		"</div>",
		'<blockquote class="callout"><p><strong>Honest positioning:</strong> <code>typeprobe</code> delivers higher type-craft quality, zero silent <code>any</code> leaks, zero scratch/<code>.d.ts</code> churn, and measurable hover and instantiation budgets. It is not a claim to halve wall-clock coding time &mdash; it makes the types humans and agents ship measurably cleaner and safer.</p></blockquote>',
		'<blockquote class="callout"><p><strong>Why both <code>surface</code> and <code>check</code> matter:</strong> An explicit boundary annotation collapses <code>surface</code> cost for every downstream importer, while <code>check</code> cost still catches runaway initializer bodies without letting anyone cheat with <code>as unknown as</code>.</p></blockquote>',
		"</section>",
	].join("");
}

function renderCommandsSection(): string {
	const cmdCards = COMMAND_CARDS.map(
		(card) =>
			`<a class="cmd-card" href="${card.href}"><div class="cmd-card-top"><span class="cmd-name"><span class="cmd-pre">typeprobe </span>${escapeHtml(card.sub)}</span><span class="card-arrow" aria-hidden="true">&rarr;</span></div><span class="cmd-desc">${escapeHtml(card.desc)}</span></a>`,
	).join("");

	return [
		'<section class="home-section">',
		'<h2 id="the-6-commands">The 6 Commands<a class="heading-anchor" href="#the-6-commands" aria-label="Link to The 6 Commands">#</a></h2>',
		"<p>Six commands in one standalone Effect v4 binary, sharing a warm TS7 engine. Tabs follow the real agent loop &mdash; every preview below matches <code>src/format/render.ts</code> and <code>typeprobe guide --agents-md</code>.</p>",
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
		"empirical-results": renderEmpiricalSection(),
		"the-6-commands": renderCommandsSection(),
		documentation: renderDocsSection(),
	};
}
