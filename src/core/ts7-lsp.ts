import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CompilerError, DEFAULT_TIMEOUT_HINT, TimeoutError } from "../errors.ts";
import type { CompilerInfo } from "../schema.ts";
import { singleLine } from "./type-analysis.ts";

export type HoverVerbosityLevel = 0 | 1 | 2;

export interface LspHoverQuery {
	readonly file: string;
	readonly line: number;
	readonly column: number;
}

export interface LspHoverResult {
	readonly signature?: string;
	readonly documentation?: string;
}

interface LspRpcMessage {
	readonly id?: number | string;
	readonly method?: string;
	readonly params?: unknown;
	readonly result?: unknown;
	readonly error?: { readonly code?: number; readonly message?: string };
}

function languageIdForFile(filePath: string): string {
	const lower = filePath.toLowerCase();
	if (lower.endsWith(".tsx")) return "typescriptreact";
	if (lower.endsWith(".jsx")) return "javascriptreact";
	if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
		return "javascript";
	}
	return "typescript";
}

function parseHoverMarkdown(raw: unknown): LspHoverResult {
	let markdown = "";
	if (typeof raw === "string") {
		markdown = raw;
	} else if (raw && typeof raw === "object") {
		const obj = raw as { readonly value?: unknown };
		if (typeof obj.value === "string") {
			markdown = obj.value;
		} else if (Array.isArray(raw)) {
			markdown = raw
				.map((part) =>
					typeof part === "string"
						? part
						: part &&
								typeof part === "object" &&
								typeof (part as { value?: unknown }).value === "string"
							? (part as { value: string }).value
							: "",
				)
				.filter((s) => s.length > 0)
				.join("\n\n");
		}
	}
	const trimmed = markdown.trim();
	if (!trimmed) return {};

	const fence =
		/^```(?:typescript|tsx|ts|javascript|jsx|js)?\r?\n([\s\S]*?)\r?\n```(?:\r?\n)?([\s\S]*)$/i.exec(
			trimmed,
		);
	if (fence) {
		const code = singleLine(fence[1] ?? "");
		const doc = (fence[2] ?? "").trim();
		return {
			...(code ? { signature: code } : {}),
			...(doc ? { documentation: doc } : {}),
		};
	}

	return { signature: singleLine(trimmed) };
}

function killLspChild(child: ChildProcessWithoutNullStreams): void {
	try {
		child.kill("SIGKILL");
	} catch {
		try {
			child.kill();
		} catch {
			// Already exited
		}
	}
	child.unref?.();
	try {
		child.stdin.destroy();
		child.stdout.destroy();
		child.stderr.destroy();
	} catch {
		// Best-effort stream teardown
	}
}

/**
 * Spawn a short-lived TS7 LSP process (`<tsExe> --lsp -stdio`) and query
 * `textDocument/hover` with an explicit `verbosityLevel` (0, 1, or 2),
 * matching exact VS Code expandable hover tooltips.
 */
