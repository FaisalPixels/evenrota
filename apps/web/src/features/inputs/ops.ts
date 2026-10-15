/**
 * Monthly-inputs edits as pure operations (plan 209w, DECISIONS §44). Every
 * rule that changes a department's Leave, Day-off Requests, Preferences,
 * Holidays or deadlines lives here, so the web screens and the Apple core
 * run one implementation and write identical records: the same values, the
 * same omitted fields and the same key order (the 206w pattern, applied to
 * the inputs).
 *
 * Record operations take `(record, input, deps)` and return a result holding
 * a new DepartmentRecord; nothing is mutated. View operations return
 * structured data, never words — labels stay in the screens. `deps` supplies
 * new ids, the current instant (`now`, the ISO timestamp a Day-off Request
 * stores as `createdAt`) and today's local date, so callers (and tests)
 * decide where those come from.
 *
 * `dayOffUnfillable` is the only async operation: the validator is injected,
 * so the web passes the engine client and the Apple core passes `validateRota`
 * over the same inputs.
 *
 * `requests.ts`, `holidays.ts`, `leaveBalance.ts`, `months.ts` and
 * `monthRecord.ts` stay as the modules both sides import; this module
 * composes them.
 */
import { diffDays, monthDates, monthOf } from '@rota/engine';
import type { Holiday, ISODate, MonthKey, ValidateInput, ValidationResult, Weekday } from '@rota/engine';
import { presetLeaveEntitlements } from '../../state/factory';
import { monthInput } from '../../state/selectors';
import type { DayOffRequestRecord, DepartmentRecord, LeaveEntitlement, LeaveRecord, MonthRecord, PreferenceRecord } from '../../state/types';
import { asciiDigits } from '../../import/names';
import { isValidDate, rangeErrors, type RangeErrors } from '../../lib/validDates';
import { deleteHolidayAt, estimateKey, replaceHolidayAt } from './holidays';
import { leaveBalances, residentDoctors } from './leaveBalance';
import type { LeaveBalanceRow } from './leaveBalance';
import { withMonthRecord } from './monthRecord';
import { canApprove, newlyUnfillableSlots } from './requests';
import type { UnfillableSlot } from './requests';

export interface InputsOpDeps {
  /** A new, unique id (the web passes crypto.randomUUID). */
  newId(): string;
  /** The current instant as an ISO timestamp (a Day-off Request's `createdAt`). */
  now(): string;
  /** Today on the Scheduler's own clock, as YYYY-MM-DD. */
  today(): ISODate;
}

// ── Leave ─────────────────────────────────────────────────────────────────

