import type { GenerateOptions } from '@rota/engine';

/** Three engine stages at the configured limit, plus worker startup headroom. */
export function solveTimeoutMs(options?: GenerateOptions): number {
  return (3 * (options?.stageTimeLimitSeconds ?? 20) + 30) * 1000;
}