export async function queryTs7LspHover(
	compiler: CompilerInfo,
	rootDir: string,
	queries: readonly LspHoverQuery[],
	options: {
		readonly verbosityLevel: HoverVerbosityLevel;
		readonly timeoutMs?: number;
	},
): Promise<LspHoverResult[]> {
	if (queries.length === 0) return [];

	const child = spawn(compiler.exePath, ["--lsp", "-stdio"], {
		cwd: rootDir,
		stdio: ["pipe", "pipe", "pipe"],
	});

	let buffer = Buffer.alloc(0);
	let nextId = 1;
	let closed = false;
	const pending = new Map<
		number,
		{ readonly resolve: (val: LspRpcMessage) => void; readonly reject: (err: unknown) => void }
	>();

	const rejectAll = (err: unknown): void => {
		for (const [id, entry] of pending) {
			pending.delete(id);
			entry.reject(err);
		}
	};

	const send = (payload: unknown): void => {
		if (closed || child.stdin.destroyed) return;
		const json = JSON.stringify(payload);
		const frame = `Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}`;
		child.stdin.write(frame);
	};

	const request = (method: string, params: unknown): Promise<LspRpcMessage> =>
		new Promise<LspRpcMessage>((resolve, reject) => {
			if (closed) {
				reject(
					new CompilerError({
						message: `TS7 LSP closed before "${method}" could be sent.`,
						hint: "Re-run without --verbosity or verify the TS7 binary supports --lsp.",
					}),
				);
				return;
			}
			const id = nextId++;
			pending.set(id, { resolve, reject });
			send({ jsonrpc: "2.0", id, method, params });
		});

	child.stdin.on("error", () => {
		// Swallow EPIPE on fast shutdown/timeout teardown
	});
	child.stdout.on("error", () => {
		// Best-effort
	});
	child.stderr.on("data", () => {
		// Drain stderr so child never blocks on pipe buffer
	});

	child.stdout.on("data", (chunk: Buffer) => {
		buffer = Buffer.concat([buffer, chunk]);
		for (;;) {
			const headerEnd = buffer.indexOf("\r\n\r\n");
			if (headerEnd < 0) break;
			const header = buffer.subarray(0, headerEnd).toString("ascii");
			const match = /Content-Length:\s*(\d+)/i.exec(header);
			if (!match) {
				buffer = buffer.subarray(headerEnd + 4);
				continue;
			}
			const contentLength = Number(match[1]);
			const bodyStart = headerEnd + 4;
			if (buffer.length < bodyStart + contentLength) break;

			const body = buffer.subarray(bodyStart, bodyStart + contentLength).toString("utf8");
			buffer = buffer.subarray(bodyStart + contentLength);

			let msg: LspRpcMessage;
			try {
				msg = JSON.parse(body) as LspRpcMessage;
			} catch {
				continue;
			}

			// Answer server-to-client requests so TS7 LSP never blocks on capability/config queries
			if (msg.method !== undefined && msg.id !== undefined) {
				if (msg.method === "workspace/configuration") {
					const items =
						msg.params &&
						typeof msg.params === "object" &&
						Array.isArray((msg.params as { items?: unknown[] }).items)
							? (msg.params as { items: unknown[] }).items
							: [];
					send({ jsonrpc: "2.0", id: msg.id, result: items.map(() => ({})) });
				} else {
					send({ jsonrpc: "2.0", id: msg.id, result: null });
				}
				continue;
			}

			if (typeof msg.id === "number") {
				const entry = pending.get(msg.id);
				if (entry) {
					pending.delete(msg.id);
					if (msg.error) {
						entry.reject(
							new CompilerError({
								message: `TS7 LSP hover failed: ${msg.error.message ?? JSON.stringify(msg.error)}`,
								hint: "Verify the file and tsconfig.json are valid, or omit --verbosity.",
							}),
						);
					} else {
						entry.resolve(msg);
					}
				}
			}
		}
	});

	child.on("error", (err) => {
		closed = true;
		rejectAll(
			new CompilerError({
				message: `Failed starting TS7 LSP (${compiler.exePath} --lsp -stdio): ${err.message}`,
				hint: "Ensure the TypeScript 7 binary supports `--lsp -stdio`.",
				cause: err,
			}),
		);
	});

	child.on("exit", (code, signal) => {
		if (closed) return;
		closed = true;
		rejectAll(
			new CompilerError({
				message: `TS7 LSP exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"}).`,
				hint: "Re-run or pass --timeout <seconds> if the project is very large.",
			}),
		);
	});

	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeoutMs = options.timeoutMs;
	if (timeoutMs !== undefined && timeoutMs > 0) {
		timer = setTimeout(() => {
			if (closed) return;
			closed = true;
			const sec = Math.max(0.1, Math.round((timeoutMs / 1000) * 10) / 10);
			killLspChild(child);
			rejectAll(
				new TimeoutError({
					operation: `hover --verbosity ${options.verbosityLevel}`,
					timeoutSeconds: sec,
					message: `Type-check timed out after ${sec}s during hover --verbosity ${options.verbosityLevel} — likely combinatorial/union explosion in a candidate type.`,
					hint: DEFAULT_TIMEOUT_HINT,
				}),
			);
		}, timeoutMs);
	}

	try {
		await request("initialize", {
			processId: process.pid,
			rootUri: pathToFileURL(path.resolve(rootDir)).href,
			capabilities: {
				textDocument: {
					hover: { contentFormat: ["markdown", "plaintext"] },
				},
			},
		});
		send({ jsonrpc: "2.0", method: "initialized", params: {} });

		const openedUris = new Map<string, string>();
		for (const q of queries) {
			const abs = path.resolve(q.file);
			if (openedUris.has(abs)) continue;
			const uri = pathToFileURL(abs).href;
			openedUris.set(abs, uri);
			const text = fs.readFileSync(abs, "utf8");
			send({
				jsonrpc: "2.0",
				method: "textDocument/didOpen",
				params: {
					textDocument: {
						uri,
						languageId: languageIdForFile(abs),
						version: 1,
						text,
					},
				},
			});
		}

		const results: LspHoverResult[] = [];
		for (const q of queries) {
			const abs = path.resolve(q.file);
			const uri = openedUris.get(abs)!;
			const resp = await request("textDocument/hover", {
				textDocument: { uri },
				position: { line: Math.max(0, q.line - 1), character: Math.max(0, q.column - 1) },
				verbosityLevel: options.verbosityLevel,
			});
			const hoverResult = resp.result as { readonly contents?: unknown } | null | undefined;
			results.push(hoverResult ? parseHoverMarkdown(hoverResult.contents) : {});
		}

		send({ jsonrpc: "2.0", id: nextId++, method: "shutdown", params: null });
		send({ jsonrpc: "2.0", method: "exit", params: null });
		closed = true;
		killLspChild(child);
		return results;
	} finally {
		if (timer !== undefined) clearTimeout(timer);
		closed = true;
		killLspChild(child);
	}
}
