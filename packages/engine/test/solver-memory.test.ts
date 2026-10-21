import { describe, expect, it, vi } from 'vitest';

// A fake loader: the first instance throws mid-solve after "growing" to
// 96 MiB, as HiGHS does when memory.grow fails on a phone.
const instances: { memoryBytes: number }[] = [];
vi.mock('@rota/highs-wasm', () => ({
  default: async () => {
    const instance = {
      memoryBytes: 65536,
      solve() {
        if (instances.length === 1) {
          instance.memoryBytes = 96 * 1024 * 1024;
          throw new Error('abort: memory.grow failed');
        }
        return { Status: 'Infeasible', Columns: {} };
      },
    };
    instances.push(instance);
    return instance;
  },
}));

const { createHighsSolver } = await import('../src/solver');
const model = { size: 0, fixed: [], lb: [], ub: [], integer: [], rows: [] } as never;

describe('createHighsSolver memory reading (real-iPhone kit)', () => {
  it('keeps the size a failed instance reached, then follows the fresh instance', async () => {
    const highs = createHighsSolver();
    expect(await highs.wasmMemoryBytes()).toBeNull();
    const failed = await highs.solve(model, [], [], { timeLimitSeconds: 20 });
    expect(failed.status).toBe('error');
    expect(await highs.wasmMemoryBytes()).toBe(96 * 1024 * 1024);
    await highs.solve(model, [], [], { timeLimitSeconds: 20 });
    expect(instances).toHaveLength(2);
    expect(await highs.wasmMemoryBytes()).toBe(65536);
  });
});
