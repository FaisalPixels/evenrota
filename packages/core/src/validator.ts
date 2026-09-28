import { datesInMonth, type ISODate, type MonthKey } from './dates';
import { buildIndex, indexForMonth, type RotaIndex } from './calendar';
import {
  evaluateDateCoverage,
  evaluatePersonOnDate,
  evaluateTeamMatch,
  type CheckOptions,
  type Role,
} from './rules';
import type { AppState, AssignmentMap, PersonId, RuleId, Violation } from './types';

export interface ValidationResult {
  violations: Violation[];
  byDate: Record<ISODate, Violation[]>;
  hardCount: number;
  softCount: number;
  byRule: Partial<Record<RuleId, number>>;
}

function emptyResult(): ValidationResult {
  return { violations: [], byDate: {}, hardCount: 0, softCount: 0, byRule: {} };
}

export interface ValidateOptions extends CheckOptions {
  /** Validate a candidate map instead of the stored month (used by previews). */
  assignments?: AssignmentMap;
  index?: RotaIndex;
}

/**
 * Runs the whole rule catalogue over one month. This is the single source of
 * truth for "is this rota legal" — the generator, the badges in the calendar
 * and the export warnings all come from here.
 */
export function validateMonth(
  state: AppState,
  month: MonthKey,
  options: ValidateOptions = {},
): ValidationResult {
  const index = options.index ?? indexForMonth(state, month);
  const assignments = options.assignments ?? state.months[month]?.assignments ?? {};
  const result = emptyResult();
  const checkOptions: CheckOptions = { relaxMinGap: options.relaxMinGap };

  // The month under validation is judged on its own assignments, nothing else.
  // Both history and the saved month record can still hold the *previous*
  // version of this month, and the rest-gap rule reads both — left in, they
  // invent conflicts that do not exist in the rota being checked. The
  // assignments under test are folded into history by the rule evaluator, so
  // clearing the saved copy here loses nothing.
  const scopedState: AppState = {
    ...state,
    history: state.history.filter((record) => record.date.slice(0, 7) !== month),
    months: {
      ...state.months,
      [month]: { month, assignments: {}, publishedAt: null, isRevised: false },
    },
  };

  for (const date of datesInMonth(month)) {
    const day = assignments[date] ?? {};
    const found: Violation[] = [
      ...evaluateDateCoverage(index, assignments, date),
      ...(day.residentId
        ? evaluatePersonOnDate({
            state: scopedState,
            index,
            assignments,
            personId: day.residentId,
            date,
            role: 'resident',
            options: checkOptions,
          })
        : []),
      ...(day.consultantId
        ? evaluatePersonOnDate({
            state: scopedState,
            index,
            assignments,
            personId: day.consultantId,
            date,
            role: 'consultant',
            options: checkOptions,
          })
        : []),
      ...evaluateTeamMatch(index, assignments, date),
    ];

    if (found.length === 0) continue;
    result.violations.push(...found);
    result.byDate[date] = [...(result.byDate[date] ?? []), ...found];
    for (const v of found) {
      if (v.severity === 'hard') result.hardCount += 1;
      else result.softCount += 1;
      result.byRule[v.ruleId] = (result.byRule[v.ruleId] ?? 0) + 1;
    }
  }

  result.violations.sort((a, b) => (a.date === b.date ? a.ruleId.localeCompare(b.ruleId) : a.date.localeCompare(b.date)));
  return result;
}

/**
 * What would go wrong if `personId` took the call on `date`? Used by the
 * calendar to grey out impossible choices and by the swap recorder.
 */
export function previewAssignment(
  state: AppState,
  month: MonthKey,
  date: ISODate,
  personId: PersonId,
  role: Role,
): Violation[] {
  const index = indexForMonth(state, month);
  const assignments = { ...(state.months[month]?.assignments ?? {}) };
  const key = role === 'resident' ? 'residentId' : 'consultantId';
  // Ignore the person's own current call on this date; we are replacing it.
  assignments[date] = { ...(assignments[date] ?? {}), [key]: undefined };
  return evaluatePersonOnDate({ state, index, assignments, personId, date, role, options: {} });
}

export function validateAllMonths(state: AppState): Record<MonthKey, ValidationResult> {
  const months = Object.keys(state.months).sort();
  const dates = months.flatMap((month) => datesInMonth(month));
  if (dates.length === 0) return {};
  const sorted = [...dates].sort();
  const index = buildIndex(state, { start: sorted[0]!, end: sorted[sorted.length - 1]! });
  return Object.fromEntries(
    months.map((month) => [month, validateMonth(state, month, { index })]),
  );
}
