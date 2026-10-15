/**
 * The monthly-inputs operations in the Evenrota core (plan 209, DECISIONS
 * §44). Swift collects input and shows results; every edit to a department's
 * Leave, Day-off Requests, Preferences, Holidays or deadlines is made here,
 * by the web's own shared operations
 * (apps/web/src/features/inputs/ops.ts, holidays.ts, months.ts), unchanged.
 *
 * This file only adapts them to the core's JSON protocol:
 *   - `deps` arrives as data: `ids`, the new ids Swift made; `today`, the
 *     device's local date; `now`, the current instant as an ISO timestamp
 *     (a Day-off Request's `createdAt`). Every reply says how many ids it
 *     used (`idsUsed`).
 *   - Record operations take the whole AppState and a department id, and
 *     return the new AppState as setup.ts does — one round trip carries
 *     both a refusal (`{ ok: false, … }`, the operation's own shape) and
 *     the applied state (`{ ok: true, state }`).
 *   - Read-only helpers return the web functions' own results, structured —
 *     never finished words, which stay in the String Catalogue (the 206b
 *     `callHoursEnd` split). Holiday *names* are the one exception: the
 *     engine's holiday equity compares them across years, so they come from
 *     the core verbatim.
 *
 * Hijri conversion stays here, in TypeScript: the Umm al-Qura calendar read
 * through Intl, never a second implementation in Foundation (plan 209's
 * first rule). The unfillable check is R2: `ops.dayOffUnfillable` with
 * `validateRota` injected — the validator runs in this worker, no solver.
 * apple/scripts/make-inputs-goldens.mts calls these same functions in Node,
 * which is how the parity goldens prove Apple and the web write the same
 * bytes.
 */
import { validateRota, WEEKDAY_NAMES, monthDates } from '@rota/engine';
import type { Id, ISODate, MonthKey, ValidateInput } from '@rota/engine';
import type { AppState, DayOffRequestRecord, DepartmentRecord } from '../../apps/web/src/state/types';
import { addSaudiHolidays, hijriParts as webHijriParts, saudiHolidays as webSaudiHolidays } from '../../apps/web/src/features/inputs/holidays';
import type { DatedHoliday } from '../../apps/web/src/features/inputs/holidays';
import * as ops from '../../apps/web/src/features/inputs/ops';
import type { InputsOpDeps, LeaveDraftInput, PreferenceDraftInput } from '../../apps/web/src/features/inputs/ops';
import { shiftMonth as webShiftMonth } from '../../apps/web/src/features/inputs/months';
import { canApprove as webCanApprove, deadlinePassed } from '../../apps/web/src/features/inputs/requests';
import { trainingYearBounds } from '../../apps/web/src/features/inputs/leaveBalance';
import { isValidDate, rangeErrors } from '../../apps/web/src/lib/validDates';

/** `deps` as Swift sends it. */
export interface InputsDepsInput {
  /** New ids, used in order; a request that needs more than it was given fails. */
  ids?: string[];
  /** Today on the device's own clock, YYYY-MM-DD. */
  today?: ISODate;
  /** The current instant as an ISO timestamp (a Day-off Request's `createdAt`). */
  now?: string;
}

/** Every inputs reply: the operation's own result, and how many of the given ids it used. */
export interface InputsReply {
  value: unknown;
  idsUsed: number;
}

class Deps implements InputsOpDeps {
  used = 0;
  constructor(private readonly input: InputsDepsInput) {}
  newId(): string {
    const ids = this.input.ids ?? [];
    if (this.used >= ids.length) throw new Error(`The request needed more than the ${ids.length} new id(s) it was given.`);
    return ids[this.used++]!;
  }
  now(): string {
    if (!this.input.now) throw new Error('The request has no "now".');
    return this.input.now;
  }
  today(): ISODate {
    if (!this.input.today) throw new Error('The request has no "today".');
    return this.input.today;
  }
}

/** The store's updateRecord(): the department's record replaced, every other byte of the state kept. */
function updateRecord(state: AppState, departmentId: Id, update: (r: DepartmentRecord) => DepartmentRecord): AppState {
  if (!state.departments.some((r) => r.department.id === departmentId)) {
    throw new Error(`There is no department "${departmentId}".`);
  }
  return { ...state, departments: state.departments.map((r) => (r.department.id === departmentId ? update(r) : r)) };
}

function recordOf(state: AppState, departmentId: Id): DepartmentRecord {
  const record = state.departments.find((r) => r.department.id === departmentId);
  if (!record) throw new Error(`There is no department "${departmentId}".`);
  return record;
}

interface StateInput {
  state: AppState;
  departmentId: Id;
}

/** The record operations, by request kind. */
export const INPUTS_RECORD_OP_KINDS = [
  'upsertLeave',
  'removeLeave',
  'setLeaveEntitlement',
  'addDayOffRequest',
  'setRequestStatus',
  'removeDayOffRequest',
  'upsertPreference',
  'removePreference',
  'addHoliday',
  'editHolidayAt',
  'removeHolidayAt',
  'addSaudiHolidays',
  'setDeadline',
  'setRequestCap',
] as const;

