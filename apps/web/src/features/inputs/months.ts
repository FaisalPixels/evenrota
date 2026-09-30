/**
 * Calendar helpers for the monthly Inputs screens: month-key arithmetic on
 * `YYYY-MM` strings, a localised month title, and today's local calendar
 * date as an ISO string. All date maths is on ISO calendar strings — never
 * millisecond differences of parsed instants, and never local getters of a
 * parsed UTC instant.
 */
import { t, type TextKey } from '../../i18n';
import type { ISODate, MonthKey } from '@rota/engine';

const MONTH_KEY_NAMES: TextKey[] = [
  'month.january',
  'month.february',
  'month.march',
  'month.april',
  'month.may',
  'month.june',
  'month.july',
  'month.august',
  'month.september',
  'month.october',
  'month.november',
  'month.december',
];

/** The month `delta` months from `month` (delta −1 = previous, +1 = next), valid across year boundaries. */
export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split('-').map(Number);
  const total = y! * 12 + (m! - 1) + delta;
  const year = Math.floor(total / 12);
  const month1 = (total % 12) + 1;
  return `${year}-${String(month1).padStart(2, '0')}`;
}

/** "April 2026" for a month key. */
export function monthTitle(month: MonthKey): string {
  const m = Number(month.slice(5, 7));
  const name = t(MONTH_KEY_NAMES[m - 1] ?? 'month.january');
  return `${name} ${month.slice(0, 4)}`;
}

/** Today's date on the browser's own calendar, as `YYYY-MM-DD` (never a UTC instant). */
export function todayISO(now: Date = new Date()): ISODate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
