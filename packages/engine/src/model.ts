/**
 * Builds the optimisation model for one month. One binary variable per
 * possible Call (doctor × date × Slot). Hard rules become constraints. Strict
 * and Soft rules become "slack" variables that measure how far each rule is
 * broken; their costs make up the second- and third-stage objectives.
 */
import { addDays, diffDays, type ISODate } from './dates';
import { MonthContext } from './context';
import { sessionHoursBetween } from './dutyHours';
import { callCosts, runRecoveryConflict, pairCosts, pairWindowDays, strengthOf, wantedDates, wantedSlots, weightOf } from './evaluate';
import { countFor, cycleBlockKey, fairnessMeasures, fairnessPlan, fairnessWeight, measuresOf, weekendKey, weekendUnit, type FairnessPlan, type Measure } from './fairness';
import { qualifiesFor } from './exposure';
import { LinearModel, type Term } from './lp';
import { dutyWindows, inDutyWindow, recoveryMember, recoveryRunDates, runReachedMax, RECOVERY_RULES, type DutyWindow } from './runs';
import { datesBetween } from './dates';
import { ruleSetting } from './rules';
import type { Call, Doctor, Id, RuleId, Slot, Strength, RuleSettings } from './types';

export interface XVar {
  v: number;
  doctorId: Id;
  date: ISODate;
  slotId: Id;
  /** Pinned, kept from the Draft, or history. */
  fixed: boolean;
  history: boolean;
}

export interface BuiltModel {
  lm: LinearModel;
  xs: XVar[];
  /** One per open Slot-date: number of uncovered places (binary for count one). */
  uncovered: { v: number; date: ISODate; slotId: Id }[];
  cover: Term[];
  strict: Term[];
  soft: Term[];
  scope: Set<ISODate>;
  doctorXs: Map<Id, XVar[]>;
}

export interface BuildOptions {
  seed?: number;
  /** Slot-dates that must be filled (for "what would it take"). */
  forceCover?: { date: ISODate; slotId: Id }[];
}

export function buildModel(
  ctx: MonthContext,
  fixedCalls: Call[],
  scope: Set<ISODate>,
  options: BuildOptions = {},
): BuiltModel {
  const lm = new LinearModel();
  const xs: XVar[] = [];
  const byDoctorDate = new Map<string, XVar[]>();
  const bySlotDate = new Map<string, XVar[]>();
  const strict: Term[] = [];
  const soft: Term[] = [];
  const cover: Term[] = [];
  const uncovered: BuiltModel['uncovered'] = [];
  const rules = ctx.dept.rules;

  const penalise = (ruleId: RuleId, v: number, units: number): void => {
    const strength = strengthOf(ctx, ruleId);
    const c = units * weightOf(ctx, ruleId);
    if (strength === 'strict') strict.push({ v, c });
    else if (strength === 'soft') soft.push({ v, c });
  };

  const addX = (call: Call, fixed: boolean, history: boolean): XVar => {
    const v = lm.addVar('binary');
    if (fixed) lm.fix(v, 1);
    const x: XVar = { v, doctorId: call.doctorId, date: call.date, slotId: call.slotId, fixed, history };
    xs.push(x);
    push(byDoctorDate, `${call.doctorId}|${call.date}`, x);
    push(bySlotDate, `${call.slotId}|${call.date}`, x);
    return x;
  };

  // History and fixed Calls first, so free variables can be priced against them.
  for (const c of ctx.recentHistory) {
    if (ctx.doctorById.has(c.doctorId) && ctx.slotById.has(c.slotId)) addX(c, true, true);
  }
  const pinnedSlotDates = new Set<string>();
  const busyDates = new Set<string>();
  for (const c of fixedCalls) {
    if (!ctx.inMonth(c.date) || !ctx.doctorById.has(c.doctorId) || !ctx.slotById.has(c.slotId)) continue;
    const x = addX(c, true, false);
    pinnedSlotDates.add(`${c.slotId}|${c.date}`);
    busyDates.add(`${c.doctorId}|${c.date}`);
    for (const cost of callCosts(ctx, ctx.doctorById.get(c.doctorId)!, c.date, ctx.slotById.get(c.slotId)!)) {
      penalise(cost.ruleId, x.v, cost.units);
    }
  }

  // Free variables: every Call that no Hard rule forbids.
  const forced = new Set((options.forceCover ?? []).map((f) => `${f.slotId}|${f.date}`));
  for (const date of ctx.dates) {
    if (!scope.has(date)) continue;
    for (const slot of ctx.slots) {
      if (!ctx.slotRuns(slot, date)) continue;
      const required = ctx.staffingCount(slot, date);
      const fixedHolders = new Set((bySlotDate.get(`${slot.id}|${date}`) ?? []).filter(x => x.fixed && !x.history).map(x => x.doctorId)).size;
      // Keep the count-one construction, ordering and seeded RNG consumption unchanged.
      if (required === 1 && pinnedSlotDates.has(`${slot.id}|${date}`)) continue;
      const remaining = Math.max(0, required - fixedHolders);
      if (required > 1 && remaining === 0) continue;
      const terms: Term[] = [];
      for (const doctor of ctx.doctors) {
        if (busyDates.has(`${doctor.id}|${date}`)) continue;
        if (ctx.hardReasons(doctor, date, slot).length) continue;
        const costs = callCosts(ctx, doctor, date, slot);
        if (costs.some((c) => strengthOf(ctx, c.ruleId) === 'hard')) continue;
        const x = addX({ doctorId: doctor.id, date, slotId: slot.id }, false, false);
        for (const cost of costs) penalise(cost.ruleId, x.v, cost.units);
        terms.push({ v: x.v, c: 1 });
      }
      const u = required === 1 ? lm.addVar('binary') : lm.addVar('integer', 0, remaining);
      if (forced.has(`${slot.id}|${date}`)) lm.fix(u, 0);
      cover.push({ v: u, c: 1 });
      uncovered.push({ v: u, date, slotId: slot.id });
      lm.addRow([...terms, { v: u, c: 1 }], '=', required === 1 ? 1 : remaining);
    }
  }

  // One Call per person per day.
  for (const list of byDoctorDate.values()) {
    if (list.length > 1) lm.addRow(list.map((x) => ({ v: x.v, c: 1 })), '<=', 1);
  }

  const doctorXs = new Map<Id, XVar[]>();
  for (const x of xs) push(doctorXs, x.doctorId, x);
  for (const list of doctorXs.values()) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  addPairRules(ctx, lm, doctorXs, penalise);
  addRunRecovery(ctx, lm, doctorXs, penalise);
  addCountRules(ctx, lm, doctorXs, penalise);
  addBlockRules(ctx, lm, bySlotDate, penalise);
  addWeeklyHours(ctx, lm, doctorXs, penalise);
  addRunRules(ctx, lm, doctorXs, penalise);
  addRollingHours(ctx, lm, doctorXs, penalise);
  addWantedDates(ctx, doctorXs, soft);
  addWantedSlots(ctx, lm, doctorXs, penalise);
  if (rules.balance.strength !== 'off') addBalance(ctx, lm, doctorXs, penalise);
  if (options.seed !== undefined) addTieBreak(xs, soft, options.seed);

  return { lm, xs, uncovered, cover, strict, soft, scope, doctorXs };
}

