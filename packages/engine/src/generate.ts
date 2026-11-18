/**
 * Generation, in three stages (ADR 0001):
 *   1. cover  — leave as few Slots empty as possible;
 *   2. strict — keeping that, break as few Strict rules as possible;
 *   3. soft   — keeping both, do the best on fairness and the Soft rules.
 * Then the validator checks the result with the same rule definitions and
 * writes the explanations.
 */
import { MonthContext } from './context';
import { formatDate, type ISODate } from './dates';
import { candidatesFor, summarise } from './explain';
import { addFairnessTerms, addFollowingMonthRules, buildModel, callOf, type BuiltModel } from './model';
import { followingContext, followingMonthRefusal } from './followingMonth';
import type { Row } from './lp';
import { defaultSolver, type Solver } from './solver';
import type {
  Call,
  EmptySlot,
  GenerateInput,
  GenerateResult,
  Id,
  RuleBreak,
  StageReport,
  WhatWouldItTake,
} from './types';
import { evaluateMonth } from './validate';
import { checkDepartment, weekendDaysProblem } from './check';
import { callsForSlotDate, missingPlaces, staffingCountProblem } from './staffing';

const DEFAULT_STAGE_SECONDS = 20;
const DEFAULT_SOFT_GAP = 0.001;

interface Staged {
  status: GenerateResult['status'];
  values: number[] | null;
  stages: StageReport[];
  strictObjective: number;
}

export async function generate(input: GenerateInput, solver: Solver = defaultSolver()): Promise<GenerateResult> {
  const weekendProblem = weekendDaysProblem(input.department.weekendDays);
  if (weekendProblem) throw new Error(weekendProblem);
  for (const slot of input.department.slots) {
    const problem = staffingCountProblem(slot.count);
    if (problem) throw new Error(`${slot.name}: ${problem}.`);
  }
  const ctx = new MonthContext(input);
  const warnings = checkDepartment(input.department);
  const scope = scopeOf(ctx, input.regenerateFrom);
  const fixed = fixedCalls(ctx, input, scope, warnings);
  const fixedRefusal = followingMonthRefusal(input, fixed);
  if (fixedRefusal) return {
    status: 'failed', calls: fixed, stages: [], warnings, followingMonthRefusal: fixedRefusal,
    ...evaluateMonth(ctx, fixed, { emptyScope: scope }),
  };
  const model = buildModel(ctx, fixed, scope, { seed: input.options?.seed });
  const following = followingContext(input);
  if (following) addFollowingMonthRules(model, following, input.followingMonth!.calls);

  const staged = await solveStages(ctx, model, solver, input.options);
  if (!staged.values) {
    return {
      status: 'failed',
      calls: fixed,
      stages: staged.stages,
      warnings: [...warnings, `The solver could not produce a Rota (${staged.stages.at(-1)?.status ?? 'unknown'}).`],
      ...evaluateMonth(ctx, fixed, { emptyScope: scope }),
    };
  }

  const calls = extractCalls(model, staged.values);
  const boundaryRefusal = followingMonthRefusal(input, calls);
  if (boundaryRefusal) return {
    status: 'failed', calls: fixed, stages: staged.stages, warnings, followingMonthRefusal: boundaryRefusal,
    ...evaluateMonth(ctx, fixed, { emptyScope: scope }),
  };
  const result = evaluateMonth(ctx, calls, { generated: true });
  if (Math.abs(result.strictCost - staged.strictObjective) > 1e-6 * Math.max(1, staged.strictObjective)) {
    warnings.push(
      `Internal check failed: the validator's Strict cost (${result.strictCost}) differs from the optimiser's (${staged.strictObjective}). Please report this.`,
    );
  }
  if (model.lm.droppedViolated > 0) {
    warnings.push('Some Pinned or kept Calls break Hard rules between themselves; they are listed as Hard breaks.');
  }
  return { status: staged.status, calls, stages: staged.stages, warnings, ...result };
}

/**
 * For an empty Slot: what filling it would cost. The whole regenerated part of
 * the month may be rearranged; the answer lists the extra Strict breaks and any
 * other Slots that would become empty instead.
 */
