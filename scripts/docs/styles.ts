/**
 * typeprobe docs design system — Vesper (dark, default) + Vesper Warm Paper (light).
 *
 * Self-contained stylesheet inlined into every generated page. No external
 * dependencies; fonts load from Google Fonts with system fallbacks.
 */
export const CSS = `
:root,
:root[data-theme="dark"],
.tp-vesper {
	color-scheme: dark;
	--bg: #101010;
	--bg-elevated: #161616;
	--bg-surface: #1c1c1c;
	--bg-hover: #232323;
	--border: #262626;
	--border-strong: #363636;
	--text: #f0f0f0;
	--prose: #c9c9c9;
	--text-muted: #8b8b8b;
	--text-subtle: #636363;
	--accent: #ffc799;
	--accent-soft: rgba(255, 199, 153, 0.1);
	--accent-border: rgba(255, 199, 153, 0.28);
	--mint: #99ffe4;
	--mint-soft: rgba(153, 255, 228, 0.09);
	--mint-border: rgba(153, 255, 228, 0.24);
	--danger: #ff8080;
	--danger-soft: rgba(255, 128, 128, 0.1);
	--danger-border: rgba(255, 128, 128, 0.26);
	--btn-bg: #f0f0f0;
	--btn-fg: #101010;
	--btn-bg-hover: #ffffff;
	--code-bg: #131313;
	--code-head: #171717;
	--editor-bg: #121212;
	--pop-bg: #1a1a1a;
	--topbar-bg: rgba(16, 16, 16, 0.82);
	--backdrop: rgba(0, 0, 0, 0.6);
	--shadow-pop: 0 18px 48px -16px rgba(0, 0, 0, 0.7), 0 2px 6px rgba(0, 0, 0, 0.35);
	--shadow-card: 0 30px 70px -40px rgba(0, 0, 0, 0.85);
	--selection: rgba(255, 199, 153, 0.24);
	--tok-comment: #6f6f6f;
	--tok-keyword: #ffc799;
	--tok-string: #99ffe4;
	--tok-type: #ffc799;
	--tok-fn: #f0f0f0;
	--tok-number: #ffc799;
	--tok-prop: #d4d4d4;
	--tok-flag: #99ffe4;
	--tok-cmd: #ffc799;
}

:root[data-theme="light"] {
	color-scheme: light;
	--bg: #faf9f6;
	--bg-elevated: #ffffff;
	--bg-surface: #f3f1ec;
	--bg-hover: #eae7e0;
	--border: #e4e1da;
	--border-strong: #cfcbbd;
	--text: #101010;
	--prose: #3a3936;
	--text-muted: #6c6a64;
	--text-subtle: #96938b;
	--accent: #b45318;
	--accent-soft: rgba(180, 83, 24, 0.08);
	--accent-border: rgba(180, 83, 24, 0.26);
	--mint: #0d7a64;
	--mint-soft: rgba(13, 122, 100, 0.08);
	--mint-border: rgba(13, 122, 100, 0.24);
	--danger: #b91c1c;
	--danger-soft: rgba(185, 28, 28, 0.08);
	--danger-border: rgba(185, 28, 28, 0.24);
	--btn-bg: #101010;
	--btn-fg: #faf9f6;
	--btn-bg-hover: #2a2a2a;
	--code-bg: #ffffff;
	--code-head: #f7f5f0;
	--editor-bg: #121212;
	--pop-bg: #ffffff;
	--topbar-bg: rgba(250, 249, 246, 0.85);
	--backdrop: rgba(16, 16, 16, 0.32);
	--shadow-pop: 0 18px 48px -18px rgba(16, 16, 16, 0.28), 0 2px 6px rgba(16, 16, 16, 0.08);
	--shadow-card: 0 30px 70px -44px rgba(16, 16, 16, 0.45);
	--selection: rgba(180, 83, 24, 0.16);
	--tok-comment: #75726a;
	--tok-keyword: #a3480f;
	--tok-string: #0b6b58;
	--tok-type: #8a3c0b;
	--tok-fn: #101010;
	--tok-number: #a3480f;
	--tok-prop: #3a3936;
	--tok-flag: #0b6b58;
	--tok-cmd: #a3480f;
}

:root {
	--font-sans: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue",
		Arial, sans-serif;
	--font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas,
		"Liberation Mono", monospace;
	--topbar-h: 56px;
	--sidebar-w: 252px;
	--toc-w: 216px;
	--content-w: 760px;
	--radius: 10px;
	--ease: cubic-bezier(0.2, 0.7, 0.2, 1);
}

/* ---------- Base ---------- */

*,
*::before,
*::after {
	box-sizing: border-box;
}

html {
	-webkit-text-size-adjust: 100%;
	text-size-adjust: 100%;
	scroll-padding-top: calc(var(--topbar-h) + 24px);
	background: var(--bg);
}

body {
	margin: 0;
	min-height: 100vh;
	background: var(--bg);
	color: var(--text);
	font-family: var(--font-sans);
	font-size: 15px;
	line-height: 1.6;
	font-feature-settings: "cv11", "ss01", "ss03";
	-webkit-font-smoothing: antialiased;
	-moz-osx-font-smoothing: grayscale;
	text-rendering: optimizeLegibility;
}

::selection {
	background: var(--selection);
}

a {
	color: inherit;
	text-decoration: none;
}

img,
svg {
	display: block;
}

button {
	font: inherit;
	color: inherit;
	background: none;
	border: 0;
	padding: 0;
	cursor: pointer;
}

code,
kbd,
pre,
samp {
	font-family: var(--font-mono);
	font-feature-settings: "liga" 0, "calt" 1;
}

:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: 2px;
	border-radius: 4px;
}

[hidden] {
	display: none !important;
}

* {
	scrollbar-width: thin;
	scrollbar-color: var(--border-strong) transparent;
}

*::-webkit-scrollbar {
	width: 10px;
	height: 10px;
}

*::-webkit-scrollbar-thumb {
	background: var(--border-strong);
	border: 3px solid transparent;
	background-clip: content-box;
	border-radius: 999px;
}

*::-webkit-scrollbar-track {
	background: transparent;
}

kbd {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 20px;
	height: 20px;
	padding: 0 5px;
	border: 1px solid var(--border);
	border-bottom-width: 2px;
	border-radius: 5px;
	background: var(--bg-surface);
	color: var(--text-muted);
	font-size: 11px;
	font-weight: 500;
	line-height: 1;
}

.skip-link {
	position: absolute;
	left: 12px;
	top: -48px;
	z-index: 200;
	padding: 8px 14px;
	border-radius: 8px;
	background: var(--btn-bg);
	color: var(--btn-fg);
	font-size: 13px;
	font-weight: 600;
	transition: top 0.15s var(--ease);
}

.skip-link:focus {
	top: 12px;
}

/* ---------- Top bar ---------- */

.topbar {
	position: sticky;
	top: 0;
	z-index: 50;
	height: var(--topbar-h);
	background: var(--topbar-bg);
	border-bottom: 1px solid var(--border);
	-webkit-backdrop-filter: saturate(140%) blur(12px);
	backdrop-filter: saturate(140%) blur(12px);
}

.topbar-inner {
	display: flex;
	align-items: center;
	gap: 12px;
	height: 100%;
	max-width: 1480px;
	margin: 0 auto;
	padding: 0 20px;
}

.brand {
	display: inline-flex;
	align-items: center;
	gap: 10px;
	flex: none;
	width: calc(var(--sidebar-w) - 32px);
	color: var(--text);
}

.brand img {
	width: 26px;
	height: 26px;
	border-radius: 7px;
}

.brand-name {
	font-size: 15px;
	font-weight: 600;
	letter-spacing: -0.02em;
}

.brand-version {
	padding: 2px 7px;
	border: 1px solid var(--border);
	border-radius: 999px;
	color: var(--text-muted);
	font-family: var(--font-mono);
	font-size: 11px;
	font-weight: 500;
	line-height: 1.4;
}

.topbar-search {
	display: flex;
	flex: 1;
	justify-content: flex-start;
	min-width: 0;
}

.search-trigger {
	display: inline-flex;
	align-items: center;
	gap: 9px;
	width: 100%;
	max-width: 300px;
	height: 34px;
	padding: 0 6px 0 11px;
	border: 1px solid var(--border);
	border-radius: 8px;
	background: var(--bg-elevated);
	color: var(--text-subtle);
	font-size: 13.5px;
	text-align: left;
	transition: border-color 0.15s var(--ease), color 0.15s var(--ease), background 0.15s var(--ease);
}

.search-trigger:hover {
	border-color: var(--border-strong);
	color: var(--text-muted);
}

.search-trigger svg {
	flex: none;
	width: 15px;
	height: 15px;
}

.search-trigger-label {
	flex: 1;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.topbar-actions {
	display: flex;
	align-items: center;
	gap: 4px;
	margin-left: auto;
}

.icon-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	border-radius: 8px;
	color: var(--text-muted);
	transition: color 0.15s var(--ease), background 0.15s var(--ease);
}

.icon-btn:hover {
	color: var(--text);
	background: var(--bg-hover);
}

.icon-btn svg {
	width: 18px;
	height: 18px;
}

.menu-btn {
	display: none;
	margin-left: -6px;
}

.theme-toggle .icon-moon {
	display: none;
}

:root[data-theme="light"] .theme-toggle .icon-sun {
	display: none;
}

:root[data-theme="light"] .theme-toggle .icon-moon {
	display: block;
}

/* ---------- Layout shell ---------- */

.layout {
	display: grid;
	grid-template-columns: var(--sidebar-w) minmax(0, 1fr) var(--toc-w);
	max-width: 1480px;
	margin: 0 auto;
}

.sidebar {
	position: sticky;
	top: var(--topbar-h);
	height: calc(100vh - var(--topbar-h));
	overflow-y: auto;
	overscroll-behavior: contain;
	padding: 28px 16px 40px 20px;
	border-right: 1px solid var(--border);
}

.nav-group + .nav-group {
	margin-top: 26px;
}

.nav-group-label {
	margin: 0 0 8px;
	padding: 0 10px;
	color: var(--text-subtle);
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.1em;
	text-transform: uppercase;
}

.nav-list,
.nav-sub {
	list-style: none;
	margin: 0;
	padding: 0;
}

.nav-link {
	position: relative;
	display: flex;
	align-items: center;
	min-height: 32px;
	padding: 5px 10px;
	border-radius: 6px;
	color: var(--text-muted);
	font-size: 14px;
	font-weight: 450;
	transition: color 0.15s var(--ease), background 0.15s var(--ease);
}

.nav-link:hover {
	color: var(--text);
	background: var(--bg-hover);
}

.nav-link.is-active {
	color: var(--text);
	font-weight: 550;
	background: var(--bg-surface);
}

.nav-link.is-active::before {
	content: "";
	position: absolute;
	left: -10px;
	top: 7px;
	bottom: 7px;
	width: 2px;
	border-radius: 2px;
	background: var(--accent);
}

.nav-sub {
	margin: 4px 0 8px 14px;
	padding-left: 10px;
	border-left: 1px solid var(--border);
}

.nav-sub a {
	display: block;
	padding: 4px 8px;
	border-radius: 5px;
	color: var(--text-subtle);
	font-size: 13px;
	line-height: 1.45;
	transition: color 0.15s var(--ease), background 0.15s var(--ease);
}

.nav-sub a:hover {
	color: var(--text);
	background: var(--bg-hover);
}

.nav-sub a.is-active {
	color: var(--accent);
}

.nav-sub .nav-sub-code {
	font-family: var(--font-mono);
	font-size: 12.5px;
}

.sidebar-foot {
	margin-top: 32px;
	padding: 16px 10px 0;
	border-top: 1px solid var(--border);
	color: var(--text-subtle);
	font-size: 12.5px;
}

.sidebar-foot a {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	color: var(--text-muted);
}

.sidebar-foot a:hover {
	color: var(--text);
}

.backdrop {
	display: none;
}

.main {
	min-width: 0;
	padding: 44px 48px 0;
}

.content {
	max-width: var(--content-w);
	margin: 0 auto;
}

/* ---------- Prose ---------- */

.eyebrow {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	margin: 0 0 14px;
	color: var(--accent);
	font-size: 11.5px;
	font-weight: 600;
	letter-spacing: 0.12em;
	text-transform: uppercase;
}

.prose {
	color: var(--prose);
	font-size: 15.5px;
	line-height: 1.72;
}

.prose > :first-child {
	margin-top: 0;
}

.prose h1,
.prose h2,
.prose h3,
.prose h4 {
	position: relative;
	color: var(--text);
	font-weight: 600;
	scroll-margin-top: calc(var(--topbar-h) + 24px);
}

.prose h1 {
	margin: 0 0 14px;
	font-size: 2.25rem;
	font-weight: 700;
	line-height: 1.12;
	letter-spacing: -0.032em;
}

.prose h1 + p {
	margin-top: 0;
	color: var(--text-muted);
	font-size: 1.125rem;
	line-height: 1.65;
}

.prose h2 {
	margin: 60px 0 16px;
	padding-top: 28px;
	border-top: 1px solid var(--border);
	font-size: 1.5rem;
	line-height: 1.25;
	letter-spacing: -0.022em;
}

.prose h1 + h2,
.prose > h2:first-child {
	margin-top: 32px;
	padding-top: 0;
	border-top: 0;
}

.prose h3 {
	margin: 38px 0 12px;
	font-size: 1.125rem;
	line-height: 1.35;
	letter-spacing: -0.012em;
}

.prose h4 {
	margin: 28px 0 10px;
	font-size: 1rem;
}

.heading-anchor {
	margin-left: 0.4em;
	color: var(--text-subtle);
	font-weight: 400;
	text-decoration: none;
	opacity: 0;
	transition: opacity 0.15s var(--ease), color 0.15s var(--ease);
}

.prose h2:hover .heading-anchor,
.prose h3:hover .heading-anchor,
.prose h4:hover .heading-anchor,
.heading-anchor:focus-visible {
	opacity: 1;
}

.heading-anchor:hover {
	color: var(--accent);
}

.prose p {
	margin: 0 0 16px;
}

.prose strong {
	color: var(--text);
	font-weight: 600;
}

.prose a:not([class]) {
	color: var(--text);
	font-weight: 500;
	text-decoration: underline;
	text-decoration-color: var(--accent-border);
	text-decoration-thickness: 1px;
	text-underline-offset: 3px;
	transition: color 0.15s var(--ease), text-decoration-color 0.15s var(--ease);
}

.prose a:not([class]):hover {
	color: var(--accent);
	text-decoration-color: var(--accent);
}

.prose a:not([class]) code {
	color: inherit;
}

.prose ul,
.prose ol {
	margin: 0 0 18px;
	padding-left: 1.3em;
}

.prose li {
	margin: 6px 0;
	padding-left: 4px;
}

.prose li::marker {
	color: var(--text-subtle);
}

.prose ol li::marker {
	font-family: var(--font-mono);
	font-size: 0.86em;
}

.prose hr {
	margin: 48px 0;
	border: 0;
	border-top: 1px solid var(--border);
}

.prose hr:has(+ h2) {
	display: none;
}

.prose :not(pre) > code {
	padding: 0.14em 0.4em;
	border: 1px solid var(--border);
	border-radius: 5px;
	background: var(--bg-surface);
	color: var(--text);
	font-size: 0.855em;
	white-space: break-spaces;
	overflow-wrap: anywhere;
}

.prose h1 code,
.prose h2 code,
.prose h3 code,
.prose h4 code,
.home-hero h1 code {
	padding: 0;
	border: 0;
	border-radius: 0;
	background: none;
	color: inherit;
	font-size: 0.9em;
	font-weight: inherit;
	letter-spacing: -0.02em;
}

/* ---------- Callouts ---------- */

.callout,
.prose blockquote {
	margin: 24px 0;
	padding: 14px 18px 14px 20px;
	border: 1px solid var(--border);
	border-left: 2px solid var(--accent);
	border-radius: 0 var(--radius) var(--radius) 0;
	background: var(--bg-elevated);
	color: var(--prose);
	font-size: 14.5px;
	line-height: 1.68;
}

.callout p,
.prose blockquote p {
	margin: 0;
}

.callout p + p,
.prose blockquote p + p {
	margin-top: 10px;
}

.callout strong,
.prose blockquote strong {
	color: var(--text);
}

/* ---------- Code blocks (Expressive Code style) ---------- */

.code-block {
	position: relative;
	margin: 20px 0 26px;
	overflow: hidden;
	border: 1px solid var(--border);
	border-radius: var(--radius);
	background: var(--code-bg);
}

.code-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	height: 38px;
	padding: 0 6px 0 14px;
	border-bottom: 1px solid var(--border);
	background: var(--code-head);
}

.code-lang,
.code-title {
	overflow: hidden;
	color: var(--text-subtle);
	font-family: var(--font-mono);
	font-size: 11.5px;
	font-weight: 500;
	letter-spacing: 0.02em;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.code-title {
	color: var(--text-muted);
}

.copy-btn {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 26px;
	padding: 0 9px;
	border: 1px solid transparent;
	border-radius: 6px;
	color: var(--text-subtle);
	font-family: var(--font-sans);
	font-size: 12px;
	font-weight: 500;
	transition: color 0.15s var(--ease), background 0.15s var(--ease), border-color 0.15s var(--ease);
}

.copy-btn:hover {
	color: var(--text);
	border-color: var(--border);
	background: var(--bg-hover);
}

.copy-btn svg {
	width: 13px;
	height: 13px;
}

.copy-btn .icon-check {
	display: none;
}

.copy-btn.is-copied {
	color: var(--mint);
}

.copy-btn.is-copied .icon-copy {
	display: none;
}

.copy-btn.is-copied .icon-check {
	display: block;
}

.copy-btn.is-failed {
	color: var(--danger);
}

.code-body {
	margin: 0;
	padding: 0;
}

.code-block pre {
	margin: 0;
	padding: 14px 0;
	overflow-x: auto;
	color: var(--text);
	font-size: 13px;
	line-height: 1.7;
	white-space: pre;
	tab-size: 4;
	-moz-tab-size: 4;
}

.code-block pre > code {
	display: block;
	min-width: 100%;
	width: max-content;
	padding: 0 18px;
	background: none;
	border: 0;
	font-size: inherit;
}

.code-block pre:has(.code-line),
.code-block pre > code:has(.code-line) {
	white-space: normal;
}

.code-block pre > code:has(.code-line) {
	padding: 0;
}

.code-line {
	display: flex;
	min-height: 1.7em;
	padding-right: 18px;
}

.code-line .ln {
	position: sticky;
	left: 0;
	flex: none;
	width: 3.4em;
	padding-right: 1.15em;
	background: var(--code-bg);
	color: var(--text-subtle);
	text-align: right;
	opacity: 0.7;
	-webkit-user-select: none;
	user-select: none;
	font-variant-numeric: tabular-nums;
}

.code-line .lc {
	flex: 1;
	white-space: pre;
}

.code-line > .lc:first-child {
	padding-left: 18px;
}

.code-line.is-hl,
.code-line.hl {
	background: var(--accent-soft);
	box-shadow: inset 2px 0 0 var(--accent);
}

.code-line.is-hl .ln,
.code-line.hl .ln {
	background: transparent;
}

.tok-comment {
	color: var(--tok-comment);
	font-style: italic;
}

.tok-keyword {
	color: var(--tok-keyword);
}

.tok-string {
	color: var(--tok-string);
}

.tok-type {
	color: var(--tok-type);
}

.tok-fn {
	color: var(--tok-fn);
}

.tok-number {
	color: var(--tok-number);
}

.tok-prop {
	color: var(--tok-prop);
}

.tok-flag {
	color: var(--tok-flag);
}

.tok-cmd {
	color: var(--tok-cmd);
	font-weight: 500;
}

.tok-punct,
.tok-op {
	color: var(--text-muted);
}

/* ---------- Tables ---------- */

.table-wrap {
	margin: 20px 0 28px;
	overflow-x: auto;
}

.prose table {
	width: 100%;
	border-collapse: collapse;
	font-size: 14px;
	line-height: 1.6;
}

.prose th {
	padding: 9px 14px 9px 0;
	border-bottom: 1px solid var(--border-strong);
	color: var(--text-muted);
	font-size: 12.5px;
	font-weight: 600;
	letter-spacing: 0.01em;
	text-align: left;
	white-space: nowrap;
}

.prose td {
	padding: 11px 14px 11px 0;
	border-bottom: 1px solid var(--border);
	vertical-align: top;
}

.prose th:last-child,
.prose td:last-child {
	padding-right: 0;
}

.prose tbody tr:last-child td {
	border-bottom: 0;
}

.prose tbody tr {
	transition: background 0.15s var(--ease);
}

.prose td:first-child code,
.prose td.col-code code,
.prose .col-code code {
	white-space: nowrap;
}

.prose td.col-code {
	white-space: nowrap;
}

.prose td code {
	font-size: 0.84em;
}

/* ---------- Home: hero ---------- */

.home-hero {
	margin: 0 0 8px;
	padding: 8px 0 0;
}

.hero-brand {
	display: flex;
	align-items: center;
	gap: 12px;
	margin-bottom: 26px;
}

.hero-logo {
	width: 44px;
	height: 44px;
	border-radius: 11px;
	box-shadow: 0 0 0 1px var(--border), 0 12px 32px -14px rgba(255, 199, 153, 0.35);
}

.version-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 24px;
	padding: 0 10px;
	border: 1px solid var(--border);
	border-radius: 999px;
	background: var(--bg-elevated);
	color: var(--text-muted);
	font-family: var(--font-mono);
	font-size: 11.5px;
	font-weight: 500;
}

.version-pill .dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--mint);
	box-shadow: 0 0 0 3px var(--mint-soft);
}

.hero-title {
	margin: 0 0 16px;
	color: var(--text);
	font-size: clamp(2.6rem, 6vw, 3.5rem);
	font-weight: 700;
	line-height: 1;
	letter-spacing: -0.045em;
}

.hero-lead {
	max-width: 60ch;
	margin: 0 0 10px;
	color: var(--text);
	font-size: 1.1875rem;
	font-weight: 500;
	line-height: 1.5;
	letter-spacing: -0.015em;
}

.hero-sub {
	max-width: 60ch;
	margin: 0 0 28px;
	color: var(--text-muted);
	font-size: 1rem;
	line-height: 1.68;
}

.hero-lead:last-of-type {
	margin-bottom: 28px;
}

.hero-lead code,
.hero-sub code {
	padding: 0.1em 0.35em;
	border: 1px solid var(--border);
	border-radius: 5px;
	background: var(--bg-surface);
	color: var(--text);
	font-size: 0.86em;
}

.hero-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 10px;
}

.btn {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	height: 40px;
	padding: 0 16px;
	border: 1px solid var(--border-strong);
	border-radius: 8px;
	background: var(--bg-elevated);
	color: var(--text);
	font-size: 14px;
	font-weight: 550;
	letter-spacing: -0.005em;
	white-space: nowrap;
	transition: background 0.15s var(--ease), border-color 0.15s var(--ease), color 0.15s var(--ease),
		transform 0.15s var(--ease);
}

.btn:hover {
	border-color: var(--text-subtle);
	background: var(--bg-hover);
}

.btn:active {
	transform: translateY(1px);
}

.btn-primary {
	border-color: transparent;
	background: var(--btn-bg);
	color: var(--btn-fg);
}

.btn-primary:hover {
	border-color: transparent;
	background: var(--btn-bg-hover);
}

.btn-ghost {
	border-color: transparent;
	background: transparent;
	color: var(--text-muted);
}

.btn-ghost:hover {
	border-color: transparent;
	background: var(--bg-hover);
	color: var(--text);
}

.btn .arrow {
	transition: transform 0.18s var(--ease);
}

.btn:hover .arrow {
	transform: translateX(3px);
}

.quick-pills {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin-top: 18px;
}

.quick-pill {
	display: inline-flex;
	align-items: center;
	gap: 10px;
	max-width: 100%;
	overflow: hidden;
	height: 38px;
	margin-top: 0;
	padding: 0 6px 0 14px;
	border: 1px solid var(--border);
	border-radius: 8px;
	background: var(--bg-elevated);
	color: var(--text);
	font-family: var(--font-mono);
	font-size: 13px;
	transition: border-color 0.15s var(--ease), background 0.15s var(--ease);
}

.quick-pill:hover {
	border-color: var(--border-strong);
	background: var(--bg-surface);
}

.quick-pill .prompt {
	flex: none;
	color: var(--accent);
	-webkit-user-select: none;
	user-select: none;
}

.quick-pill .pill-text {
	min-width: 0;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.quick-pill .pill-op {
	color: var(--text-subtle);
}

.quick-pill .pill-copy {
	flex: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	height: 26px;
	padding: 0 8px;
	border-left: 1px solid var(--border);
	color: var(--text-subtle);
	font-family: var(--font-sans);
	font-size: 12px;
	font-weight: 500;
}

.quick-pill .pill-copy svg {
	width: 13px;
	height: 13px;
}

.quick-pill .icon-check {
	display: none;
}

.quick-pill.is-copied .pill-copy {
	color: var(--mint);
}

.quick-pill.is-copied .icon-copy {
	display: none;
}

.quick-pill.is-copied .icon-check {
	display: block;
}

/* ---------- Home: Before / After hover inspector ---------- */

.inspector {
	margin: 40px 0 8px;
	overflow: hidden;
	border: 1px solid var(--border-strong);
	border-radius: 12px;
	background: var(--editor-bg);
	color: var(--text);
	box-shadow: var(--shadow-card);
}

.inspector-head {
	display: flex;
	align-items: center;
	gap: 14px;
	min-height: 46px;
	padding: 7px 8px 7px 14px;
	border-bottom: 1px solid var(--border);
	background: #151515;
}

.inspector-dots {
	display: flex;
	gap: 6px;
	flex: none;
}

.inspector-dots span {
	width: 10px;
	height: 10px;
	border-radius: 50%;
	background: #2c2c2c;
}

.inspector-file {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	min-width: 0;
	overflow: hidden;
	color: var(--text-muted);
	font-family: var(--font-mono);
	font-size: 12px;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.inspector-file .ts-badge {
	padding: 1px 4px;
	border-radius: 3px;
	background: var(--accent-soft);
	color: var(--accent);
	font-size: 9.5px;
	font-weight: 600;
	letter-spacing: 0.03em;
}

.seg {
	display: inline-flex;
	flex: none;
	gap: 2px;
	margin-left: auto;
	padding: 3px;
	border: 1px solid var(--border);
	border-radius: 9px;
	background: #0d0d0d;
}

.seg-btn {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	height: 28px;
	padding: 0 11px;
	border-radius: 6px;
	color: var(--text-muted);
	font-size: 12.5px;
	font-weight: 550;
	white-space: nowrap;
	transition: color 0.15s var(--ease), background 0.15s var(--ease), box-shadow 0.15s var(--ease);
}

.seg-btn:hover {
	color: var(--text);
}

.seg-btn .seg-meta {
	color: var(--text-subtle);
	font-family: var(--font-mono);
	font-size: 11px;
	font-weight: 500;
}

.seg-btn[aria-pressed="true"] {
	background: var(--bg-hover);
	color: var(--text);
	box-shadow: inset 0 0 0 1px var(--border-strong);
}

.seg-btn[data-inspect="before"][aria-pressed="true"] .seg-meta {
	color: var(--danger);
}

.seg-btn[data-inspect="after"][aria-pressed="true"] .seg-meta {
	color: var(--mint);
}

.inspector-stage {
	--ed-gutter: 3.6em;
	position: relative;
	padding: 18px 0 20px;
	font-family: var(--font-mono);
	font-size: 13px;
	line-height: 22px;
}

.ed-line {
	display: flex;
	min-height: 22px;
	white-space: pre;
}

.ed-ln {
	flex: none;
	width: var(--ed-gutter);
	padding-right: 1.3em;
	color: #4a4a4a;
	text-align: right;
	-webkit-user-select: none;
	user-select: none;
	font-variant-numeric: tabular-nums;
}

.ed-lc {
	min-width: 0;
	overflow: hidden;
	padding-right: 16px;
	text-overflow: ellipsis;
}

.ed-hot {
	position: relative;
}

.ed-hot .ed-line {
	background: rgba(255, 255, 255, 0.025);
}

.ed-hot .ed-ln {
	color: var(--text-muted);
}

.hover-target {
	border-radius: 3px;
	background: var(--accent-soft);
	box-shadow: 0 0 0 1px var(--accent-border);
	color: var(--accent);
}

.hover-pop-wrap {
	position: absolute;
	display: flex;
	align-items: flex-end;
	left: calc(var(--ed-gutter) + 13ch);
	right: 14px;
	bottom: calc(100% + 6px);
	z-index: 2;
	pointer-events: none;
}

.hover-pop {
	display: inline-block;
	max-width: 100%;
	overflow: hidden;
	border: 1px solid var(--border-strong);
	border-radius: 8px;
	background: var(--pop-bg);
	box-shadow: var(--shadow-pop);
	pointer-events: auto;
}

.inspector.is-switched .hover-pop {
	animation: tp-pop-in 0.2s var(--ease);
}

.hover-pop::after {
	content: "";
	position: absolute;
	left: 18px;
	bottom: -5px;
	width: 8px;
	height: 8px;
	border-right: 1px solid var(--border-strong);
	border-bottom: 1px solid var(--border-strong);
	background: var(--pop-bg);
	transform: rotate(45deg);
}

.pop-sig {
	display: block;
	margin: 0;
	padding: 10px 14px;
	overflow: hidden;
	font-size: 12.5px;
	line-height: 20px;
	white-space: pre;
	text-overflow: ellipsis;
}

.pop-sig .pop-line {
	display: block;
	overflow: hidden;
	text-overflow: ellipsis;
}

.pop-trunc {
	color: var(--danger);
	font-style: italic;
}

.pop-foot {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	padding: 7px 12px 8px;
	border-top: 1px solid var(--border);
	background: rgba(255, 255, 255, 0.015);
	font-family: var(--font-sans);
	font-size: 11.5px;
	color: var(--text-subtle);
}

.badge {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 22px;
	padding: 0 9px;
	border: 1px solid var(--border);
	border-radius: 999px;
	font-family: var(--font-mono);
	font-size: 11px;
	font-weight: 500;
	white-space: nowrap;
}

.badge::before {
	content: "";
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
}

.badge-danger {
	border-color: var(--danger-border);
	background: var(--danger-soft);
	color: var(--danger);
}

.badge-mint {
	border-color: var(--mint-border);
	background: var(--mint-soft);
	color: var(--mint);
}

.inspector[data-state="after"] .when-before,
.inspector[data-state="before"] .when-after {
	display: none;
}

.inspector-caption {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 16px;
	padding: 10px 14px;
	border-top: 1px solid var(--border);
	background: #141414;
	color: var(--text-subtle);
	font-size: 12px;
}

.inspector-caption code {
	color: var(--text-muted);
	font-size: 11.5px;
}

.inspector-caption a {
	color: var(--accent);
	font-weight: 500;
	text-decoration: none;
}

.inspector-caption a:hover {
	text-decoration: underline;
	text-underline-offset: 3px;
}

@keyframes tp-pop-in {
	from {
		opacity: 0;
		transform: translateY(4px) scale(0.99);
	}
	to {
		opacity: 1;
		transform: none;
	}
}

/* ---------- Home: benchmark metrics ---------- */

.home-section {
	margin-top: 8px;
}

.metric-grid {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	gap: 1px;
	margin: 24px 0;
	overflow: hidden;
	border: 1px solid var(--border);
	border-radius: 12px;
	background: var(--border);
}

.metric {
	display: flex;
	flex-direction: column;
	gap: 10px;
	min-width: 0;
	padding: 18px 16px 16px;
	background: var(--bg);
	transition: background 0.2s var(--ease);
}

.metric:hover {
	background: var(--bg-elevated);
}

.metric-label {
	color: var(--text-muted);
	font-size: 12.5px;
	font-weight: 500;
	line-height: 1.35;
}

.metric-delta {
	color: var(--mint);
	font-size: 1.75rem;
	font-weight: 650;
	line-height: 1;
	letter-spacing: -0.035em;
	font-variant-numeric: tabular-nums;
}

.metric-values {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 6px;
	color: var(--text-subtle);
	font-family: var(--font-mono);
	font-size: 12px;
	font-variant-numeric: tabular-nums;
}

.metric-values .from {
	text-decoration: line-through;
	text-decoration-color: var(--danger-border);
}

.metric-values .to {
	color: var(--text);
	font-weight: 500;
}

.metric-bar {
	position: relative;
	height: 4px;
	overflow: hidden;
	border-radius: 999px;
	background: var(--bg-hover);
}

.metric-bar > span {
	display: block;
	width: var(--w, 0%);
	min-width: 3px;
	height: 100%;
	border-radius: 999px;
	background: var(--mint);
}

.metric-note {
	margin-top: auto;
	color: var(--text-subtle);
	font-size: 11.5px;
	line-height: 1.45;
}

.metric-note code {
	font-size: 0.95em;
}

.prose .metric code,
.prose .cmd-card code,
.prose .read-card code,
.prose .cli-panel-desc code {
	padding: 0;
	border: 0;
	background: none;
	color: inherit;
}

/* ---------- Home: CLI explorer ---------- */

.cli-explorer {
	margin: 24px 0 20px;
	overflow: hidden;
	border: 1px solid var(--border);
	border-radius: 12px;
	background: var(--code-bg);
}

.cli-tabs {
	display: flex;
	gap: 2px;
	padding: 6px;
	overflow-x: auto;
	border-bottom: 1px solid var(--border);
	background: var(--code-head);
	scrollbar-width: none;
}

.cli-tabs::-webkit-scrollbar {
	display: none;
}

.cli-tab {
	position: relative;
	flex: none;
	height: 30px;
	padding: 0 13px;
	border-radius: 6px;
	color: var(--text-muted);
	font-family: var(--font-mono);
	font-size: 12.5px;
	font-weight: 500;
	transition: color 0.15s var(--ease), background 0.15s var(--ease);
}

.cli-tab:hover {
	color: var(--text);
	background: var(--bg-hover);
}

.cli-tab[aria-selected="true"] {
	color: var(--text);
	background: var(--bg-hover);
	box-shadow: inset 0 0 0 1px var(--border-strong);
}

.cli-tab[aria-selected="true"]::after {
	content: "";
	position: absolute;
	left: 13px;
	right: 13px;
	bottom: -6px;
	height: 2px;
	border-radius: 2px;
	background: var(--accent);
}

.cli-panel.code-block {
	margin: 0;
	border: 0;
	border-radius: 0;
	background: transparent;
}

.cli-panel .code-head {
	height: auto;
	min-height: 40px;
	padding: 6px 6px 6px 14px;
	background: transparent;
}

.cli-panel-desc {
	color: var(--text-muted);
	font-size: 12.5px;
	line-height: 1.45;
}

.cli-panel pre {
	max-height: 360px;
	padding: 14px 0 16px;
	font-size: 12.5px;
	line-height: 1.75;
}

.term .code-line {
	padding-left: 18px;
}

.term .prompt {
	flex: none;
	width: 1.6em;
	color: var(--accent);
	-webkit-user-select: none;
	user-select: none;
}

.term .term-cmd .lc {
	color: var(--text);
}

.term .out {
	flex: 1;
	color: var(--text-muted);
	white-space: pre;
}

.term .term-gap {
	min-height: 0.7em;
}

.o-head {
	color: var(--text);
	font-weight: 500;
}

.o-dim {
	color: var(--text-subtle);
}

.o-ok {
	color: var(--mint);
}

.o-warn {
	color: var(--accent);
}

.o-bad {
	color: var(--danger);
}

.o-type {
	color: var(--tok-type);
}

.o-str {
	color: var(--tok-string);
}

/* ---------- Home: cards ---------- */

.cmd-grid {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 12px;
	margin: 20px 0 8px;
}

.read-grid {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 12px;
	margin: 20px 0 8px;
}

.read-card-wide {
	grid-column: 1 / -1;
}

.cmd-card,
.read-card {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
	padding: 16px 16px 15px;
	border: 1px solid var(--border);
	border-radius: var(--radius);
	background: var(--bg-elevated);
	color: var(--text);
	transition: border-color 0.18s var(--ease), background 0.18s var(--ease),
		transform 0.18s var(--ease);
}

.cmd-card:hover,
.read-card:hover {
	border-color: var(--border-strong);
	background: var(--bg-surface);
	transform: translateY(-1px);
}

.cmd-card-top,
.read-card-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
}

.cmd-name {
	color: var(--text);
	font-family: var(--font-mono);
	font-size: 13.5px;
	font-weight: 600;
}

.cmd-name .cmd-pre {
	color: var(--text-subtle);
	font-weight: 400;
}

.cmd-desc,
.read-desc {
	color: var(--text-muted);
	font-size: 13px;
	line-height: 1.55;
}

.read-title {
	color: var(--text);
	font-size: 15px;
	font-weight: 600;
	letter-spacing: -0.012em;
}

.read-kicker {
	color: var(--text-subtle);
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.1em;
	text-transform: uppercase;
}

.card-arrow {
	flex: none;
	color: var(--text-subtle);
	font-family: var(--font-sans);
	transition: transform 0.2s var(--ease), color 0.2s var(--ease);
}

.cmd-card:hover .card-arrow,
.read-card:hover .card-arrow {
	color: var(--accent);
	transform: translateX(3px);
}

/* ---------- Right TOC ---------- */

.toc {
	position: sticky;
	top: var(--topbar-h);
	height: calc(100vh - var(--topbar-h));
	overflow-y: auto;
	padding: 44px 20px 40px 8px;
	font-size: 13px;
}

.toc-title {
	margin: 0 0 12px;
	color: var(--text);
	font-size: 12px;
	font-weight: 600;
	letter-spacing: 0.02em;
}

.toc-list {
	list-style: none;
	margin: 0;
	padding: 0;
	border-left: 1px solid var(--border);
}

.toc-list a {
	position: relative;
	display: block;
	margin-left: -1px;
	padding: 4px 0 4px 13px;
	border-left: 1px solid transparent;
	color: var(--text-subtle);
	line-height: 1.45;
	transition: color 0.15s var(--ease), border-color 0.15s var(--ease);
}

.toc-list a:hover {
	color: var(--text);
}

.toc-list a.is-active {
	border-left-color: var(--accent);
	color: var(--text);
}

.toc-list .toc-h3 a {
	padding-left: 25px;
	font-size: 12.5px;
}

.toc-list .toc-h4 a {
	padding-left: 37px;
	font-size: 12.5px;
}

.toc-edit {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	margin-top: 22px;
	padding-top: 16px;
	border-top: 1px solid var(--border);
	color: var(--text-subtle);
	font-size: 12.5px;
	transition: color 0.15s var(--ease);
}

.toc-edit:hover {
	color: var(--text);
}

.toc-edit svg {
	width: 13px;
	height: 13px;
}

.toc-top {
	display: block;
	margin-top: 10px;
	color: var(--text-subtle);
	font-size: 12.5px;
}

.toc-top:hover {
	color: var(--text);
}

/* ---------- Pager & footer ---------- */

.pager {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 12px;
	margin: 64px 0 0;
}

.pager-link {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
	padding: 14px 16px;
	border: 1px solid var(--border);
	border-radius: var(--radius);
	transition: border-color 0.18s var(--ease), background 0.18s var(--ease);
}

.pager-link:hover {
	border-color: var(--border-strong);
	background: var(--bg-elevated);
}

.pager-next {
	grid-column: 2;
	align-items: flex-end;
	text-align: right;
}

.pager-dir {
	color: var(--text-subtle);
	font-size: 12px;
}

.pager-name {
	overflow: hidden;
	color: var(--text);
	font-size: 15px;
	font-weight: 600;
	letter-spacing: -0.01em;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.pager-link:hover .pager-name {
	color: var(--accent);
}

.footer {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 12px 20px;
	margin-top: 56px;
	padding: 22px 0 40px;
	border-top: 1px solid var(--border);
	color: var(--text-subtle);
	font-size: 12.5px;
}

.footer-brand {
	display: inline-flex;
	align-items: center;
	gap: 8px;
}

.footer-brand img {
	width: 18px;
	height: 18px;
	border-radius: 5px;
}

.footer-links {
	display: flex;
	flex-wrap: wrap;
	gap: 16px;
}

.footer a {
	color: var(--text-muted);
	transition: color 0.15s var(--ease);
}

.footer a:hover {
	color: var(--text);
}

/* ---------- Search dialog ---------- */

.search-modal {
	position: fixed;
	inset: 0;
	z-index: 100;
	display: flex;
	align-items: flex-start;
	justify-content: center;
	padding: 12vh 16px 16px;
	background: var(--backdrop);
	-webkit-backdrop-filter: blur(4px);
	backdrop-filter: blur(4px);
	animation: tp-fade 0.14s var(--ease);
}

.search-panel {
	display: flex;
	flex-direction: column;
	width: min(640px, 100%);
	max-height: min(560px, 76vh);
	overflow: hidden;
	border: 1px solid var(--border-strong);
	border-radius: 14px;
	background: var(--bg-elevated);
	box-shadow: var(--shadow-pop);
	animation: tp-pop-in 0.18s var(--ease);
}

.search-field {
	display: flex;
	align-items: center;
	gap: 10px;
	height: 54px;
	padding: 0 12px 0 16px;
	border-bottom: 1px solid var(--border);
}

.search-field > svg {
	flex: none;
	width: 17px;
	height: 17px;
	color: var(--text-subtle);
}

.search-input {
	flex: 1;
	min-width: 0;
	height: 100%;
	border: 0;
	outline: 0;
	background: none;
	color: var(--text);
	font: inherit;
	font-size: 15.5px;
}

.search-input::placeholder {
	color: var(--text-subtle);
}

.search-input::-webkit-search-cancel-button {
	display: none;
}

.search-close {
	flex: none;
	border-radius: 6px;
}

.search-results {
	flex: 1;
	list-style: none;
	margin: 0;
	padding: 8px;
	overflow-y: auto;
	overscroll-behavior: contain;
}

.search-results:empty {
	display: none;
}

.search-result a {
	display: flex;
	flex-direction: column;
	gap: 3px;
	padding: 10px 12px;
	border: 1px solid transparent;
	border-radius: 8px;
	color: var(--text);
	scroll-margin: 8px;
}

.search-result a[aria-selected="true"] {
	border-color: var(--border);
	background: var(--bg-hover);
}

.search-result a[aria-selected="true"] .sr-title {
	color: var(--accent);
}

.sr-crumb {
	overflow: hidden;
	color: var(--text-subtle);
	font-size: 11.5px;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.sr-title {
	color: var(--text);
	font-size: 14px;
	font-weight: 550;
	line-height: 1.4;
}

.sr-snippet {
	display: -webkit-box;
	overflow: hidden;
	color: var(--text-muted);
	font-size: 12.5px;
	line-height: 1.5;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
}

.search-results mark {
	border-radius: 2px;
	background: var(--accent-soft);
	color: var(--accent);
}

.search-empty {
	margin: 0;
	padding: 32px 16px;
	color: var(--text-muted);
	font-size: 13.5px;
	text-align: center;
}

.search-empty strong {
	color: var(--text);
}

.search-foot {
	display: flex;
	flex-wrap: wrap;
	gap: 16px;
	padding: 9px 14px;
	border-top: 1px solid var(--border);
	background: var(--bg);
	color: var(--text-subtle);
	font-size: 11.5px;
}

.search-foot span {
	display: inline-flex;
	align-items: center;
	gap: 5px;
}

.search-foot kbd {
	min-width: 18px;
	height: 18px;
	font-size: 10.5px;
}

@keyframes tp-fade {
	from {
		opacity: 0;
	}
	to {
		opacity: 1;
	}
}

/* ---------- Responsive ---------- */

@media (max-width: 1240px) {
	.layout {
		grid-template-columns: var(--sidebar-w) minmax(0, 1fr);
	}

	.toc {
		display: none;
	}
}

@media (max-width: 1040px) {
	.layout {
		grid-template-columns: minmax(0, 1fr);
	}

	.menu-btn {
		display: inline-flex;
	}

	.brand {
		width: auto;
	}

	.topbar-search {
		justify-content: flex-end;
	}

	.sidebar {
		position: fixed;
		top: var(--topbar-h);
		bottom: 0;
		left: 0;
		z-index: 45;
		width: min(300px, 86vw);
		height: auto;
		padding: 24px 18px 40px 22px;
		background: var(--bg);
		border-right: 1px solid var(--border);
		transform: translateX(-100%);
		visibility: hidden;
		transition: transform 0.24s var(--ease), visibility 0s linear 0.24s;
	}

	.tp-nav-open .sidebar {
		transform: none;
		visibility: visible;
		transition: transform 0.24s var(--ease), visibility 0s;
	}

	.tp-nav-open .backdrop {
		position: fixed;
		inset: var(--topbar-h) 0 0 0;
		z-index: 44;
		display: block;
		background: var(--backdrop);
		animation: tp-fade 0.18s var(--ease);
	}

	.tp-nav-open body {
		overflow: hidden;
	}

	.main {
		padding: 32px 28px 0;
	}
}

@media (max-width: 720px) {
	.metric-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.cmd-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.brand-version {
		display: none;
	}
}

@media (max-width: 640px) {
	body {
		font-size: 14.5px;
	}

	.topbar-inner {
		gap: 8px;
		padding: 0 12px;
	}

	.search-trigger {
		width: 34px;
		padding: 0;
		justify-content: center;
		border-color: transparent;
		background: transparent;
	}

	.search-trigger-label,
	.search-trigger kbd {
		display: none;
	}

	.main {
		padding: 24px 18px 0;
	}

	.prose {
		font-size: 15px;
	}

	.prose h1 {
		font-size: 1.85rem;
	}

	.prose h2 {
		font-size: 1.3rem;
	}

	.read-grid,
	.cmd-grid,
	.pager {
		grid-template-columns: minmax(0, 1fr);
	}

	.pager-next {
		grid-column: auto;
	}

	.inspector-head {
		flex-wrap: wrap;
	}

	.seg {
		width: 100%;
		margin-left: 0;
	}

	.seg-btn {
		flex: 1;
		justify-content: center;
	}

	.inspector-stage {
		--ed-gutter: 2.6em;
		font-size: 12px;
	}

	.hover-pop-wrap {
		left: 10px;
		right: 10px;
	}

	.pop-sig {
		font-size: 11.5px;
		padding: 8px 11px;
	}

	.pop-foot {
		padding: 6px 10px;
		gap: 6px;
	}

	.search-modal {
		padding: 10px;
	}

	.search-panel {
		max-height: calc(100vh - 20px);
	}
}

@media (max-width: 420px) {
	.metric-grid {
		grid-template-columns: minmax(0, 1fr);
	}
}

@media (prefers-reduced-motion: reduce) {
	*,
	*::before,
	*::after {
		animation-duration: 0.001ms !important;
		transition-duration: 0.001ms !important;
		scroll-behavior: auto !important;
	}
}

@media print {
	.topbar,
	.sidebar,
	.toc,
	.pager,
	.copy-btn,
	.search-modal {
		display: none !important;
	}

	.layout {
		display: block;
	}
}
`;
