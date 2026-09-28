/**
 * Fair shares. Doctors are compared with others of the same Grade. Each
 * doctor's fair share of the group's Calls is proportional to the days they
 * could have worked, reduced when an Exception lowers their Call limit. With
 * carry-over on, Calls earlier in the Training Year count too.
 *
 * Three measures: total Calls, weekends worked (a Friday–Saturday Weekend
 * Block is one weekend, not two), and Calls on Holidays.
 */
import { addDays, datesBetween, type ISODate } from './dates';
import type { MonthContext } from './context';
import type { Call, Doctor, FairnessRow, Id } from './types';

export type Measure = 'total' | 'weekend' | 'holiday';
export const MEASURES: Measure[] = ['total', 'weekend', 'holiday'];

export interface Counts {
  total: number;
  weekend: number;
  holiday: number;
  bySlot: Record<Id, number>;
}

export interface FairnessPlan {
  /** Doctors who could fill at least one Slot this month, grouped by Grade. */
  groups: Map<Id, Doctor[]>;
  prior: Map<Id, Counts>;
  /** share[doctorId][measure]: fraction of the group's total that is this doctor's fair share. */
  share: Map<Id, Record<Measure, number>>;
  available: Map<Id, number>;
}

/** Total and Holiday counts for one Call; weekends are counted per weekend, see `weekendsOf`. */
export function measuresOf(ctx: MonthContext, call: Call): Record<Measure, number> {
  const slot = ctx.slotById.get(call.slotId);
  if (!slot || !ctx.countsAsCall(slot)) return { total: 0, weekend: 0, holiday: 0 };
  return { total: 1, weekend: 0, holiday: ctx.holidayOn(call.date) ? 1 : 0 };
}

/** The first date of the run of weekend days containing `date`, or undefined on a weekday. */
export function weekendKey(ctx: MonthContext, date: ISODate): ISODate | undefined {
  if (!ctx.isWeekend(date)) return undefined;
  let d = date;
  while (ctx.isWeekend(addDays(d, -1))) d = addDays(d, -1);
  return d;
}

/** Distinct weekends on which these Calls fall (counting Slots only). */
export function weekendsOf(ctx: MonthContext, calls: Call[]): Set<ISODate> {
  const keys = new Set<ISODate>();
  for (const c of calls) {
    const slot = ctx.slotById.get(c.slotId);
    if (!slot || !ctx.countsAsCall(slot)) continue;
    const k = weekendKey(ctx, c.date);
    if (k) keys.add(k);
  }
  return keys;
}

export function fairnessPlan(ctx: MonthContext): FairnessPlan {
  const groups = new Map<Id, Doctor[]>();
  for (const d of ctx.doctors) {
    const canWork = ctx.dates.some((date) => ctx.isActive(d, date)) && ctx.slots.some((s) => ctx.canFill(d, s));
    if (!canWork) continue;
    const list = groups.get(d.gradeId) ?? [];
    list.push(d);
    groups.set(d.gradeId, list);
  }

  const carryOver = ctx.dept.rules.fairness.carryOver;
  const yearStart = ctx.trainingYearStart();
  const priorDates = carryOver && yearStart < ctx.firstDate ? datesBetween(yearStart, addDays(ctx.firstDate, -1)) : [];

  const prior = new Map<Id, Counts>();
  for (const d of ctx.doctors) prior.set(d.id, { total: 0, weekend: 0, holiday: 0, bySlot: {} });
  if (carryOver) {
    const inYear = ctx.history.filter((c) => c.date >= yearStart);
    for (const c of inYear) {
      const p = prior.get(c.doctorId);
      if (!p) continue;
      const m = measuresOf(ctx, c);
      p.total += m.total;
      p.holiday += m.holiday;
      p.bySlot[c.slotId] = (p.bySlot[c.slotId] ?? 0) + 1;
    }
    for (const d of ctx.doctors) {
      const p = prior.get(d.id)!;
      p.weekend += weekendsOf(ctx, inYear.filter((c) => c.doctorId === d.id)).size;
    }
    for (const o of ctx.input.openingTotals ?? []) {
      const p = prior.get(o.doctorId);
      if (!p) continue;
      p.total += o.total;
      p.weekend += o.weekend;
      p.holiday += o.holiday;
    }
  }

  const share = new Map<Id, Record<Measure, number>>();
  const available = new Map<Id, number>();
  const holidayDates = ctx.dates.filter((d) => ctx.holidayOn(d));
  const priorHoliday = priorDates.filter((d) => ctx.holidayOn(d));
  const weekends = groupWeekends(ctx, ctx.dates);
  const priorWeekends = groupWeekends(ctx, priorDates);
  const weekendsAvailable = (d: Doctor, runs: ISODate[][]): number =>
    runs.filter((run) => ctx.availableDays(d, run) > 0).length;

  for (const members of groups.values()) {
    const avail: Record<Measure, number[]> = { total: [], weekend: [], holiday: [] };
    for (const d of members) {
      const factor = limitFactor(ctx, d);
      const days = ctx.availableDays(d, ctx.dates);
      available.set(d.id, days);
      avail.total.push((days + availableBefore(ctx, d, priorDates)) * factor);
      avail.weekend.push((weekendsAvailable(d, weekends) + weekendsAvailable(d, priorWeekends)) * factor);
      avail.holiday.push((ctx.availableDays(d, holidayDates) + availableBefore(ctx, d, priorHoliday)) * factor);
    }
    const sums: Record<Measure, number> = {
      total: sum(avail.total),
      weekend: sum(avail.weekend),
      holiday: sum(avail.holiday),
    };
    members.forEach((d, i) => {
      share.set(d.id, {
        total: sums.total > 0 ? avail.total[i]! / sums.total : 0,
        weekend: sums.weekend > 0 ? avail.weekend[i]! / sums.weekend : 0,
        holiday: sums.holiday > 0 ? avail.holiday[i]! / sums.holiday : 0,
      });
    });
  }
  return { groups, prior, share, available };
}

