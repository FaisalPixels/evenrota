/**
 * Option A's engine core (plan 203 step 2): one ES module, run as a Web Worker
 * inside the hidden WKWebView. It exposes the engine unchanged, the web app's
 * backup migrate(), and parseRotaGrid as a portability probe.
 *
 * Messages in:  { id, kind, input }   (input is the JSON text Swift sent)
 * Messages out: { id, ok: true, result, canonical?, solveMs } | { id, ok: false, error }
 */
/// <reference lib="webworker" />
import { createHighsSolver, generate, LinearModel, slotCandidates, validateRota, whatWouldItTake } from '@rota/engine';
import { migrate } from '../../../../apps/web/src/state/persistence';
import { parseRotaGrid } from '../../../../apps/web/src/import/rota/parse';
import { canonicalResult } from '../../shared/canonical.mjs';

export { generate, validateRota, whatWouldItTake, slotCandidates, migrate, parseRotaGrid };

const solver = createHighsSolver({ locateFile: () => new URL('highs.wasm', self.location.href).href });

type Request = { id: number; kind: string; input: string };

async function handle(kind: string, input: unknown): Promise<{ result: unknown; canonical?: string }> {
  switch (kind) {
    case 'warmup': {
      // Loads and compiles the solver's WebAssembly by solving a one-variable model through the real adapter.
      const lm = new LinearModel();
      const v = lm.addVar('binary');
      const out = await solver.solve(lm, [{ v, c: 1 }], [], { timeLimitSeconds: 5 });
      return { result: out.status };
    }
    case 'generate': {
      const result = await generate(input as never, solver);
      return { result: { status: result.status, stages: result.stages, calls: result.calls.length }, canonical: canonicalResult(result) };
    }
    case 'validate':
      return { result: validateRota(input as never) };
    case 'whatWouldItTake': {
      const { gen, current, date, slotId } = input as { gen: never; current: never; date: string; slotId: string };
      return { result: await whatWouldItTake(gen, current, date, slotId, solver) };
    }
    case 'candidates': {
      const { val, date, slotId } = input as { val: never; date: string; slotId: string };
      return { result: slotCandidates(val, date, slotId) };
    }
    case 'migrate':
      return { result: migrate(input) };
    case 'parseRotaGrid':
      return { result: parseRotaGrid(input as string[][]) };
    case 'echo':
      return { result: input };
    default:
      throw new Error(`unknown kind ${kind}`);
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async (event: MessageEvent<Request>) => {
    const { id, kind, input } = event.data;
    const t0 = performance.now();
    try {
      const { result, canonical } = await handle(kind, JSON.parse(input));
      self.postMessage({ id, ok: true, result, canonical, solveMs: performance.now() - t0 });
    } catch (err) {
      self.postMessage({ id, ok: false, error: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err) });
    }
  };
}
