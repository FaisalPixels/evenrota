/**
 * Day-off Requests (plan 009): the approval cap, the Request Deadline gate,
 * and the slot-level "would this leave a Slot unfillable?" check. Pure
 * functions over stored records and engine validation results — the UI runs
 * the two validates through getEngine() and hands the results to
 * newlyUnfillableSlots(), so tests drive the check without a worker.
 */
import { diffDays, monthOf } from '@rota/engine';
import type { EmptySlot, ISODate, MonthKey, ValidationResult } from '@rota/engine';
import type { DayOffRequestRecord, DepartmentRecord, MonthRecord } from '../../state/types';

/** Approved Day-off Requests for one doctor in one month; declined or other-month requests never count. */
export function approvedCount(record: DepartmentRecord, doctorId: string, month: MonthKey): number {
  return record.dayOffRequests.filter(
    (r) => r.doctorId === doctorId && r.status === 'approved' && monthOf(r.date) === month,
  ).length;
}

/**
 * Whether the request may be approved under the department's monthly cap.
 * Cap 0 means zero requests can be approved; no cap (null) never blocks.
 */
export function canApprove(record: DepartmentRecord, request: DayOffRequestRecord): { ok: boolean; reason?: 'cap' } {
  if (record.requestCapPerMonth === null) return { ok: true };
  const next = approvedCount(record, request.doctorId, monthOf(request.date)) + 1;
  return next > record.requestCapPerMonth ? { ok: false, reason: 'cap' } : { ok: true };
}

/**
 * Strictly after the deadline: on the deadline day itself the deadline has
 * not passed. Absent deadline means never passed.
 */
export function deadlinePassed(monthRecord: MonthRecord | undefined, today: ISODate): boolean {
  const deadline = monthRecord?.requestDeadline;
  return deadline !== undefined && diffDays(deadline, today) > 0;
}

export interface UnfillableSlot {
  slotId: string;
  date: ISODate;
  /** The engine's plain-language message for the empty Slot. */
  message: string;
  /** Why each remaining candidate is blocked (Hard reasons from the engine). */
  reasons: string[];
}

function hadCover(empty: EmptySlot[] | undefined, date: ISODate, slotId: string): boolean {
  const slot = empty?.find((s) => s.date === date && s.slotId === slotId);
  return !!slot && slot.candidates.some((c) => c.status !== 'blocked');
}

/**
 * The Slots on `date` that the approval makes impossible to fill: each had
 * at least one candidate who was not Hard-blocked before, and with the
 * request has none (every candidate `blocked`, or no candidates at all).
 *
 * This is deliberately about whole Slots, not single candidates: the
 * requesting Doctor becoming blocked for a Slot others still cover is the
 * normal effect of an approval and must not warn. `busy` and
 * `would-break` (Strict) are not all-Hard-blocked results. Compare
 * baseline vs proposed — both validated with the same `calls` — never mere
 * membership in `empty`.
 */
export function newlyUnfillableSlots(
  baseline: ValidationResult,
  proposed: ValidationResult,
  date: ISODate,
): UnfillableSlot[] {
  const out: UnfillableSlot[] = [];
  for (const slot of proposed.empty) {
    if (slot.date !== date) continue;
    if ((slot.required ?? 1) > 1) {
      const before = baseline.empty.find(s => s.date === date && s.slotId === slot.slotId);
      if (!before) continue;
      const capacity = (s: EmptySlot) => new Set(s.candidates.filter(c => c.status !== 'blocked').map(c => c.doctorId)).size;
      const priorMissing = Math.max(0, (before.required ?? 1) - capacity(before));
      const nextMissing = Math.max(0, (slot.required ?? 1) - capacity(slot));
      if (nextMissing <= priorMissing) continue;
    } else {
      if (!hadCover(baseline.empty, date, slot.slotId)) continue;
      if (slot.candidates.some((c) => c.status !== 'blocked')) continue;
    }
    out.push({ slotId: slot.slotId, date, message: slot.message, reasons: slot.candidates.flatMap((c) => c.reasons) });
  }
  return out;
}
