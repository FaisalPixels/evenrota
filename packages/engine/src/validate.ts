/**
 * The validator: checks any Rota — generated or edited by hand — against the
 * same rule definitions the optimiser uses. Its Strict cost for a generated
 * Rota equals the optimiser's second-stage objective; the generator checks
 * this on every run.
 */
import { addDays, diffDays, formatDate, formatShortDate, type ISODate } from './dates';
import { callBackHoursProblem, weekendDaysProblem } from './check';
import { MonthContext } from './context';
import { sessionHoursBetween } from './dutyHours';
import { callCosts, runRecoveryCost, pairCosts, pairWindowDays, strengthOf, wantedDates, wantedSlots, preferenceSlotName, weightOf } from './evaluate';
import { candidatesFor, emptySlotMessage, weekendsWorked } from './explain';
import { fairnessPlan, fairnessRows } from './fairness';
import { dutyWindows, windowCosts, RECOVERY_RULES } from './runs';
import { ruleSetting } from './rules';
import { callsForSlotDate, staffingCountProblem } from './staffing';
import type { Call, CandidateNote, EmptySlot, Id, RuleBreak, RuleId, Slot, ValidateInput, ValidationResult } from './types';

export interface EvaluateOptions {
  /** Attach the other candidates to Strict breaks and empty Slots. Default true. */
  explain?: boolean;
  /** Only report empty Slots on these dates (e.g. the regenerated part of a month). */
  emptyScope?: Set<ISODate>;
  /** The Calls came from the optimiser, so an empty Slot means nobody could fill it at acceptable cost. */
  generated?: boolean;
  /** Return all overloaded Hard duty-hours windows, including Session-only doctors. */
  allHardWindows?: boolean;
}

export function validateRota(input: ValidateInput): ValidationResult {
  const weekendProblem = weekendDaysProblem(input.department.weekendDays);
  if (weekendProblem) throw new Error(weekendProblem);
  for (const slot of input.department.slots) {
    const problem = staffingCountProblem(slot.count);
    if (problem) throw new Error(`${slot.name}: ${problem}.`);
  }
  const ctx = new MonthContext(input);
  for (const call of [...input.calls, ...ctx.history]) {
    if (call.callBackHours === undefined) continue;
    const slot = ctx.slotById.get(call.slotId);
    const problem = callBackHoursProblem(call.callBackHours, slot ? ctx.shift(slot, call.date).hours : undefined);
    if (problem) throw new Error(problem);
  }
  return evaluateMonth(ctx, input.calls, { allHardWindows: input.allHardWindows });
}

/** Who else could take this Slot on this date, and what stops each of them — for any cell, filled or not. */
export function slotCandidates(input: ValidateInput, date: ISODate, slotId: Id): CandidateNote[] {
  const weekendProblem = weekendDaysProblem(input.department.weekendDays);
  if (weekendProblem) throw new Error(weekendProblem);
  const ctx = new MonthContext(input);
  return candidatesFor(ctx, input.calls.filter((c) => ctx.inMonth(c.date)), date, slotId);
}

