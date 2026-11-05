/** Pure individual-Call edits, shared with the Apple editor. No store or rules copy. */
import { callsForSlotDate, callBackHoursProblem, weekdayOf } from '@rota/engine';
import type { Call, Department, ISODate, Slot } from '@rota/engine';
import type { MonthRecord } from '../../state/types';
import { asciiDigits } from '../../import/names';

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
  const next: Call | undefined = doctorId ? { ...(source ?? {}), doctorId, date: cell.date, slotId: cell.slotId } : undefined;
  if (next && source && source.doctorId !== doctorId) delete next.callBackHours;
  return { ...m, draft: [...m.draft.filter(keep), ...(next ? [next] : [])], pinned: [...m.pinned.filter(keep), ...(next ? [next] : [])] };
}

export function toggleCallPin(m: MonthRecord, cell: CellIdentity): MonthRecord {
  const source = sourceCall(m.draft, cell);
  if (!source) return m;
  const key = callKey(source);
  return { ...m, pinned: m.pinned.some(p => callKey(p) === key) ? m.pinned.filter(p => callKey(p) !== key) : [...m.pinned, source] };
}

/** A refused call-back recording: the engine's own problem text, nothing written. */
export class CallBackError extends Error {
  constructor(public readonly problem: string) { super(problem); }
}

export function callBackMax(slot: Slot, date: ISODate, dept: Department): number {
  const holiday = dept.holidays.some(h => h.from <= date && date <= h.to);
  const group = holiday ? slot.hours.holiday : dept.weekendDays.includes(weekdayOf(date)) ? slot.hours.weekend : undefined;
  return (group ?? slot.hours.weekday).hours;
}

export function parseCallBackHours(raw: string, max: number): number | null {
  const text = asciiDigits(raw.trim()).replace(/\u066b/g, '.');
  if (text === '') return null;
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
    throw new CallBackError('Enter a non-negative number of Call-back hours, or leave it blank to clear.');
  }
  const hours = Number(text);
  const problem = callBackHoursProblem(hours, max);
  if (problem) throw new CallBackError(problem);
  return hours;
}

/**
 * Records (or, with null, removes) the actual work done during one home
 * Call (plan 220b, Contract 4): data and display only. The engine's own
 * shape check refuses negative, non-finite and over-availability values, so
 * nothing invalid is ever written; rest and hours never read the field.
 */
export function setCallBackHours(m: MonthRecord, cell: CellIdentity, hours: number | null, shiftHours?: number): MonthRecord {
  if (hours !== null) {
    const problem = callBackHoursProblem(hours, shiftHours);
    if (problem) throw new CallBackError(problem);
  }
  const source = sourceCall(m.draft, cell);
  if (!source) throw new CallEditError('missing');
  const key = callKey(source);
  const rewrite = (list: Call[]) => list.map(c => {
    if (callKey(c) !== key) return c;
    const next = { ...c };
    if (hours === null) delete next.callBackHours;
    else next.callBackHours = hours;
    return next;
  });
  return { ...m, draft: rewrite(m.draft), pinned: rewrite(m.pinned) };
}

export function applyDraftCalls(m: MonthRecord, calls: Call[]): MonthRecord {
  const present = new Set(calls.map(callKey));
  const previous = new Map([...m.pinned, ...m.draft].map(call => [callKey(call), call]));
  return { ...m, draft: calls.map(call => ({ ...previous.get(callKey(call)), ...call })),
    pinned: m.pinned.filter(p => present.has(callKey(p))) };
}

/** Remove every holder from one cell, including Pins, without touching peers. */
export function removeSlotCalls(m: MonthRecord, cell: Pick<CellIdentity, 'date' | 'slotId'>): MonthRecord {
  const draft = m.draft.filter((call) => call.date !== cell.date || call.slotId !== cell.slotId);
  const pinned = m.pinned.filter((call) => call.date !== cell.date || call.slotId !== cell.slotId);
  if (draft.length === m.draft.length && pinned.length === m.pinned.length) return m;
  return { ...m, draft, pinned };
}

/** Exactly two sources; a same-cell swap is a no-op. Teammates keep order and identity. */
export function swapIndividualCalls(calls: Call[], a: CellIdentity, b: CellIdentity): Call[] {
  if (a.date === b.date && a.slotId === b.slotId) return [...calls];
  const first = sourceCall(calls, a);
  const second = sourceCall(calls, b);
  if (!first || !second) throw new Error(`Cannot swap an empty cell: ${!first ? `${a.date}|${a.slotId}` : `${b.date}|${b.slotId}`} holds no Call.`);
  if (callsForSlotDate(calls, a.date, a.slotId).some(c => c !== first && c.doctorId === second.doctorId)
    || callsForSlotDate(calls, b.date, b.slotId).some(c => c !== second && c.doctorId === first.doctorId)) throw new CallEditError('duplicate');
  return calls.map(c => {
    const doctorId = c === first ? second.doctorId : c === second ? first.doctorId : c.doctorId;
    if (doctorId === c.doctorId) return c;
    const next = { ...c, doctorId };
    delete next.callBackHours;
    return next;
  });
}
