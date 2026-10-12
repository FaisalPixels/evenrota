/**
 * The one comparison form of a generate result (plan 203's canonical form,
 * kept byte-compatible): the Calls sorted by (date, slot), the Strict and
 * Soft costs and the stage statuses. The Node reference
 * (apple/scripts/make-reference.mts) and the core's `canonicalResult` kind
 * both use this function, so the Apple reference test compares like with like.
 */
import type { GenerateResult } from '@rota/engine';

export function canonicalResult(result: Pick<GenerateResult, 'status' | 'stages' | 'strictCost' | 'softCost' | 'calls'>): string {
  const calls = result.calls
    .map((c) => ({ date: c.date, slotId: c.slotId, doctorId: c.doctorId }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : a.doctorId < b.doctorId ? -1 : a.doctorId > b.doctorId ? 1 : 0));
  const out = {
    status: result.status,
    stages: result.stages.map((s) => ({ stage: s.stage, status: s.status })),
    strictCost: result.strictCost,
    softCost: result.softCost,
    calls,
  };
  return JSON.stringify(out, null, 1) + '\n';
}