/** The Leave types the screens offer, in the order the type list shows. */
export const LEAVE_TYPES = ['annual', 'eid', 'conference', 'emergency', 'sick', 'maternity', 'other'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

/** A Leave form draft as the screens hold it: strings for the date inputs. */
export interface LeaveDraftInput {
  /** The Leave being edited, or null for a new one. */
  id: string | null;
  doctorId: string;
  type: string;
  from: string;
  to: string;
}

/** One row of the Leave list: the stored Leave plus what the row shows. */
export interface LeaveRow {
  id: string;
  doctorId: string;
  doctorName: string;
  /** The stored type, 'other' when the record has none. */
  type: string;
  from: string;
  to: string;
  /** Calendar days from `from` to `to`; null when the dates are not real dates (rendered '—'). */
  days: number | null;
  /** True when either stored date is not a real calendar date: listed in every month, never reaching the engine. */
  invalid: boolean;
}

/** The Leaves overlapping `month`, plus every stored Leave whose dates are not real dates, so it can always be found and deleted. */
export function overlappingLeaves(record: DepartmentRecord, month: MonthKey): LeaveRow[] {
  const dept = record.department;
  const days = monthDates(month);
  const monthStart = days[0]!;
  const monthEnd = days[days.length - 1]!;
  const validRange = (from: string, to: string) => isValidDate(from) && isValidDate(to);
  return record.leaves
    .filter((l) => !validRange(l.from, l.to) || (l.from <= monthEnd && l.to >= monthStart))
    .map((l) => ({
      id: l.id,
      doctorId: l.doctorId,
      doctorName: dept.doctors.find((d) => d.id === l.doctorId)?.name ?? l.doctorId,
      type: l.type ?? 'other',
      from: l.from,
      to: l.to,
      days: validRange(l.from, l.to) ? diffDays(l.from, l.to) + 1 : null,
      invalid: !validRange(l.from, l.to),
    }));
}

/** A fresh add-form draft: the month's own span, so a one-field save covers the whole month. */
export function emptyLeaveDraft(doctorId: string, month: MonthKey): LeaveDraftInput {
  const days = monthDates(month);
  return { id: null, doctorId, type: 'annual', from: days[0]!, to: days[days.length - 1]! };
}

/** The from-field rule: `to` follows a `from` moved past it; anything else leaves `to` alone. */
export function applyLeaveFrom(draft: LeaveDraftInput, from: string): LeaveDraftInput {
  return { ...draft, from, to: isValidDate(from) && from > draft.to ? from : draft.to };
}

export type UpsertLeaveResult =
  | { ok: true; record: DepartmentRecord }
  | { ok: false; errors: RangeErrors };

/**
 * The Leave form's save: refuses the dates the screen refuses (`rangeErrors`,
 * which the screen then shows) and a draft with no doctor chosen (empty
 * errors — the screen shows nothing for that today); otherwise replaces the
 * Leave with the draft's id, or appends a new one.
 */
export function upsertLeave(record: DepartmentRecord, input: { draft: LeaveDraftInput }, deps: InputsOpDeps): UpsertLeaveResult {
  const { draft } = input;
  const errors = rangeErrors(draft.from, draft.to);
  if (!draft.doctorId || errors.from || errors.to) return { ok: false, errors };
  const saved: LeaveRecord = {
    id: draft.id ?? deps.newId(),
    doctorId: draft.doctorId,
    from: draft.from,
    to: draft.to,
    type: draft.type,
  };
  return {
    ok: true,
    record: {
      ...record,
      leaves: draft.id ? record.leaves.map((l) => (l.id === saved.id ? saved : l)) : [...record.leaves, saved],
    },
  };
}

/** Removes one Leave by id; the others keep their places. */
export function removeLeave(record: DepartmentRecord, input: { id: string }, _deps: InputsOpDeps): DepartmentRecord {
  return { ...record, leaves: record.leaves.filter((l) => l.id !== input.id) };
}

/**
 * Balances with the draft Leave applied, so the warning reflects the save
 * the user is about to make; [] while the draft could not save (no doctor,
 * or the dates refuse). A warning, never a block.
 */
export function previewLeaveBalances(record: DepartmentRecord, draft: LeaveDraftInput): LeaveBalanceRow[] {
  const errors = rangeErrors(draft.from, draft.to);
  if (!draft.doctorId || errors.from || errors.to) return [];
  const preview: DepartmentRecord = {
    ...record,
    leaves: [
      ...record.leaves.filter((l) => l.id !== draft.id),
      { id: draft.id ?? 'draft', doctorId: draft.doctorId, from: draft.from, to: draft.to, type: draft.type },
    ],
  };
  return leaveBalances(preview, draft.doctorId, draft.from);
}

/** The Balances sub-view's rows: every resident's per-type balances, with names, in resident order. */
export function balancesRows(record: DepartmentRecord, month: MonthKey): (LeaveBalanceRow & { doctor: string | undefined })[] {
  return residentDoctors(record.department).flatMap((doc) =>
    leaveBalances(record, doc.id, `${month}-01`).map((r) => ({ doctor: doc.name as string | undefined, ...r })),
  );
}

/** One editable entitlement field per type ('other' is not an entitlement). */
export interface EntitlementField {
  type: LeaveType;
  days: number;
  /** The Preset's citation, or '' once the department edited the value. */
  source: string;
}

/** The editable entitlement fields, from the record or — for a document saved before they were stored — its Preset. */
export function entitlementsFields(record: DepartmentRecord): EntitlementField[] {
  const entitlements = record.leaveEntitlements ?? presetLeaveEntitlements(record.presetId);
  return LEAVE_TYPES.filter((ty) => ty !== 'other').map((ty) => {
    const found = entitlements.find((e) => e.type === ty);
    return { type: ty, days: found?.days ?? 0, source: found?.source ?? '' };
  });
}

export type SetLeaveEntitlementResult =
  | { ok: true; record: DepartmentRecord }
  | { ok: false; reason: 'unreadable' };

/**
 * The entitlement field's commit. Empty text keeps the current value (and
 * still reports ok, so the screen resets its draft); unreadable or negative
 * text is refused and the record does not move; a readable value replaces
 * the type's row (source '', "set by the department"). A value equal to the
 * current one returns the same record, so callers skip a no-op write.
 */
export function setLeaveEntitlement(
  record: DepartmentRecord,
  input: { type: string; raw: string },
  _deps: InputsOpDeps,
): SetLeaveEntitlementResult {
  const entitlements = record.leaveEntitlements ?? presetLeaveEntitlements(record.presetId);
  const days = entitlements.find((e) => e.type === input.type)?.days ?? 0;
  const trimmed = asciiDigits(input.raw).trim();
  if (trimmed !== '') {
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0) return { ok: false, reason: 'unreadable' };
    if (parsed !== days) {
      const next: LeaveEntitlement = { type: input.type, days: parsed, source: '' };
      return {
        ok: true,
        record: {
          ...record,
          leaveEntitlements: entitlements.some((e) => e.type === input.type)
            ? entitlements.map((e) => (e.type === input.type ? next : e))
            : [...entitlements, next],
        },
      };
    }
  }
  return { ok: true, record };
}