type Penalise = (ruleId: RuleId, v: number, units: number) => void;

export function addFollowingMonthRules(model: BuiltModel, following: MonthContext, calls: Call[]): void {
  const rules = Object.fromEntries(Object.entries(following.dept.rules).map(([id, rule]) =>
    [id, rule.strength === 'hard' ? rule : { ...rule, strength: 'off' }])) as RuleSettings;
  const ctx = new MonthContext({ ...following.input, department: { ...following.dept, rules } });
  const xs = model.xs.filter(x => !x.history);
  for (const call of [...following.recentHistory, ...calls]) {
    if (!ctx.doctorById.has(call.doctorId) || !ctx.slotById.has(call.slotId)) continue;
    const v = model.lm.addVar('binary');
    model.lm.fix(v, 1);
    xs.push({ v, doctorId: call.doctorId, date: call.date, slotId: call.slotId, fixed: true, history: true });
  }
  const doctorXs = new Map<Id, XVar[]>();
  const bySlotDate = new Map<string, XVar[]>();
  for (const x of xs) {
    push(doctorXs, x.doctorId, x);
    push(bySlotDate, `${x.slotId}|${x.date}`, x);
  }
  for (const list of doctorXs.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  const noPenalty: Penalise = () => {};
  addPairRules(ctx, model.lm, doctorXs, noPenalty);
  addRunRecovery(ctx, model.lm, doctorXs, noPenalty);
  addCountRules(ctx, model.lm, doctorXs, noPenalty, true);
  addBlockRules(ctx, model.lm, bySlotDate, noPenalty);
  addWeeklyHours(ctx, model.lm, doctorXs, noPenalty);
  addRunRules(ctx, model.lm, doctorXs, noPenalty, true);
  addRollingHours(ctx, model.lm, doctorXs, noPenalty);
}

/**
 * Adds a slack variable for one breakable rule instance, or nothing when the
 * rule is Hard (the row is then written without slack). Returns the slack.
 */
function slackFor(lm: LinearModel, strength: Strength, kind: 'binary' | 'integer' | 'continuous' = 'binary'): number | null {
  if (strength === 'hard' || strength === 'off') return null;
  return lm.addVar(kind);
}

function addPairRules(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise): void {
  const window = pairWindowDays(ctx);
  for (const list of doctorXs.values()) {
    const byDate = new Map<ISODate, XVar[]>();
    for (const x of list) push(byDate, x.date, x);
    const dates = [...byDate.keys()].sort();
    for (let i = 0; i < dates.length; i++) {
      for (let j = i + 1; j < dates.length; j++) {
        const da = dates[i]!;
        const db = dates[j]!;
        if (diffDays(da, db) > window) break;
        if (!ctx.inMonth(da) && !ctx.inMonth(db)) continue;
        const xa = byDate.get(da)!;
        const xb = byDate.get(db)!;
        // For each rule: which (a, b) combinations conflict.
        const conflicts = new Map<RuleId, Map<XVar, XVar[]>>();
        for (const a of xa) {
          for (const b of xb) {
            for (const cost of pairCosts(ctx, callOf(a), callOf(b))) {
              const byA = conflicts.get(cost.ruleId) ?? new Map<XVar, XVar[]>();
              push(byA, a, b);
              conflicts.set(cost.ruleId, byA);
            }
          }
        }
        for (const [ruleId, byA] of conflicts) {
          const strength = strengthOf(ctx, ruleId);
          if (strength === 'off') continue;
          const slack = slackFor(lm, strength);
          const aSet = [...byA.keys()];
          const bUnion = unique([...byA.values()].flat());
          const complete = aSet.every((a) => byA.get(a)!.length === bUnion.length);
          const rows: Term[][] = complete
            ? [[...aSet, ...bUnion].map((x) => ({ v: x.v, c: 1 }))]
            : aSet.map((a) => [{ v: a.v, c: 1 }, ...byA.get(a)!.map((b) => ({ v: b.v, c: 1 }))]);
          let used = false;
          for (const terms of rows) {
            if (slack !== null) terms.push({ v: slack, c: -1 });
            used = lm.addRow(terms, '<=', 1) || used;
          }
          if (slack !== null && used) penalise(ruleId, slack, 1);
        }
      }
    }
  }
}

/** E nights; R4 long/days additionally require the preceding max−1 dates. */
function addRunRecovery(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise): void {
  for (const id of RECOVERY_RULES) {
    const rule = ruleSetting(ctx.dept.rules, id);
    if (rule.strength === 'off' || rule.restHoursAfter === undefined) continue;
    const reach = pairWindowDays(ctx);
    for (const list of doctorXs.values()) {
      const potential = list.map(callOf);
      for (let i = 0; i < list.length; i++) {
        const a = list[i]!;
        if (!recoveryMember(ctx, callOf(a), id) || !runReachedMax(ctx, callOf(a), potential, id)) continue;
        const precedingDates = recoveryRunDates(ctx, callOf(a), id);
        // Same class sums as addRunRules: the hard doctor/date row makes each 0 or 1.
        const preceding = list.filter(x => precedingDates.includes(x.date) && recoveryMember(ctx, callOf(x), id));
        const next = list.filter(x => x.date === addDays(a.date, 1) && recoveryMember(ctx, callOf(x), id));
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j]!;
          if (diffDays(a.date, b.date) > reach) break;
          if ((!ctx.inMonth(a.date) && !ctx.inMonth(b.date)) || !runRecoveryConflict(ctx, callOf(a), callOf(b), id)) continue;
          const slack = slackFor(lm, rule.strength);
          const terms: Term[] = [{ v: a.v, c: 1 }, { v: b.v, c: 1 }, ...preceding.map(x => ({ v: x.v, c: 1 })), ...next.map(x => ({ v: x.v, c: -1 }))];
          if (slack !== null) terms.push({ v: slack, c: -1 });
          if (lm.addRow(terms, '<=', precedingDates.length + 1) && slack !== null) penalise(id, slack, 1);
        }
      }
    }
  }
}

