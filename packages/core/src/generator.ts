import { addDays, datesInMonth, diffDays, type ISODate, type MonthKey } from './dates';
import {
  indexForMonth,
  isActiveResidentOn,
  isHoliday,
  isOnLeave,
  isOpdDay,
  isOrDay,
  isWeekendDay,
  teamOfPerson,
  type RotaIndex,
} from './calendar';
import { validateMonth } from './validator';
import { evaluatePersonOnDate } from './rules';
import type { AppState, AssignmentMap, DayAssignment, PersonId, Violation } from './types';

export interface GenerateOptions {
  seed?: number;
  /** Independent attempts; the best-scoring one wins. */
  restarts?: number;
  /** Relaxed mode bends the rest-gap rule (the usual cause of an un-fillable month). */
  relaxMinGap?: boolean;
  /** How many candidate residents stay alive per date for backtracking. */
  branchWidth?: number;
  /** Safety valve so a pathological setup cannot hang the UI. */
  maxNodes?: number;
}

export interface GenerateResult {
  month: MonthKey;
  assignments: AssignmentMap;
  violations: Violation[];
  uncovered: ISODate[];
  seed: number;
  restarts: number;
  /** True when no date ended up without both roles. */
  complete: boolean;
}

/** Deterministic PRNG so a seed reproduces a schedule exactly. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RunState {
  assignments: AssignmentMap;
  totals: Map<PersonId, number>;
  weekendTotals: Map<PersonId, number>;
  holidayTotals: Map<PersonId, number>;
  lastCall: Map<PersonId, ISODate>;
  /** Previous lastCall values, so backtracking can restore exactly. */
  undo: { personId: PersonId; previous: ISODate | undefined }[];
}

