import { CompilerError, TimeoutError } from "../errors.ts";
import type { CostMeasureCoreOptions, CostMeasureResult, CostPosition } from "./cost-ts6-core.ts";

export type { CostMeasureResult, CostPosition };

declare const __TYPEPROBE_TS6_WORKER__: string | undefined;

export interface CostMeasureOptions extends CostMeasureCoreOptions {
	readonly timeoutMs?: number;
	readonly timeoutLabel?: string;
}

type WorkerResponse =
	| { readonly id: number; readonly ok: true; readonly result: CostMeasureResult }
	| { readonly id: number; readonly ok: false; readonly message: string; readonly hint: string };

let nextRequestId = 1;
const activeWorkers = new Set<Worker>();

function resolveWorkerUrl(): URL {
	const compiledRel =
		typeof __TYPEPROBE_TS6_WORKER__ === "string" && __TYPEPROBE_TS6_WORKER__.length > 0
			? __TYPEPROBE_TS6_WORKER__
			: undefined;
	return compiledRel
		? new URL(compiledRel, import.meta.url)
		: new URL("./cost-ts6-worker.ts", import.meta.url);
}

function terminateWorker(worker: Worker): void {
	activeWorkers.delete(worker);
	try {
		worker.terminate();
	} catch {
		// Already terminated
	}
}

function runWithWorkerTimeout(
	file: string,
	positions: readonly CostPosition[],
	options: CostMeasureOptions,
	timeoutMs: number,
): Promise<CostMeasureResult> {
	const id = nextRequestId++;
	const worker = new Worker(resolveWorkerUrl());
	activeWorkers.add(worker);
	const opLabel = options.timeoutLabel ?? "TS6 cost analysis";

	return new Promise<CostMeasureResult>((resolve, reject) => {
		let settled = false;
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			terminateWorker(worker);
			const sec = Math.max(0.1, Math.round((timeoutMs / 1000) * 10) / 10);
			reject(
				new TimeoutError({
					operation: opLabel,
					timeoutSeconds: sec,
					message: `Type-check timed out after ${sec}s during ${opLabel} — likely combinatorial/union explosion in a candidate type.`,
					hint: "Simplify the type (break deep distributive/nested lookups or annotate boundaries), or pass --timeout <seconds> (0 for unlimited).",
				}),
			);
		}, timeoutMs);

		const finish = (cb: () => void): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			terminateWorker(worker);
			cb();
		};

		worker.addEventListener("message", (ev: MessageEvent<WorkerResponse>) => {
			const data = ev.data;
			if (!data || data.id !== id) return;
			finish(() => {
				if (data.ok) {
					resolve(data.result);
				} else {
					reject(new CompilerError({ message: data.message, hint: data.hint }));
				}
			});
		});

		worker.addEventListener("error", (ev: ErrorEvent) => {
			finish(() => {
				reject(
					new CompilerError({
						message: `TS6 cost worker failed: ${ev.message || "unexpected worker error"}`,
						hint: "Re-run with --format json or omit --cost to isolate TS7 output.",
					}),
				);
			});
		});

		worker.addEventListener("messageerror", () => {
			finish(() => {
				reject(
					new CompilerError({
						message: "TS6 cost worker returned an unreadable message.",
						hint: "Re-run without --cost or report this issue.",
					}),
				);
			});
		});

		worker.postMessage({
			id,
			file,
			positions,
			options: {
				cwd: options.cwd ?? process.cwd(),
				project: options.project,
				includeCombined: options.includeCombined,
				includeCheck: options.includeCheck,
				virtualFiles: options.virtualFiles,
				isolated: options.isolated,
			},
		});
	});
}

/**
 * Measure deterministic per-symbol `{ instantiations, types }` (and optional
 * combined surface / body check totals).
 *
 * - When `timeoutMs` is set (`> 0`), executes inside an isolated Bun `Worker`
 *   terminated immediately on completion or timeout so hung synchronous TS6
 *   loops can be hard-killed cleanly in both dev and compiled executables.
 * - When `timeoutMs` is omitted (`typeprobe/testing`), runs lazily in-process
 *   so the TS6 `Program` cache stays warm across tests with zero Worker overhead.
 */
export async function measureTs6PositionCosts(
	file: string,
	positions: readonly CostPosition[],
	options?: CostMeasureOptions,
): Promise<CostMeasureResult> {
	if (options?.timeoutMs !== undefined && options.timeoutMs > 0) {
		return runWithWorkerTimeout(file, positions, options, options.timeoutMs);
	}
	const core = await import("./cost-ts6-core.ts");
	return core.measureTs6PositionCostsDirect(file, positions, options);
}

export function clearTs6CostCache(): void {
	for (const worker of [...activeWorkers]) {
		terminateWorker(worker);
	}
	void import("./cost-ts6-core.ts")
		.then((m) => m.clearDirectTs6CostCache())
		.catch(() => undefined);
}