function addCountRules(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise, foldFixed = false): void {
  const callsStrength = strengthOf(ctx, 'maxCallsPerMonth');
  const weekendStrength = strengthOf(ctx, 'maxWeekendsPerMonth');
  const runs = ctx.weekendRuns();
  for (const [doctorId, list] of doctorXs) {
    const doctor = ctx.doctorById.get(doctorId)!;
    const counting = list.filter((x) => ctx.countsAsCall(ctx.slotById.get(x.slotId)!));

    const limit = ctx.maxCalls(doctor);
    const monthXs = counting.filter((x) => ctx.inMonth(x.date));
    if (callsStrength !== 'off' && limit !== undefined && monthXs.length > limit) {
      const slack = slackFor(lm, callsStrength, 'integer');
      const terms: Term[] = monthXs.map((x) => ({ v: x.v, c: 1 }));
      if (slack !== null) terms.push({ v: slack, c: -1 });
      if (lm.addRow(terms, '<=', limit, slack === null) && slack !== null) penalise('maxCallsPerMonth', slack, 1);
    }

    const wlimit = ctx.maxWeekends(doctor);
    if (weekendStrength === 'off' || wlimit === undefined) continue;
    const runVars: number[] = [];
    for (const run of runs) {
      const inRun = counting.filter((x) => run.includes(x.date));
      if (!inRun.length) continue;
      const wk = lm.addVar('binary');
      if (foldFixed && inRun.some((x) => x.fixed)) lm.fix(wk, 1);
      for (const x of inRun) lm.addRow([{ v: x.v, c: 1 }, { v: wk, c: -1 }], '<=', 0);
      runVars.push(wk);
    }
    if (runVars.length > wlimit) {
      const slack = slackFor(lm, weekendStrength, 'integer');
      const terms: Term[] = runVars.map((v) => ({ v, c: 1 }));
      if (slack !== null) terms.push({ v: slack, c: -1 });
      if (lm.addRow(terms, '<=', wlimit, slack === null) && slack !== null) penalise('maxWeekendsPerMonth', slack, 1);
    }
  }
}