export async function whatWouldItTake(
  input: GenerateInput,
  current: Call[],
  date: ISODate,
  slotId: Id,
  solver: Solver = defaultSolver(),
): Promise<WhatWouldItTake> {
  const weekendProblem = weekendDaysProblem(input.department.weekendDays);
  if (weekendProblem) throw new Error(weekendProblem);
  for (const slot of input.department.slots) {
    const problem = staffingCountProblem(slot.count);
    if (problem) throw new Error(`${slot.name}: ${problem}.`);
  }
  const ctx = new MonthContext(input);
  const slotName = ctx.slotName(slotId);
  const scope = scopeOf(ctx, input.regenerateFrom);
  const base = { date, slotId, addedBreaks: [] as RuleBreak[], newlyEmpty: [] as EmptySlot[] };
  if (!scope.has(date)) {
    return { ...base, possible: false, message: `${formatDate(date)} is outside the part of the month being generated.` };
  }
  const slot = ctx.slotById.get(slotId);
  const required = slot ? ctx.staffingCount(slot, date) : 1;
  if (required > 1 && new Set(callsForSlotDate(current, date, slotId).filter(c => ctx.doctorById.has(c.doctorId)).map(c => c.doctorId)).size >= required) {
    return { ...base, possible: true, message: `${slotName} on ${formatDate(date)} is already fully staffed; no change is needed.`, calls: current };
  }
  const fixed = fixedCalls(ctx, input, scope, []);
  const model = buildModel(ctx, fixed, scope, { forceCover: [{ date, slotId }], seed: input.options?.seed });
  const u = model.uncovered.find((x) => x.date === date && x.slotId === slotId);
  const candidates = model.xs.filter((x) => !x.fixed && x.date === date && x.slotId === slotId);
  if (required > 1 && u && candidates.length < model.lm.ub[u.v]!) {
    return { ...base, possible: false, message: `${slotName} on ${formatDate(date)} cannot be fully staffed with ${required} distinct doctors without breaking a Hard rule.` };
  }
  if (!u || (required === 1 && candidates.length === 0)) {
    const notes = candidatesFor(ctx, current, date, slotId);
    return {
      ...base,
      possible: false,
      message: required > 1
        ? `${slotName} on ${formatDate(date)} cannot be fully staffed with ${required} distinct doctors without breaking a Hard rule.`
        : `Nobody can take ${slotName} on ${formatDate(date)} without breaking a Hard rule: ${summarise(notes)}.`,
    };
  }
  const staged = await solveStages(ctx, model, solver, input.options);
  if (!staged.values) {
    return {
      ...base,
      possible: false,
      message: required > 1
        ? `${slotName} on ${formatDate(date)} cannot be fully staffed with ${required} distinct doctors without breaking a Hard rule elsewhere.`
        : `${slotName} on ${formatDate(date)} cannot be filled without breaking a Hard rule elsewhere.`,
    };
  }
  const calls = extractCalls(model, staged.values);
  const before = evaluateMonth(ctx, current, { explain: false });
  const after = evaluateMonth(ctx, calls, { generated: true });
  const key = (b: RuleBreak): string => `${b.ruleId}|${b.doctorId ?? ''}|${b.dates.join(',')}|${b.message}`;
  const had = new Set(before.breaks.filter((b) => b.strength === 'strict').map(key));
  const addedBreaks = after.breaks.filter((b) => b.strength === 'strict' && !had.has(key(b)));
  const wasEmpty = new Map(before.empty.map(e => [`${e.slotId}|${e.date}`, missingPlaces(e)]));
  const newlyEmpty = after.empty.flatMap(e => {
    const additional = missingPlaces(e) - (wasEmpty.get(`${e.slotId}|${e.date}`) ?? 0);
    return additional > 0 ? [{ ...e, ...(e.required !== undefined ? { additionalMissing: additional } : {}) }] : [];
  });
  const parts: string[] = [];
  if (newlyEmpty.length) {
    if (newlyEmpty.some(e => e.required !== undefined)) {
      parts.push(`leave ${newlyEmpty.map(e => `${ctx.slotName(e.slotId)} on ${formatDate(e.date)} short by ${missingPlaces(e)} doctor${missingPlaces(e) === 1 ? '' : 's'} (${e.additionalMissing ?? 1} more missing)`).join(', ')} instead`);
    } else parts.push(`leave ${newlyEmpty.map((e) => `${ctx.slotName(e.slotId)} on ${formatDate(e.date)}`).join(', ')} empty instead`);
  }
  if (addedBreaks.length) parts.push(`break ${addedBreaks.length} more Strict rule${addedBreaks.length > 1 ? 's' : ''}: ${addedBreaks.map((b) => b.message).join('; ')}`);
  const message = parts.length
    ? `Filling ${slotName} on ${formatDate(date)} would ${parts.join(', and ')}.`
    : `${slotName} on ${formatDate(date)} can be filled with no extra Strict breaks.`;
  return { date, slotId, possible: true, message, addedBreaks, newlyEmpty, calls };
}

