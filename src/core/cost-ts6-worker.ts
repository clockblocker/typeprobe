import { CompilerError } from "../errors.ts";
import {
	type CostMeasureCoreOptions,
	type CostMeasureResult,
	type CostPosition,
	measureTs6PositionCostsDirect,
} from "./cost-ts6-core.ts";

interface WorkerRequest {
	readonly id: number;
	readonly file: string;
	readonly positions: readonly CostPosition[];
	readonly options?: CostMeasureCoreOptions;
}

type WorkerResponse =
	| { readonly id: number; readonly ok: true; readonly result: CostMeasureResult }
	| { readonly id: number; readonly ok: false; readonly message: string; readonly hint: string };

const workerScope = globalThis as unknown as {
	onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
	postMessage: (msg: WorkerResponse) => void;
};

workerScope.onmessage = (ev: MessageEvent<WorkerRequest>) => {
	const req = ev.data;
	measureTs6PositionCostsDirect(req.file, req.positions, req.options).then(
		(result) => {
			workerScope.postMessage({ id: req.id, ok: true, result });
		},
		(err: unknown) => {
			const message = err instanceof Error ? err.message : String(err);
			const hint =
				err instanceof CompilerError
					? err.hint
					: "Verify the file and tsconfig.json are valid TypeScript.";
			workerScope.postMessage({ id: req.id, ok: false, message, hint });
		},
	);
};