function addBlockRules(ctx: MonthContext, lm: LinearModel, bySlotDate: Map<string, XVar[]>, penalise: Penalise): void {
  const holders = (slot: Slot, date: ISODate): XVar[] => bySlotDate.get(`${slot.id}|${date}`) ?? [];

  const consistency = (slot: Slot, dates: ISODate[], ruleId: RuleId): void => {
    const strength = strengthOf(ctx, ruleId);
    if (strength === 'off') return;
    for (let i = 0; i + 1 < dates.length; i++) {
      const t0 = dates[i]!;
      const t1 = dates[i + 1]!;
      if (!ctx.inMonth(t0) && !ctx.inMonth(t1)) continue;
      const a = holders(slot, t0);
      const b = holders(slot, t1);
      // Outside the month with no record means unknown, not empty.
      if ((!ctx.inMonth(t0) && !a.length) || (!ctx.inMonth(t1) && !b.length)) continue;
      const doctors = unique([...a, ...b].map((x) => x.doctorId));
      for (const d of doctors) {
        const xa = a.find((x) => x.doctorId === d);
        const xb = b.find((x) => x.doctorId === d);
        const diff: Term[] = [];
        if (xa) diff.push({ v: xa.v, c: 1 });
        if (xb) diff.push({ v: xb.v, c: -1 });
        if (strength === 'hard') {
          lm.addRow(diff, '=', 0);
          continue;
        }
        const w = lm.addVar('continuous', 0, 1);
        const up = lm.addRow([...diff, { v: w, c: -1 }], '<=', 0);
        const down = lm.addRow([...diff.map((t) => ({ v: t.v, c: -t.c })), { v: w, c: -1 }], '<=', 0);
        if (up || down) penalise(ruleId, w, 1);
      }
    }
  };

  for (const slot of ctx.slots) {
    if (slot.nightFloat) {
      for (const block of ctx.nightFloatBlocks(slot)) {
        if (!ctx.input.boundary?.unplanned) consistency(slot, block, 'nightFloatBlock');
        addNightFloatRest(ctx, lm, slot, block, bySlotDate, penalise);
      }
    }
    if (slot.cycle) {
      for (const segment of ctx.cycleSegments(slot)) {
        // Unknown historical dates are omitted, not treated as empty. Connect
        // the last known holder to this month's running dates across such gaps.
        const knownDates = segment.dates.filter(date => ctx.inMonth(date) || holders(slot, date).length > 0);
        if (!ctx.input.boundary?.unplanned) consistency(slot, knownDates, 'cycleBlock');
      }
      addCycleRules(ctx, lm, slot, bySlotDate, penalise);
    }
    if (slot.weekendBlock) {
      for (const run of ctx.weekendRuns()) {
        if (!ctx.input.boundary?.unplanned) consistency(slot, run.filter((d) => ctx.slotRuns(slot, d)), 'weekendBlock');
      }
    }
  }
}

/** A segment holder is any doctor with a Call in it, including partial history.
 * OR indicators preserve meaning when leave splits a segment or weekdays gap it. */
function addCycleRules(ctx: MonthContext, lm: LinearModel, slot: Slot, bySlotDate: Map<string, XVar[]>, penalise: Penalise): void {
  const rest = strengthOf(ctx, 'cycleRest');
  const rhythm = strengthOf(ctx, 'cycleRhythm');
  if (rest === 'off' && rhythm === 'off') return;
  const cycle = slot.cycle!;
  const segments = ctx.cycleSegments(slot);
  const holders = segments.map(segment => {
    const byDoctor = new Map<Id, XVar[]>();
    for (const date of segment.dates) for (const x of bySlotDate.get(`${slot.id}|${date}`) ?? []) push(byDoctor, x.doctorId, x);
    return new Map([...byDoctor].map(([id, xs]) => [id, xs.find(x => x.fixed)?.v ?? anyCallIndicator(lm, xs)]));
  });
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    const held = holders[i]!;
    if (rest !== 'off') for (const [doctorId, v] of held) {
      for (let day = 1; day <= cycle.offDays; day++) {
        const date = addDays(segment.end, day);
        if (!ctx.inMonth(date)) continue;
        const others = ctx.slots.flatMap(s => (bySlotDate.get(`${s.id}|${date}`) ?? []).filter(x => x.doctorId === doctorId));
        if (!others.length) continue;
        const slack = slackFor(lm, rest);
        const terms: Term[] = [{ v, c: 1 }, ...others.map(x => ({ v: x.v, c: 1 }))];
        if (slack !== null) terms.push({ v: slack, c: -1 });
        if (lm.addRow(terms, '<=', 1) && slack !== null) penalise('cycleRest', slack, 1);
      }
    }
    if (rhythm === 'off' || !segment.dates.some(date => ctx.inMonth(date))) continue;
    const previous = segments.findIndex(s => s.line === segment.line && s.repetition === segment.repetition - 1);
    if (previous < 0) continue;
    const before = holders[previous]!;
    // Missing history is unknown, never a statement that nobody held the line.
    if (!segments[previous]!.dates.some(date => ctx.inMonth(date)) && !before.size) continue;
    for (const id of new Set([...held.keys(), ...before.keys()])) {
      const diff: Term[] = [];
      if (before.has(id)) diff.push({ v: before.get(id)!, c: 1 });
      if (held.has(id)) diff.push({ v: held.get(id)!, c: -1 });
      if (rhythm === 'hard') lm.addRow(diff, '=', 0);
      else {
        const slack = lm.addVar('continuous', 0, 1);
        lm.addRow([...diff, { v: slack, c: -1 }], '<=', 0);
        lm.addRow([...diff.map(t => ({ v: t.v, c: -t.c })), { v: slack, c: -1 }], '<=', 0);
        penalise('cycleRhythm', slack, 1);
      }
    }
  }
}