// ── Day-off Requests ──────────────────────────────────────────────────────

/** The month's requests: this month's dates only, sorted by date, then by when each was made. */
export function monthRequests(record: DepartmentRecord, month: MonthKey): DayOffRequestRecord[] {
  return record.dayOffRequests
    .filter((r) => monthOf(r.date) === month)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1));
}

/**
 * Adds a Day-off Request as pending: the id and `createdAt` come from deps,
 * the note is trimmed, and an empty note is omitted from the JSON entirely.
 * A draft with no doctor or date adds nothing (the screen keeps the form).
 */
export function addDayOffRequest(
  record: DepartmentRecord,
  input: { doctorId: string; date: ISODate; note: string },
  deps: InputsOpDeps,
): DepartmentRecord {
  if (!input.doctorId || !input.date) return record;
  const request: DayOffRequestRecord = {
    id: deps.newId(),
    doctorId: input.doctorId,
    date: input.date,
    status: 'pending',
    note: input.note.trim() === '' ? undefined : input.note.trim(),
    createdAt: deps.now(),
  };
  return { ...record, dayOffRequests: [...record.dayOffRequests, request] };
}

export type SetRequestStatusResult =
  | { ok: true; record: DepartmentRecord }
  | { ok: false; reason: 'gone' | 'changed' | 'cap' };

/**
 * Sets one request's status. Without a snapshot it is the row button's
 * plain update (Decline, Reset). With a snapshot — the request as it was
 * when its approval check started — the update is applied only if the
 * stored request is still exactly that one: one deleted in the meantime
 * ('gone'), or whose status or dates changed ('changed'), is left alone
 * (plan 206y step 14). An approval additionally re-checks the monthly cap
 * against the record it is writing, so a second approval made while the
 * check ran cannot take a doctor over the cap ('cap', plan 209w edge case);
 * Decline and Reset never meet the cap.
 */
export function setRequestStatus(
  record: DepartmentRecord,
  input: { id: string; status: DayOffRequestRecord['status']; snapshot?: DayOffRequestRecord },
  _deps: InputsOpDeps,
): SetRequestStatusResult {
  const now = record.dayOffRequests.find((d) => d.id === input.id);
  if (!now) return { ok: false, reason: 'gone' };
  const { snapshot } = input;
  if (snapshot && (now.status !== snapshot.status || now.date !== snapshot.date)) return { ok: false, reason: 'changed' };
  if (input.status === 'approved') {
    const gate = canApprove(record, now);
    if (!gate.ok) return { ok: false, reason: 'cap' };
  }
  return {
    ok: true,
    record: { ...record, dayOffRequests: record.dayOffRequests.map((d) => (d.id === input.id ? { ...d, status: input.status } : d)) },
  };
}

/** Removes one request by id. */
export function removeDayOffRequest(record: DepartmentRecord, input: { id: string }, _deps: InputsOpDeps): DepartmentRecord {
  return { ...record, dayOffRequests: record.dayOffRequests.filter((d) => d.id !== input.id) };
}

