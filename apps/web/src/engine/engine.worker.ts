/// <reference lib="webworker" />
import { createHighsSolver, generate, validateRota, whatWouldItTake, slotCandidates } from '@rota/engine';
import wasmUrl from '@rota/highs-wasm/runtime?url';
import type { EngineRequest, EngineResponse } from './protocol';
import { warmSolver } from './warmSolver';

// One solver per worker, loaded early by a 'warmup' request and replaced by
// a fresh one whenever loading fails, so a failed load never sticks.
const solver = warmSolver(() => createHighsSolver({ locateFile: () => wasmUrl }));

/** Console tally the E2E captures: phases of a generate, inside the worker. */
async function timedGenerate(input: Parameters<typeof generate>[0]): Promise<ReturnType<typeof generate>> {
  const start = performance.now();
  const result = await generate(input, solver);
  console.info(`[engine-timing] generate solveMs=${(performance.now() - start).toFixed(0)}`);
  return result;
}

self.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const req = event.data;
  try {
    const result =
      req.kind === 'generate' ? await timedGenerate(req.input)
      : req.kind === 'validate' ? validateRota(req.input)
      : req.kind === 'whatWouldItTake' ? await whatWouldItTake(req.input, req.current, req.date, req.slotId, solver)
      : req.kind === 'warmup' ? await solver.warm().then(() => true)
      : slotCandidates(req.input, req.date, req.slotId);
    self.postMessage({ id: req.id, ok: true, result } satisfies EngineResponse);
  } catch (err) {
    self.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies EngineResponse);
  }
};
