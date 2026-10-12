/**
 * Review-stage prefill helpers for the rota import (plan 007): pure, so the
 * Weekend Block heuristic is unit-testable.
 */
import type { ISODate, Weekday } from '@rota/engine';
import { cellNames, type CellNameMode } from '../../import/rota/cellNames';
import { addDays, weekdayOf } from '@rota/engine';

/**
 * True when, in more weekends than not, the column holds the same name on
 * every day of the weekend — the review stage pre-ticks Weekend Block then.
 * A weekend pairs as a date whose NEXT calendar day is also a weekend day,
 * counted once, whatever order the weekend days are stored in.
 */
export function mostWeekendsSingle(rows: { date: ISODate; names: (string | null)[] }[], col: number, weekendDays: Weekday[], mode: CellNameMode = 'single'): boolean {
  const byDate = new Map(rows.map(row => [row.date, mode === 'single' ? row.names[col] ?? null : [...new Set(cellNames(row.names[col], mode))].sort().join('\u0000') || null]));
  const isWeekend = (date: ISODate): boolean => weekendDays.includes(weekdayOf(date));
  let weekends = 0;
  let single = 0;
  for (const row of rows) {
    const nextDate = addDays(row.date, 1);
    if (!isWeekend(row.date) || !isWeekend(nextDate) || !byDate.has(nextDate)) continue;
    weekends += 1;
    const names = new Set([byDate.get(row.date), byDate.get(nextDate)]);
    if (names.size === 1 && !names.has(null)) single += 1;
  }
  return weekends > 0 && single * 2 > weekends;
}