export function evaluateMonth(ctx: MonthContext, calls: Call[], options: EvaluateOptions = {}): ValidationResult {
  const weekendProblem = weekendDaysProblem(ctx.input.department.weekendDays);
  if (weekendProblem) throw new Error(weekendProblem);
  const explain = options.explain ?? true;
  const month = calls.filter((c) => ctx.inMonth(c.date)).sort(byDate);
  const breaks: RuleBreak[] = [];

  const add = (ruleId: RuleId, units: number, message: string, calls: Call[], doctorId?: Id): RuleBreak | undefined => {
    const strength = strengthOf(ctx, ruleId);
    if (strength === 'off') return undefined;
    const b: RuleBreak = {
      ruleId,
      strength,
      cost: strength === 'hard' ? 0 : units * weightOf(ctx, ruleId),
      doctorId: doctorId ?? calls[0]?.doctorId,
      dates: unique(calls.map((c) => c.date)),
      slotIds: unique(calls.map((c) => c.slotId)),
      message,
    };
    breaks.push(b);
    return b;
  };

  // Hard: each Call on its own.
  for (const c of month) {
    const doctor = ctx.doctorById.get(c.doctorId);
    const slot = ctx.slotById.get(c.slotId);
    if (!doctor || !slot) {
      add('inactive', 1, `${formatDate(c.date)}: ${doctor ? ctx.slotName(c.slotId) : c.doctorId} is not in this department`, [c]);
      continue;
    }
    for (const r of ctx.hardReasons(doctor, c.date, slot)) {
      add(r.ruleId, 1, `${doctor.name} is on call as ${slot.name} on ${formatDate(c.date)} but ${r.message}`, [c]);
    }
  }
  for (const group of groupBy(month, (c) => `${c.slotId}|${c.date}`).values()) {
    const first = group[0]!;
    const slot = ctx.slotById.get(first.slotId);
    const required = slot ? ctx.staffingCount(slot, first.date) : 1;
    const distinct = new Set(group.map(c => c.doctorId));
    if (required > 1) {
      if (distinct.size < group.length) add('doubleBooked', 1, `${ctx.slotName(first.slotId)} on ${formatDate(first.date)} repeats a doctor Call`, group);
      const assigned = new Set(group.filter(c => ctx.doctorById.has(c.doctorId)).map(c => c.doctorId)).size;
      if (assigned > required) add('doubleBooked', 1, `${ctx.slotName(first.slotId)} on ${formatDate(first.date)} has ${assigned} doctors (required ${required})`, group);
    } else if (group.length > 1) {
      add('doubleBooked', 1, `${ctx.slotName(group[0]!.slotId)} on ${formatDate(group[0]!.date)} has ${group.length} doctors`, group);
    }
  }
  for (const group of groupBy(month, (c) => `${c.doctorId}|${c.date}`).values()) {
    if (group.length > 1) {
      add(
        'doubleBooked',
        1,
        `${ctx.doctorName(group[0]!.doctorId)} holds ${group.length} Calls on ${formatDate(group[0]!.date)}`,
        group,
      );
    }
  }

  const known = month.filter((c) => ctx.doctorById.has(c.doctorId) && ctx.slotById.has(c.slotId));

  // Rules priced on a single Call.
  for (const c of known) {
    for (const cost of callCosts(ctx, ctx.doctorById.get(c.doctorId)!, c.date, ctx.slotById.get(c.slotId)!)) {
      add(cost.ruleId, cost.units, cost.message, [c]);
    }
  }

  // Wanted dates that were not given.
  for (const doctor of ctx.doctors) {
    for (const want of wantedDates(ctx, doctor.id)) {
      if (!known.some((c) => c.doctorId === doctor.id && c.date === want.date)) {
        add('preferences', want.units, `${doctor.name} asked to be on call on ${formatDate(want.date)}`, [], doctor.id);
        breaks[breaks.length - 1]!.dates = [want.date];
      }
    }
  }

  // One shortage for an unmet month-wide Slot request, including unavailable doctors.
  for (const doctor of ctx.doctors) {
    for (const want of wantedSlots(ctx, doctor.id)) {
      if (known.some(c => c.doctorId === doctor.id && c.slotId === want.slotId)) continue;
      const slot = ctx.slotById.get(want.slotId);
      const b = add('preferences', want.units, `${doctor.name} asked to be on call as ${slot ? preferenceSlotName(slot) : want.slotId} this month`, [], doctor.id);
      if (b) b.slotIds = [want.slotId];
    }
  }

  // Pairs of Calls by the same doctor.
  const window = pairWindowDays(ctx);
  const history = ctx.recentHistory.filter((c) => ctx.doctorById.has(c.doctorId) && ctx.slotById.has(c.slotId));
  for (const [doctorId, own] of groupBy([...history, ...known], (c) => c.doctorId)) {
    own.sort(byDate);
    for (let i = 0; i < own.length; i++) {
      for (let j = i + 1; j < own.length; j++) {
        const a = own[i]!;
        const b = own[j]!;
        const days = diffDays(a.date, b.date);
        if (days > window) break;
        if (days === 0 || (!ctx.inMonth(a.date) && !ctx.inMonth(b.date))) continue;
        for (const cost of pairCosts(ctx, a, b)) add(cost.ruleId, cost.units, cost.message, [a, b], doctorId);
        for (const id of RECOVERY_RULES) {
          const recovery = runRecoveryCost(ctx, a, b, own, id);
          if (recovery) add(recovery.ruleId, recovery.units, recovery.message, [a, b], doctorId);
        }
      }
    }
  }

  // Monthly limits.
  for (const doctor of ctx.doctors) {
    const own = known.filter((c) => c.doctorId === doctor.id);
    const counting = own.filter((c) => ctx.countsAsCall(ctx.slotById.get(c.slotId)!));
    const limit = ctx.maxCalls(doctor);
    if (limit !== undefined && counting.length > limit) {
      add(
        'maxCallsPerMonth',
        counting.length - limit,
        `${doctor.name} has ${counting.length} Calls this month (maximum ${limit})`,
        counting,
        doctor.id,
      );
    }
    const wlimit = ctx.maxWeekends(doctor);
    if (wlimit !== undefined) {
      const worked = weekendsWorked(ctx, [...history.filter((c) => c.doctorId === doctor.id), ...own]);
      if (worked.size > wlimit) {
        add(
          'maxWeekendsPerMonth',
          worked.size - wlimit,
          `${doctor.name} is on call on ${worked.size} weekends this month (maximum ${wlimit})`,
          counting.filter((c) => ctx.isWeekend(c.date)),
          doctor.id,
        );
      }
    }
  }

  // Blocks.
  const all = [...history, ...known];
  const holderOf = (slot: Slot, date: ISODate): Call[] => all.filter((c) => c.slotId === slot.id && c.date === date);
  for (const slot of ctx.slots) {
    if (slot.nightFloat) {
      for (const block of ctx.nightFloatBlocks(slot)) {
        if (!ctx.input.boundary?.unplanned) blockConsistency(ctx, slot, block, 'nightFloatBlock', holderOf, add);
        nightFloatRest(ctx, slot, block, holderOf, all, add);
      }
    }
    if (slot.cycle) {
      for (const segment of ctx.cycleSegments(slot)) {
        const knownDates = segment.dates.filter(date => ctx.inMonth(date) || holderOf(slot, date).length > 0);
        if (!ctx.input.boundary?.unplanned) blockConsistency(ctx, slot, knownDates, 'cycleBlock', holderOf, add);
      }
      cycleRules(ctx, slot, all, add);
    }
    if (slot.weekendBlock) {
      for (const run of ctx.weekendRuns()) {
        if (!ctx.input.boundary?.unplanned) blockConsistency(ctx, slot, run.filter((d) => ctx.slotRuns(slot, d)), 'weekendBlock', holderOf, add);
      }
    }
  }

  weeklyHours(ctx, all, add, options.allHardWindows);
  runsAndWindows(ctx, all, add, options.allHardWindows);

  // Empty Slots.
  const empty: EmptySlot[] = [];
  for (const date of ctx.dates) {
    if (options.emptyScope && !options.emptyScope.has(date)) continue;
    for (const slot of ctx.slots) {
      if (!ctx.slotRuns(slot, date)) continue;
      const required = ctx.staffingCount(slot, date);
      const assigned = new Set(callsForSlotDate(month, date, slot.id).filter(c => ctx.doctorById.has(c.doctorId)).map(c => c.doctorId)).size;
      if (required === 1 ? month.some(c => c.date === date && c.slotId === slot.id) : assigned >= required) continue;
      const candidates = explain ? candidatesFor(ctx, month, date, slot.id) : [];
      const shortage = required > 1 ? { required, assigned, missing: required - assigned } : undefined;
      empty.push({ date, slotId: slot.id, candidates, message: emptySlotMessage(ctx, date, slot.id, candidates, options.generated, shortage), ...shortage });
    }
  }

  if (explain) {
    for (const b of breaks) {
      if (b.strength !== 'strict') continue;
      const target = explainedCall(ctx, b, known);
      if (target) b.candidates = candidatesFor(ctx, month, target.date, target.slotId, b.doctorId);
    }
  }

  const plan = fairnessPlan(ctx);
  return {
    breaks,
    empty,
    fairness: fairnessRows(ctx, plan, month),
    strictCost: sum(breaks.filter((b) => b.strength === 'strict').map((b) => b.cost)),
    softCost: sum(breaks.filter((b) => b.strength === 'soft').map((b) => b.cost)),
  };
}