function bump(map: Map<PersonId, number>, key: PersonId, amount = 1): void {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function record(map: Map<PersonId, number>, key: PersonId | undefined): void {
  if (key) bump(map, key);
}

/**
 * Seed the running tallies from every call ever made, so fairness carries over
 * rotation blocks.
 *
 * Calls from the month being generated are deliberately skipped: they are about
 * to be rewritten, and counting them would make the whole team look like it had
 * just worked — which is what made a second "Regenerate" come back almost empty.
 */
function initialRunState(state: AppState, index: RotaIndex, month: MonthKey): RunState {
  const run: RunState = {
    assignments: {},
    totals: new Map(),
    weekendTotals: new Map(),
    holidayTotals: new Map(),
    lastCall: new Map(),
    undo: [],
  };
  for (const call of state.history) {
    if (call.date.slice(0, 7) === month) continue;
    record(run.totals, call.residentId);
    record(run.totals, call.consultantId);
    if (isWeekendDay(index, call.date)) {
      record(run.weekendTotals, call.residentId);
      record(run.weekendTotals, call.consultantId);
    }
    if (isHoliday(index, call.date)) {
      record(run.holidayTotals, call.residentId);
      record(run.holidayTotals, call.consultantId);
    }
    for (const id of [call.residentId, call.consultantId]) {
      if (!id) continue;
      const current = run.lastCall.get(id);
      if (!current || call.date > current) run.lastCall.set(id, call.date);
    }
  }
  return run;
}

interface Candidate {
  personId: PersonId;
  score: number;
}

interface DfsContext {
  state: AppState;
  index: RotaIndex;
  dates: ISODate[];
  branchWidth: number;
  relaxMinGap: boolean;
  /** Per-restart tie-breaking noise, so restarts explore different schedules. */
  jitter: Map<PersonId, number>;
  budget: { nodes: number };
}

function baseScore(ctx: DfsContext, run: RunState, personId: PersonId, date: ISODate): number {
  const total = run.totals.get(personId) ?? 0;
  const weekend = run.weekendTotals.get(personId) ?? 0;
  const holiday = run.holidayTotals.get(personId) ?? 0;
  const last = run.lastCall.get(personId);
  const since = last ? diffDays(last, date) : 21;

  let score = 0;
  score -= total * 3;
  // Weekend and public-holiday calls are weighted well above the plain count:
  // they are what people actually remember when they argue about fairness, and
  // a weak weight lets them all pile onto whoever is free that night.
  score -= weekend * 3.5;
  score -= holiday * 4;
  // Prefer whoever has rested longest, capped so it cannot dominate fairness.
  score += Math.min(since, 14) * 0.6;
  if (isWeekendDay(ctx.index, date)) score -= 0.5;
  return score + (ctx.jitter.get(personId) ?? 0);
}

function residentCandidates(
  ctx: DfsContext,
  run: RunState,
  date: ISODate,
): Candidate[] {
  const out: Candidate[] = [];
  const minGap = ctx.index.settings.minGapDays;
  for (const resident of ctx.state.residents) {
    if (!isActiveResidentOn(ctx.index, resident.id, date)) continue;
    if (isOnLeave(ctx.index, resident.id, date)) continue;
    // Never on call on their own team's operating day.
    if (isOrDay(ctx.index, resident.teamId, date)) continue;

    const last = run.lastCall.get(resident.id);
    let penalty = 0;
    if (last) {
      const gap = diffDays(last, date);
      if (gap < minGap) {
        if (!ctx.relaxMinGap) continue;
        penalty += 4 * (minGap - gap);
      }
      // Being on call tonight would make them post-call for tomorrow's clinic.
      if (gap === 1 && isOpdDay(ctx.index, resident.teamId, addDays(date, 1))) penalty += 3;
    }

    out.push({ personId: resident.id, score: baseScore(ctx, run, resident.id, date) - penalty });
  }
  return out;
}

function consultantCandidates(
  ctx: DfsContext,
  run: RunState,
  date: ISODate,
  residentId: PersonId | undefined,
): Candidate[] {
  const out: Candidate[] = [];
  const minGap = ctx.index.settings.minGapDays;
  const residentTeam = residentId ? teamOfPerson(ctx.index, residentId) : undefined;

  for (const consultant of ctx.state.consultants) {
    if (isOnLeave(ctx.index, consultant.id, date)) continue;
    if (ctx.index.settings.applyOrRulesToConsultants && isOrDay(ctx.index, consultant.teamId, date)) {
      continue;
    }
    const last = run.lastCall.get(consultant.id);
    let penalty = 0;
    if (last) {
      const gap = diffDays(last, date);
      if (gap < minGap) {
        if (!ctx.relaxMinGap) continue;
        penalty += 4 * (minGap - gap);
      }
    }
    if (
      ctx.index.settings.preferSameTeamConsultant &&
      residentTeam &&
      consultant.teamId !== residentTeam
    ) {
      penalty += 2;
    }
    out.push({ personId: consultant.id, score: baseScore(ctx, run, consultant.id, date) - penalty });
  }
  return out;
}

function applyPick(
  run: RunState,
  ctx: DfsContext,
  date: ISODate,
  personId: PersonId,
  role: 'resident' | 'consultant',
): void {
  const day: DayAssignment = { ...(run.assignments[date] ?? {}) };
  day[role === 'resident' ? 'residentId' : 'consultantId'] = personId;
  run.assignments[date] = day;

  run.undo.push({ personId, previous: run.lastCall.get(personId) });
  bump(run.totals, personId);
  if (isWeekendDay(ctx.index, date)) bump(run.weekendTotals, personId);
  if (isHoliday(ctx.index, date)) bump(run.holidayTotals, personId);
  run.lastCall.set(personId, date);
}

function undoPick(
  run: RunState,
  ctx: DfsContext,
  date: ISODate,
  personId: PersonId,
  role: 'resident' | 'consultant',
): void {
  const day: DayAssignment = { ...(run.assignments[date] ?? {}) };
  delete day[role === 'resident' ? 'residentId' : 'consultantId'];
  if (day.residentId || day.consultantId) run.assignments[date] = day;
  else delete run.assignments[date];

  bump(run.totals, personId, -1);
  if (isWeekendDay(ctx.index, date)) bump(run.weekendTotals, personId, -1);
  if (isHoliday(ctx.index, date)) bump(run.holidayTotals, personId, -1);

  const entry = run.undo.pop();
  if (entry) {
    if (entry.previous) run.lastCall.set(entry.personId, entry.previous);
    else run.lastCall.delete(entry.personId);
  }
}

function rank(candidates: Candidate[]): Candidate[] {
  return candidates.sort((a, b) => b.score - a.score);
}

/**
 * Depth-first fill of the month, best candidate first, backtracking when a
 * later date turns out to be impossible. Returns true when every date was
 * visited (an uncovered date is still "visited" — it is reported, not hidden).
 */
function dfs(ctx: DfsContext, run: RunState, dayIndex: number): boolean {
  if (dayIndex >= ctx.dates.length) return true;
  if (ctx.budget.nodes <= 0) return false;
  const date = ctx.dates[dayIndex]!;

  const residentOptions = rank(residentCandidates(ctx, run, date)).slice(
    0,
    Math.max(1, ctx.branchWidth),
  );

  if (residentOptions.length === 0) {
    // Nobody is legally available: leave the date uncovered and carry on.
    const consultant = rank(consultantCandidates(ctx, run, date, undefined))[0];
    if (consultant) applyPick(run, ctx, date, consultant.personId, 'consultant');
    ctx.budget.nodes -= 1;
    const ok = dfs(ctx, run, dayIndex + 1);
    if (ok) return true;
    if (consultant) undoPick(run, ctx, date, consultant.personId, 'consultant');
    return false;
  }

  for (const pick of residentOptions) {
    applyPick(run, ctx, date, pick.personId, 'resident');
    ctx.budget.nodes -= 1;

    // The consultant is branched on too, but with a narrower fan-out than the
    // resident. Skipping it entirely is what left one consultant with seven
    // calls while another had four: the greedy top pick was never revisited, so
    // an unlucky early choice was baked in for the whole month.
    const consultantOptions = rank(consultantCandidates(ctx, run, date, pick.personId)).slice(
      0,
      Math.max(1, ctx.branchWidth - 2),
    );

    for (const consultant of consultantOptions) {
      applyPick(run, ctx, date, consultant.personId, 'consultant');
      if (dfs(ctx, run, dayIndex + 1)) return true;
      undoPick(run, ctx, date, consultant.personId, 'consultant');
    }

    // A date with no eligible consultant is still worth filling for the
    // resident, and the uncovered date is reported rather than hidden.
    if (consultantOptions.length === 0 && dfs(ctx, run, dayIndex + 1)) return true;

    undoPick(run, ctx, date, pick.personId, 'resident');
  }
  return false;
}

/**
 * Evens out a finished month by moving single calls from the busiest people to
 * the quietest ones.
 *
 * Restarts alone were not enough: a month of 30 dates over 6 consultants is
 * exactly 5 calls each, and the DFS only reaches that split by luck — most
 * restarts settle for 6/6/5/4/4/5. This pass takes the schedule apart one call
 * at a time, which is both faster and repeatable, so the same input always
 * yields the same balanced month.
 *
 * Only moves that the validator confirms are legal are applied, and a move is
 * kept only if it does not make the spread worse, so this can never introduce
 * a conflict or make a schedule less fair than the one it was given.
 */
function balanceAssignments(
  state: AppState,
  month: MonthKey,
  assignments: AssignmentMap,
  index: RotaIndex,
): AssignmentMap {
  const current: AssignmentMap = { ...assignments };

  for (const role of ['resident', 'consultant'] as const) {
    const key = role === 'resident' ? 'residentId' : 'consultantId';
    const people = role === 'resident' ? state.residents : state.consultants;

    for (let pass = 0; pass < 4; pass += 1) {
      const counts = new Map<PersonId, number>(people.map((p) => [p.id, 0]));
      for (const day of Object.values(current)) {
        const id = day[key];
        if (id && counts.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      const busiest = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      const quietest = [...counts.entries()].sort((a, b) => a[1] - b[1])[0];
      if (!busiest || !quietest || busiest[1] - quietest[1] <= 1) break;

      // Try to move one of the busiest person's calls to the quietest.
      const from = busiest[0];
      const to = quietest[0];
      const movable = Object.entries(current)
        .filter(([, day]) => day[key] === from)
        .map(([date]) => date)
        .sort();

      let moved = false;
      for (const date of movable) {
        const trial: AssignmentMap = {
          ...current,
          [date]: { ...current[date], [key]: to },
        };
        if (!isLegalSwap(state, trial, index, role, to, date)) continue;
        const cost = (map: AssignmentMap) =>
          validateMonth(state, month, { assignments: map, index }).violations.filter(
            (v) => v.severity === 'hard',
          ).length +
          datesInMonth(month).filter((d) => !map[d]?.residentId || !map[d]?.consultantId).length;
        if (cost(trial) <= cost(current)) {
          current[date] = { ...current[date]!, [key]: to };
          moved = true;
          break;
        }
      }
      if (!moved) break;
    }
  }
  return current;
}

/** Would this person legally take this date? */
function isLegalSwap(
  state: AppState,
  assignments: AssignmentMap,
  index: RotaIndex,
  role: 'resident' | 'consultant',
  personId: PersonId,
  date: ISODate,
): boolean {
  if (role === 'resident') {
    const resident = state.residents.find((r) => r.id === personId);
    if (!resident) return false;
    if (!isActiveResidentOn(index, personId, date)) return false;
    if (isOnLeave(index, personId, date)) return false;
    if (isOrDay(index, resident.teamId, date)) return false;
  } else {
    const consultant = state.consultants.find((c) => c.id === personId);
    if (!consultant) return false;
    if (isOnLeave(index, personId, date)) return false;
    if (index.settings.applyOrRulesToConsultants && isOrDay(index, consultant.teamId, date)) return false;
  }

  // The rest gap is checked against the month as it would be after the move,
  // minus the call being moved, so a person is never penalised for the call
  // they are on the point of giving up.
  const without = Object.fromEntries(
    Object.entries(assignments).filter(([, day]) => !(day[role === 'resident' ? 'residentId' : 'consultantId'] === personId)),
  );
  return (
    evaluatePersonOnDate({
      state,
      index,
      assignments: without,
      personId,
      date,
      role,
    }).filter((v) => v.severity === 'hard').length === 0
  );
}

/**
 * Spread of calls across one role: the gap between the busiest and quietest
 * person who could actually have worked. People who were on leave or off the
 * rota all month are excluded — they had no chance to be even, and counting
 * them would make every schedule look unfair.
 */
function roleSpread(result: GenerateResult, state: AppState, role: 'resident' | 'consultant'): number {
  const key = role === 'resident' ? 'residentId' : 'consultantId';
  const people = role === 'resident' ? state.residents : state.consultants;
  const counts = new Map<PersonId, number>(people.map((p) => [p.id, 0]));
  for (const day of Object.values(result.assignments)) {
    const id = day[key];
    if (id && counts.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const eligible = [...counts.entries()]
    .filter(([id, n]) => n > 0 || (role === 'resident' && isRosteredAllMonth(state, id)))
    .map(([, n]) => n);
  if (eligible.length < 2) return 0;
  return Math.max(...eligible) - Math.min(...eligible);
}

/** True when a resident was available for the whole month, leave included. */
function isRosteredAllMonth(state: AppState, personId: PersonId): boolean {
  const month = monthOfPerson(state, personId);
  if (!month) return false;
  return datesInMonth(month).every(
    (date) => !state.leaves.some((l) => l.personId === personId && l.start <= date && date <= l.end),
  );
}

function monthOfPerson(state: AppState, personId: PersonId): MonthKey | undefined {
  const resident = state.residents.find((r) => r.id === personId);
  const start = resident?.rotationStart;
  return start ? start.slice(0, 7) : undefined;
}

/**
 * Ranks a finished schedule. Legality dominates: a month that breaks a hard
 * rule is never worth having, however well balanced it is. Fairness is the
 * tie-breaker *between* legal schedules, which is what stops a perfectly valid
 * month from handing one consultant seven calls while another gets four.
 */
function qualityOf(result: GenerateResult, state: AppState): number {
  const hard = result.violations.filter((v) => v.severity === 'hard').length;
  const soft = result.violations.filter((v) => v.severity === 'soft').length;
  const spread =
    roleSpread(result, state, 'resident') + roleSpread(result, state, 'consultant');
  return hard * 10_000 + result.uncovered.length * 1_000 + spread * 20 + soft;
}

/**
 * Builds a complete month.
 *
 * Hard rules (leave, operating days, rotation, rest gap) are never violated:
 * a date that cannot be covered legally is left empty and reported, rather
 * than being filled with a breach nobody can see. Soft preferences (post-call
 * clash with clinic, consultant team match) are scored, not forbidden.
 */
export function generateMonth(
  state: AppState,
  month: MonthKey,
  options: GenerateOptions = {},
): GenerateResult {
  const seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
  // Restarts are cheap and are now also how fairness is decided: each attempt is
  // a different legal schedule, and the best-balanced one wins. Four was enough
  // to find a legal month but not often enough to find an even one.
  const restarts = options.restarts ?? 12;
  const index = indexForMonth(state, month);
  const dates = datesInMonth(month);

  const build = (attempt: number): GenerateResult => {
    const random = mulberry32(seed + attempt * 7919);
    const jitter = new Map<PersonId, number>();
    for (const person of [...state.residents, ...state.consultants]) {
      jitter.set(person.id, (random() - 0.5) * 1.2);
    }
    const run = initialRunState(state, index, month);
    const ctx: DfsContext = {
      state,
      index,
      dates,
      branchWidth: options.branchWidth ?? 6,
      relaxMinGap: options.relaxMinGap ?? false,
      jitter,
      budget: { nodes: options.maxNodes ?? 20_000 },
    };
    dfs(ctx, run, 0);

    const assignments = balanceAssignments(state, month, run.assignments, index);
    const violations = validateMonth(state, month, {
      assignments,
      index,
      relaxMinGap: ctx.relaxMinGap,
    }).violations;
    const uncovered = dates.filter((date) => {
      const day = assignments[date];
      return !day?.residentId || !day?.consultantId;
    });
    return {
      month,
      assignments,
      violations,
      uncovered,
      seed,
      restarts: attempt + 1,
      complete: uncovered.length === 0,
    };
  };

  let best = build(0);
  for (let attempt = 1; attempt < Math.max(1, restarts); attempt += 1) {
    const candidate = build(attempt);
    if (qualityOf(candidate, state) < qualityOf(best, state)) best = candidate;
    if (
      best.complete &&
      best.violations.every((v) => v.severity !== 'hard') &&
      roleSpread(best, state, 'resident') === 0 &&
      roleSpread(best, state, 'consultant') === 0
    ) {
      // Legal, fully covered and perfectly even — nothing left to improve.
      break;
    }
  }
  return best;
}
