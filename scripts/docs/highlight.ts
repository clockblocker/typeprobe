export interface CodeBlockOptions {
	readonly title?: string;
	readonly showLineNumbers?: boolean;
}

export function escapeHtml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function wrapToken(cls: string, raw: string): string {
	if (!raw.includes("\n")) {
		return `<span class="${cls}">${escapeHtml(raw)}</span>`;
	}
	return raw
		.split("\n")
		.map((part) => (part.length > 0 ? `<span class="${cls}">${escapeHtml(part)}</span>` : ""))
		.join("\n");
}

function highlightTs(code: string): string {
	const tokenRe =
		/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(import|export|from|type|interface|extends|implements|const|let|var|function|async|await|return|readonly|declare|new|class|as|satisfies|keyof|typeof|infer|never|unknown|any|void|string|number|boolean|undefined|null|true|false|out|in|yield|if|else|for|while|switch|case|default|break|continue|try|catch|finally|throw|unique|symbol)\b|\b([A-Z][A-Za-z0-9_]*)\b|\b(\d[\d_]*(?:\.\d+)?)\b|\b([a-z_$][A-Za-z0-9_$]*)(?=\s*\()|(===|!==|=>|==|!=|<=|>=|\|\||&&|\?\?|\.\.\.|[+\-*/%=<>|&!?:])/g;

	let out = "";
	let last = 0;

	for (;;) {
		const m = tokenRe.exec(code);
		if (!m) break;
		if (m.index > last) {
			out += escapeHtml(code.slice(last, m.index));
		}
		const raw = m[0];
		let cls: string | undefined;
		if (m[1]) cls = "tok-comment";
		else if (m[2]) cls = "tok-string";
		else if (m[3]) cls = "tok-keyword";
		else if (m[4]) cls = "tok-type";
		else if (m[5]) cls = "tok-number";
		else if (m[6]) cls = "tok-fn";
		else if (m[7]) cls = "tok-op";

		out += cls ? wrapToken(cls, raw) : escapeHtml(raw);
		last = m.index + raw.length;
	}

	if (last < code.length) {
		out += escapeHtml(code.slice(last));
	}
	return out;
}

function highlightJson(code: string): string {
	const tokenRe =
		/("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g;

	let out = "";
	let last = 0;

	for (;;) {
		const m = tokenRe.exec(code);
		if (!m) break;
		if (m.index > last) {
			out += escapeHtml(code.slice(last, m.index));
		}
		const raw = m[0];
		let cls: string | undefined;
		if (m[1]) cls = "tok-prop";
		else if (m[2]) cls = "tok-string";
		else if (m[3]) cls = "tok-keyword";
		else if (m[4]) cls = "tok-number";

		out += cls ? wrapToken(cls, raw) : escapeHtml(raw);
		last = m.index + raw.length;
	}

	if (last < code.length) {
		out += escapeHtml(code.slice(last));
	}
	return out;
}

function highlightShell(code: string): string {
	const tokenRe =
		/(#[^\n]*)|(@['"])\n([\s\S]*?)\n(['"]@)|(<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?)\n([\s\S]*?)\n(\6)(?=\n|$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(?<=^|[\s|])(--?[a-zA-Z0-9-]+)|\b(typeprobe|bun|tsc|tsgo|oxlint|echo|git|npm|npx|pnpm)\b/gm;

	let out = "";
	let last = 0;

	for (;;) {
		const m = tokenRe.exec(code);
		if (!m) break;
		if (m.index > last) {
			out += escapeHtml(code.slice(last, m.index));
		}
		const raw = m[0];
		if (m[1]) {
			out += wrapToken("tok-comment", m[1]);
		} else if (m[2] !== undefined && m[3] !== undefined && m[4] !== undefined) {
			// PowerShell @' ... '@ here-string: highlight delimiters and inner TS body cleanly
			out += `${wrapToken("tok-string", m[2])}\n${highlightTs(m[3])}\n${wrapToken("tok-string", m[4])}`;
		} else if (m[5] !== undefined && m[7] !== undefined && m[8] !== undefined) {
			// Bash <<'EOF' ... EOF heredoc: highlight delimiters and inner TS body cleanly
			out += `${wrapToken("tok-string", m[5])}\n${highlightTs(m[7])}\n${wrapToken("tok-string", m[8])}`;
		} else if (m[9]) {
			out += wrapToken("tok-string", m[9]);
		} else if (m[10]) {
			out += wrapToken("tok-flag", m[10]);
		} else if (m[11]) {
			out += wrapToken("tok-cmd", m[11]);
		} else {
			out += escapeHtml(raw);
		}
		last = m.index + raw.length;
	}

	if (last < code.length) {
		out += escapeHtml(code.slice(last));
	}
	return out;
}

function highlightMarkdown(code: string): string {
	const tokenRe = /^(#{1,6}\s+[^\n]*)|(`[^`]+`)|(\*\*[^*]+\*\*)/gm;

	let out = "";
	let last = 0;

	for (;;) {
		const m = tokenRe.exec(code);
		if (!m) break;
		if (m.index > last) {
			out += escapeHtml(code.slice(last, m.index));
		}
		const raw = m[0];
		let cls: string | undefined;
		if (m[1]) cls = "tok-keyword";
		else if (m[2]) cls = "tok-string";
		else if (m[3]) cls = "tok-type";

		out += cls ? wrapToken(cls, raw) : escapeHtml(raw);
		last = m.index + raw.length;
	}

	if (last < code.length) {
		out += escapeHtml(code.slice(last));
	}
	return out;
}

export function highlightCode(code: string, rawLang: string): string {
	const normalized = code.replace(/\r\n/g, "\n");
	const lang = rawLang.trim().toLowerCase();
	if (!lang || lang === "text" || lang === "txt") {
		return escapeHtml(normalized);
	}
	if (lang === "ts" || lang === "tsx" || lang === "typescript" || lang === "js") {
		return highlightTs(normalized);
	}
	if (lang === "json") {
		return highlightJson(normalized);
	}
	if (
		lang === "bash" ||
		lang === "sh" ||
		lang === "zsh" ||
		lang === "powershell" ||
		lang === "pwsh"
	) {
		return highlightShell(normalized);
	}
	if (lang === "markdown" || lang === "md") {
		return highlightMarkdown(normalized);
	}
	return escapeHtml(normalized);
}

export function renderCodeBlock(
	code: string,
	rawLang: string,
	options: CodeBlockOptions = {},
): string {
	const normalized = code.replace(/\r\n/g, "\n");
	const lang = rawLang.trim().toLowerCase();
	const langLabel = lang || "text";
	const isPlainText = !lang || lang === "text" || lang === "txt";
	const highlighted = highlightCode(normalized, lang);
	const lines = highlighted.split("\n");
	const showLineNumbers = options.showLineNumbers ?? (lines.length > 1 && !isPlainText);

	const headLabel = options.title ?? langLabel;
	const codeInner = showLineNumbers
		? lines
				.map(
					(line, idx) =>
						`<span class="code-line"><span class="ln" aria-hidden="true">${idx + 1}</span><span class="lc">${line}</span></span>`,
				)
				.join("")
		: highlighted;
	const blockClass = showLineNumbers ? "code-block has-lines" : "code-block";

	const copyIcon =
		'<svg class="icon-copy" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3A1.5 1.5 0 0 1 1.5 9V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>';
	const checkIcon =
		'<svg class="icon-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>';

	return `<div class="${blockClass}"><div class="code-head"><span class="code-lang">${escapeHtml(headLabel)}</span><button class="copy-btn" type="button" aria-label="Copy code">${copyIcon}${checkIcon}<span class="copy-label">Copy</span></button></div><div class="code-body"><pre><code class="lang-${escapeHtml(langLabel)}">${codeInner}</code></pre></div></div>`;
}