function addNightFloatRest(
  ctx: MonthContext,
  lm: LinearModel,
  slot: Slot,
  block: ISODate[],
  bySlotDate: Map<string, XVar[]>,
  penalise: Penalise,
): void {
  const strength = strengthOf(ctx, 'nightFloatRest');
  if (strength === 'off') return;
  const nf = slot.nightFloat!;
  const allOn = (doctorId: Id, date: ISODate): XVar[] =>
    ctx.slots.flatMap((s) => (bySlotDate.get(`${s.id}|${date}`) ?? []).filter((x) => x.doctorId === doctorId));

  const edge = (anchor: ISODate, restDates: ISODate[]): void => {
    for (const holder of bySlotDate.get(`${slot.id}|${anchor}`) ?? []) {
      for (const r of restDates) {
        if (!ctx.inMonth(r) && !ctx.inMonth(anchor)) continue;
        const others = allOn(holder.doctorId, r);
        if (!others.length) continue;
        const slack = slackFor(lm, strength);
        const terms: Term[] = [{ v: holder.v, c: 1 }, ...others.map((x) => ({ v: x.v, c: 1 }))];
        if (slack !== null) terms.push({ v: slack, c: -1 });
        if (lm.addRow(terms, '<=', 1) && slack !== null) penalise('nightFloatRest', slack, 1);
      }
    }
  };

  const last = block[block.length - 1]!;
  const first = block[0]!;
  const after = Array.from({ length: nf.restDaysAfter ?? 2 }, (_, i) => addDays(last, i + 1)).filter((d) => ctx.inMonth(d));
  const before = ctx.inMonth(first)
    ? Array.from({ length: nf.restDaysBefore ?? 0 }, (_, i) => addDays(first, -(i + 1)))
    : [];
  edge(last, after);
  edge(first, before);
}

function addWeeklyHours(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise): void {
  const rule = ctx.dept.rules.weeklyHours;
  const strength = strengthOf(ctx, 'weeklyHours');
  if (strength === 'off') return;
  const limit = (rule.maxAverage * rule.windowDays) / 7;
  const activeOnly = ctx.input.boundary !== undefined && strength === 'hard';
  for (const [doctorId, list] of doctorXs) {
    const hours = (x: XVar): number => ctx.callHours(ctx.slotById.get(x.slotId)!, x.date, rule);
    for (const end of ctx.dates) {
      const start = addDays(end, -(rule.windowDays - 1));
      const inWindow = list.filter((x) => x.date >= start && x.date <= end);
      const sessions = sessionHoursBetween(ctx, doctorId, start, end, activeOnly);
      if (!inWindow.length) {
        if (sessions > limit) addForcedDutyOverload(ctx, lm, penalise, 'weeklyHours', list, sessions - limit);
        continue;
      }
      // Upper bound: at most one Call a day, plus the constant session hours.
      const maxByDay = new Map<ISODate, number>();
      for (const x of inWindow) maxByDay.set(x.date, Math.max(maxByDay.get(x.date) ?? 0, hours(x)));
      if ([...maxByDay.values()].reduce((a, b) => a + b, 0) + sessions <= limit) continue;
      addDutyHoursRow(ctx, lm, penalise, 'weeklyHours', list, inWindow, hours, sessions, limit);
    }
  }
}

function addWindowRow(ctx: MonthContext, lm: LinearModel, terms: Term[], w: DutyWindow, penalise: Penalise): void {
  if (!terms.length) return;
  const strength = strengthOf(ctx, w.ruleId);
  const slack = slackFor(lm, strength, w.kind === 'hours' ? 'continuous' : 'integer');
  if (slack !== null) terms.push({ v: slack, c: -1 });
  if (lm.addRow(terms, '<=', w.cap, slack === null) && slack !== null) penalise(w.ruleId, slack, 1);
}

function addRunRules(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise, foldOccupied = false): void {
  const windows = dutyWindows(ctx).filter(w => w.kind !== 'hours');
  if (!windows.length) return;
  for (const list of doctorXs.values()) {
    const occupied = new Map<ISODate, number>();
    for (const w of windows) {
      if (w.kind !== 'occupied') {
        const xs = list.filter(x => inDutyWindow(ctx, callOf(x), w));
        if (xs.length <= w.cap) continue;
        addWindowRow(ctx, lm, xs.map(x => ({ v: x.v, c: 1 })), w, penalise);
        continue;
      }
      const terms: Term[] = [];
      for (const date of datesBetween(w.start, w.end)) {
        let o = occupied.get(date);
        if (o === undefined) {
          o = lm.addVar('continuous', 0, 1);
          occupied.set(date, o);
          const today = list.filter(x => x.date === date);
          const previous = list.filter(x => x.date === addDays(date, -1) && ctx.isOvernight(ctx.slotById.get(x.slotId)!, x.date));
          if (foldOccupied && [...today, ...previous].some(x => x.fixed)) lm.fix(o, 1);
          else if (foldOccupied && !today.length && !previous.length) lm.fix(o, 0);
          // F: two independent lower bounds. Addition would count continuation dates twice.
          lm.addRow([{ v: o, c: 1 }, ...today.map(x => ({ v: x.v, c: -1 }))], '>=', 0);
          lm.addRow([{ v: o, c: 1 }, ...previous.map(x => ({ v: x.v, c: -1 }))], '>=', 0);
        }
        terms.push({ v: o, c: 1 });
      }
      addWindowRow(ctx, lm, terms, w, penalise);
    }
  }
}

function addRollingHours(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise): void {
  const windows = dutyWindows(ctx).filter(w => w.kind === 'hours');
  if (!windows.length) return;
  const activeOnly = ctx.input.boundary !== undefined && ruleSetting(ctx.dept.rules, 'rollingHours').strength === 'hard';
  for (const [doctorId, list] of doctorXs) {
    const hours = (x: XVar): number => ctx.callHours(ctx.slotById.get(x.slotId)!, x.date, ruleSetting(ctx.dept.rules, 'rollingHours'));
    for (const w of windows) {
      const inWindow = list.filter(x => inDutyWindow(ctx, callOf(x), w));
      const sessions = sessionHoursBetween(ctx, doctorId, w.start, w.end, activeOnly);
      if (!inWindow.length) {
        if (sessions > w.cap) addForcedDutyOverload(ctx, lm, penalise, w.ruleId, list, sessions - w.cap);
        continue;
      }
      if (inWindow.reduce((n, x) => n + hours(x), 0) + sessions <= w.cap) continue;
      addDutyHoursRow(ctx, lm, penalise, w.ruleId, list, inWindow, hours, sessions, w.cap);
    }
  }
}

