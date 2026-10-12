/** Eligibility for the new fairness measures. Old measures retain their original denominators. */
import { isHome, slotTier, type MonthContext } from './context';
import { cyclePhaseAllows } from './cycles';
import { parseTime, weekdayOf, type ISODate } from './dates';
import type { Measure } from './fairness';
import type { Doctor, Slot } from './types';

/** Class identity is exact; only empty/whitespace-only tags are absent. */
export function burdenClassOf(slot: Slot): string | undefined {
  return typeof slot.burdenClass === 'string' && slot.burdenClass.trim() ? slot.burdenClass : undefined;
}

export function lateFinishThreshold(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return undefined;
  return parseTime(value);
}

/** Accounting identity only: no rest, paid-hours or fatigue adjustment. */
export function qualifiesFor(ctx: MonthContext, slot: Slot, date: ISODate, measure: Measure): boolean {
  if (!ctx.countsAsCall(slot)) return false;
  if (measure.startsWith('burden:')) return burdenClassOf(slot) === measure.slice(7);
  switch (measure) {
    case 'night': return ctx.isOvernight(slot, date);
    case 'lateFinish': {
      const threshold = lateFinishThreshold(ctx.dept.lateFinishAfter);
      const endClock = ((ctx.shift(slot, date).end % 1440) + 1440) % 1440;
      return threshold !== undefined && endClock >= threshold;
    }
    case 'home': return isHome(slot);
    case 'backup': return slotTier(slot) !== 'primary';
    case 'weekend': return ctx.isWeekend(date);
    case 'holiday': return !!ctx.holidayOn(date);
    case 'total': return true;
    default: return false;
  }
}

/** Dates when a doctor could incur this new measure; approved absence never accrues debt. */
export function eligibleDays(ctx: MonthContext, doctor: Doctor, measure: Measure, dates: ISODate[] = ctx.dates): number {
  return dates.filter(date => {
    if (ctx.holidayOn(date) || !ctx.isActive(doctor, date) || ctx.leaveOn(doctor.id, date) || ctx.hasApprovedDayOff(doctor.id, date)) return false;
    if (doctor.exception?.blockedWeekdays?.includes(weekdayOf(date))) return false;
    return ctx.slots.some(slot => ctx.slotRuns(slot, date) && ctx.canFill(doctor, slot) && cyclePhaseAllows(slot, doctor.id, date) && qualifiesFor(ctx, slot, date, measure));
  }).length;
}
