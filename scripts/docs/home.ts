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
		'<span class="pop-line"><span class="tok-keyword">const</span> GitHubOperationDataSchemas: S.<span class="tok-type">Struct</span>&lt;{ <span class="tok-keyword">readonly</span> GetPRChecks: S.<span class="tok-type">Struct</span>&lt;{</span>',
		'<span class="pop-line">  <span class="tok-keyword">readonly</span> repository: S.<span class="tok-type">Struct</span>&lt;{ <span class="tok-keyword">readonly</span> pullRequest: S.<span class="tok-type">Struct</span>&lt;{ <span class="tok-keyword">readonly</span> commits:</span>',
		'<span class="pop-line">  S.<span class="tok-type">Struct</span>&lt;{ <span class="tok-keyword">readonly</span> nodes: S.<span class="tok-type">Array</span>&lt;S.<span class="tok-type">Struct</span>&lt;{ <span class="tok-keyword">readonly</span> commit: S.<span class="tok-type">Struct</span>&lt;{ ... }&gt;;</span>',
		'<span class="pop-line"><span class="pop-trunc">  ... 39,400+ more characters (depth 37, 24,075 inst) ...</span> }&gt;</span>',
	].join("");

	const afterPopLines =
		'<span class="pop-line"><span class="tok-keyword">const</span> GitHubOperationDataSchemas: <span class="tok-type">GitHubOperationDataSchemaMap</span></span>';

	const topLines = [
		edLine(1, 'import * as S from "effect/Schema"'),
		edLine(2, 'import { defineStruct, type CodecLike } from "./codec.ts"'),
		edLine(3, 'import { GetPRData, GetPRChecksData, GetIssueData } from "./operations.ts"'),
		edLine(4, ""),
		edLine(5, "export interface GitHubOperationDataSchemaMap {"),
		edLine(6, "  readonly GetPR: CodecLike<GetPRData>; readonly GetPRChecks: CodecLike<GetPRChecksData>;"),
		edLine(7, "}"),
		edLine(8, ""),
	].join("");

	const hotLine = [
		'<div class="ed-hot">',
		'<div class="hover-pop-wrap">',
		`<div class="hover-pop when-before"><div class="pop-sig">${beforePopLines}</div><div class="pop-foot"><span class="badge badge-danger">24,075 inst</span><span class="badge badge-danger">39,627c</span><span class="badge badge-danger">depth 37</span><span>module: 65,986 surface</span></div></div>`,
		`<div class="hover-pop when-after"><div class="pop-sig">${afterPopLines}</div><div class="pop-foot"><span class="badge badge-mint">0 inst</span><span class="badge badge-mint">28c</span><span class="badge badge-mint">depth 0</span><span>module: 55 surface (-99.92%)</span></div></div>`,
		"</div>",
		'<div class="ed-line"><span class="ed-ln" aria-hidden="true">9</span><span class="ed-lc">',
		'<span class="tok-keyword">export</span> <span class="tok-keyword">const</span> ',
		'<span class="hover-target">GitHubOperationDataSchemas</span>',
		'<span class="when-before"> <span class="tok-op">=</span> S.<span class="tok-type">Struct</span>({</span>',
		'<span class="when-after"><span class="tok-op">:</span> <span class="tok-type">GitHubOperationDataSchemaMap</span> <span class="tok-op">=</span> <span class="tok-fn">defineStruct</span>({</span>',
		"</span></div>",
		"</div>",
	].join("");

	const bottomLines = [
		edLine(10, "  GetPR: GetPRDataSchema, GetPRChecks: GetPRChecksDataSchema,"),
		edLine(11, "  GetIssue: GetIssueDataSchema, // every field checked — zero casts"),
		edLine(12, "})"),
	].join("");

	return [
		'<section class="inspector tp-vesper" data-state="before" aria-label="Before and after hover readability comparison">',
		'<div class="inspector-head">',
		'<div class="inspector-dots" aria-hidden="true"><span></span><span></span><span></span></div>',
		'<div class="inspector-file"><span class="ts-badge">TS</span><span>src/generated/github-schemas.ts</span></div>',
		'<div class="seg" role="group" aria-label="Hover comparison state">',
		'<button class="seg-btn" type="button" data-inspect="before" aria-pressed="true">Before <span class="seg-meta">39,627c</span></button>',
		'<button class="seg-btn" type="button" data-inspect="after" aria-pressed="false">After <span class="seg-meta">28c</span></button>',
		"</div>",
		"</div>",
		`<div class="inspector-stage">${topLines}${hotLine}${bottomLines}</div>`,
		'<div class="inspector-caption"><span>Measured on <code>better-gh</code> (207 exports) with <code>typeprobe audit --readable --no-any --cost</code> &middot; <a href="./benchmarks.html">Full A/B data &rarr;</a></span><span>Click <code>After</code> to compare</span></div>',
		"</section>",
	].join("");
}

