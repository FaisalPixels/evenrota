import { describe, expect, it } from 'vitest';
import { solveTimeoutMs } from './solveBudget';

describe('shared solve watchdog budget', () => {
  it('retains three default stages plus startup headroom', () => {
    expect(solveTimeoutMs()).toBe(90_000);
    expect(solveTimeoutMs({ seed: 7, softGap: 0.001 })).toBe(90_000);
  });

  it('uses the configured stage limit without changing it', () => {
    expect(solveTimeoutMs({ stageTimeLimitSeconds: 1 })).toBe(33_000);
  });
});
