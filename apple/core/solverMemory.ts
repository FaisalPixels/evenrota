/** Opt-in diagnostics only. The normal generate path never calls this module.
 * Linear memory does not shrink: before/after samples retain its peak capacity,
 * including growth during a synchronous HiGHS solve. This is not live allocation,
 * resident memory, JS heap, or the entire WebContent process footprint.
 */
import { generate, type GenerateInput, type Solver } from '@rota/engine';

const stages = ['cover', 'strict', 'soft'] as const;

function jsHeapBytes(): number | null {
  // Nonstandard Chromium API; normally absent in WKWebView/Node. Feature-detect
  // in the actual worker realm and report unavailable, never infer a zero.
  try {
    const bytes = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
    return typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? bytes : null;
  } catch { return null; }
}

export function instrumentSolverMemory(solver: Solver, readWasmBytes: () => Promise<number | null>) {
  const samples: { stage: string; beforeBytes: number | null; afterBytes: number | null;
    peakBytes: number | null; jsHeapBeforeBytes: number | null; jsHeapAfterBytes: number | null }[] = [];
  let maxSeenBytes: number | null = null;
  let jsHeapMaxSeenBytes: number | null = null;
  const maximum = (a: number | null, b: number | null) => a === null ? b : b === null ? a : Math.max(a, b);
  const read = async () => {
    const value = await readWasmBytes();
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
  };
  const measured: Solver = {
    async solve(...args) {
      const beforeBytes = await read();
      const jsHeapBeforeBytes = jsHeapBytes();
      const index = samples.length;
      try {
        return await solver.solve(...args);
      } finally {
        const afterBytes = await read();
        const jsHeapAfterBytes = jsHeapBytes();
        const peakBytes = maximum(beforeBytes, afterBytes);
        maxSeenBytes = maximum(maxSeenBytes, peakBytes);
        jsHeapMaxSeenBytes = maximum(jsHeapMaxSeenBytes, maximum(jsHeapBeforeBytes, jsHeapAfterBytes));
        samples.push({ stage: stages[index] ?? 'unexpected', beforeBytes, afterBytes, peakBytes,
          jsHeapBeforeBytes, jsHeapAfterBytes });
      }
    },
  };
  return {
    solver: measured,
    snapshot: () => ({
      metric: 'wasm linear memory (solver heap)',
      scope: 'this solve worker/runtime; linear-memory capacity, not live allocation or total WebContent footprint',
      sampleMethod: 'before and after every stage; linear memory grows and does not shrink',
      maxSeenBytes,
      jsHeapMetric: jsHeapMaxSeenBytes === null ? 'unavailable in this worker' : 'performance.memory.usedJSHeapSize (stage-boundary samples, not a true peak)',
      jsHeapMaxSeenBytes,
      stages: samples.map((sample) => ({ ...sample })),
    }),
  };
}

export async function generateWithSolverMemory(input: GenerateInput, solver: Solver,
  readWasmBytes: () => Promise<number | null>) {
  const measurement = instrumentSolverMemory(solver, readWasmBytes);
  const result = await generate(input, measurement.solver);
  return { ...result, solverMemory: measurement.snapshot() };
}
