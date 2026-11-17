/**
 * Fair shares. Doctors are compared with others of the same Grade. Each
 * doctor's fair share of the group's Calls is proportional to the days they
 * could have worked, reduced when an Exception lowers their Call limit. With
 * carry-over on, Calls earlier in the Training Year count too.
 *
 * Legacy measures: total Calls, weekend episodes and Holiday Calls. Configured
 * departments can also account for nights, late finishes, home/backup Calls
 * and exact burden classes, and choose weekend days or full availability hours.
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
import { burdenClassOf, eligibleDays, qualifiesFor } from './exposure';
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
  exposure: Map<Id, Record<string, number>>;
}

/** Static measures plus the Call's exact burden class. Weekend episodes are counted separately. */
export function measuresOf(ctx: MonthContext, call: Call): Record<Measure, number> {
  const out = Object.fromEntries(MEASURES.map(m => [m, 0])) as Record<Measure, number>;
  const slot = ctx.slotById.get(call.slotId);
  if (!slot || !ctx.countsAsCall(slot)) return out;
  for (const m of MEASURES) if (m !== 'weekend') out[m] = qualifiesFor(ctx, slot, call.date, m) ? 1 : 0;
  const burden = burdenClassOf(slot);
  if (burden !== undefined) out[`burden:${burden}`] = 1;
  return out;
}

/** Classes with a Slot identity, including unpriced classes for accounting. */
export function fairnessMeasures(ctx: MonthContext): Measure[] {
  return [...MEASURES, ...new Set(ctx.slots.map(burdenClassOf).filter((b): b is string => b !== undefined).map(b => `burden:${b}` as const))];
}

/** Each exact known class has its own price; absent/zero adds no objective term. */
export function fairnessWeight(ctx: MonthContext, measure: Measure): number {
  if (!measure.startsWith('burden:')) return ctx.dept.rules.fairness[measure as StaticMeasure] ?? 0;
  const weights = ctx.dept.rules.fairness.burdenWeights;
  const name = measure.slice(7);
  return weights && Object.hasOwn(weights, name) ? weights[name] ?? 0 : 0;
}

export function countFor(counts: Counts | undefined, measure: Measure): number {
  return measure.startsWith('burden:') ? counts?.byBurden[measure.slice(7)] ?? 0 : counts?.[measure as StaticMeasure] ?? 0;
}

function emptyCounts(): Counts {
  return { total: 0, weekend: 0, holiday: 0, night: 0, lateFinish: 0, home: 0, backup: 0, byBurden: Object.create(null) as Record<string, number>, bySlot: {} };
}

function addCall(ctx: MonthContext, counts: Counts, call: Call): void {
  const m = measuresOf(ctx, call);
  for (const key of MEASURES) if (key !== 'weekend') counts[key] += m[key];
  const burden = ctx.slotById.get(call.slotId);
  const name = burden && burdenClassOf(burden);
  if (name !== undefined && m[`burden:${name}`]) counts.byBurden[name] = (counts.byBurden[name] ?? 0) + 1;
  // bySlot retains its existing all-Call identity accounting.
  counts.bySlot[call.slotId] = (counts.bySlot[call.slotId] ?? 0) + 1;
}

export function weekendUnit(ctx: MonthContext): 'episodes' | 'days' | 'hours' {
  return ctx.dept.rules.fairness.weekendUnit ?? 'episodes';
}

/** Days count once per start date; hours use full availability hours, never homeFactor. */
export function weekendCount(ctx: MonthContext, calls: Call[]): number {
  const unit = weekendUnit(ctx);
  if (unit === 'episodes') return weekendsOf(ctx, calls).size;
  const counting = calls.filter(c => {
    const slot = ctx.slotById.get(c.slotId);
    return slot && ctx.countsAsCall(slot) && ctx.isWeekend(c.date);
  });
  return unit === 'days' ? new Set(counting.map(c => c.date)).size
    : counting.reduce((n, c) => n + ctx.shift(ctx.slotById.get(c.slotId)!, c.date).hours, 0);
}

