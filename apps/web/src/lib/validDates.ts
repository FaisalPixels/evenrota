/**
 * Calendar-date validity for monthly inputs (plan 018c, finding 2). A Leave,
 * Day-off Request, Preference or Holiday with a blank or impossible date must
 * never reach the engine — a Leave with `from: ''` would otherwise read as Hard
 * Leave from the beginning of time — and must never crash the screen that
 * lists it. One definition, shared by the forms, the lists, loading
 * (`state/persistence.ts`) and the engine input (`state/selectors.ts`).
 */
import { formatShortDate, isISODate } from '@rota/engine';
import type { Call, Holiday, ISODate, Leave, Preference } from '@rota/engine';

/** A real `YYYY-MM-DD` calendar date (not blank, not 2026-02-30). */
export function isValidDate(value: unknown): value is ISODate {
  return typeof value === 'string' && isISODate(value);
}

/** The short form ("14 May"), or null for a date that is not a real calendar date. */
export function shortDateOrNull(value: unknown): string | null {
  return isValidDate(value) ? formatShortDate(value) : null;
}

/** Why a From–To pair cannot be saved, per field; empty when both are fine. */
export interface RangeErrors {
  from?: 'invalid';
  to?: 'invalid' | 'beforeFrom';
}

export function rangeErrors(from: string, to: string): RangeErrors {
  const errors: RangeErrors = {};
  if (!isValidDate(from)) errors.from = 'invalid';
  if (!isValidDate(to)) errors.to = 'invalid';
  else if (!errors.from && from > to) errors.to = 'beforeFrom';
  return errors;
}

/** Both ends real dates; a reversed pair is put in order, anything else is null. */
function ordered<T extends { from: unknown; to: unknown }>(item: T): T | null {
  if (!isValidDate(item.from) || !isValidDate(item.to)) return null;
  return item.from <= item.to ? item : { ...item, from: item.to, to: item.from };
}

/** Keeps the same array when nothing changes, so callers keep their identities. */
function repairList<T>(list: readonly T[] | undefined, repair: (item: T) => T | null): T[] {
  const source = list ?? [];
  const out: T[] = [];
  let changed = list === undefined;
  for (const item of source) {
    const next = repair(item);
    if (next !== item) changed = true;
    if (next !== null) out.push(next);
  }
  return changed ? out : (source as T[]);
}

export function validLeaves<T extends Leave>(leaves: readonly T[] | undefined): T[] {
  return repairList(leaves, ordered);
}

export function validHolidays(holidays: readonly Holiday[] | undefined): Holiday[] {
  return repairList(holidays, ordered);
}

export function validDated<T extends { date: unknown }>(items: readonly T[] | undefined): T[] {
  return repairList(items, (item) => (isValidDate(item.date) ? item : null));
}

export function validCalls(calls: readonly Call[] | undefined): Call[] {
  return validDated(calls);
}

/** Date Preferences need a real date; weekday Preferences a weekday 0–6. */
export function validPreferences<T extends Preference>(preferences: readonly T[] | undefined): T[] {
  return repairList(preferences, (p) => {
    if (p.kind === 'want-slot' || p.kind === 'avoid-slot') return typeof p.slotId === 'string' && p.slotId.trim() !== '' ? p : null;
    if (p.kind === 'avoid-weekday') return Number.isInteger(p.weekday) && p.weekday >= 0 && p.weekday <= 6 ? p : null;
    return isValidDate(p.date) ? p : null;
  });
}
