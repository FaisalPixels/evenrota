/**
 * Duty hours and pro-rata fairness (plan 218): pure helpers for the
 * department's session lengths and each doctor's contracted fraction (FTE).
 * Nothing here reads the solver, the DOM or translations; the per-date
 * session hours themselves live in `sessionHoursOf` (context.ts), which has
 * the calendar facts it needs.
 */
import { datesBetween, type ISODate } from './dates';
import type { MonthContext } from './context';
import { sessionHoursOf } from './context';
import type { Doctor, Id } from './types';

/** Refuses anything that is not a finite number in [0, 24]: never clamps. */
export function sessionHoursProblem(value: number | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) return 'must be a number';
  if (value < 0) return 'cannot be negative';
  if (value > 24) return `cannot be more than 24 h (${value})`;
  return undefined;
}

/** Refuses anything that is not a finite number in (0, 1]: never clamps to 1. */
export function contractedFractionProblem(value: number | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) return 'must be a number';
  if (value <= 0) return 'must be more than 0';
  if (value > 1) return 'cannot be more than 1';
  return undefined;
}

/** The doctor's contracted fraction of full-time; absent means 1 (full-time). */
export function fteFactor(d: Pick<Doctor, 'contractedFraction'>): number {
  return d.contractedFraction ?? 1;
}

const rangeCache = new WeakMap<MonthContext, Map<string, number>>();

/** Session hours the doctor accrues on every date from `from` to `to`, inclusive. */
export function sessionHoursBetween(ctx: MonthContext, doctorId: Id, from: ISODate, to: ISODate, activeOnly = false): number {
  if (!ctx.dept.sessionHours) return 0;
  let cache = rangeCache.get(ctx);
  if (!cache) {
    cache = new Map();
    rangeCache.set(ctx, cache);
  }
  const key = `${doctorId}|${from}|${to}|${activeOnly}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const doctor = activeOnly ? ctx.doctorById.get(doctorId) : undefined;
  let total = 0;
  for (const d of datesBetween(from, to)) {
    if (!activeOnly || (doctor && ctx.isActive(doctor, d))) total += sessionHoursOf(ctx, doctorId, d);
  }
  cache.set(key, total);
  return total;
}