export function renderHomeHero(version: string, lead?: string): string {
	const rawLead =
		lead ??
		"Inspect, benchmark, and gate TypeScript exported type surfaces — built on TypeScript 7.\n\n`tsc --noEmit` proves code compiles, but stays blind while exported types turn into 40 KB hover walls, recursion collapses silently leak `any`, autocomplete breaks, and instantiation counts explode — leaving humans and coding agents grepping `node_modules/**/*.d.ts` or writing throwaway compiler scripts.";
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
		'<a class="btn btn-ghost" href="./benchmarks.html">Benchmarks &amp; Field Notes</a>',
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
			return escapeHtml(line).replace(
				/`([^`]+)`/g,
				'<span class="o-warn">`$1`</span>',
			);
		});
}

const CLI_PREVIEWS: readonly CliPreview[] = [
	{
		id: "audit",
		name: "audit",
		desc: "Reports readability issues and <code>any-leak</code> inline (separate <code>--readable</code> / <code>--no-any</code> gates) plus shared-worker <code>surface</code> + <code>check</code> budgets.",
		cmd: "typeprobe audit src/schema/issues.ts --readable --no-any --cost",
		lines: [
			'<span class="o-head">## src/schema/issues.ts (12 symbols | 5 issues | 148 nodes | max-depth 7 | surface: 420 inst, 286 types | check: 3,810 inst, 1,420 types)</span>',
			'- <span class="o-head">parseChecks</span> <span class="o-dim">(const, L19) [1 inst, 2 types | 3c, d1]</span>: <span class="o-bad">any</span>',
			'    <span class="o-bad">! [any-leak]</span> Type leaks `any`.',
			'- <span class="o-head">LegacyIssue</span> <span class="o-dim">(type, L34) [88 inst, 64 types | 940c, d7]</span>: <span class="o-type">Pick&lt;Issue, "id" | "state"&gt; &amp; { readonly extra: string; }</span> <span class="o-dim">&hellip; (940 chars)</span>',
			'    <span class="o-warn">! [utility-type]</span> Unresolved utility type `Pick&lt;Issue, "id" | "state"&gt;` <span class="o-dim">(&times;3)</span>',
			'    <span class="o-warn">! [object-intersection]</span> Unresolved object intersection `&amp; { readonly extra: string; }`',
			'- <span class="o-head">IssueSchema</span> <span class="o-dim">(const, L8) [18 inst, 22 types | 16c, d2]</span>: <span class="o-type">CodecLike&lt;Issue&gt;</span>',
			"",
			'<span class="o-head">## Gate Violations (5: 3 utility-type, 1 any-leak, 1 object-intersection)</span>',
			'- <span class="o-bad">[any-leak]</span> src/schema/issues.ts:19 (parseChecks): Type leaks `any`.',
			'- <span class="o-warn">[utility-type]</span> src/schema/issues.ts:34 (LegacyIssue): Unresolved utility type `Pick&lt;Issue, "id" | "state"&gt;` <span class="o-dim">(&times;3)</span>',
			'- <span class="o-warn">[object-intersection]</span> src/schema/issues.ts:34 (LegacyIssue): Unresolved object intersection `&amp; { readonly extra: string; }`',
		],
	},
	{
		id: "eval",
		name: "eval",
		desc: "Isolated single-file mode by default (<code>--full-project</code> opt-out) with virtual <code>--file &lt;path&gt;</code> placement and a 20s <code>--timeout</code> watchdog — benchmark designs or <code>/*|*/</code> completions in memory.",
		cmd: "typeprobe eval --file tests/types/probe.ts --cost --no-any -p tsconfig.json < candidate-ab.ts",
		lines: [
			'<span class="o-head">## Inferred Types (surface: 214 inst, 162 types | check: 842 inst, 391 types)</span>',
			'- <span class="o-head">RawIssue</span> <span class="o-dim">(const, L3) [196 inst, 140 types | 184c, d4]</span>: <span class="o-type">S.Struct&lt;{ readonly id: S.String; readonly state: S.Literals&lt;readonly ["OPEN", "CLOSED"]&gt;; }&gt;</span>',
			'- <span class="o-head">WrappedIssue</span> <span class="o-dim">(const, L4) [18 inst, 22 types | 16c, d2]</span>: <span class="o-type">CodecLike&lt;Issue&gt;</span>',
		],
	},
	{
		id: "api",
		name: "api",
		desc: "Isolated virtual tsconfig for installed packages, own members capped safely when targeted (40 members / 4,000 chars), and <code>--grep</code> member filters.",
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
		id: "diff",
		name: "diff",
		desc: "Follows barrel re-exports and diffs exported type surfaces in memory against any git ref, flagging readability and <code>any-leak</code> regressions.",
		cmd: "typeprobe diff HEAD --fail-on-regressions",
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
		desc: "Untruncated TS7 inspection by default, exact VS Code LSP expandable tooltips (<code>--verbosity 0|1|2</code>), inline readability + <code>any-leak</code> checks, or LSP cursor completions.",
		cmd: "typeprobe hover src/fixture.ts:12:33 --completions --contains OPEN,CLOSED",
		lines: [
			'<span class="o-head"># src/fixture.ts:12:33 (2 completions)</span>',
			'<span class="o-str">CLOSED</span>, <span class="o-str">OPEN</span>',
			'<span class="o-ok">contains: ok (OPEN, CLOSED)</span>',
		],
	},
	{
		id: "trace",
		name: "trace",
		desc: "Wraps TS7 <code>--generateTrace</code> into directory rollups, slowest files, hot <code>file:line:col</code> expressions with snippets, and depth-limit counts.",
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
		desc: "Emit the 3-line <code>AGENTS.md</code> block (synced directly from <code>src/guide-snippets.ts</code>), full CLI cheat sheet, or <code>--testing</code> reference.",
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
		desc: "Audit files, barrels, and deduplicated package.json exports for readability, silent any leaks, and shared-worker surface + check budgets.",
	},
	{
		sub: "eval",
		href: "./cli.html#typeprobe-eval",
		desc: "Benchmark candidate types (--cost --no-any) or lock /*|*/ completions via stdin or virtual --file <path> — isolated by default, zero scratch files.",
	},
	{
		sub: "api",
		href: "./cli.html#typeprobe-api",
		desc: "Explore TS7-resolved package exports (isolated virtual tsconfig), own members, and --grep member filters — zero .d.ts grep loops.",
	},
	{
		sub: "diff",
		href: "./cli.html#typeprobe-diff",
		desc: "Diff exported type surfaces (including barrel re-exports) against any git ref in memory via TS7 virtual FS overlays.",
	},
	{
		sub: "hover",
		href: "./cli.html#typeprobe-hover",
		desc: "Inspect symbols, exact VS Code LSP tooltips (--verbosity 0|1|2), or cursor completions in a single warm TS7 session.",
	},
	{
		sub: "trace",
		href: "./cli.html#typeprobe-trace",
		desc: "Profile whole-project TS7 check time (--generateTrace) into directory rollups, slowest files, hot file:line:col expressions, and depth limits.",
	},
	{
		sub: "guide",
		href: "./cli.html#typeprobe-guide",
		desc: "Print the 7-command cheat sheet, Type-Craft stopping rules, testing reference (--testing), or AGENTS.md block (--agents-md).",
	},
];

interface ReadCard {
	readonly kicker: string;
	readonly title: string;
	readonly href: string;
	readonly desc: string;
	readonly wide?: boolean;
}

const READ_CARDS: readonly ReadCard[] = [
	{
		kicker: "Reference",
		title: "CLI Reference",
		href: "./cli.html",
		desc: "Every command, flag, smart default, watchdog timeout, exit code, and compact vs JSON output contract.",
	},
	{
		kicker: "Reference",
		title: "Testing Library (typeprobe/testing)",
		href: "./testing.html",
		desc: "Async bun:test / Vitest assertions, completion locks, readability rules, and Effect v4 Typeprobe service usage.",
	},
	{
		kicker: "Evidence",
		title: "Benchmarks & Field Notes",
		href: "./benchmarks.html",
		desc: "Blinded A/B protocol, verified better-gh and texteater case studies, honest wall-time & Control A tradeoffs, and failure modes that shaped v5.",
		wide: true,
	},
	{
		kicker: "Guide",
		title: "Type-Craft & Monorepo Guide",
		href: "./type-craft.html",
		desc: "The 6 type-craft & stopping rules, CodecLike wrappers, Bun workspaces, conditional exports, @effect/tsgo, and CI gates.",
	},
	{
		kicker: "Internals",
		title: "Architecture & Compiler Model",
		href: "./architecture.html",
		desc: "TS7 virtual FS overlays, 6-step binary resolution, lazy shared-worker TS6 cost counting, watchdog timeouts, and single-binary builds.",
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

function renderEvidenceSection(): string {
	return [
		'<section class="home-section">',
		'<h2 id="evidence-roi">Evidence &amp; ROI<a class="heading-anchor" href="#evidence-roi" aria-label="Link to Evidence & ROI">#</a></h2>',
		"<p>Blinded 4-arm A/B evaluation on <code>better-gh</code> (Effect v4 GraphQL schema codegen across 207 exported symbols and 44 <code>any</code> normalizers in <code>GitHubClient.ts</code> — Treatment D vs. Baseline &amp; Control A):</p>",
		'<div class="metric-grid">',
		'<div class="metric"><span class="metric-label">Exported <code>surface</code> inst</span><span class="metric-delta">-99.92%</span><span class="metric-values"><span class="from">65,986</span><span>&rarr;</span><span class="to">55</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 99.92%"></span></span><span class="metric-note">Strict checking with zero casts (<code>check</code>: <code>25,028</code> across +4 extra ops &amp; +6 fragments).</span></div>',
		'<div class="metric"><span class="metric-label">Worst hover wall</span><span class="metric-delta">28c</span><span class="metric-values"><span class="from">39,627c</span><span>&rarr;</span><span class="to">28c</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 99.93%"></span></span><span class="metric-note"><code>GitHubOperationDataSchemas</code>: <code>24,075 &rarr; 0</code> inst, depth <code>37 &rarr; 0</code>.</span></div>',
		'<div class="metric"><span class="metric-label">Silent <code>any</code> leak</span><span class="metric-delta">Caught</span><span class="metric-values"><span class="from">missed</span><span>&rarr;</span><span class="to">0 any</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 100%"></span></span><span class="metric-note">Control A missed <code>GetPRChecksData</code>; every <code>typeprobe</code> arm caught it (<code>0</code> issues / <code>0</code> <code>any</code>).</span></div>',
		'<div class="metric"><span class="metric-label">Agent repo churn</span><span class="metric-delta">0</span><span class="metric-values"><span class="from">29 files</span><span>&rarr;</span><span class="to">0</span></span><span class="metric-bar" aria-hidden="true"><span style="--w: 100%"></span></span><span class="metric-note"><code>29 &rarr; 0</code> scratch files via <code>eval</code>; <code>4+3g &rarr; 0</code> <code>Schema.d.ts</code> reads via <code>api</code>.</span></div>',
		"</div>",
		'<blockquote class="callout"><p><strong>Honest tradeoffs &amp; Case Study 2 (<code>texteater</code>):</strong> Wall time was not faster on either benchmark (<code>25m 34s</code> vs. <code>29m 06s</code> on <a href="./benchmarks.html#case-study-1-better-gh-effect-v4-graphql-schema-codegen-client-wiring"><code>better-gh</code></a>; <code>36m 54s</code> vs. <code>41m 53s</code> on <a href="./benchmarks.html#case-study-2-texteater-137-route-generated-unit-type-algebra"><code>texteater</code></a>). Across <code>texteater</code>&rsquo;s 5-package 137-route algebra, both arms cut <code>tsc</code> instantiations <code>-75%</code>, while Treatment B ran <code>8.2%</code> faster sequentially (<code>dumdict</code> <code>2.0&times;</code> faster), cut <code>UnitRoute</code> (<code>768c</code>/<code>10,386c</code> &rarr; <code>70c</code>) and <code>v1</code> hovers (<code>-32%</code> to <code>-49%</code>), and wrote <code>0</code> scratch scripts vs. Control A&rsquo;s <code>13</code> (<code>84.3 KB</code>) &mdash; while Control A&rsquo;s wins on wall time and <code>syncretism.ts</code> directly shaped v5. <a href="./benchmarks.html">Read both benchmarks &amp; field notes &rarr;</a></p></blockquote>',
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
		'<h2 id="the-7-commands">The 7 Commands<a class="heading-anchor" href="#the-7-commands" aria-label="Link to The 7 Commands">#</a></h2>',
		"<p>Seven commands in one standalone Effect v4 binary, sharing a warm TS7 engine and a built-in <code>--timeout</code> watchdog (<code>20s</code> fast / <code>60s</code> batch / <code>120s</code> trace). Tabs show real compact output:</p>",
		renderCliExplorer(),
		`<div class="cmd-grid">${cmdCards}</div>`,
		"</section>",
	].join("");
}

function renderDocsSection(): string {
	const readCards = READ_CARDS.map((card) => {
		const cls = card.wide ? "read-card read-card-wide" : "read-card";
		return `<a class="${cls}" href="${card.href}"><div class="read-card-top"><span class="read-kicker">${escapeHtml(card.kicker)}</span><span class="card-arrow" aria-hidden="true">&rarr;</span></div><span class="read-title">${escapeHtml(card.title)}</span><span class="read-desc">${escapeHtml(card.desc)}</span></a>`;
	}).join("");

	return [
		'<section class="home-section">',
		'<h2 id="documentation">Documentation<a class="heading-anchor" href="#documentation" aria-label="Link to Documentation">#</a></h2>',
		`<div class="read-grid">${readCards}</div>`,
		"</section>",
	].join("");
}

export function getHomeSectionReplacements(): Readonly<Record<string, string>> {
	return {
		"the-7-commands": renderCommandsSection(),
		"evidence-roi": renderEvidenceSection(),
		documentation: renderDocsSection(),
	};
}