export type InputsRecordOpKind = (typeof INPUTS_RECORD_OP_KINDS)[number];

/** The read-only and async kinds. */
export const INPUTS_HELPER_KINDS = [
  'inputsView',
  'previewLeaveBalances',
  'canApprove',
  'dayOffUnfillable',
  'applyLeaveFrom',
  'emptyLeaveDraft',
  'rangeErrors',
  'shiftMonth',
  'hijriParts',
  'saudiHolidays',
] as const;

export type InputsHelperKind = (typeof INPUTS_HELPER_KINDS)[number];
export type InputsKind = InputsRecordOpKind | InputsHelperKind;
export const INPUTS_KINDS: readonly InputsKind[] = [...INPUTS_RECORD_OP_KINDS, ...INPUTS_HELPER_KINDS];

export function isInputsKind(kind: string): kind is InputsKind {
  return (INPUTS_KINDS as readonly string[]).includes(kind);
}

/** Runs one inputs request. `payload` is the parsed JSON Swift sent. */
export async function runInputs(kind: InputsKind, payload: unknown): Promise<InputsReply> {
  const p = (payload ?? {}) as Record<string, unknown>;
  const deps = new Deps((p.deps ?? {}) as InputsDepsInput);
  const value = await run(kind, p, deps);
  return { value, idsUsed: deps.used };
}

function isRecordOpKind(kind: InputsKind): kind is InputsRecordOpKind {
  return (INPUTS_RECORD_OP_KINDS as readonly string[]).includes(kind);
}

async function run(kind: InputsKind, p: Record<string, unknown>, deps: Deps): Promise<unknown> {
  if (isRecordOpKind(kind)) {
    return recordOp(kind, p as unknown as StateInput & { input: unknown }, deps);
  }
  switch (kind as InputsHelperKind) {
    case 'inputsView':
      return inputsView(p as unknown as StateInput & { month: MonthKey }, deps);
    case 'previewLeaveBalances': {
      const { state, departmentId, draft } = p as unknown as StateInput & { draft: LeaveDraftInput };
      return ops.previewLeaveBalances(recordOf(state, departmentId), draft);
    }
    case 'canApprove': {
      const { state, departmentId, request } = p as unknown as StateInput & { request: DayOffRequestRecord };
      return webCanApprove(recordOf(state, departmentId), request);
    }
    case 'dayOffUnfillable': {
      const { state, departmentId, month, request } = p as unknown as StateInput & { month: MonthKey; request: DayOffRequestRecord };
      return ops.dayOffUnfillable(recordOf(state, departmentId), month, request, (input: ValidateInput) =>
        Promise.resolve(validateRota(input)),
      );
    }
    case 'applyLeaveFrom': {
      const { draft, from } = p as { draft: LeaveDraftInput; from: string };
      return ops.applyLeaveFrom(draft, from);
    }
    case 'emptyLeaveDraft': {
      const { doctorId, month } = p as { doctorId: string; month: MonthKey };
      return ops.emptyLeaveDraft(doctorId, month);
    }
    case 'rangeErrors': {
      const { from, to } = p as { from: string; to: string };
      return rangeErrors(from, to);
    }
    case 'shiftMonth': {
      const { month, delta } = p as { month: MonthKey; delta: number };
      return webShiftMonth(month, delta);
    }
    case 'hijriParts': {
      const { date } = p as { date: ISODate };
      const parts = webHijriParts(date);
      // The formatter's own calendar, so a silent fallback names itself:
      // Intl never throws for a calendar it cannot honour, it resolves to
      // another, and the oracle parts then disagree.
      const calendar = umalquraCalendar();
      return { ...parts, calendar };
    }
    case 'saudiHolidays': {
      const { year } = p as { year: number };
      return webSaudiHolidays(year) satisfies DatedHoliday[];
    }
  }
}

/** The resolved calendar of the web's own Umm al-Qura formatter (holidays.ts). */
function umalquraCalendar(): string {
  return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone: 'UTC' }).resolvedOptions().calendar;
}

/**
 * One record operation: the web's own operation runs on the record and,
 * when it succeeds, is applied through updateRecord, so Swift learns the
 * refusal and the new AppState together.
 */