/** The two engine inputs of the unfillable check: the department as stored, and with this request approved. */
export interface DayOffValidateInputs {
  baseline: ValidateInput;
  proposed: ValidateInput;
}

/**
 * The department validated twice with no Calls: once as stored (`baseline`),
 * once with every request matching this doctor and date approved
 * (`proposed`). Both keep `calls: []`, so the comparison sees only the
 * approval's effect on candidates.
 */
export function buildDayOffValidateInputs(
  record: DepartmentRecord,
  month: MonthKey,
  request: DayOffRequestRecord,
): DayOffValidateInputs {
  const base = monthInput(record, month);
  const baseline = { ...base, calls: [] };
  const proposed = {
    ...base,
    calls: [],
    dayOffRequests: (base.dayOffRequests ?? []).map((d) =>
      d.doctorId === request.doctorId && d.date === request.date ? { ...d, status: 'approved' as const } : d,
    ),
  };
  return { baseline, proposed };
}

/**
 * The Slots on the request's date that approving it would make impossible to
 * fill. The validator is injected (the web passes the engine client; the
 * Apple core and Node pass `validateRota`), so this is the only async
 * operation: it builds both inputs, awaits `validate` on each, and compares
 * the results with `newlyUnfillableSlots`.
 */
export function dayOffUnfillable(
  record: DepartmentRecord,
  month: MonthKey,
  request: DayOffRequestRecord,
  validate: (input: ValidateInput) => Promise<ValidationResult>,
): Promise<UnfillableSlot[]> {
  const { baseline, proposed } = buildDayOffValidateInputs(record, month, request);
  // Declared without `async` so the export spells exactly the name plan 209's
  // drift check asserts ("export function dayOffUnfillable").
  return Promise.all([validate(baseline), validate(proposed)]).then(([before, after]) =>
    newlyUnfillableSlots(before, after, request.date),
  );
}

// ── Preferences ───────────────────────────────────────────────────────────

/** The kinds of Preference, as the screens and the record spell them. */
export type PreferenceKind = 'want-date' | 'avoid-date' | 'avoid-weekday' | 'want-slot' | 'avoid-slot';

/** A Preference form draft as the screens hold it: both value fields, used per kind. */
export interface PreferenceDraftInput {
  /** The Preference being edited, or null for a new one. */
  id: string | null;
  doctorId: string;
  kind: PreferenceKind;
  slotId?: string;
  date: string;
  weekday: Weekday;
  /** Light 1, Normal 2, Strong 3. */
  weight: 1 | 2 | 3;
}

export type UpsertPreferenceResult =
  | { ok: true; record: DepartmentRecord }
  | { ok: false; errors: { date?: 'invalid'; slot?: 'invalid' } };

/**
 * The Preference form's save: the kind decides the record's shape — a date
 * for the two date kinds, a weekday for avoid-weekday, never both — and the
 * base keys come first (id, doctorId, weight). A date kind with a date that
 * is not a real calendar date is refused, as the screen refuses it.
 */
export function upsertPreference(
  record: DepartmentRecord,
  input: { draft: PreferenceDraftInput },
  deps: InputsOpDeps,
): UpsertPreferenceResult {
  const { draft } = input;
  const perSlot = draft.kind === 'want-slot' || draft.kind === 'avoid-slot';
  if (perSlot && !record.department.slots.some(slot => slot.id === draft.slotId)) return {ok:false,errors:{slot:'invalid'}};
  const invalidDate = !perSlot && draft.kind !== 'avoid-weekday' && !isValidDate(draft.date);
  if (!draft.doctorId || invalidDate) return { ok: false, errors: invalidDate ? { date: 'invalid' } : {} };
  const base = { id: draft.id ?? deps.newId(), doctorId: draft.doctorId, weight: draft.weight };
  const saved: PreferenceRecord =
    perSlot ? {...base, kind: draft.kind as 'want-slot' | 'avoid-slot', slotId: draft.slotId!} : draft.kind === 'want-date'
      ? { ...base, kind: 'want-date', date: draft.date }
      : draft.kind === 'avoid-date'
        ? { ...base, kind: 'avoid-date', date: draft.date }
        : { ...base, kind: 'avoid-weekday', weekday: draft.weekday };
  return {
    ok: true,
    record: {
      ...record,
      preferences: draft.id ? record.preferences.map((p) => (p.id === saved.id ? saved : p)) : [...record.preferences, saved],
    },
  };
}