type Add = (ruleId: RuleId, units: number, message: string, calls: Call[], doctorId?: Id) => RuleBreak | undefined;

function blockConsistency(
  ctx: MonthContext,
  slot: Slot,
  dates: ISODate[],
  ruleId: RuleId,
  holderOf: (slot: Slot, date: ISODate) => Call[],
  add: Add,
): void {
  if (dates.length < 2) return;
  let units = 0;
  const involved: Call[] = [];
  for (let i = 0; i + 1 < dates.length; i++) {
    const t0 = dates[i]!;
    const t1 = dates[i + 1]!;
    if (!ctx.inMonth(t0) && !ctx.inMonth(t1)) continue;
    const a = new Set(holderOf(slot, t0).map((c) => c.doctorId));
    const b = new Set(holderOf(slot, t1).map((c) => c.doctorId));
    if ((!ctx.inMonth(t0) && !a.size) || (!ctx.inMonth(t1) && !b.size)) continue;
    for (const d of new Set([...a, ...b])) {
      if (a.has(d) !== b.has(d)) units++;
    }
  }
  if (!units) return;
  for (const d of dates) involved.push(...holderOf(slot, d));
  const byDoctor = groupBy(involved, (c) => c.doctorId);
  const parts = [...byDoctor].map(
    ([id, cs]) => `${ctx.doctorName(id)} ${cs.map((c) => formatShortDate(c.date)).join(', ')}`,
  );
  const label = ruleId === 'cycleBlock' ? 'Cycle Block' : ruleId === 'nightFloatBlock' ? 'Night Float Block' : 'Weekend Block';
  const range = `${formatShortDate(dates[0]!)}–${formatShortDate(dates[dates.length - 1]!)}`;
  const holes = dates.filter((d) => ctx.inMonth(d) && holderOf(slot, d).length === 0).map(formatShortDate);
  const partial = dates.filter(d => ctx.inMonth(d) && ctx.staffingCount(slot, d) > 1 && holderOf(slot, d).length > 0 && new Set(holderOf(slot, d).map(c => c.doctorId)).size < ctx.staffingCount(slot, d));
  const gap = (holes.length ? `; nobody on ${holes.join(', ')}` : '') + (partial.length ? `; understaffed on ${partial.map(formatShortDate).join(', ')}` : '');
  add(ruleId, units, `${slot.name} ${label} ${range} is split: ${parts.join('; ') || 'nobody'}${gap}`, involved, undefined);
}

