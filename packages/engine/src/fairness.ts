/**
 * Fair shares. Doctors are compared with others of the same Grade. Each
 * doctor's fair share of the group's Calls is proportional to the days they
 * could have worked, reduced when an Exception lowers their Call limit. With
 * carry-over on, Calls earlier in the Training Year count too.
 *
 * Three measures: total Calls, weekends worked (a Friday–Saturday Weekend
 * Block is one weekend, not two), and Calls on Holidays.
 *
 * A weekend that crosses a month boundary (Friday 31 July, Saturday 1
 * August) is still one weekend: it counts in the month in which the doctor
 * first worked it, and a later month's count leaves out any weekend the
 * doctor already worked in the history earlier in the same Training Year.
 * So year-to-date weekends come out the same with carry-over on (prior +
 * this month) and off (the sum of the months).
 *
 * The Opening Balance totals ("so far this Training Year") are the doctor's
 * totals up to `openingTotalsThrough`, the days entered with them included.
 * The history Calls up to that date are counted one by one, so the totals
 * add only what those Calls do not already show: for that stretch the year
 * so far is the larger of the two, never their sum, and each Call counts
 * once. Totals counted before this Training Year (or before the doctor's
 * time in their current Grade) do not count at all.
 *
 * A doctor who changed Grade during the Training Year (e.g. promoted from
 * Junior to Senior) is compared with their current Grade only for their time
 * in it. Their time in the Grade starts the day after their last
 * year-to-date Call in a Slot the current Grade cannot fill at all — that
 * Call was taken in another Grade. Calls and available days before then
 * belong to the earlier Grade: they count toward neither this Grade's group
 * total nor the doctor's share of it, so earlier-Grade Calls are never
 * charged against the new Grade (and a promoted doctor's target is never
 * pushed below zero by them). A doctor who never held another Grade is
 * unaffected. Fallback Calls (a Grade later in a Slot's list) are Calls the
 * current Grade can fill, so they still count.
 */
import { addDays, datesBetween, type ISODate } from './dates';
import type { MonthContext } from './context';
import { fteFactor, sessionHoursBetween } from './dutyHours';
import { cycleSegmentAt, cycleTotalUnits } from './cycles';
import type { Call, Doctor, FairnessRow, Id } from './types';

export type Measure = 'total' | 'weekend' | 'holiday' | 'night' | 'lateFinish' | 'home' | 'backup' | `burden:${string}`;
export type StaticMeasure = Exclude<Measure, `burden:${string}`>;
export const MEASURES: StaticMeasure[] = ['total', 'weekend', 'holiday', 'night', 'lateFinish', 'home', 'backup'];

export interface Counts {
  total: number;
  weekend: number;
  holiday: number;
  night: number;
  lateFinish: number;
  home: number;
  backup: number;
  byBurden: Record<string, number>;
  bySlot: Record<Id, number>;
}

export interface FairnessPlan {
  /** Doctors who could fill at least one Slot this month, grouped by Grade. */
  groups: Map<Id, Doctor[]>;
  prior: Map<Id, Counts>;
  /** With carry-over on: the first date of each doctor's time in their current Grade this Training Year. */
  gradeSince: Map<Id, ISODate>;
  /**
   * Weekends (by `weekendKey`) each doctor already worked earlier in the
   * Training Year, in the current Grade: a weekend that runs on into this
   * month was counted then, so this month's count leaves it out.
   */
  earlierWeekends: Map<Id, Set<ISODate>>;
  /** Block units already counted before this month, including carry-over-off boundaries. */
  earlierBlocks: Map<Id, Set<string>>;
  /** share[doctorId][measure]: fraction of the group's total that is this doctor's fair share. */
  share: Map<Id, Record<Measure, number>>;
  available: Map<Id, number>;
}

