// The one canonical form of a generate result, shared byte-for-byte by the
// Node reference (reference.mts), option A's core bundle and option B's
// injected probe. Plain JavaScript on purpose: B injects this file's text.
//
// Holds exactly what plan 203 step 1 names: the Calls sorted by (date, slot),
// the Strict cost, the stage statuses and the Soft cost.
export function canonicalResult(result) {
  const calls = result.calls
    .map((c) => ({ date: c.date, slotId: c.slotId, doctorId: c.doctorId }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : 0));
  const out = {
    status: result.status,
    stages: result.stages.map((s) => ({ stage: s.stage, status: s.status })),
    strictCost: result.strictCost,
    softCost: result.softCost,
    calls,
  };
  return JSON.stringify(out, null, 1) + '\n';
}