async function solveStages(
  ctx: MonthContext,
  model: BuiltModel,
  solver: Solver,
  options: GenerateInput['options'],
): Promise<Staged> {
  const limit = options?.stageTimeLimitSeconds ?? DEFAULT_STAGE_SECONDS;
  const stages: StageReport[] = [];
  const { lm } = model;

  const cover = await solver.solve(lm, model.cover, [], { timeLimitSeconds: limit });
  stages.push({ stage: 'cover', status: cover.status, objective: cover.values ? lm.evaluate(model.cover, cover.values) : NaN, seconds: cover.seconds });
  if (!cover.values) return { status: 'failed', values: null, stages, strictObjective: NaN };
  const empties = Math.round(lm.evaluate(model.cover, cover.values));
  const coverRow: Row = { terms: model.cover, op: '<=', rhs: empties };

  const strict = await solver.solve(lm, model.strict, [coverRow], { timeLimitSeconds: limit });
  if ((strict.status === 'error' || strict.status === 'infeasible') && !strict.values) {
    stages.push({ stage: 'strict', status: strict.status, objective: NaN, seconds: strict.seconds });
    return { status: 'failed', values: null, stages, strictObjective: NaN };
  }
  const strictValues = strict.values ?? cover.values;
  const strictObjective = lm.evaluate(model.strict, strictValues);
  stages.push({ stage: 'strict', status: strict.status, objective: strictObjective, seconds: strict.seconds });
  let status: GenerateResult['status'] = cover.status === 'optimal' && strict.status === 'optimal' ? 'optimal' : 'time-limit';

  // Fixed Calls' share of the cost is folded into the right-hand side when the row is written.
  const tolerance = 1e-6 * Math.max(1, Math.abs(strictObjective));
  const strictRow: Row = { terms: model.strict, op: '<=', rhs: strictObjective + tolerance };
  const softObjective = [...model.soft, ...addFairnessTerms(ctx, model, strictValues)];
  const soft = await solver.solve(lm, softObjective, [coverRow, strictRow], {
    timeLimitSeconds: limit,
    relGap: options?.softGap ?? DEFAULT_SOFT_GAP,
  });
  stages.push({
    stage: 'soft',
    status: soft.status,
    objective: soft.values ? lm.evaluate(softObjective, soft.values) : NaN,
    seconds: soft.seconds,
  });
  if (!soft.values) return { status: 'time-limit', values: strictValues, stages, strictObjective };
  if (soft.status !== 'optimal') status = 'time-limit';
  return { status, values: soft.values, stages, strictObjective: lm.evaluate(model.strict, soft.values) };
}

function scopeOf(ctx: MonthContext, regenerateFrom?: ISODate): Set<ISODate> {
  return new Set(ctx.dates.filter((d) => !regenerateFrom || d >= regenerateFrom));
}

/** Pinned Calls in scope, plus the Draft's Calls before `regenerateFrom`. */
function fixedCalls(ctx: MonthContext, input: GenerateInput, scope: Set<ISODate>, warnings: string[]): Call[] {
  const out: Call[] = [];
  const taken = new Set<string>();
  const take = (c: Call, what: string): void => {
    if (!ctx.inMonth(c.date)) {
      warnings.push(`${what} on ${c.date} is outside ${ctx.month} and was ignored.`);
      return;
    }
    if (!ctx.doctorById.has(c.doctorId) || !ctx.slotById.has(c.slotId)) {
      warnings.push(`${what} on ${formatDate(c.date)} names an unknown doctor or Slot and was ignored.`);
      return;
    }
    const slot = ctx.slotById.get(c.slotId)!;
    const multi = ctx.staffingCount(slot, c.date) > 1;
    const k = multi ? JSON.stringify([c.date, c.slotId, c.doctorId]) : `${c.slotId}|${c.date}`;
    if (taken.has(k)) {
      warnings.push(`${ctx.slotName(c.slotId)} on ${formatDate(c.date)} was given twice; the first was kept.`);
      return;
    }
    taken.add(k);
    out.push(c);
  };
  for (const c of input.pinned ?? []) take(c, 'A Pinned Call');
  for (const c of input.keep ?? []) if (!scope.has(c.date)) take(c, 'A kept Call');
  return out;
}

function extractCalls(model: BuiltModel, values: number[]): Call[] {
  return model.xs
    .filter((x) => !x.history && (x.fixed || (values[x.v] ?? 0) > 0.5))
    .map(callOf)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.slotId.localeCompare(b.slotId)));
}
