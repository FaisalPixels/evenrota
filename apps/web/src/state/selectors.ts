/**
 * Read-only views over a DepartmentRecord: what counts as "this month's
 * Calls", how a Revision is labelled, and the engine input for a month.
 * Used by the rota editor, fairness, exports and comparison.
 */
import { addDays, slotPresence, slotTier } from '@rota/engine';
import type { Call, ISODate, MonthInput, MonthKey, Slot } from '@rota/engine';
import { t } from '../i18n';
import { validCalls, validDated, validHolidays, validLeaves, validPreferences } from '../lib/validDates';
import type { DepartmentRecord, MonthRecord } from './types';

/** The Calls that count for a month: the latest Revision if published, else the Draft. */
export function latestCalls(m: MonthRecord | undefined): Call[] {
  if (!m) return [];
  if (m.revisions.length > 0) return m.revisions[m.revisions.length - 1]!.calls;
  return m.draft;
}

export function isPublished(m: MonthRecord | undefined): boolean {
  return !!m && m.revisions.length > 0;
}

/** "1st", "2nd", "3rd", "4th"… "11th", "12th", "13th"… "21st"… (English only; see revisionLabel). */
function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** English ordinal label for a Revision number: 0 → "Published", 1 → "1st revise", 2 → "2nd revise", 3 → "3rd revise", 4 → "4th revise", 11 → "11th revise", 21 → "21st revise". */
export function revisionLabel(n: number): string {
  if (n === 0) return t('revision.published');
  return t('revision.revise', { ordinal: ordinal(n) });
}

/**
 * Everything the engine needs for `month`: this department, its Leave,
 * approved-or-not Day-off Requests, Preferences, Opening Balance totals,
 * holiday history, and as history every Call before the month —
 * record.history plus latestCalls() of each earlier month. Nothing with a
 * blank or impossible date ever reaches the engine (plan 018c finding 2).
 */
export function monthInput(r: DepartmentRecord, month: MonthKey): MonthInput {
  const priorMonthsAscending = Object.values(r.months)
    .filter((m) => m.month < month)
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  const priorCalls = priorMonthsAscending.flatMap((m) => latestCalls(m));
  const holidays = validHolidays(r.department.holidays);

  return {
    department: holidays === r.department.holidays ? r.department : { ...r.department, holidays },
    month,
    leaves: validLeaves(r.leaves).map((l) => ({ doctorId: l.doctorId, from: l.from, to: l.to, type: l.type })),
    dayOffRequests: validDated(r.dayOffRequests).map((d) => ({ doctorId: d.doctorId, date: d.date, status: d.status })),
    preferences: validPreferences(r.preferences).map((p) => stripId(p)),
    history: validCalls([...r.history, ...priorCalls]),
    openingTotals: r.openingTotals,
    openingTotalsThrough: openingTotalsThrough(r),
    holidayHistory: r.holidayHistory,
  };
}

/**
 * The last date the Opening Balance totals cover: the day before the first
 * month scheduled in the app. The engine counts the history Calls up to it
 * once, inside the totals (plan 018c finding 10).
 */
function openingTotalsThrough(r: DepartmentRecord): ISODate | undefined {
  if (!r.firstMonth || !/^\d{4}-\d{2}$/.test(r.firstMonth)) return undefined;
  return addDays(`${r.firstMonth}-01`, -1);
}

/** Distributes over a union (unlike a plain Omit<T, 'id'>), so a discriminated union such as Preference keeps its per-variant fields. */
type WithoutId<T> = T extends { id: string } ? Omit<T, 'id'> : never;

function stripId<T extends { id: string }>(withId: T): WithoutId<T> {
  const rest = { ...withId };
  delete (rest as { id?: string }).id;
  return rest as unknown as WithoutId<T>;
}

// ── Call-type identity display (plan 220b, Contract 6) ───────────────────

/**
 * The Slot's non-default identity as full words, plain text only: nothing
 * for an in-house primary, otherwise e.g. "home" or "backup for Day".
 * The same words travel to the grid headers, the cell aria labels, the
 * Slots summary, the panel and the exports.
 */
export function slotIdentityParts(slot: Slot, all: Slot[]): string[] {
  const parts: string[] = [];
  if (slotPresence(slot) === 'home') parts.push(t('slot.identity.home'));
  const tier = slotTier(slot);
  if (tier !== 'primary') {
    const primary = slot.primarySlotId === undefined ? undefined : all.find((s) => s.id === slot.primarySlotId);
    parts.push(primary ? t(`slot.identity.${tier}For`, { slot: primary.name }) : t(`slot.identity.${tier}`));
  }
  return parts;
}

/** The Slot's name with its plain-text identity suffix, e.g. "Night · home, backup for Day". */
export function slotDisplayName(slot: Slot, all: Slot[]): string {
  const parts = slotIdentityParts(slot, all);
  return parts.length === 0 ? slot.name : `${slot.name} · ${parts.join(', ')}`;
}

/**
 * The plain-text legend under the grid and in the export headers: one entry
 * per Slot with a non-default identity, then the abbreviations a printed
 * rota uses (HC home call, PC post-call, NF night float; REPORT line 65).
 * Empty when every Slot is an in-house primary.
 */
export function slotLegend(all: Slot[]): string[] {
  const entries = all.flatMap((slot) => {
    const parts = slotIdentityParts(slot, all);
    return parts.length === 0 ? [] : [`${slot.name}: ${parts.join(', ')}`];
  });
  return entries.length === 0 ? [] : [...entries, t('slot.legend.abbrev')];
}