/** Removes one Preference by id. */
export function removePreference(record: DepartmentRecord, input: { id: string }, _deps: InputsOpDeps): DepartmentRecord {
  return { ...record, preferences: record.preferences.filter((p) => p.id !== input.id) };
}

/** One row of the Preferences list: the stored Preference plus what the row shows. */
export interface PreferenceRow {
  id: string;
  doctorId: string;
  doctorName: string;
  kind: PreferenceKind;
  slotId?: string;
  slotName?: string;
  /** The stored date, for the two date kinds; null for avoid-weekday. */
  date: string | null;
  /** The stored weekday, for avoid-weekday; null for the date kinds. */
  weekday: number | null;
  /** Light 1, Normal 2, Strong 3; a stored weight of none is Normal. */
  weight: 1 | 2 | 3;
  /** True when the stored value cannot be shown (a blank date, an out-of-range weekday). */
  invalid: boolean;
}

/** The list rows, in stored order: structured data; the screen formats the date and weekday. */
export function preferenceRows(record: DepartmentRecord): PreferenceRow[] {
  const dept = record.department;
  return record.preferences.map((p) => {
    const avoidWeekday = p.kind === 'avoid-weekday';
    const perSlot = p.kind === 'want-slot' || p.kind === 'avoid-slot';
    const slot = perSlot ? dept.slots.find(slot => slot.id === p.slotId) : undefined;
    return {
      id: p.id,
      doctorId: p.doctorId,
      doctorName: dept.doctors.find((d) => d.id === p.doctorId)?.name ?? p.doctorId,
      kind: p.kind,
      ...(perSlot ? {slotId:p.slotId, slotName:slot?.name ?? p.slotId} : {}),
      date: 'date' in p ? p.date : null,
      weekday: avoidWeekday ? p.weekday : null,
      weight: (p.weight ?? 2) as 1 | 2 | 3,
      invalid: perSlot ? !slot : avoidWeekday ? !(Number.isInteger(p.weekday) && p.weekday >= 0 && p.weekday <= 6) : !isValidDate('date' in p ? p.date : null),
    };
  });
}

// ── Holidays ──────────────────────────────────────────────────────────────

export type UpsertHolidayResult =
  | { ok: true; record: DepartmentRecord }
  | { ok: false };

/**
 * The Holiday form's own refusal, shared by add and edit: a blank name or
 * date, or a from past its to, saves nothing. The screen keeps the form
 * open, silently, exactly as it does today.
 */
function holidayRefused(name: string, from: string, to: string): boolean {
  return name.trim() === '' || from === '' || to === '' || from > to;
}

/** Appends a Holiday (name trimmed). Holidays have no id: they are named periods, compared across years. */
export function addHoliday(
  record: DepartmentRecord,
  input: { name: string; from: ISODate; to: ISODate },
  _deps: InputsOpDeps,
): UpsertHolidayResult {
  if (holidayRefused(input.name, input.from, input.to)) return { ok: false };
  const next: Holiday = { name: input.name.trim(), from: input.from, to: input.to };
  return { ok: true, record: { ...record, department: { ...record.department, holidays: [...record.department.holidays, next] } } };
}

/**
 * Saves the Holiday-form edit. The row the user edited is resolved by its
 * list index while that index still holds the Holiday as it was when Edit
 * was pressed (two identical Holidays are two rows — plan 206y step 17).
 * When the index no longer holds it, the rows before the index decide: if
 * they changed, the list shifted and the name and start find the row
 * instead (plan 018c finding 15); if they are exactly as they were, the
 * edited row itself was deleted or overwritten while the form was open,
 * and it stays deleted — an identical twin is never edited in its place
 * (plan 209w edge case). `replaceHolidayAt` maintains the estimate keys.
 */
