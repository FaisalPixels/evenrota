/** Pure staffing contract shared by the engine and its product consumers. */
import { weekdayOf, type ISODate } from './dates';
import type { Call, EmptySlot, Id, Slot, Weekday } from './types';

export function staffingCountProblem(count: unknown): string | undefined {
  if (count === undefined) return undefined;
  if (count === null || typeof count !== 'object' || Array.isArray(count)) return 'staffing count must be an object with a weekday count';
  const values = count as Record<string, unknown>;
  for (const key of ['weekday', 'weekend', 'holiday']) {
    const value = values[key];
    if (key !== 'weekday' && value === undefined) continue;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return `${key} staffing count must be a positive safe integer (use weekdays to turn a Slot off)`;
  }
  return undefined;
}

/** Holiday inherits weekend even on a weekday, exactly like Call Hours. */
export function slotStaffingCount(slot: Slot, date: ISODate, weekendDays: readonly Weekday[], holiday = false): number {
  const problem = staffingCountProblem(slot.count);
  if (problem) throw new Error(`${slot.name}: ${problem}.`);
  if (slot.weekdays && !slot.weekdays.includes(weekdayOf(date))) return 0;
  const count = slot.count;
  if (!count) return 1;
  return holiday ? count.holiday ?? count.weekend ?? count.weekday
    : weekendDays.includes(weekdayOf(date)) ? count.weekend ?? count.weekday : count.weekday;
}

/** A cell is a list of individual Calls; identity remains the full triple. */
export function callsForSlotDate(calls: readonly Call[], date: ISODate, slotId: Id): Call[] {
  return calls.filter(c => c.date === date && c.slotId === slotId);
}

export function missingPlaces(empty: Pick<EmptySlot, 'missing'>): number {
  return empty.missing ?? 1;
}
