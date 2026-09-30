import { emptyMonth } from '../../state/factory';
import type { MonthKey } from '@rota/engine';
import type { DepartmentRecord, MonthRecord } from '../../state/types';

/**
 * Rewrites one month's MonthRecord immutably, creating it with emptyMonth()
 * from the factory when the month has no record yet (e.g. the first deadline
 * saved for a month nobody generated).
 */
export function withMonthRecord(
  record: DepartmentRecord,
  month: MonthKey,
  update: (m: MonthRecord) => MonthRecord,
): DepartmentRecord {
  const existing = record.months[month] ?? emptyMonth(month);
  return { ...record, months: { ...record.months, [month]: update(existing) } };
}