export function editHolidayAt(
  record: DepartmentRecord,
  input: { original: Holiday; index: number; prefix: Holiday[]; name: string; from: ISODate; to: ISODate },
  _deps: InputsOpDeps,
): UpsertHolidayResult {
  if (holidayRefused(input.name, input.from, input.to)) return { ok: false };
  const next: Holiday = { name: input.name.trim(), from: input.from, to: input.to };
  const holidays = record.department.holidays;
  const same = (a: Holiday | undefined, b: Holiday) => !!a && a.name === b.name && a.from === b.from && a.to === b.to;
  if (same(holidays[input.index], input.original)) return { ok: true, record: replaceHolidayAt(record, input.index, next) };
  // Rows deleted while the form was open shift the index: fall back to the
  // identity, but only when the list really shifted — the rows before the
  // index changed. Otherwise the edited row is gone, and gone means gone.
  const shifted = input.prefix.some((h, i) => !same(holidays[i], h));
  if (shifted) {
    const target = holidays.findIndex((h) => h.name === input.original.name && h.from === input.original.from);
    if (target >= 0) return { ok: true, record: replaceHolidayAt(record, target, next) };
  }
  return { ok: true, record };
}

/**
 * Deletes the Holiday the screen's row shows — the first with its name and
 * start date — together with its `${name}|${from}` estimate key, if any.
 */
export function removeHolidayAt(
  record: DepartmentRecord,
  input: { name: string; from: ISODate },
  _deps: InputsOpDeps,
): DepartmentRecord {
  const index = record.department.holidays.findIndex((h) => h.name === input.name && h.from === input.from);
  return index < 0 ? record : deleteHolidayAt(record, index);
}

/** One row of the Holidays list: the Holiday, its stored-list index, and whether its dates are an estimate. */
export interface HolidayRow {
  holiday: Holiday;
  /** The row's index in the stored list: what an edit refers to, and twins' only difference. */
  index: number;
  /** True when the dates came from the Umm al-Qura calendar (the "Estimated" badge). */
  estimated: boolean;
}

/** The list rows sorted by start date, with each row's stored index and estimated flag. */
export function holidayRows(record: DepartmentRecord): HolidayRow[] {
  return record.department.holidays
    .map((holiday, index) => ({ holiday, index, estimated: !!record.estimatedHolidays[estimateKey(holiday.name, holiday.from)] }))
    .sort((a, b) => (a.holiday.from < b.holiday.from ? -1 : 1));
}

// ── Deadlines ─────────────────────────────────────────────────────────────

/** One of the month's two deadlines. */
export type DeadlineField = 'requestDeadline' | 'dueDate';

/**
 * Sets (or, with undefined, clears) one deadline of one month. Clearing
 * removes the field entirely — never an empty string — and the month's
 * record is created on first save, as `withMonthRecord` does.
 */
export function setDeadline(
  record: DepartmentRecord,
  input: { month: MonthKey; field: DeadlineField; value: ISODate | undefined },
  _deps: InputsOpDeps,
): DepartmentRecord {
  return withMonthRecord(record, input.month, (m) => {
    const next: MonthRecord = { ...m };
    if (input.value === undefined) delete next[input.field];
    else next[input.field] = input.value;
    return next;
  });
}

export type SetRequestCapResult =
  | { ok: true; record: DepartmentRecord }
  | { ok: false };

/**
 * The cap field's commit: empty text means no cap (null, which never
 * blocks); a whole number in ASCII or either Arabic digit family saves — 0
 * stays 0, blocking every approval — and unreadable or negative text is
 * refused, the record untouched.
 */
export function setRequestCap(record: DepartmentRecord, input: { raw: string }, _deps: InputsOpDeps): SetRequestCapResult {
  const typed = asciiDigits(input.raw).trim();
  if (typed === '') return { ok: true, record: { ...record, requestCapPerMonth: null } };
  const parsed = Number(typed);
  if (Number.isInteger(parsed) && parsed >= 0) return { ok: true, record: { ...record, requestCapPerMonth: parsed } };
  return { ok: false };
}

/** A deadline's countdown: the days and the colour variant; the words stay in the screen. */
export interface DeadlineCountdownParts {
  /** Calendar days from today to the deadline: 0 on the day, negative once passed. */
  days: number;
  /** Hard once passed, strict from three days out, muted beyond. */
  variant: 'hard' | 'strict' | 'muted';
}

/**
 * Countdown for a deadline on an ISO calendar day. The difference is
 * calendar days on ISO strings (the engine's diffDays), so the host time
 * zone cannot shift it.
 */
export function deadlineCountdown(deadline: ISODate, today: ISODate): DeadlineCountdownParts {
  const days = diffDays(today, deadline);
  return { days, variant: days < 0 ? 'hard' : days <= 3 ? 'strict' : 'muted' };
}
