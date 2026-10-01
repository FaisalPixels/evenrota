/**
 * Leave Balances (plan 009). Pure functions over a DepartmentRecord: the
 * Training Year a date falls in, how many days of a Leave fall inside a
 * window, and a resident's per-type balances. No UI, store or engine code.
 *
 * Balances apply to residents only (the department's `leaveEntitlements`,
 * seeded from its Preset and editable per department), run
 * per Training Year starting on `trainingYearStartMonth`, and count calendar
 * days (weekends included, per the SCFHS FAQ). Zero-day entitlements
 * ("set by the hospital") contribute no rows and never invent warnings, and
 * a doctor whose Grade is not a resident Grade has no balances at all.
 */
import { addDays, diffDays, monthOf, yearOf } from '@rota/engine';
import type { Department, Doctor, ISODate } from '@rota/engine';
import type { DepartmentRecord, LeaveRecord } from '../../state/types';
import { presetLeaveEntitlements } from '../../state/factory';
import { isValidDate } from '../../lib/validDates';

/** The doctors whose Grade is a resident Grade: the only people with Leave Balances. */
export function residentDoctors(dept: Department): Doctor[] {
  const resident: Record<string, true> = {};
  for (const g of dept.grades) if (g.isResident) resident[g.id] = true;
  return dept.doctors.filter((d) => resident[d.gradeId]);
}

/** The Training Year containing `date`: from the 1st of the start month to the day before the next one. */
export function trainingYearBounds(dept: Department, date: ISODate): { from: ISODate; to: ISODate } {
  const startMonth = dept.trainingYearStartMonth;
  const month = Number(monthOf(date).slice(5, 7));
  const startYear = month >= startMonth ? yearOf(date) : yearOf(date) - 1;
  const mm = String(startMonth).padStart(2, '0');
  const from: ISODate = `${startYear}-${mm}-01`;
  const to = addDays(`${startYear + 1}-${mm}-01`, -1);
  return { from, to };
}

/** Calendar days of `leave` inside [from, to], inclusive, clipped to the window; 0 when disjoint or when the Leave's dates are not real dates. */
export function leaveDays(leave: LeaveRecord, from: ISODate, to: ISODate): number {
  if (!isValidDate(leave.from) || !isValidDate(leave.to)) return 0;
  const start = leave.from > from ? leave.from : from;
  const end = leave.to < to ? leave.to : to;
  return end >= start ? diffDays(start, end) + 1 : 0;
}

export interface LeaveBalanceRow {
  /** The Leave type, e.g. "annual". */
  type: string;
  entitled: number;
  used: number;
  /** `entitled - used`; negative once the balance is over. */
  remaining: number;
  /** Where the entitlement figure comes from; shown next to the row. Empty when the department set it. */
  source: string;
  over: boolean;
}

/**
 * One row per department entitlement with `days > 0` for a resident of the
 * Training Year containing `date`. Consultants and a department with no
 * entitlements (the Generic Preset's start) get no rows — going over a
 * balance only ever warns, never blocks, and this helper is what the warning
 * is computed from. A record saved before entitlements were stored falls
 * back to its Preset's values.
 */
export function leaveBalances(record: DepartmentRecord, doctorId: string, date: ISODate): LeaveBalanceRow[] {
  const dept = record.department;
  const doctor = dept.doctors.find((d) => d.id === doctorId);
  const grade = doctor && dept.grades.find((g) => g.id === doctor.gradeId);
  if (!grade?.isResident) return [];
  const entitlements = record.leaveEntitlements ?? presetLeaveEntitlements(record.presetId);
  const { from, to } = trainingYearBounds(dept, date);
  return entitlements
    .filter((e) => e.days > 0)
    .map((e) => {
      const used = record.leaves
        .filter((l) => l.doctorId === doctorId && l.type === e.type)
        .reduce((sum, l) => sum + leaveDays(l, from, to), 0);
      return { type: e.type, entitled: e.days, used, remaining: e.days - used, source: e.source, over: used > e.days };
    });
}
