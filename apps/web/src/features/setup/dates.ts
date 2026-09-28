/**
 * Date helpers for the set-up screens: ranges for Attachment quick-fill and
 * short human ranges for tables and summaries. Formatting goes through the
 * engine's formatShortDate so every screen spells dates the same way.
 */
import { formatShortDate } from '@rota/engine';
import type { ISODate } from '@rota/engine';

function iso(y: number, m: number, d: number): ISODate {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** First and last day of the month containing `now` (local clock). */
export function thisMonthRange(now: Date = new Date()): { from: ISODate; to: ISODate } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return { from: iso(y, m + 1, 1), to: iso(y, m + 1, last) };
}

/** First and last day of the calendar quarter containing `now` (local clock). */
export function thisQuarterRange(now: Date = new Date()): { from: ISODate; to: ISODate } {
  const y = now.getFullYear();
  const firstMonth = Math.floor(now.getMonth() / 3) * 3;
  const lastMonth = firstMonth + 2;
  const last = new Date(y, lastMonth + 1, 0).getDate();
  return { from: iso(y, firstMonth + 1, 1), to: iso(y, lastMonth + 1, last) };
}

/** "3–30 Apr", or "30 Mar – 2 May" when the range crosses months. */
export function dateRange(from: ISODate, to: ISODate): string {
  const a = formatShortDate(from);
  if (from.slice(0, 7) === to.slice(0, 7)) {
    return `${a.split(' ')[0]}–${formatShortDate(to)}`;
  }
  return `${a} – ${formatShortDate(to)}`;
}