/** The first date of the weekend episode containing `date`, or undefined if it has no bounded start. */
export function weekendKey(ctx: MonthContext, date: ISODate): ISODate | undefined {
  if (!ctx.isWeekend(date)) return undefined;
  let d = date;
  for (let steps = 0; steps < 7; steps++) {
    const previous = addDays(d, -1);
    if (!ctx.isWeekend(previous)) return d;
    d = previous;
  }
  return undefined;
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
    const p = emptyCounts();
    prior.set(d.id, p);
    if (!carryOver) continue;
    gradeSince.set(d.id, since);
    for (const c of counted) addCall(ctx, p, c);
    if (ctx.slots.some(s => s.cycle?.fairnessUnit === 'blocks')) p.total = cycleTotalUnits(ctx.slots, counted);
    p.weekend += weekendCount(ctx, counted);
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
      for (const m of ['night', 'lateFinish', 'home', 'backup'] as const) p[m] += Math.max(0, (o[m] ?? 0) - seen[m]);
      for (const [name, total] of Object.entries(o.byBurden ?? {})) {
        p.byBurden[name] = (p.byBurden[name] ?? 0) + Math.max(0, total - (seen.byBurden[name] ?? 0));
      }
    }
  }

  const measures = fairnessMeasures(ctx);
  const newMeasures = measures.filter(m => !['total', 'weekend', 'holiday'].includes(m));
  const exposure = new Map<Id, Record<string, number>>();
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
    const avail = Object.fromEntries(measures.map(m => [m, [] as number[]])) as Record<Measure, number[]>;
    for (const d of members) {
      // Availability weighted by any reduced Call limit and by the doctor's
      // contracted fraction: a 0.5-FTE doctor's fair share is half. Prior
      // counts are never scaled by it (see `fairnessRows`).
      const factor = limitFactor(ctx, d) * fteFactor(d);
      const days = ctx.availableDays(d, ctx.dates);
      available.set(d.id, days);
      const ownPriorWeekends = priorWeekends.map((run) => inGrade(d, run)).filter((run) => run.length > 0);
      avail.total.push((days + availableBefore(ctx, d, inGrade(d, priorDates))) * factor);
      avail.weekend.push((weekendUnit(ctx) === 'episodes'
        ? weekendsAvailable(d, weekends) + weekendsAvailable(d, ownPriorWeekends)
        : ctx.availableDays(d, ctx.dates.filter(date => ctx.isWeekend(date))) + availableBefore(ctx, d, inGrade(d, priorDates.filter(date => ctx.isWeekend(date))))) * factor);
      avail.holiday.push((ctx.availableDays(d, holidayDates) + availableBefore(ctx, d, inGrade(d, priorHoliday))) * factor);
      const ownExposure: Record<string, number> = {};
      for (const m of newMeasures) {
        ownExposure[m] = eligibleDays(ctx, d, m);
        avail[m].push((ownExposure[m]! + eligibleDays(ctx, d, m, inGrade(d, priorDates))) * factor);
      }
      exposure.set(d.id, ownExposure);
    }
    const sums = Object.fromEntries(measures.map(m => [m, sum(avail[m])])) as Record<Measure, number>;
    members.forEach((d, i) => {
      share.set(d.id, Object.fromEntries(measures.map(m => [m, sums[m] > 0 ? avail[m][i]! / sums[m] : 0])) as Record<Measure, number>);
    });
  }
  return { groups, prior, gradeSince, earlierWeekends, earlierBlocks, share, available, exposure };
}

/** All per-Call accounting seen through an Opening Balance cut-off; total is not block-converted. */
function countsOf(ctx: MonthContext, calls: Call[]): Counts {
  const out = emptyCounts();
  out.weekend = weekendCount(ctx, calls);
  for (const c of calls) addCall(ctx, out, c);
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
    const k = counts.get(c.doctorId) ?? emptyCounts();
    addCall(ctx, k, c);
    counts.set(c.doctorId, k);
  }
  if (ctx.slots.some(s => s.cycle?.fairnessUnit === 'blocks')) {
    for (const [id, k] of counts) k.total = cycleTotalUnits(ctx.slots, month.filter(c => c.doctorId === id && !plan.earlierBlocks.get(id)?.has(cycleBlockKey(ctx, c) ?? '')));
  }
  for (const [id, k] of counts) k.weekend = weekendUnit(ctx) === 'episodes' ? newWeekendsOf(plan, id, weekendsOf(ctx, month.filter((c) => c.doctorId === id))).length : weekendCount(ctx, month.filter(c => c.doctorId === id));
  const rows: FairnessRow[] = [];
  const newMeasures = fairnessMeasures(ctx).filter(m => !['total', 'weekend', 'holiday'].includes(m));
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
      const k = counts.get(d.id) ?? emptyCounts();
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
      // F5: configuration is key presence, including explicit zero; 220 identities alone stay legacy.
      const has = (value: object, keys: string[]): boolean => keys.some(key => Object.hasOwn(value, key));
      const configured = has(ctx.dept.rules.fairness, ['night', 'lateFinish', 'home', 'backup', 'burdenWeights', 'weekendUnit'])
        || has(ctx.dept, ['lateFinishAfter']) || ctx.slots.some(s => has(s, ['burdenClass']))
        || (ctx.input.openingTotals ?? []).some(o => has(o, ['night', 'lateFinish', 'home', 'backup', 'byBurden']));
      if (configured) {
        Object.assign(row, {
          night: k.night, lateFinish: k.lateFinish, home: k.home, backup: k.backup,
          byBurden: k.byBurden, eligibleExposure: plan.exposure.get(d.id),
          priorNight: p.night, priorLateFinish: p.lateFinish, priorHome: p.home, priorBackup: p.backup,
          priorByBurden: p.byBurden,
        });
        const targets: Record<string, number> = Object.create(null) as Record<string, number>;
        for (const m of newMeasures) {
          if (fairnessWeight(ctx, m) <= 0) continue;
          const group = members.reduce((n, member) => n + countFor(plan.prior.get(member.id), m) + countFor(counts.get(member.id), m), 0);
          // Retain precision so a display band never changes the floor/ceil through rounding.
          const target = Math.max(0, (plan.share.get(d.id)?.[m] ?? 0) * group - countFor(p, m));
          if (m.startsWith('burden:')) targets[m.slice(7)] = target;
          else Object.assign(row, { [`target${m[0]!.toUpperCase()}${m.slice(1)}`]: target });
        }
        if (Object.keys(targets).length) row.targetByBurden = targets;
      }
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
