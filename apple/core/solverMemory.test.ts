import { describe, expect, it, vi } from 'vitest';
import { createHighsSolver, generate, type Solver } from '@rota/engine';
import { warmSolver } from '../../apps/web/src/engine/warmSolver';
import { canonicalResult } from './canonical';
import { generateWithSolverMemory, instrumentSolverMemory } from './solverMemory';
import { department, juniors, slot } from '../../packages/engine/test/helpers';

describe('opt-in solver memory', () => {
  it('reads each stage boundary afresh and retains the maximum across growth', async () => {
    const reads = [16, 32, 32, 64, 64, 128].map((n) => n * 65536);
    const solver: Solver = { solve: async () => ({ status: 'optimal', values: [], detail: '', seconds: 0 }) };
    const measured = instrumentSolverMemory(solver, async () => reads.shift()!);
    for (let i = 0; i < 3; i++) await measured.solver.solve({} as never, [], [], { timeLimitSeconds: 20 });
    expect(measured.snapshot().stages).toMatchObject([
      { stage: 'cover', beforeBytes: 16 * 65536, afterBytes: 32 * 65536, peakBytes: 32 * 65536 },
      { stage: 'strict', beforeBytes: 32 * 65536, afterBytes: 64 * 65536, peakBytes: 64 * 65536 },
      { stage: 'soft', beforeBytes: 64 * 65536, afterBytes: 128 * 65536, peakBytes: 128 * 65536 },
    ]);
    expect(measured.snapshot().maxSeenBytes).toBe(128 * 65536);
    expect(measured.snapshot().jsHeapMaxSeenBytes).toBeNull();
    expect(reads).toEqual([]);
  });

  it('includes JS heap samples only when this worker exposes the API', async () => {
    vi.stubGlobal('performance', { memory: { usedJSHeapSize: 12345 } });
    try {
      const measured = instrumentSolverMemory({ solve: async () => ({ status: 'optimal', values: [], detail: '', seconds: 0 }) }, async () => 65536);
      await measured.solver.solve({} as never, [], [], { timeLimitSeconds: 20 });
      expect(measured.snapshot().jsHeapMaxSeenBytes).toBe(12345);
      expect(measured.snapshot().stages[0]).toMatchObject({ jsHeapBeforeBytes: 12345, jsHeapAfterBytes: 12345 });
    } finally { vi.unstubAllGlobals(); }
  });

  it('treats denied JS heap access as unavailable without losing WASM samples', async () => {
    vi.stubGlobal('performance', Object.defineProperty({}, 'memory', { get() { throw new Error('denied'); } }));
    try {
      const measured = instrumentSolverMemory({ solve: async () => ({ status: 'optimal', values: [], detail: '', seconds: 0 }) }, async () => 65536);
      await measured.solver.solve({} as never, [], [], { timeLimitSeconds: 20 });
      expect(measured.snapshot().jsHeapMaxSeenBytes).toBeNull();
      expect(measured.snapshot().maxSeenBytes).toBe(65536);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps missing memory unavailable and samples after a thrown solve', async () => {
    const measured = instrumentSolverMemory({ solve: async () => { throw new Error('worker failed'); } }, async () => null);
    await expect(measured.solver.solve({} as never, [], [], { timeLimitSeconds: 20 })).rejects.toThrow('worker failed');
    expect(measured.snapshot().stages).toMatchObject([{ stage: 'cover', beforeBytes: null, afterBytes: null, peakBytes: null }]);
    expect(measured.snapshot().maxSeenBytes).toBeNull();
  });

  it('measures the real pinned WASM and leaves ordinary reference content unchanged', async () => {
    const input = { department: department({ doctors: juniors(4), slots: [slot('jr', ['junior'])] }),
      month: '2026-04', regenerateFrom: '2026-04-30', options: { seed: 9 } };
    const highs = createHighsSolver();
    // A read must not initialize or allocate a second solver.
    expect(await highs.wasmMemoryBytes()).toBeNull();
    const solver = warmSolver(() => highs);
    await solver.warm();
    const normal = await generate(input, solver);
    const measured = await generateWithSolverMemory(input, solver, () => highs.wasmMemoryBytes());
    expect(normal).not.toHaveProperty('solverMemory');
    expect(canonicalResult(measured)).toBe(canonicalResult(normal));
    expect(measured.stages.map((s) => s.status)).toEqual(['optimal', 'optimal', 'optimal']);
    expect(measured.solverMemory.stages.map((s) => s.stage)).toEqual(['cover', 'strict', 'soft']);
    expect(measured.solverMemory.maxSeenBytes).toBeGreaterThan(0);
    for (const sample of measured.solverMemory.stages) {
      expect(sample.beforeBytes).toBeGreaterThan(0);
      expect(sample.afterBytes).toBeGreaterThanOrEqual(sample.beforeBytes!);
      expect(sample.afterBytes! % 65536).toBe(0);
    }
  });
});