function recordOp(kind: InputsRecordOpKind, p: StateInput & { input: unknown }, deps: Deps): unknown {
  const { state, departmentId, input } = p;
  const i = (input ?? {}) as Record<string, unknown>;
  const record = recordOf(state, departmentId);
  switch (kind) {
    case 'upsertLeave': {
      const res = ops.upsertLeave(record, { draft: i.draft as LeaveDraftInput }, deps);
      return res.ok ? { ok: true, state: updateRecord(state, departmentId, () => res.record) } : { ok: false, errors: res.errors };
    }
    case 'removeLeave':
      return updateRecord(state, departmentId, (r) => ops.removeLeave(r, { id: i.id as string }, deps));
    case 'setLeaveEntitlement': {
      const res = ops.setLeaveEntitlement(record, { type: i.type as string, raw: i.raw as string }, deps);
      return res.ok ? { ok: true, state: updateRecord(state, departmentId, () => res.record) } : { ok: false, reason: res.reason };
    }
    case 'addDayOffRequest':
      return updateRecord(state, departmentId, (r) =>
        ops.addDayOffRequest(r, { doctorId: i.doctorId as string, date: i.date as ISODate, note: (i.note ?? '') as string }, deps),
      );
    case 'setRequestStatus': {
      const res = ops.setRequestStatus(
        record,
        {
          id: i.id as string,
          status: i.status as DayOffRequestRecord['status'],
          snapshot: (i.snapshot ?? undefined) as DayOffRequestRecord | undefined,
        },
        deps,
      );
      return res.ok ? { ok: true, state: updateRecord(state, departmentId, () => res.record) } : { ok: false, reason: res.reason };
    }
    case 'removeDayOffRequest':
      return updateRecord(state, departmentId, (r) => ops.removeDayOffRequest(r, { id: i.id as string }, deps));
    case 'upsertPreference': {
      const res = ops.upsertPreference(record, { draft: i.draft as PreferenceDraftInput }, deps);
      return res.ok ? { ok: true, state: updateRecord(state, departmentId, () => res.record) } : { ok: false, errors: res.errors };
    }
    case 'removePreference':
      return updateRecord(state, departmentId, (r) => ops.removePreference(r, { id: i.id as string }, deps));
    case 'addHoliday': {
      const res = ops.addHoliday(record, { name: i.name as string, from: i.from as ISODate, to: i.to as ISODate }, deps);
      return res.ok ? { ok: true, state: updateRecord(state, departmentId, () => res.record) } : { ok: false };
    }
    case 'editHolidayAt': {
      const res = ops.editHolidayAt(record, i as Parameters<typeof ops.editHolidayAt>[1], deps);
      return res.ok ? { ok: true, state: updateRecord(state, departmentId, () => res.record) } : { ok: false };
    }
    case 'removeHolidayAt':
      return updateRecord(state, departmentId, (r) => ops.removeHolidayAt(r, { name: i.name as string, from: i.from as ISODate }, deps));
    case 'addSaudiHolidays':
      return updateRecord(state, departmentId, (r) => addSaudiHolidays(r, i.year as number));
    case 'setDeadline':
      // Swift sends null for a cleared field; the op deletes only on
      // undefined, so map null across (the web side does the same).
      return updateRecord(state, departmentId, (r) =>
        ops.setDeadline(r, { month: i.month as MonthKey, field: i.field as ops.DeadlineField, value: (i.value ?? undefined) as ISODate | undefined }, deps),
      );
    case 'setRequestCap': {
      const res = ops.setRequestCap(record, { raw: i.raw as string }, deps);
      return res.ok ? { ok: true, state: updateRecord(state, departmentId, () => res.record) } : { ok: false };
    }
  }
}

/**
 * Everything the five tabs read for one month, in one reply (the 206b
 * `openingBalanceView` precedent): recomputed once per document change, so
 * the countdowns and `deadlinePassed` all see one `today`. Structured data
 * only — the String Catalogue formats it.
 */
function inputsView({ state, departmentId, month }: StateInput & { month: MonthKey }, deps: Deps) {
  const record = recordOf(state, departmentId);
  const dept = record.department;
  const today = deps.today();
  const days = monthDates(month);
  const monthRecord = record.months[month];
  const countdown = (deadline: ISODate | undefined) => (deadline === undefined ? null : ops.deadlineCountdown(deadline, today));
  const names = new Map(dept.doctors.map((d) => [d.id, d.name]));
  return {
    month,
    isSaudi: record.presetId === 'saudi-scfhs',
    monthStart: days[0]!,
    monthEnd: days[days.length - 1]!,
    firstMonth: record.firstMonth ?? null,
    doctors: dept.doctors.map((d) => ({ id: d.id, name: d.name })),
    slots: dept.slots.map((s) => ({ id: s.id, name: s.name })),
    leaves: ops.overlappingLeaves(record, month),
    leaveTypes: ops.LEAVE_TYPES,
    balances: ops.balancesRows(record, month),
    trainingYearRange: trainingYearBounds(dept, `${month}-01`),
    entitlements: ops.entitlementsFields(record),
    requests: ops.monthRequests(record, month).map((r) => ({
      ...r,
      doctorName: names.get(r.doctorId) ?? r.doctorId,
      invalid: !isValidDate(r.date),
    })),
    deadlinePassed: deadlinePassed(monthRecord, today),
    requestDeadline: monthRecord?.requestDeadline ?? null,
    requestDeadlineCountdown: countdown(monthRecord?.requestDeadline),
    dueDate: monthRecord?.dueDate ?? null,
    dueDateCountdown: countdown(monthRecord?.dueDate),
    requestCap: record.requestCapPerMonth,
    preferences: ops.preferenceRows(record),
    holidays: ops.holidayRows(record).map(({ holiday, index, estimated }) => ({ ...holiday, index, estimated })),
    weekdays: WEEKDAY_NAMES,
  };
}