/**
 * One duty-hours window row: Σ Call hours ≤ cap − sessions + slack. When the
 * session hours alone already exceed the cap, the constant excess is charged
 * only if the doctor holds any Call — exactly when the validator reports the
 * window — so doctors with no fixed Calls get an any-Call indicator.
 */
function addDutyHoursRow(
  ctx: MonthContext,
  lm: LinearModel,
  penalise: Penalise,
  ruleId: RuleId,
  list: XVar[],
  inWindow: XVar[],
  hours: (x: XVar) => number,
  sessions: number,
  cap: number,
): void {
  const strength = strengthOf(ctx, ruleId);
  const slack = slackFor(lm, strength, 'continuous');
  const terms: Term[] = inWindow.map((x) => ({ v: x.v, c: hours(x) }));
  if (slack === null) {
    lm.addRow(terms, '<=', cap - sessions, true);
    return;
  }
  const excess = sessions - cap;
  if (excess <= 0 || list.some((x) => x.fixed)) {
    if (lm.addRow([...terms, { v: slack, c: -1 }], '<=', cap - sessions)) penalise(ruleId, slack, 1);
    return;
  }
  const y = anyCallIndicator(lm, list);
  lm.addRow([{ v: slack, c: 1 }, { v: y, c: -excess }, ...terms.map((t) => ({ v: t.v, c: -t.c }))], '>=', 0);
  penalise(ruleId, slack, 1);
}

/** Session hours that alone break a window, with no Call in it to price: charged with the same any-Call condition. */
function addForcedDutyOverload(
  ctx: MonthContext,
  lm: LinearModel,
  penalise: Penalise,
  ruleId: RuleId,
  list: XVar[],
  excess: number,
): void {
  const strength = strengthOf(ctx, ruleId);
  if (strength !== 'strict' && strength !== 'soft') return; // a constant Hard break has no decision to shape
  const slack = lm.addVar('continuous');
  if (list.some((x) => x.fixed)) lm.addRow([{ v: slack, c: 1 }], '>=', excess);
  else lm.addRow([{ v: slack, c: 1 }, { v: anyCallIndicator(lm, list), c: -excess }], '>=', 0);
  penalise(ruleId, slack, 1);
}

/** Binary variable that is 1 exactly when the doctor holds any of these (free) Calls. */
function anyCallIndicator(lm: LinearModel, list: XVar[]): number {
  const y = lm.addVar('binary');
  for (const x of list) lm.addRow([{ v: x.v, c: 1 }, { v: y, c: -1 }], '<=', 0);
  lm.addRow([{ v: y, c: 1 }, ...list.map((x) => ({ v: x.v, c: -1 }))], '<=', 0);
  return y;
}

function addWantedDates(ctx: MonthContext, doctorXs: Map<Id, XVar[]>, soft: Term[]): void {
  if (strengthOf(ctx, 'preferences') !== 'soft') return;
  const weight = weightOf(ctx, 'preferences');
  for (const [doctorId, list] of doctorXs) {
    for (const want of wantedDates(ctx, doctorId)) {
      for (const x of list) if (x.date === want.date && !x.history) soft.push({ v: x.v, c: -weight * want.units });
    }
  }
}

/** Indicator, rather than a per-Call reward: additional Calls earn no extra credit. */
function addWantedSlots(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise): void {
  const strength = strengthOf(ctx, 'preferences');
  if (strength === 'off') return;
  for (const doctor of ctx.doctors) {
    for (const want of wantedSlots(ctx, doctor.id)) {
      const matches = (doctorXs.get(doctor.id) ?? []).filter(x => !x.history && x.slotId === want.slotId);
      const shortage = slackFor(lm, strength);
      const terms = matches.map(x => ({ v: x.v, c: 1 }));
      if (shortage !== null) terms.push({ v: shortage, c: 1 });
      lm.addRow(terms, '>=', 1);
      if (shortage !== null) penalise('preferences', shortage, want.units);
    }
  }
}

/**
 * Fairness terms, added once the Strict stage has fixed how many Calls each
 * Grade will take. Each doctor's fair share of the month becomes a band
 * [floor, ceil] around it: 7.5 fair Calls means 7 or 8 cost nothing. Bands
 * keep the solver's lower bound tight, so it can prove a Rota is as fair as
 * whole numbers allow instead of searching for fractions that cannot exist.
 */