/** Fairness rows for a finished month. */
export function fairnessRows(ctx: MonthContext, plan: FairnessPlan, calls: Call[]): FairnessRow[] {
  const counts = new Map<Id, Counts>();
  const month = calls.filter((c) => ctx.inMonth(c.date));
  for (const c of month) {
    const k = counts.get(c.doctorId) ?? { total: 0, weekend: 0, holiday: 0, bySlot: {} };
    const m = measuresOf(ctx, c);
    k.total += m.total;
    k.holiday += m.holiday;
    k.bySlot[c.slotId] = (k.bySlot[c.slotId] ?? 0) + 1;
    counts.set(c.doctorId, k);
  }
  for (const [id, k] of counts) k.weekend = weekendsOf(ctx, month.filter((c) => c.doctorId === id)).size;
  const rows: FairnessRow[] = [];
  for (const members of plan.groups.values()) {
    let groupTotal = 0;
    for (const d of members) groupTotal += (plan.prior.get(d.id)?.total ?? 0) + (counts.get(d.id)?.total ?? 0);
    for (const d of members) {
      const k = counts.get(d.id) ?? { total: 0, weekend: 0, holiday: 0, bySlot: {} };
      const p = plan.prior.get(d.id)!;
      const share = plan.share.get(d.id)?.total ?? 0;
      rows.push({
        doctorId: d.id,
        doctorName: d.name,
        gradeId: d.gradeId,
        total: k.total,
        weekend: k.weekend,
        holiday: k.holiday,
        priorTotal: p.total,
        priorWeekend: p.weekend,
        priorHoliday: p.holiday,
        targetTotal: Math.round((share * groupTotal - p.total) * 10) / 10,
        bySlot: k.bySlot,
        availableDays: plan.available.get(d.id) ?? 0,
      });
    }
  }
  return rows;
}

function limitFactor(ctx: MonthContext, d: Doctor): number {
  const own = d.exception?.maxCallsPerMonth;
  if (own === undefined) return 1;
  const usual = ctx.usualMaxCalls(d);
  if (!usual || usual <= 0) return own === 0 ? 0 : 1;
  return Math.min(1, own / usual);
}

/** The weekend runs among `dates`, each cut to the dates given. */
function groupWeekends(ctx: MonthContext, dates: ISODate[]): ISODate[][] {
  const runs = new Map<ISODate, ISODate[]>();
  for (const d of dates) {
    const k = weekendKey(ctx, d);
    if (k) runs.set(k, [...(runs.get(k) ?? []), d]);
  }
  return [...runs.values()];
}

function availableBefore(ctx: MonthContext, d: Doctor, dates: ISODate[]): number {
  return dates.length ? ctx.availableDays(d, dates) : 0;
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
