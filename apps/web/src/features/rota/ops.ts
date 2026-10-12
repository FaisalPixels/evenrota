/** Pure individual-Call edits, shared with the Apple editor. No store or rules copy. */
import { callsForSlotDate } from '@rota/engine';
import type { Call, ISODate } from '@rota/engine';
import type { MonthRecord } from '../../state/types';

export interface CellIdentity { date: ISODate; slotId: string; doctorId?: string }
export const callKey = (c: Call): string => JSON.stringify([c.date, c.slotId, c.doctorId]);
export const transitionKey = (c: { date: ISODate; slotId: string; from?: string; to?: string }): string =>
  JSON.stringify([c.date, c.slotId, c.from ?? null, c.to ?? null]);

export class CallEditError extends Error {
  constructor(public readonly code: 'ambiguous' | 'missing' | 'duplicate' | 'capacity') { super(code); }
}

/** Omitted source is allowed only for the legacy unambiguous one-place wrapper. */
export function sourceCall(calls: Call[], cell: CellIdentity): Call | undefined {
  const holders = callsForSlotDate(calls, cell.date, cell.slotId);
  if (cell.doctorId !== undefined) {
    const found = holders.find(c => c.doctorId === cell.doctorId);
    if (!found) throw new CallEditError('missing');
    return found;
  }
  if (holders.length > 1) throw new CallEditError('ambiguous');
  return holders[0];
}

export function editCall(m: MonthRecord, cell: CellIdentity, doctorId: string | null, required = 1, mode: 'replace' | 'add' = 'replace'): MonthRecord {
  const holders = callsForSlotDate(m.draft, cell.date, cell.slotId);
  const source = mode === 'add' ? undefined : sourceCall(m.draft, cell);
  if (doctorId && holders.some(c => c.doctorId === doctorId && c !== source)) throw new CallEditError('duplicate');
  if (doctorId && !source && holders.length >= required) throw new CallEditError('capacity');
  const keep = (c: Call): boolean => !source || callKey(c) !== callKey(source);
  const next: Call | undefined = doctorId ? { doctorId, date: cell.date, slotId: cell.slotId } : undefined;
  return { ...m, draft: [...m.draft.filter(keep), ...(next ? [next] : [])], pinned: [...m.pinned.filter(keep), ...(next ? [next] : [])] };
}

export function toggleCallPin(m: MonthRecord, cell: CellIdentity): MonthRecord {
  const source = sourceCall(m.draft, cell);
  if (!source) return m;
  const key = callKey(source);
  return { ...m, pinned: m.pinned.some(p => callKey(p) === key) ? m.pinned.filter(p => callKey(p) !== key) : [...m.pinned, source] };
}

export function applyDraftCalls(m: MonthRecord, calls: Call[]): MonthRecord {
  const present = new Set(calls.map(callKey));
  return { ...m, draft: calls, pinned: m.pinned.filter(p => present.has(callKey(p))) };
}

/** Exactly two sources; a same-cell swap is a no-op. Teammates keep order and identity. */
export function swapIndividualCalls(calls: Call[], a: CellIdentity, b: CellIdentity): Call[] {
  if (a.date === b.date && a.slotId === b.slotId) return [...calls];
  const first = sourceCall(calls, a);
  const second = sourceCall(calls, b);
  if (!first || !second) throw new Error(`Cannot swap an empty cell: ${!first ? `${a.date}|${a.slotId}` : `${b.date}|${b.slotId}`} holds no Call.`);
  if (callsForSlotDate(calls, a.date, a.slotId).some(c => c !== first && c.doctorId === second.doctorId)
    || callsForSlotDate(calls, b.date, b.slotId).some(c => c !== second && c.doctorId === first.doctorId)) throw new CallEditError('duplicate');
  return calls.map(c => c === first ? { ...c, doctorId: second.doctorId } : c === second ? { ...c, doctorId: first.doctorId } : c);
}
