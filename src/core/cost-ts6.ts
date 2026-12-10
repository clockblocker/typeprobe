import { COST_TIMEOUT_HINT, CompilerError, DEFAULT_TIMEOUT_HINT, TimeoutError } from "../errors.ts";
import type { CostMeasureCoreOptions, CostMeasureResult, CostPosition } from "./cost-ts6-core.ts";

export type { CostMeasureResult, CostPosition };

declare const __TYPEPROBE_TS6_WORKER__: string | undefined;

export interface CostMeasureOptions extends CostMeasureCoreOptions {
	readonly timeoutMs?: number;
	readonly totalTimeoutMs?: number;
	readonly timeoutLabel?: string;
	readonly timeoutHint?: string;
}

export interface Ts6CostSession {
	readonly measure: (
		file: string,
		positions: readonly CostPosition[],
		options?: CostMeasureOptions,
	) => Promise<CostMeasureResult>;
	readonly close: () => void;
	readonly workerSpawns: () => number;
}

type WorkerResponse =
	| { readonly id: number; readonly ok: true; readonly result: CostMeasureResult }
	| { readonly id: number; readonly ok: false; readonly message: string; readonly hint: string };

interface PendingRequest {
	readonly resolve: (result: CostMeasureResult) => void;
	readonly reject: (err: unknown) => void;
	readonly timer: ReturnType<typeof setTimeout>;
}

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

/**
 * Create a scoped TS6 cost measurement session that reuses a single Bun `Worker`
 * (and its warm TS6 `Program` + decompressed embedded libs) across multiple files
 * within an operation (such as `audit --cost` or multi-file `hover --cost`).
 *
 * Callers MUST call `close()` in a `finally` block so the Worker is terminated
 * promptly when the operation ends.
 */
export function createTs6CostSession(): Ts6CostSession {
	let worker: Worker | undefined;
	let spawns = 0;
	const pending = new Map<number, PendingRequest>();

	const teardownWorker = (err?: unknown): void => {
		const w = worker;
		worker = undefined;
		if (w) terminateWorker(w);
		const fallbackErr =
			err ??
			new CompilerError({
				message: "TS6 cost session closed before measurement finished.",
				hint: "Re-run the command or increase --timeout.",
			});
		for (const [id, req] of pending) {
			pending.delete(id);
			clearTimeout(req.timer);
			req.reject(fallbackErr);
		}
	};

	const ensureWorker = (): Worker => {
		if (worker) return worker;
		const w = new Worker(resolveWorkerUrl());
		spawns++;
		worker = w;
		activeWorkers.add(w);

		w.addEventListener("message", (ev: MessageEvent<WorkerResponse>) => {
			const data = ev.data;
			if (!data) return;
			const req = pending.get(data.id);
			if (!req) return;
			pending.delete(data.id);
			clearTimeout(req.timer);
			if (data.ok) {
				req.resolve(data.result);
			} else {
				req.reject(new CompilerError({ message: data.message, hint: data.hint }));
			}
		});

		w.addEventListener("error", (ev: ErrorEvent) => {
			teardownWorker(
				new CompilerError({
					message: `TS6 cost worker failed: ${ev.message || "unexpected worker error"}`,
					hint: "Re-run with --format json or omit --cost to isolate TS7 output.",
				}),
			);
		});

		w.addEventListener("messageerror", () => {
			teardownWorker(
				new CompilerError({
					message: "TS6 cost worker returned an unreadable message.",
					hint: "Re-run without --cost or report this issue.",
				}),
			);
		});

		return w;
	};

	const measure = async (
		file: string,
		positions: readonly CostPosition[],
		options?: CostMeasureOptions,
	): Promise<CostMeasureResult> => {
		const timeoutMs = options?.timeoutMs;
		if (timeoutMs === undefined || timeoutMs <= 0) {
			const core = await import("./cost-ts6-core.ts");
			return core.measureTs6PositionCostsDirect(file, positions, options);
		}

		const id = nextRequestId++;
		const w = ensureWorker();
		const opLabel = options?.timeoutLabel ?? "TS6 cost analysis";

		return new Promise<CostMeasureResult>((resolve, reject) => {
			const timer = setTimeout(() => {
				const req = pending.get(id);
				if (!req) return;
				pending.delete(id);
				const phaseSec = Math.max(0.1, Math.round((timeoutMs / 1000) * 10) / 10);
				const totalMs = options?.totalTimeoutMs;
				const totalSec =
					totalMs !== undefined && totalMs > 0
						? Math.max(phaseSec, Math.round((totalMs / 1000) * 10) / 10)
						: undefined;
				const hasSharedBudget = totalSec !== undefined && totalSec > phaseSec + 0.5;
				const reportedSec = hasSharedBudget ? totalSec : phaseSec;
				const budgetNote = hasSharedBudget
					? `${totalSec}s budget (${phaseSec}s left in ${opLabel} phase)`
					: `${phaseSec}s during ${opLabel}`;
				const isCostScan = opLabel === "audit --cost" || opLabel === "hover --cost";
				const hint =
					options?.timeoutHint ?? (isCostScan ? COST_TIMEOUT_HINT : DEFAULT_TIMEOUT_HINT);
				const message = isCostScan
					? `Type-check timed out after ${budgetNote} (single-threaded TS6 cost engine).`
					: `Type-check timed out after ${budgetNote} — likely combinatorial/union explosion in a candidate type.`;
				const timeoutErr = new TimeoutError({
					operation: opLabel,
					timeoutSeconds: reportedSec,
					message,
					hint,
				});
				teardownWorker(timeoutErr);
				reject(timeoutErr);
			}, timeoutMs);

			pending.set(id, { resolve, reject, timer });

			w.postMessage({
				id,
				file,
				positions,
				options: {
					cwd: options?.cwd ?? process.cwd(),
					project: options?.project,
					includeCombined: options?.includeCombined,
					includeCheck: options?.includeCheck,
					includeCheckBreakdown: options?.includeCheckBreakdown,
					virtualFiles: options?.virtualFiles,
					isolated: options?.isolated,
				},
			});
		});
	};

	return {
		measure,
		close: () => {
			teardownWorker();
		},
		workerSpawns: () => spawns,
	};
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
		const session = createTs6CostSession();
		try {
			return await session.measure(file, positions, options);
		} finally {
			session.close();
		}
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
