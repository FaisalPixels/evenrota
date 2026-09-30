/// <reference lib="webworker" />
import { createHighsSolver, generate, validateRota, whatWouldItTake, slotCandidates } from '@rota/engine';
import wasmUrl from 'highs/runtime?url';
import type { EngineRequest, EngineResponse } from './protocol';

const solver = createHighsSolver({ locateFile: () => wasmUrl });

self.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const req = event.data;
  try {
    const result =
      req.kind === 'generate' ? await generate(req.input, solver)
      : req.kind === 'validate' ? validateRota(req.input)
      : req.kind === 'whatWouldItTake' ? await whatWouldItTake(req.input, req.current, req.date, req.slotId, solver)
      : slotCandidates(req.input, req.date, req.slotId);
    self.postMessage({ id: req.id, ok: true, result } satisfies EngineResponse);
  } catch (err) {
    self.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies EngineResponse);
  }
};