function cycleRules(ctx: MonthContext, slot: Slot, all: Call[], add: Add): void {
  const cycle = slot.cycle!;
  const segments = ctx.cycleSegments(slot);
  const holders = segments.map(segment => groupBy(all.filter(c => c.slotId === slot.id && segment.dates.includes(c.date)), c => c.doctorId));
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    for (const [doctorId, calls] of holders[i]!) {
      for (let day = 1; day <= cycle.offDays; day++) {
        const date = addDays(segment.end, day);
        if (!ctx.inMonth(date)) continue;
        const other = all.find(c => c.doctorId === doctorId && c.date === date);
        if (other) add('cycleRest', 1, `${ctx.doctorName(doctorId)} has ${ctx.slotName(other.slotId)} on ${date}, an off day after ${slot.name} cycle line ${segment.line + 1} (${segment.start} to ${segment.end})`, [calls.at(-1)!, other], doctorId);
      }
    }
    if (!segment.dates.some(date => ctx.inMonth(date))) continue;
    const previous = segments.findIndex(s => s.line === segment.line && s.repetition === segment.repetition - 1);
    if (previous < 0) continue;
    const before = holders[previous]!;
    if (!segments[previous]!.dates.some(date => ctx.inMonth(date)) && !before.size) continue;
    for (const id of new Set([...before.keys(), ...holders[i]!.keys()])) {
      if (before.has(id) === holders[i]!.has(id)) continue;
      const dates = [...(before.get(id) ?? []), ...(holders[i]!.get(id) ?? [])];
      const b = add('cycleRhythm', 1, `${ctx.doctorName(id)} changes holders on ${slot.name} cycle line ${segment.line + 1} between ${segments[previous]!.start} to ${segments[previous]!.end} and ${segment.start} to ${segment.end}`, dates, id);
      if (b) b.dates = unique([...b.dates, segments[previous]!.start, segment.start]);
    }
  }
}

