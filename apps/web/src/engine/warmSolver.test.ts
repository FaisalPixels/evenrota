// @vitest-environment node
/**
 * Plan 018c finding 17: the worker's solver loads early and never keeps a
 * failed load. The engine's createHighsSolver caches its WebAssembly loader
 * even when loading fails, so one failed cold attempt (offline before the
 * first solve) used to break every later solve until the page was reloaded.
 */
import { describe, expect, it, vi } from 'vitest';
import { createHighsSolver, LinearModel, type Solver } from '@rota/engine';
import { warmSolver } from './warmSolver';

const MISSING_WASM = '/nonexistent/highs.wasm';

function oneVariable(): { model: LinearModel; v: number } {
  const model = new LinearModel();
  return { model, v: model.addVar('binary') };
}

describe('the engine solver on its own (why the wrapper exists)', () => {
  it('keeps failing after one failed load: its loader is cached even when rejected', async () => {
    const solver = createHighsSolver({ locateFile: () => MISSING_WASM });
    const { model, v } = oneVariable();
    await expect(solver.solve(model, [{ v, c: 1 }], [], { timeLimitSeconds: 5 })).rejects.toBeTruthy();
    await expect(solver.solve(model, [{ v, c: 1 }], [], { timeLimitSeconds: 5 })).rejects.toBeTruthy();
  }, 60_000);
});

describe('warmSolver', () => {
  it('warm() loads the real solver, so a later solve needs no load', async () => {
    const solver = warmSolver(() => createHighsSolver());
    await expect(solver.warm()).resolves.toBeUndefined();
    const { model, v } = oneVariable();
    const outcome = await solver.solve(model, [{ v, c: 1 }], [], { timeLimitSeconds: 5 });
    expect(outcome.status).toBe('optimal');
  }, 60_000);

  it('a failed load is not kept: the next warm-up loads again and succeeds (real HiGHS)', async () => {
    let made = 0;
    const solver = warmSolver(() => {
      made += 1;
      // The first load fails (as offline would); later ones can reach the file.
      return made === 1 ? createHighsSolver({ locateFile: () => MISSING_WASM }) : createHighsSolver();
    });
    await expect(solver.warm()).rejects.toBeTruthy();
    await expect(solver.warm()).resolves.toBeUndefined();
    expect(made).toBe(2);
  }, 60_000);

  it('a solve that fails to load replaces the solver, so the next solve retries', async () => {
    const outcome = { status: 'optimal' as const, values: [0], detail: 'Optimal', seconds: 0 };
    const failing: Solver = { solve: vi.fn(async () => Promise.reject(new Error('offline'))) };
    const working: Solver = { solve: vi.fn(async () => outcome) };
    const made = [failing, working];
    const solver = warmSolver(() => made.shift()!);
    const { model, v } = oneVariable();
    await expect(solver.solve(model, [{ v, c: 1 }], [], { timeLimitSeconds: 5 })).rejects.toThrow('offline');
    await expect(solver.solve(model, [{ v, c: 1 }], [], { timeLimitSeconds: 5 })).resolves.toBe(outcome);
    expect(made).toHaveLength(0);
  });

  it('warms once: a second warm() after success does not load again', async () => {
    const outcome = { status: 'optimal' as const, values: [0], detail: 'Optimal', seconds: 0 };
    const factory = vi.fn((): Solver => ({ solve: vi.fn(async () => outcome) }));
    const solver = warmSolver(factory);
    await solver.warm();
    await solver.warm();
    expect(factory).toHaveBeenCalledTimes(1);
  });
});
