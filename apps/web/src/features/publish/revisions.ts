/**
 * Pure Revision transitions (plan 011, spec §6): what changed between two
 * sets of Calls, who is affected, whether the Draft has unpublished changes,
 * and what publishing produces. No I/O, no store access — the caller applies
 * the returned record through updateRecord. Inputs are never mutated.
 */
import type { Call, ISODate } from '@rota/engine';
import { isPublished, latestCalls } from '../../state/selectors';
import type { MonthRecord, Revision, RevisionChange } from '../../state/types';

export type ChangeKind = RevisionChange['kind'];

/** Key the Calls of one cell set by date/Slot, so comparison is order-independent. */
function byCell(calls: Call[]): Map<string, Call> {
  return new Map(calls.map((c) => [`${c.date}|${c.slotId}`, c]));
}

/** Same set of (date, Slot, Doctor) cells, in any order. */
export function sameCells(a: Call[], b: Call[]): boolean {
  if (a.length !== b.length) return false;
  const counts = new Map<string, number>();
  for (const c of b) {
    const key = `${c.date}|${c.slotId}|${c.doctorId}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const c of a) {
    const key = `${c.date}|${c.slotId}|${c.doctorId}`;
    const n = counts.get(key) ?? 0;
    if (n <= 0) return false;
    counts.set(key, n - 1);
  }
  return true;
}

/**
 * Cell-by-cell differences from `before` to `after` (same month). A cell
 * gained a Call (fill) has no `from`, lost its Call (clear) has no `to`;
 * a replacement has both. `kind` defaults to 'assign'; `kindOverrides`
 * (keyed `date|slotId`) tags Swap and Cover cells at publish time instead.
 * Deterministic: sorted by date, then Slot id.
 */
export function diffCalls(before: Call[], after: Call[], kind: ChangeKind = 'assign', kindOverrides?: Map<string, ChangeKind>): RevisionChange[] {
  const beforeByCell = byCell(before);
  const afterByCell = byCell(after);
  const changes: RevisionChange[] = [];
  for (const [key, next] of afterByCell) {
    const prev = beforeByCell.get(key);
    if (prev?.doctorId === next.doctorId) continue;
    changes.push({ date: next.date, slotId: next.slotId, from: prev?.doctorId, to: next.doctorId, kind });
  }
  for (const [key, prev] of beforeByCell) {
    if (afterByCell.has(key)) continue;
    changes.push({ date: prev.date, slotId: prev.slotId, from: prev.doctorId, kind });
  }
  changes.sort((a, b) => (a.date === b.date ? (a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : 0) : a.date < b.date ? -1 : 1));
  if (kindOverrides) {
    for (const change of changes) {
      const override = kindOverrides.get(`${change.date}|${change.slotId}`);
      if (override) change.kind = override;
    }
  }
  return changes;
}

/** Doctors whose Calls changed: unique ids in first-appearance order; resolved to names only at presentation. */
export function affectedDoctors(changes: RevisionChange[]): string[] {
  const seen: string[] = [];
  for (const c of changes) {
    for (const id of [c.from, c.to]) {
      if (id && !seen.includes(id)) seen.push(id);
    }
  }
  return seen;
}

/** True when the month is published and its Draft differs from the latest official Calls (order-insensitively). */
export function hasUnpublishedChanges(m: MonthRecord): boolean {
  return isPublished(m) && !sameCells(m.draft, latestCalls(m));
}

/**
 * Appends the next Revision: the first publication is number 0 with no
 * changes; every later one is `last.number + 1` diffed against the last
 * official Calls — never against an older Revision. Publishing clears the
 * Pins (they are a Draft tool) and synchronises the Draft to the new
 * official Calls. `kindOverrides` (keyed `date|slotId`) tags the kinds of
 * this publication's changes, e.g. Swap and Cover cells. Append-only: no
 * existing Revision is ever edited.
 */
export function publish(m: MonthRecord, now: string, note?: string, kindOverrides?: Map<string, ChangeKind>): MonthRecord {
  const last = m.revisions.length > 0 ? m.revisions[m.revisions.length - 1]! : undefined;
  const calls = [...m.draft];
  const revision: Revision = {
    number: last ? last.number + 1 : 0,
    publishedAt: now,
    calls,
    changes: last ? diffCalls(last.calls, calls, 'assign', kindOverrides) : [],
    ...(note ? { note } : {}),
  };
  // The pending kinds described this publication's changes: they are spent,
  // and the key leaves the JSON (plan 206y step 13).
  const published = { ...m };
  delete published.pendingKinds;
  return { ...published, draft: calls, pinned: [], revisions: [...m.revisions, revision] };
}

/**
 * Exchange the doctors of two Calls (they may sit on different dates or
 * Slots). Returns the new Calls; inputs are never mutated. Swapping a cell
 * with itself changes nothing; swapping an empty cell throws, because there
 * is no holder to move — the Swap dialog reports that clearly before calling.
 */
export function swapCalls(calls: Call[], a: { date: ISODate; slotId: string }, b: { date: ISODate; slotId: string }): Call[] {
  if (a.date === b.date && a.slotId === b.slotId) return [...calls];
  const first = calls.find((c) => c.date === a.date && c.slotId === a.slotId);
  const second = calls.find((c) => c.date === b.date && c.slotId === b.slotId);
  if (!first || !second) throw new Error(`Cannot swap an empty cell: ${!first ? `${a.date}|${a.slotId}` : `${b.date}|${b.slotId}`} holds no Call.`);
  return calls.map((c) => {
    if (c.date === a.date && c.slotId === a.slotId) return { ...c, doctorId: second.doctorId };
    if (c.date === b.date && c.slotId === b.slotId) return { ...c, doctorId: first.doctorId };
    return c;
  });
}
