/**
 * Review-stage prefill helpers for the rota import (plan 007): pure, so the
 * Weekend Block heuristic is unit-testable.
 */
import type { ISODate, Weekday } from '@rota/engine';
import { addDays, weekdayOf } from '@rota/engine';

/**
 * True when, in more weekends than not, the column holds the same name on
 * every day of the weekend — the review stage pre-ticks Weekend Block then.
 * Each weekend is paired as (first weekend day, the day after it) and
 * counted once.
 */
export function mostWeekendsSingle(rows: { date: ISODate; names: (string | null)[] }[], col: number, weekendDays: Weekday[]): boolean {
  const byDate = new Map(rows.map((row) => [row.date, row.names[col] ?? null]));
  const first = weekendDays[0]!;
  let weekends = 0;
  let single = 0;
  for (const row of rows) {
    if (weekdayOf(row.date) !== first) continue;
    const partnerDate = addDays(row.date, 1);
    if (!byDate.has(partnerDate) || weekdayOf(partnerDate) !== weekendDays[1]) continue;
    weekends += 1;
    const names = new Set([byDate.get(row.date), byDate.get(partnerDate)]);
    if (names.size === 1 && !names.has(null)) single += 1;
  }
  return weekends > 0 && single * 2 > weekends;
}