/** Total and Holiday counts for one Call; weekends are counted per weekend, see `weekendsOf`. */
export function measuresOf(ctx: MonthContext, call: Call): Record<Measure, number> {
  const slot = ctx.slotById.get(call.slotId);
  if (!slot || !ctx.countsAsCall(slot)) return { total: 0, weekend: 0, holiday: 0, night: 0, lateFinish: 0, home: 0, backup: 0 };
  return { total: 1, weekend: 0, holiday: ctx.holidayOn(call.date) ? 1 : 0, night: 0, lateFinish: 0, home: 0, backup: 0 };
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
  const gradeSince = new Map<Id, ISODate>();
  const earlierWeekends = new Map<Id, Set<ISODate>>();
  const countedHistory = new Map<Id, Call[]>();
  const earlierBlocks = new Map<Id, Set<string>>();
  const inYear = ctx.history.filter((c) => c.date >= yearStart);
  for (const d of ctx.doctors) {
    const own = inYear.filter((c) => c.doctorId === d.id);
    const since = timeInGradeStart(ctx, d, own, yearStart);
    const counted = own.filter((c) => c.date >= since);
    countedHistory.set(d.id, counted);
    earlierBlocks.set(d.id, new Set(counted.map(c => cycleBlockKey(ctx, c)).filter((key): key is string => key !== undefined)));
    earlierWeekends.set(d.id, weekendsOf(ctx, counted));
    const p: Counts = { total: 0, weekend: 0, holiday: 0, night: 0, lateFinish: 0, home: 0, backup: 0, byBurden: {}, bySlot: {} };
    prior.set(d.id, p);
    if (!carryOver) continue;
    gradeSince.set(d.id, since);
    for (const c of counted) {
      const m = measuresOf(ctx, c);
      p.total += m.total;
      p.holiday += m.holiday;
      p.bySlot[c.slotId] = (p.bySlot[c.slotId] ?? 0) + 1;
    }
    if (ctx.slots.some(s => s.cycle?.fairnessUnit === 'blocks')) p.total = cycleTotalUnits(ctx.slots, counted);
    p.weekend += earlierWeekends.get(d.id)!.size;
  }
  if (carryOver) {
    // The Opening Balance totals: see the module comment.
    const through = ctx.input.openingTotalsThrough ?? addDays(ctx.firstDate, -1);
    for (const o of ctx.input.openingTotals ?? []) {
      const p = prior.get(o.doctorId);
      const since = gradeSince.get(o.doctorId);
      if (!p || since === undefined || since > through) continue;
      const seen = countsOf(ctx, (countedHistory.get(o.doctorId) ?? []).filter((c) => c.date <= through));
      p.total += Math.max(0, o.total - seen.total);
      p.weekend += Math.max(0, o.weekend - seen.weekend);
      p.holiday += Math.max(0, o.holiday - seen.holiday);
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
  // Earlier in the year, only the doctor's time in their current Grade counts.
  const inGrade = (d: Doctor, dates: ISODate[]): ISODate[] => {
    const since = gradeSince.get(d.id) ?? yearStart;
    return since <= yearStart ? dates : dates.filter((date) => date >= since);
  };

  for (const members of groups.values()) {
    const avail: Record<Measure, number[]> = { total: [], weekend: [], holiday: [], night: [], lateFinish: [], home: [], backup: [] };
    for (const d of members) {
      // Availability weighted by any reduced Call limit and by the doctor's
      // contracted fraction: a 0.5-FTE doctor's fair share is half. Prior
      // counts are never scaled by it (see `fairnessRows`).
      const factor = limitFactor(ctx, d) * fteFactor(d);
      const days = ctx.availableDays(d, ctx.dates);
      available.set(d.id, days);
      const ownPriorWeekends = priorWeekends.map((run) => inGrade(d, run)).filter((run) => run.length > 0);
      avail.total.push((days + availableBefore(ctx, d, inGrade(d, priorDates))) * factor);
      avail.weekend.push((weekendsAvailable(d, weekends) + weekendsAvailable(d, ownPriorWeekends)) * factor);
      avail.holiday.push((ctx.availableDays(d, holidayDates) + availableBefore(ctx, d, inGrade(d, priorHoliday))) * factor);
    }
    const sums: Record<Measure, number> = {
      night: 0, lateFinish: 0, home: 0, backup: 0,
      total: sum(avail.total),
      weekend: sum(avail.weekend),
      holiday: sum(avail.holiday),
    };
    members.forEach((d, i) => {
      share.set(d.id, {
        night: 0, lateFinish: 0, home: 0, backup: 0,
        total: sums.total > 0 ? avail.total[i]! / sums.total : 0,
        weekend: sums.weekend > 0 ? avail.weekend[i]! / sums.weekend : 0,
        holiday: sums.holiday > 0 ? avail.holiday[i]! / sums.holiday : 0,
      });
    });
  }
  return { groups, prior, gradeSince, earlierWeekends, earlierBlocks, share, available };
}

/** Total, weekend and Holiday counts of these Calls (weekends counted per weekend). */
function countsOf(ctx: MonthContext, calls: Call[]): Record<Measure, number> {
  const out: Record<Measure, number> = { total: 0, weekend: weekendsOf(ctx, calls).size, holiday: 0, night: 0, lateFinish: 0, home: 0, backup: 0 };
  for (const c of calls) {
    const m = measuresOf(ctx, c);
    out.total += m.total;
    out.holiday += m.holiday;
  }
  return out;
}

/** Weekends worked in `calls`, leaving out any the doctor already worked earlier in the year (see the module comment). */
export function newWeekendsOf(plan: FairnessPlan, doctorId: Id, keys: Iterable<ISODate>): ISODate[] {
  const earlier = plan.earlierWeekends.get(doctorId);
  return [...keys].filter((k) => !earlier?.has(k));
}

/**
 * The first date of the doctor's time in their current Grade this Training
 * Year: the day after their last year-to-date Call in a Slot their Grade
 * cannot fill at all (so it was taken in another Grade), or the year's start.
 * See the module comment.
 */
function timeInGradeStart(ctx: MonthContext, d: Doctor, own: Call[], yearStart: ISODate): ISODate {
  let since = yearStart;
  for (const c of own) {
    const slot = ctx.slotById.get(c.slotId);
    if (!slot || ctx.gradeRank(d, slot) >= 0) continue;
    const next = addDays(c.date, 1);
    if (next > since) since = next;
  }
  return since;
}

/** Fairness rows for a finished month: each individual Call contributes once, including team holders. */
export function fairnessRows(ctx: MonthContext, plan: FairnessPlan, calls: Call[]): FairnessRow[] {
  const counts = new Map<Id, Counts>();
  const month = calls.filter((c) => ctx.inMonth(c.date));
  // Duty hours are shown once the department prices its sessions; rows stay
  // legacy (no hours keys) until then.
  const withHours = ctx.dept.sessionHours !== undefined;
  const callHours = (d: Id): number =>
    month.reduce((n, c) => {
      if (c.doctorId !== d) return n;
      const slot = ctx.slotById.get(c.slotId);
      return slot && ctx.countsAsCall(slot) ? n + ctx.shift(slot, c.date).hours : n;
    }, 0);
  const dutyHours = (d: Doctor): number =>
    callHours(d.id) + sessionHoursBetween(ctx, d.id, ctx.firstDate, ctx.lastDate);
  const round1 = (x: number): number => Math.round(x * 10) / 10;
  for (const c of month) {
    const k = counts.get(c.doctorId) ?? { total: 0, weekend: 0, holiday: 0, night: 0, lateFinish: 0, home: 0, backup: 0, byBurden: {}, bySlot: {} };
    const m = measuresOf(ctx, c);
    k.total += m.total;
    k.holiday += m.holiday;
    k.bySlot[c.slotId] = (k.bySlot[c.slotId] ?? 0) + 1;
    counts.set(c.doctorId, k);
  }
  if (ctx.slots.some(s => s.cycle?.fairnessUnit === 'blocks')) {
    for (const [id, k] of counts) k.total = cycleTotalUnits(ctx.slots, month.filter(c => c.doctorId === id && !plan.earlierBlocks.get(id)?.has(cycleBlockKey(ctx, c) ?? '')));
  }
  for (const [id, k] of counts) k.weekend = newWeekendsOf(plan, id, weekendsOf(ctx, month.filter((c) => c.doctorId === id))).length;
  const rows: FairnessRow[] = [];
  for (const members of plan.groups.values()) {
    let groupTotal = 0;
    let groupHours = 0;
    const hoursOf = new Map<Id, number>();
    for (const d of members) {
      groupTotal += (plan.prior.get(d.id)?.total ?? 0) + (counts.get(d.id)?.total ?? 0);
      if (withHours) {
        const h = dutyHours(d);
        hoursOf.set(d.id, h);
        groupHours += h;
      }
    }
    for (const d of members) {
      const k = counts.get(d.id) ?? { total: 0, weekend: 0, holiday: 0, night: 0, lateFinish: 0, home: 0, backup: 0, byBurden: {}, bySlot: {} };
      const p = plan.prior.get(d.id)!;
      const share = plan.share.get(d.id)?.total ?? 0;
      const row: FairnessRow = {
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
      };
      if (withHours) {
        // No hours are carried into the month, so the target is the doctor's
        // share of the group's duty hours this month, one decimal like targetTotal.
        row.hours = round1(hoursOf.get(d.id)!);
        row.targetHours = round1(share * groupHours);
      }
      rows.push(row);
    }
  }
  return rows;
}

/** Identity of a total-measure block; no key for ordinary Call units. */
export function cycleBlockKey(ctx: MonthContext, call: Call): string | undefined {
  const slot = ctx.slotById.get(call.slotId);
  if (slot?.cycle?.fairnessUnit !== 'blocks' || !ctx.countsAsCall(slot)) return;
  return `${slot.id}|${cycleSegmentAt(slot.cycle, call.date).start}`;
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