function nightFloatRest(
  ctx: MonthContext,
  slot: Slot,
  block: ISODate[],
  holderOf: (slot: Slot, date: ISODate) => Call[],
  all: Call[],
  add: Add,
): void {
  const nf = slot.nightFloat!;
  const first = block[0]!;
  const last = block[block.length - 1]!;
  const after = Array.from({ length: nf.restDaysAfter ?? 2 }, (_, i) => addDays(last, i + 1)).filter((d) => ctx.inMonth(d));
  const before = ctx.inMonth(first) ? Array.from({ length: nf.restDaysBefore ?? 0 }, (_, i) => addDays(first, -(i + 1))) : [];
  const check = (anchor: ISODate, dates: ISODate[], when: string): void => {
    for (const h of holderOf(slot, anchor)) {
      for (const r of dates) {
        const other = all.find((c) => c.doctorId === h.doctorId && c.date === r);
        if (!other) continue;
        add(
          'nightFloatRest',
          1,
          `${ctx.doctorName(h.doctorId)} is on call as ${ctx.slotName(other.slotId)} on ${formatDate(r)}, a rest day ${when} their Night Float Block (${formatShortDate(first)}–${formatShortDate(last)})`,
          [h, other],
          h.doctorId,
        );
      }
    }
  };
  check(last, after, 'after');
  check(first, before, 'before');
}

function weeklyHours(ctx: MonthContext, all: Call[], add: Add, allHardWindows = false): void {
  const rule = ctx.dept.rules.weeklyHours;
  if (rule.strength === 'off') return;
  const activeOnly = ctx.input.boundary !== undefined && rule.strength === 'hard';
  const limit = (rule.maxAverage * rule.windowDays) / 7;
  const groups = groupBy(all, (c) => c.doctorId);
  if (allHardWindows && rule.strength === 'hard') {
    for (const doctor of ctx.doctors) if (!groups.has(doctor.id)) groups.set(doctor.id, []);
  }
  for (const [doctorId, own] of groups) {
    let units = 0;
    let worst = { hours: 0, end: '' };
    for (const end of ctx.dates) {
      const start = addDays(end, -(rule.windowDays - 1));
      const inWindow = own.filter((c) => c.date >= start && c.date <= end);
      const hours = sum(inWindow.map((c) => ctx.callHours(ctx.slotById.get(c.slotId)!, c.date, rule))) + sessionHoursBetween(ctx, doctorId, start, end, activeOnly);
      if (hours > limit + 1e-9) {
        if (allHardWindows && rule.strength === 'hard') {
          const avg = (hours * 7) / rule.windowDays;
          add(
            'weeklyHours',
            hours - limit,
            `${ctx.doctorName(doctorId)} averages ${avg.toFixed(1)} h a week over the ${rule.windowDays} days to ${formatDate(end)} (limit ${rule.maxAverage})`,
            inWindow,
            doctorId,
          );
          continue;
        }
        units += hours - limit;
        if (hours > worst.hours) worst = { hours, end };
      }
    }
    if (units > 0) {
      const avg = (worst.hours * 7) / rule.windowDays;
      add(
        'weeklyHours',
        units,
        `${ctx.doctorName(doctorId)} averages ${avg.toFixed(1)} h a week over the ${rule.windowDays} days to ${formatDate(worst.end)} (limit ${rule.maxAverage})`,
        own.filter((c) => ctx.inMonth(c.date)),
        doctorId,
      );
    }
  }
}

function runsAndWindows(ctx: MonthContext, all: Call[], add: Add, allHardWindows = false): void {
  const windows = dutyWindows(ctx);
  if (!windows.length) return;
  const groups = groupBy(all, c => c.doctorId);
  if (allHardWindows && ruleSetting(ctx.dept.rules, 'rollingHours').strength === 'hard') {
    for (const doctor of ctx.doctors) if (!groups.has(doctor.id)) groups.set(doctor.id, []);
  }
  for (const [doctorId, own] of groups) {
    for (const cost of windowCosts(ctx, own, windows, doctorId)) {
      if (own.length === 0 && cost.ruleId !== 'rollingHours') continue;
      add(cost.ruleId, cost.units, cost.message, cost.calls, doctorId);
    }
  }
}

/** Which Call a Strict break is about, for listing the alternatives: the latest one in the month. */
function explainedCall(ctx: MonthContext, b: RuleBreak, month: Call[]): Call | undefined {
  if (b.ruleId === 'maxCallsPerMonth' || b.ruleId === 'maxWeekendsPerMonth' || b.ruleId === 'nightFloatBlock') return undefined;
  const own = month.filter((c) => c.doctorId === b.doctorId && b.dates.includes(c.date) && b.slotIds.includes(c.slotId));
  return own.filter((c) => ctx.inMonth(c.date)).sort(byDate).pop();
}

function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const list = m.get(k);
    if (list) list.push(x);
    else m.set(k, [x]);
  }
  return m;
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}

function byDate(a: Call, b: Call): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}