export function addFairnessTerms(ctx: MonthContext, model: BuiltModel, values: ArrayLike<number>): Term[] {
  const rules = ctx.dept.rules;
  if (rules.fairness.strength === 'off') return [];
  const { lm, doctorXs } = model;
  const plan = fairnessPlan(ctx);
  const soft: Term[] = [];
  for (const members of plan.groups.values()) {
    if (members.length < 2) continue;
    for (const measure of fairnessMeasures(ctx)) {
      const weight = fairnessWeight(ctx, measure);
      if (weight <= 0) continue;
      const valueOf = (v: number): number => lm.fixed[v] ?? values[v] ?? 0;
      // Each doctor's count as terms.
      const countOf = (d: Doctor): { terms: Term[] } => {
        const xs = (doctorXs.get(d.id) ?? []).filter(
          (x) => !x.history && ctx.inMonth(x.date) && ctx.countsAsCall(ctx.slotById.get(x.slotId)!),
        );
        if (measure === 'total' && xs.some(x => ctx.slotById.get(x.slotId)?.cycle?.fairnessUnit === 'blocks')) {
          const terms: Term[] = [];
          const blocks = new Map<string, XVar[]>();
          for (const x of xs) {
            const key = cycleBlockKey(ctx, callOf(x));
            if (!key) terms.push({ v: x.v, c: 1 });
            else if (!plan.earlierBlocks.get(d.id)?.has(key)) push(blocks, key, x);
          }
          for (const block of blocks.values()) terms.push({ v: anyCallIndicator(lm, block), c: 1 });
          return { terms };
        }
        if (measure !== 'weekend') {
          const terms = xs.map((x) => ({ v: x.v, c: measuresOf(ctx, callOf(x))[measure] ?? 0 })).filter((t) => t.c !== 0);
          return { terms };
        }
        if (weekendUnit(ctx) !== 'episodes') {
          const weekends = xs.filter(x => ctx.isWeekend(x.date));
          if (weekendUnit(ctx) === 'days') {
            // Retained invalid Pins can breach one-Call-per-day. A date still counts once.
            const byDate = new Map<ISODate, XVar[]>();
            for (const x of weekends) push(byDate, x.date, x);
            return { terms: [...byDate.values()].map(onDate => ({
              v: onDate.length === 1 ? onDate[0]!.v : anyCallIndicator(lm, onDate), c: 1,
            })) };
          }
          return { terms: weekends.map(x => ({
            v: x.v, c: weekendUnit(ctx) === 'hours' ? ctx.shift(ctx.slotById.get(x.slotId)!, x.date).hours : 1,
          })) };
        }
        // Weekends worked: one indicator per weekend, 1 exactly when there is a Call in it.
        // A weekend the doctor already worked last month (a Block crossing the month
        // boundary) was counted then, exactly as the validator's fairness rows count it.
        const earlier = plan.earlierWeekends.get(d.id);
        const byWeekend = new Map<ISODate, XVar[]>();
        for (const x of xs) {
          const k = weekendKey(ctx, x.date);
          if (k && !earlier?.has(k)) push(byWeekend, k, x);
        }
        const terms: Term[] = [];
        for (const inRun of byWeekend.values()) {
          const wk = lm.addVar('binary');
          for (const x of inRun) lm.addRow([{ v: x.v, c: 1 }, { v: wk, c: -1 }], '<=', 0);
          lm.addRow([{ v: wk, c: 1 }, ...inRun.map((x) => ({ v: x.v, c: -1 }))], '<=', 0);
          terms.push({ v: wk, c: 1 });
        }
        return { terms };
      };
      const counted = members.map((d) => countOf(d));
      const all = counted.map((c) => c.terms);
      if (all.every((t) => t.length === 0)) continue;
      const prior = (d: Doctor): number => countFor(plan.prior.get(d.id), measure);
      const priorTotal = members.reduce((s, d) => s + prior(d), 0);
      // What the Grade should carry: the Slots it is first choice for, as filled, with every
      // Weekend Block kept. (The Strict-stage Rota is no guide: it uses fallback Grades and
      // splits Weekend Blocks freely, because those only cost in this stage.)
      const monthTotal =
        measure === 'weekend'
          ? expectedWeekends(ctx, plan, members[0]!.gradeId, model, valueOf)
          : expectedCalls(ctx, model, valueOf, members[0]!.gradeId, measure, plan);
      const groupTotal = priorTotal + monthTotal;
      const z = lm.addVar('continuous');
      soft.push({ v: z, c: weight });
      members.forEach((d, i) => {
        const share = plan.share.get(d.id)?.[measure] ?? 0;
        const target = Math.max(0, share * groupTotal - prior(d));
        const lo = Math.floor(target + 1e-9);
        const hi = Math.ceil(target - 1e-9);
        const p = lm.addVar('continuous');
        const n = lm.addVar('continuous');
        // count − p ≤ hi  and  count + n ≥ lo
        lm.addRow([...all[i]!, { v: p, c: -1 }], '<=', hi);
        lm.addRow([...all[i]!, { v: n, c: 1 }], '>=', lo);
        lm.addRow([{ v: p, c: 1 }, { v: n, c: 1 }, { v: z, c: -1 }], '<=', 0);
        soft.push({ v: p, c: weight }, { v: n, c: weight });
      });
    }
  }
  return soft;
}

