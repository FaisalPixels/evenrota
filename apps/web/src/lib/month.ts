import type { MonthKey } from '@rota/engine';

/** The current month as `YYYY-MM`, from the local clock (or a given date). */
export function currentMonth(now: Date = new Date()): MonthKey {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}
