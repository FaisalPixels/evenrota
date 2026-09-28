/**
 * Call Hours helpers for the Slots step. These must mirror the engine's
 * arithmetic exactly (packages/engine/src/context.ts shift()): a Call's end
 * minute is start + hours × 60, and a Post-call Day exists only when the end
 * is after midnight (more than 24 × 60 minutes after the day started). A Call
 * ending at exactly 24:00 has no Post-call Day.
 */
import { parseTime } from '@rota/engine';
import type { CallHours } from '@rota/engine';

/** The Call's end time, and whether it ends on the next day. */
export function endTime(h: CallHours): { time: string; nextDay: boolean } {
  const end = parseTime(h.start) + h.hours * 60;
  const nextDay = end >= 1440;
  const minute = end % 1440;
  return {
    time: `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`,
    nextDay,
  };
}

/** True when the Call ends after midnight, creating a Post-call Day on the day it ends. */
export function createsPostCallDay(h: CallHours): boolean {
  return parseTime(h.start) + h.hours * 60 > 1440;
}

/** "07:00–07:00 next day (24 h)" — for Slot rows and the Slot form. */
export function describeHours(h: CallHours): string {
  const end = endTime(h);
  return `${h.start}–${end.time}${end.nextDay ? ' next day' : ''} (${h.hours} h)`;
}