/** Filled Slot-dates this month whose first-choice Grade is this one. */
function expectedCalls(
  ctx: MonthContext,
  model: BuiltModel,
  valueOf: (v: number) => number,
  gradeId: Id,
  measure: Measure,
  plan: FairnessPlan,
): number {
  const empty = new Set(model.uncovered.filter((u) => valueOf(u.v) > 0.5).map((u) => `${u.slotId}|${u.date}`));
  const filled = new Set(model.xs.filter((x) => x.fixed && !x.history).map((x) => `${x.slotId}|${x.date}`));
  const open = new Set(model.uncovered.map((u) => `${u.slotId}|${u.date}`));
  let n = 0;
  const blockDemand = new Map<string, number>();
  for (const date of ctx.dates) {
    for (const slot of ctx.slots) {
      if (slot.gradeIds[0] !== gradeId || !ctx.countsAsCall(slot) || !ctx.slotRuns(slot, date) || !qualifiesFor(ctx, slot, date, measure)) continue;
      const k = `${slot.id}|${date}`;
      const required = ctx.staffingCount(slot, date);
      let demand = 0;
      if (required > 1) {
        const u = model.uncovered.find(u => u.slotId === slot.id && u.date === date);
        const fixed = model.xs.filter(x => x.fixed && !x.history && x.slotId === slot.id && x.date === date).length;
        demand = u ? required - valueOf(u.v) : fixed;
      } else if (filled.has(k) || (open.has(k) && !empty.has(k))) demand = 1;
      const block = measure === 'total' ? cycleBlockKey(ctx, { slotId: slot.id, date, doctorId: '' }) : undefined;
      if (block) blockDemand.set(block, Math.max(blockDemand.get(block) ?? 0, demand));
      else n += demand * (measure === 'weekend' && weekendUnit(ctx) === 'hours' ? ctx.shift(slot, date).hours : 1);
    }
  }
  for (const [key, demand] of blockDemand) {
    const earlier = (plan.groups.get(gradeId) ?? []).filter(d => plan.earlierBlocks.get(d.id)?.has(key)).length;
    n += Math.max(0, demand - earlier);
  }
  return n;
}

/**
 * Weekends a Grade will work this month if every Weekend Block is kept: one per
 * weekend for a Weekend Block Slot, one per day otherwise (the Call Gap stops
 * anyone taking two separate weekend days of one weekend). A kept Block that
 * began last month adds no new weekend: its holder already worked it then.
 */
function expectedWeekends(ctx: MonthContext, plan: FairnessPlan, gradeId: Id, model: BuiltModel, valueOf: (v: number) => number): number {
  if (weekendUnit(ctx) !== 'episodes') return expectedCalls(ctx, model, valueOf, gradeId, 'weekend', plan);
  let n = 0;
  for (const run of ctx.weekendRuns()) {
    const dates = run.filter((d) => ctx.inMonth(d));
    for (const slot of ctx.slots) {
      if (slot.gradeIds[0] !== gradeId || !ctx.countsAsCall(slot)) continue;
      const runningDates = dates.filter(d => ctx.slotRuns(slot, d));
      const running = runningDates.length;
      if (!running) continue;
      if (runningDates.some(d => ctx.staffingCount(slot, d) > 1)) {
        if (!slot.weekendBlock) n += runningDates.reduce((sum, d) => sum + ctx.staffingCount(slot, d), 0);
        else {
          const demand = Math.max(...runningDates.map(d => ctx.staffingCount(slot, d)));
          const continued = new Set(ctx.history.filter(c => c.slotId === slot.id && run.includes(c.date) && plan.earlierWeekends.get(c.doctorId)?.has(run[0]!)).map(c => c.doctorId)).size;
          n += Math.max(0, demand - continued);
        }
        continue;
      }
      if (!slot.weekendBlock) {
        n += running;
        continue;
      }
      const continued = ctx.history.some(
        (c) => c.slotId === slot.id && run.includes(c.date) && plan.earlierWeekends.get(c.doctorId)?.has(run[0]!),
      );
      if (!continued) n += 1;
    }
  }
  return n;
}

function addBalance(ctx: MonthContext, lm: LinearModel, doctorXs: Map<Id, XVar[]>, penalise: Penalise): void {
  const groups = new Map<string, Slot[]>();
  for (const s of ctx.slots) if (s.balanceGroup) push(groups, s.balanceGroup, s);
  const carryOver = ctx.dept.rules.fairness.carryOver;
  const plan = carryOver ? fairnessPlan(ctx) : undefined;
  for (const [doctorId, list] of doctorXs) {
    for (const slots of groups.values()) {
      const usable = slots.filter((s) => list.some((x) => x.slotId === s.id && !x.history));
      if (usable.length < 2) continue;
      const n = usable.length;
      const prior = (s: Slot): number => plan?.prior.get(doctorId)?.bySlot[s.id] ?? 0;
      const priorSum = usable.reduce((a, s) => a + prior(s), 0);
      const countTerms = (s: Slot): Term[] =>
        list.filter((x) => x.slotId === s.id && !x.history && ctx.inMonth(x.date)).map((x) => ({ v: x.v, c: 1 }));
      const allTerms = usable.flatMap(countTerms);
      for (const s of usable) {
        // |n·c_s − Σc| ≤ n·(dev + ½)
        const dev = lm.addVar('continuous');
        const own = countTerms(s).map((t) => ({ v: t.v, c: n * t.c }));
        const rest = allTerms.map((t) => ({ v: t.v, c: -t.c }));
        // Half a Call either side of the mean is free: that is as even as whole Calls allow.
        const constant = n * prior(s) - priorSum;
        const slack = n / 2;
        lm.addRow([...own, ...rest, { v: dev, c: -n }], '<=', -constant + slack);
        lm.addRow(
          [...own.map((t) => ({ v: t.v, c: -t.c })), ...rest.map((t) => ({ v: t.v, c: -t.c })), { v: dev, c: -n }],
          '<=',
          constant + slack,
        );
        penalise('balance', dev, 1);
      }
    }
  }
}

/** Tiny seeded costs so a different seed picks a different Rota among equally good ones. */
function addTieBreak(xs: XVar[], soft: Term[], seed: number): void {
  let s = (seed >>> 0) || 1;
  const rnd = (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  for (const x of xs) if (!x.fixed) soft.push({ v: x.v, c: 0.01 * rnd() });
}

export function callOf(x: XVar): Call {
  return { doctorId: x.doctorId, date: x.date, slotId: x.slotId };
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}
