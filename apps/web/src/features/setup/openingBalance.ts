/**
 * The Opening Balance (plan 006): the last Calls before the department's
 * first scheduled month, optional year-to-date totals, and Holidays worked
 * last year. Pure helpers; the step and the banner use them.
 */
import type { Call, ISODate, MonthKey } from '@rota/engine';
import { addDays, monthDates } from '@rota/engine';
import { monthInput } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';

/** The previous month of `firstMonth`, and its last `n` dates (ISO), oldest first. */
export function lastDaysBefore(firstMonth: MonthKey, n = 3): ISODate[] {
  const first = monthDates(firstMonth)[0];
  if (!first) throw new Error(`Not a YYYY-MM month: "${firstMonth}"`);
  const lastOfPrevious = addDays(first, -1);
  return Array.from({ length: n }, (_, i) => addDays(lastOfPrevious, i - (n - 1)));
}

/** Replace history Calls on the given dates with `calls` (other history untouched). */
export function setHistoryForDates(history: Call[], dates: ISODate[], calls: Call[]): Call[] {
  const replaced = new Set(dates);
  return [...history.filter((call) => !replaced.has(call.date)), ...calls];
}

/**
 * True when setup may be marked complete: explicitly skipped, or at least one
 * Call exists on the required dates. Calls counted through
 * `monthInput(r, r.firstMonth).history` include both `r.history` and earlier
 * months stored as MonthRecords, such as months imported by plan 007.
 */
export function openingBalanceResolved(r: DepartmentRecord): boolean {
  if (r.openingBalanceSkipped) return true;
  const firstMonth = r.firstMonth;
  if (!firstMonth) return false;
  const required = new Set(lastDaysBefore(firstMonth));
  return (monthInput(r, firstMonth).history ?? []).some((call) => required.has(call.date));
}

/** Which of the three states to show on the Rota page: 'ok' | 'skipped' | 'missing'. */
export function openingBalanceState(r: DepartmentRecord): 'ok' | 'skipped' | 'missing' {
  if (r.openingBalanceSkipped) return 'skipped';
  return openingBalanceResolved(r) ? 'ok' : 'missing';
}

/** The most recent Training Year start on or before `firstMonth`, as YYYY-MM-01. */
export function trainingYearStart(firstMonth: MonthKey, startMonth: number): ISODate {
  const year = Number(firstMonth.slice(0, 4));
  const month = Number(firstMonth.slice(5, 7));
  const startYear = month >= startMonth ? year : year - 1;
  return `${startYear}-${String(startMonth).padStart(2, '0')}-01`;
}
