/**
 * Labels for engine concepts that the app renders, kept in one place so the
 * Arabic phase changes text here rather than in every component. Weekday and
 * month words must come from these helpers, never straight from the engine's
 * WEEKDAY_NAMES (see the plan 003 maintenance notes).
 */
import { WEEKDAY_NAMES } from '@rota/engine';
import type { Weekday } from '@rota/engine';
import type { DepartmentRecord, UnitLabel } from '../../state/types';

/** "Sunday"… The plan 001 i18n catalogue will hold these once Arabic lands. */
export function weekdayLabel(day: Weekday): string {
  return WEEKDAY_NAMES[day] ?? String(day);
}

/** "Sun"… for table cells where the long name would be noise. */
export function weekdayShortLabel(day: Weekday): string {
  return weekdayLabel(day).slice(0, 3);
}

/** The seven weekdays in engine order (0 = Sunday). */
export const ALL_WEEKDAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/** The words a department may use for Unit. The only place these literals live. */
export const UNIT_LABELS: UnitLabel[] = ['Unit', 'Team', 'Subspecialty'];

/** "Unit" / "Team" / "Subspecialty", as the department chose to call it. */
export function unitLabel(record: DepartmentRecord): string {
  return record.unitLabel;
}

/** The plural, for headings: Units, Teams, Subspecialties. */
export function unitLabelPlural(record: DepartmentRecord): string {
  return record.unitLabel === 'Subspecialty' ? 'Subspecialties' : `${record.unitLabel}s`;
}
