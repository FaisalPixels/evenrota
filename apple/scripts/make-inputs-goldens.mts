/**
 * Plan 209 step 4: the monthly-inputs parity goldens. A script of inputs
 * edits runs here, in Node, through the WEB's own shared operations
 * (apps/web/src/features/inputs/ops.ts, holidays.ts, requests.ts,
 * leaveBalance.ts, months.ts and the setup operations that prepare the
 * department), with ids from a counter (id-1, id-2, …), a fixed "today"
 * and a fixed "now" (a Day-off Request's createdAt). The Apple unit test
 * (EvenrotaTests/InputsParityTests) runs the same script through Swift,
 * InputsCore and the core, and the AppState after every step must be
 * byte-identical to the golden, with the same ids used.
 *
 * Rows are referenced the way the screens see them — a doctor by name, a
 * Leave by doctor and start, a request by doctor and date, a Preference
 * by doctor and kind — so neither runner depends on the counter's exact
 * numbering; both resolve through the same lists the tabs read.
 *
 * Each step also records what the tabs derive from the state after it
 * (countdowns, deadlinePassed, balances, requests, entitlements,
 * holidays) plus the unfillable check's answer, so the today-dependent
 * derivations are proven, not just the bytes. Those records are compared
 * as parsed JSON, since only their content is parity.
 *
 * Invented data only. Writes into apple/EvenrotaTests/Fixtures/:
 *
 *   inputs-script.json    the steps, as the Apple test reads them
 *   inputs-goldens.json   { today, now, month, steps: [{ op, idsUsed, state, derived }] }
 *
 *   npx tsx apple/scripts/make-inputs-goldens.mts           write them
 *   npx tsx apple/scripts/make-inputs-goldens.mts --check   exit 1, naming each file, if any is stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRota } from '@rota/engine';
import type { MonthKey } from '@rota/engine';
import * as setupOps from '../../apps/web/src/features/setup/ops';
import type { OpDeps } from '../../apps/web/src/features/setup/ops';
import * as ops from '../../apps/web/src/features/inputs/ops';
import type { LeaveDraftInput, PreferenceDraftInput } from '../../apps/web/src/features/inputs/ops';
import { addSaudiHolidays } from '../../apps/web/src/features/inputs/holidays';
import { shiftMonth } from '../../apps/web/src/features/inputs/months';
import { deadlinePassed } from '../../apps/web/src/features/inputs/requests';
import { emptyState, newDepartmentRecord } from '../../apps/web/src/state/factory';
import type { AppState, DepartmentRecord } from '../../apps/web/src/state/types';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', 'EvenrotaTests', 'Fixtures');
const TODAY = '2026-04-15';
const NOW = '2026-04-15T09:30:00.000Z';
const MONTH: MonthKey = '2026-04';

type DoctorForm = Parameters<typeof setupOps.doctorFromForm>[0];

const doctorForm = (name: string, gradeId: string, resident: boolean, trainingLevel = ''): DoctorForm => ({
  resident, name, gradeId, unitId: '', phone: '', activeFrom: '', activeTo: '', trainingLevel,
  sessions: { orWeekdays: [], orDates: [], orCancelled: [], clinics: [], clinicDates: [], clinicCancelled: [] },
  maxCalls: '', maxWeekends: '', blockedWeekdays: [], excludedSlotIds: [], attachments: [],
  initial: null,
});

/** Which stored row a step means: the names the screens show. */
type LeaveWhich = { doctor: string; from: string };
type RequestWhich = { doctor: string; date: string };
type PreferenceWhich = { doctor: string; kind?: 'want-date' | 'avoid-date' | 'avoid-weekday' };
type HolidayWhich = { name: string; from: string };

type Step =
  // The department, prepared through the web's own setup operations.
  | { op: 'createDepartment'; name: string; presetId: 'saudi-scfhs' | 'generic' }
  | { op: 'saveDoctor'; form: { name: string; gradeId: string; resident: boolean; trainingLevel?: string } }
  | { op: 'addTemplateSlots'; templateId: string }
  | { op: 'setFirstMonth'; month: string }
  // Leave
  | { op: 'emptyLeaveDraft'; doctor: string }
  | { op: 'applyLeaveFrom'; from: string }
  | { op: 'saveLeaveDraft' }
  | { op: 'upsertLeave'; doctor: string; type: string; from: string; to: string; editOf?: LeaveWhich }
  | { op: 'removeLeave'; which: LeaveWhich }
  | { op: 'previewLeaveBalances'; doctor: string; type: string; from: string; to: string }
  | { op: 'setLeaveEntitlement'; type: string; raw: string }
  // Day-off Requests
  | { op: 'addDayOffRequest'; doctor: string; date: string; note: string }
  | { op: 'setRequestStatus'; which: RequestWhich; status: 'pending' | 'approved' | 'declined'; snapshot?: boolean }
  | { op: 'removeDayOffRequest'; which: RequestWhich }
  | { op: 'dayOffUnfillable'; which: RequestWhich }
  // Preferences
  | { op: 'upsertPreference'; doctor: string; kind: 'want-date' | 'avoid-date' | 'avoid-weekday'; weight: 1 | 2 | 3; date?: string; weekday?: number; editOf?: PreferenceWhich }
  | { op: 'removePreference'; which: PreferenceWhich }
  // Holidays
  | { op: 'addHoliday'; name: string; from: string; to: string }
  | { op: 'editHolidayAt'; original: HolidayWhich; name: string; from: string; to: string; deletedWhileOpen?: boolean }
  | { op: 'removeHolidayAt'; which: HolidayWhich }
  | { op: 'addSaudiHolidays'; year: number }
  // Deadlines
  | { op: 'setDeadline'; field: 'requestDeadline' | 'dueDate'; value: string | null }
  | { op: 'setRequestCap'; raw: string }
  | { op: 'shiftMonth'; month: string; delta: number }
  // Test-only fixtures
  | { op: 'seedBlankLeave'; doctor: string }
  | { op: 'seedBlankPreference'; doctor: string };

const SCRIPT: Step[] = [
  { op: 'createDepartment', name: 'Test Medicine', presetId: 'saudi-scfhs' },
  { op: 'saveDoctor', form: { name: 'Test One', gradeId: 'junior', resident: true, trainingLevel: '2' } },
  { op: 'saveDoctor', form: { name: 'Test Two', gradeId: 'junior', resident: true, trainingLevel: '1' } },
  { op: 'saveDoctor', form: { name: 'د. الاختبار الثالث', gradeId: 'consultant', resident: false } },
  { op: 'addTemplateSlots', templateId: 'junior-balanced' },
  { op: 'addTemplateSlots', templateId: 'consultant' },
  { op: 'setFirstMonth', month: '2026-04' },
  // An old backup's blank-date Leave and Preference: listed in every
  // month, badged, never reaching the engine input, removable.
  { op: 'seedBlankLeave', doctor: 'Test One' },
  { op: 'seedBlankPreference', doctor: 'Test Two' },
  // Leave: the add-form's own rule (to follows a from past it), then the
  // save; an edit; an over-entitlement preview; a Leave crossing the
  // Training Year start (saudi: July), counted on the inside only.
  { op: 'emptyLeaveDraft', doctor: 'Test One' },
  { op: 'applyLeaveFrom', from: '2026-04-20' },
  { op: 'saveLeaveDraft' },
  { op: 'upsertLeave', doctor: 'Test One', type: 'annual', from: '2026-04-25', to: '2026-04-30', editOf: { doctor: 'Test One', from: '2026-04-20' } },
  { op: 'previewLeaveBalances', doctor: 'Test One', type: 'annual', from: '2026-04-01', to: '2026-04-30' },
  { op: 'upsertLeave', doctor: 'د. الاختبار الثالث', type: 'annual', from: '2026-03-25', to: '2026-07-05' },
  // Entitlements: empty keeps, 0 makes the balance row vanish, ٤ saves 4,
  // unreadable text is refused and the record does not move.
  { op: 'setLeaveEntitlement', type: 'annual', raw: '' },
  { op: 'setLeaveEntitlement', type: 'annual', raw: '0' },
  { op: 'setLeaveEntitlement', type: 'eid', raw: '٤' },
  { op: 'setLeaveEntitlement', type: 'eid', raw: 'not a number' },
  { op: 'setLeaveEntitlement', type: 'annual', raw: '30' },
  // Requests: cap 0 blocks the first approval; cap 2 blocks the third;
  // a decline frees the cap again (declined never counts).
  { op: 'setRequestCap', raw: '0' },
  { op: 'addDayOffRequest', doctor: 'Test One', date: '2026-04-10', note: '  عرس  ' },
  { op: 'addDayOffRequest', doctor: 'Test One', date: '2026-04-22', note: '' },
  { op: 'setRequestStatus', which: { doctor: 'Test One', date: '2026-04-10' }, status: 'approved', snapshot: true },
  { op: 'setRequestCap', raw: '2' },
  { op: 'addDayOffRequest', doctor: 'Test One', date: '2026-04-28', note: '' },
  { op: 'setRequestStatus', which: { doctor: 'Test One', date: '2026-04-22' }, status: 'approved', snapshot: true },
  { op: 'setRequestStatus', which: { doctor: 'Test One', date: '2026-04-28' }, status: 'approved', snapshot: true },
  { op: 'setRequestStatus', which: { doctor: 'Test One', date: '2026-04-10' }, status: 'approved', snapshot: true },
  { op: 'setRequestStatus', which: { doctor: 'Test One', date: '2026-04-22' }, status: 'declined' },
  { op: 'setRequestStatus', which: { doctor: 'Test One', date: '2026-04-10' }, status: 'approved', snapshot: true },
  { op: 'setRequestStatus', which: { doctor: 'Test One', date: '2026-04-10' }, status: 'declined' },
  // The unfillable check: Test Two's Leave leaves nobody to cover the
  // junior Slot on 2026-04-10 once Test One is off; after Test Two's Leave
  // goes, the check passes.
  { op: 'upsertLeave', doctor: 'Test Two', type: 'conference', from: '2026-04-08', to: '2026-04-12' },
  { op: 'dayOffUnfillable', which: { doctor: 'Test One', date: '2026-04-10' } },
  { op: 'removeLeave', which: { doctor: 'Test Two', from: '2026-04-08' } },
  { op: 'dayOffUnfillable', which: { doctor: 'Test One', date: '2026-04-10' } },
  // Preferences: the three kinds, weights 1 and 3, a re-edit, a remove.
  { op: 'upsertPreference', doctor: 'Test One', kind: 'want-date', weight: 1, date: '2026-04-18' },
  { op: 'upsertPreference', doctor: 'Test Two', kind: 'avoid-date', weight: 3, date: '2026-04-25' },
  { op: 'upsertPreference', doctor: 'Test One', kind: 'avoid-weekday', weight: 2, weekday: 6 },
  { op: 'upsertPreference', doctor: 'Test One', kind: 'avoid-weekday', weight: 3, weekday: 6, editOf: { doctor: 'Test One', kind: 'avoid-weekday' } },
  { op: 'removePreference', which: { doctor: 'Test One', kind: 'want-date' } },
  // Holidays: add, edit by index, the Scheduler-corrected Eid (the
  // estimate key follows the new dates, and re-saving changes nothing),
  // and the row deleted while its form was open stays deleted.
  { op: 'addHoliday', name: 'Test Day', from: '2026-05-01', to: '2026-05-02' },
  { op: 'editHolidayAt', original: { name: 'Test Day', from: '2026-05-01' }, name: 'Test Day Renamed', from: '2026-05-01', to: '2026-05-03' },
  { op: 'addSaudiHolidays', year: 2026 },
  { op: 'editHolidayAt', original: { name: 'Eid al-Adha', from: '2026-05-26' }, name: 'Eid al-Adha', from: '2026-05-27', to: '2026-05-29' },
  { op: 'editHolidayAt', original: { name: 'Eid al-Adha', from: '2026-05-27' }, name: 'Eid al-Adha', from: '2026-05-27', to: '2026-05-29' },
  { op: 'editHolidayAt', original: { name: 'Test Day Renamed', from: '2026-05-01' }, name: 'Test Day Renamed', from: '2026-05-01', to: '2026-05-04', deletedWhileOpen: true },
  // Founding Day goes: its key was never estimated, the Eids' survive.
  { op: 'removeHolidayAt', which: { name: 'Founding Day', from: '2026-02-22' } },
  // Both Eids al-Fitr of one Gregorian year (3 Jan and 23 Dec 2033); a
  // second add of the same year changes nothing.
  { op: 'addSaudiHolidays', year: 2033 },
  { op: 'addSaudiHolidays', year: 2033 },
  // Deadlines: set, clear (the field is gone, never an empty string); the
  // cap's empty → null, 0 → 0, ٤ → 4, refused text untouched; the month
  // arithmetic across a year boundary.
  { op: 'setDeadline', field: 'requestDeadline', value: '2026-04-10' },
  { op: 'setDeadline', field: 'dueDate', value: '2026-04-28' },
  { op: 'setDeadline', field: 'requestDeadline', value: null },
  { op: 'setDeadline', field: 'dueDate', value: null },
  { op: 'setRequestCap', raw: '' },
  { op: 'setRequestCap', raw: '0' },
  { op: 'setRequestCap', raw: '٤' },
  { op: 'setRequestCap', raw: 'twelve' },
  { op: 'shiftMonth', month: '2026-12', delta: 1 },
  // Gate a: everything removable removed — every Leave (the blank-date one
  // and the estimated Eid among them), every request, every Preference,
  // every Holiday (one estimated, its key gone), both deadlines, the cap
  // to null, an entitlement to 0.
  { op: 'removeLeave', which: { doctor: 'Test One', from: '' } },
  { op: 'removeLeave', which: { doctor: 'Test One', from: '2026-04-25' } },
  { op: 'removeLeave', which: { doctor: 'د. الاختبار الثالث', from: '2026-03-25' } },
  { op: 'removeDayOffRequest', which: { doctor: 'Test One', date: '2026-04-10' } },
  { op: 'removeDayOffRequest', which: { doctor: 'Test One', date: '2026-04-22' } },
  { op: 'removeDayOffRequest', which: { doctor: 'Test One', date: '2026-04-28' } },
  { op: 'removePreference', which: { doctor: 'Test Two' } },
  { op: 'removePreference', which: { doctor: 'Test Two', kind: 'avoid-date' } },
  { op: 'removePreference', which: { doctor: 'Test One', kind: 'avoid-weekday' } },
  { op: 'removeHolidayAt', which: { name: 'Test Day Renamed', from: '2026-05-01' } },
  { op: 'removeHolidayAt', which: { name: 'Eid al-Fitr', from: '2026-03-20' } },
  { op: 'removeHolidayAt', which: { name: 'Eid al-Adha', from: '2026-05-27' } },
  { op: 'removeHolidayAt', which: { name: 'National Day', from: '2026-09-23' } },
  { op: 'removeHolidayAt', which: { name: 'Eid al-Fitr', from: '2033-01-03' } },
  { op: 'removeHolidayAt', which: { name: 'Eid al-Fitr', from: '2033-12-23' } },
  { op: 'setRequestCap', raw: '' },
  { op: 'setLeaveEntitlement', type: 'annual', raw: '0' },
];

// ── Resolving the script's rows the way the screens see them ────────────

let counter = 0;
const deps: OpDeps & ops.InputsOpDeps = { newId: () => `id-${++counter}`, now: () => NOW, today: () => TODAY };

function updateRecord(state: AppState, update: (r: DepartmentRecord) => DepartmentRecord): AppState {
  const id = state.activeDepartmentId;
  return { ...state, departments: state.departments.map((r) => (r.department.id === id ? update(r) : r)) };
}
const active = (state: AppState): DepartmentRecord => state.departments.find((r) => r.department.id === state.activeDepartmentId)!;

const doctorId = (record: DepartmentRecord, name: string): string => record.department.doctors.find((d) => d.name === name)?.id ?? '';
const leaveId = (record: DepartmentRecord, which: LeaveWhich): string | null =>
  record.leaves.find((l) => l.doctorId === doctorId(record, which.doctor) && l.from === which.from)?.id ?? null;
const preferenceId = (record: DepartmentRecord, which: PreferenceWhich): string | null =>
  which.kind ? record.preferences.find((p) => p.doctorId === doctorId(record, which.doctor) && p.kind === which.kind)?.id ?? null : blankPreferenceId(record);
const blankPreferenceId = (record: DepartmentRecord): string | null =>
  record.preferences.find((p) => p.date === '')?.id ?? null;
const request = (record: DepartmentRecord, which: RequestWhich) =>
  record.dayOffRequests.find((r) => r.doctorId === doctorId(record, which.doctor) && r.date === which.date)!;
const holidayRow = (record: DepartmentRecord, which: HolidayWhich) =>
  ops.holidayRows(record).find(({ holiday }) => holiday.name === which.name && holiday.from === which.from)!;

/** The form-held Leave draft (emptyLeaveFrom/applyLeaveFrom answers). */
let leaveDraft: LeaveDraftInput | null = null;

async function apply(state: AppState, step: Step): Promise<AppState> {
  const record = active(state);
  switch (step.op) {
    case 'createDepartment': {
      const real = globalThis.crypto.randomUUID.bind(globalThis.crypto);
      Object.defineProperty(globalThis.crypto, 'randomUUID', { value: () => deps.newId(), configurable: true, writable: true });
      try {
        const next = newDepartmentRecord(step.name, step.presetId);
        return { ...state, departments: [...state.departments, next], activeDepartmentId: next.department.id };
      } finally {
        Object.defineProperty(globalThis.crypto, 'randomUUID', { value: real, configurable: true, writable: true });
      }
    }
    case 'saveDoctor': {
      const result = setupOps.doctorFromForm(doctorForm(step.form.name, step.form.gradeId, step.form.resident, step.form.trainingLevel), deps);
      if (!result.ok) return state;
      return updateRecord(state, (r) =>
        step.form.resident ? setupOps.upsertResident(r, { doctor: result.doctor, attachments: result.attachments }, deps) : setupOps.upsertDoctor(r, { doctor: result.doctor }, deps),
      );
    }
    case 'addTemplateSlots': return updateRecord(state, (r) => setupOps.addTemplateSlots(r, { templateId: step.templateId as never }, deps));
    case 'setFirstMonth': return updateRecord(state, (r) => setupOps.setFirstMonth(r, { month: step.month as MonthKey }, deps));
    case 'emptyLeaveDraft':
      leaveDraft = ops.emptyLeaveDraft(doctorId(record, step.doctor), MONTH);
      return state;
    case 'applyLeaveFrom':
      leaveDraft = ops.applyLeaveFrom(leaveDraft ?? ops.emptyLeaveDraft(doctorId(record, 'Test One'), MONTH), step.from);
      return state;
    case 'saveLeaveDraft': {
      if (!leaveDraft) throw new Error('saveLeaveDraft: no draft');
      const result = ops.upsertLeave(record, { draft: leaveDraft }, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'upsertLeave': {
      const draft: LeaveDraftInput = {
        id: step.editOf ? leaveId(record, step.editOf) : null,
        doctorId: doctorId(record, step.doctor),
        type: step.type,
        from: step.from,
        to: step.to,
      };
      const result = ops.upsertLeave(record, { draft }, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'removeLeave': {
      const id = leaveId(record, step.which);
      return id ? updateRecord(state, (r) => ops.removeLeave(r, { id }, deps)) : state;
    }
    case 'previewLeaveBalances': return state; // recorded in derived
    case 'setLeaveEntitlement': {
      const result = ops.setLeaveEntitlement(record, { type: step.type, raw: step.raw }, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'addDayOffRequest':
      return updateRecord(state, (r) => ops.addDayOffRequest(r, { doctorId: doctorId(record, step.doctor), date: step.date as never, note: step.note }, deps));
    case 'setRequestStatus': {
      const stored = request(record, step.which);
      const snapshot = step.snapshot ? structuredClone(stored) : undefined;
      const result = ops.setRequestStatus(record, { id: stored.id, status: step.status, snapshot }, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'removeDayOffRequest': {
      const stored = request(record, step.which);
      return updateRecord(state, (r) => ops.removeDayOffRequest(r, { id: stored.id }, deps));
    }
    case 'dayOffUnfillable': return state; // recorded in derived
    case 'upsertPreference': {
      const draft: PreferenceDraftInput = {
        id: step.editOf ? preferenceId(record, step.editOf) : null,
        doctorId: doctorId(record, step.doctor),
        kind: step.kind,
        date: step.date ?? '',
        weekday: (step.weekday ?? 0) as never,
        weight: step.weight,
      };
      const result = ops.upsertPreference(record, { draft }, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'removePreference': {
      // The blank-date Preference has no kind the script can name: it is
      // the row whose stored date is blank.
      const id = 'kind' in step.which ? preferenceId(record, step.which) : blankPreferenceId(record);
      return id ? updateRecord(state, (r) => ops.removePreference(r, { id }, deps)) : state;
    }
    case 'addHoliday': {
      const result = ops.addHoliday(record, { name: step.name, from: step.from as never, to: step.to as never }, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'editHolidayAt': {
      const row = holidayRow(record, step.original);
      const input = { original: row.holiday, index: row.index, prefix: record.department.holidays.slice(0, row.index), name: step.name, from: step.from, to: step.to };
      if (step.deletedWhileOpen) {
        // The row is deleted after the form opened but before it saves:
        // the index no longer holds it and the prefix is unchanged, so it
        // stays deleted (206y step 17).
        const deleted = ops.removeHolidayAt(record, { name: row.holiday.name, from: row.holiday.from }, deps);
        return updateRecord(state, () => {
          const result = ops.editHolidayAt(deleted, input, deps);
          return result.ok ? result.record : deleted;
        });
      }
      const result = ops.editHolidayAt(record, input, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'removeHolidayAt': return updateRecord(state, (r) => ops.removeHolidayAt(r, { name: step.which.name, from: step.which.from as never }, deps));
    case 'addSaudiHolidays': return updateRecord(state, (r) => addSaudiHolidays(r, step.year));
    case 'setDeadline':
      return updateRecord(state, (r) => ops.setDeadline(r, { month: MONTH, field: step.field, value: (step.value ?? undefined) as never }, deps));
    case 'setRequestCap': {
      const result = ops.setRequestCap(record, { raw: step.raw }, deps);
      return result.ok ? updateRecord(state, () => result.record) : state;
    }
    case 'shiftMonth': return state; // recorded in derived
    case 'seedBlankLeave':
    case 'seedBlankPreference': {
      // Test-only fixture: no operation writes an invalid date; an old
      // backup holds it. Both runners perform the same text replacement.
      const text = JSON.stringify(state);
      const item = step.op === 'seedBlankLeave'
        ? { id: 'blank-leave', doctorId: doctorId(record, step.doctor), from: '', to: '', type: 'annual' }
        : { id: 'blank-pref', doctorId: doctorId(record, step.doctor), kind: 'want-date', date: '', weight: 2 };
      const list = step.op === 'seedBlankLeave' ? 'leaves' : 'preferences';
      if (!text.includes(`"${list}":[]`)) throw new Error(`${step.op}: the record already has ${list}.`);
      return JSON.parse(text.replace(`"${list}":[]`, `"${list}":[${JSON.stringify(item)}]`)) as AppState;
    }
  }
}

/** What the tabs derive from the state (the parts that read `today`). */
async function derived(state: AppState, step: Step): Promise<Record<string, unknown>> {
  const record = active(state);
  const monthRecord = record.months[MONTH];
  const countdown = (deadline: string | undefined) => (deadline === undefined ? null : ops.deadlineCountdown(deadline, TODAY));
  const out: Record<string, unknown> = {
    deadlinePassed: deadlinePassed(monthRecord, TODAY),
    requestDeadlineCountdown: countdown(monthRecord?.requestDeadline),
    dueDateCountdown: countdown(monthRecord?.dueDate),
    requestCap: record.requestCapPerMonth,
    requestDeadlineAbsent: !Object.hasOwn(monthRecord ?? {}, 'requestDeadline'),
    dueDateAbsent: !Object.hasOwn(monthRecord ?? {}, 'dueDate'),
    balances: ops.balancesRows(record, MONTH).map((r) => [r.doctor ?? '', r.type, r.entitled, r.used, r.remaining, r.source, r.over]),
    entitlements: ops.entitlementsFields(record).map((f) => [f.type, f.days, f.source]),
    leaves: ops.overlappingLeaves(record, MONTH).map((l) => [l.doctorName, l.type, l.from, l.to, l.days, l.invalid]),
    requests: ops.monthRequests(record, MONTH).map((r) => [r.doctorId, r.date, r.status, r.note ?? null, r.createdAt]),
    preferences: ops.preferenceRows(record).map((p) => [p.doctorName, p.kind, p.date ?? null, p.weekday ?? null, p.weight, p.invalid]),
    holidays: ops.holidayRows(record).map(({ holiday, index, estimated }) => [holiday.name, holiday.from, holiday.to, index, estimated]),
  };
  if (step.op === 'previewLeaveBalances') {
    out.preview = ops.previewLeaveBalances(record, { id: null, doctorId: doctorId(record, step.doctor), type: step.type, from: step.from, to: step.to }).map((r) => [r.type, r.entitled, r.used, r.remaining, r.over]);
  }
  if (step.op === 'shiftMonth') {
    out.shifted = shiftMonth(step.month as MonthKey, step.delta);
  }
  if (step.op === 'dayOffUnfillable') {
    const found = request(record, step.which);
    // The answer itself pins the two validates: it is computed from their
    // results inside the worker (baseline vs proposed), on both sides.
    out.unfillable = await ops.dayOffUnfillable(record, MONTH, found, (input) => Promise.resolve(validateRota(input)));
  }
  return out;
}

async function goldens(): Promise<Map<string, string>> {
  counter = 0;
  leaveDraft = null;
  let state = emptyState();
  const steps: { op: string; idsUsed: number; state: string; derived: unknown }[] = [];
  for (const step of SCRIPT) {
    state = await apply(state, step);
    state = JSON.parse(JSON.stringify(state)) as AppState;
    steps.push({ op: step.op, idsUsed: counter, state: JSON.stringify(state), derived: await derived(state, step) });
  }
  return new Map([
    ['inputs-script.json', JSON.stringify({ today: TODAY, now: NOW, month: MONTH, steps: SCRIPT }, null, 2) + '\n'],
    ['inputs-goldens.json', JSON.stringify({ today: TODAY, steps }, null, 1) + '\n'],
  ]);
}

const files = await goldens();
if (process.argv[2] === '--check') {
  const stale = [...files].filter(([name, text]) => {
    try {
      return readFileSync(join(fixtures, name), 'utf8') !== text;
    } catch {
      return true;
    }
  });
  if (stale.length > 0) {
    console.error(`make-inputs-goldens --check: these files are stale (run npx tsx apple/scripts/make-inputs-goldens.mts):\n${stale.map(([s]) => `  apple/EvenrotaTests/Fixtures/${s}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`make-inputs-goldens --check: ${files.size} files in apple/EvenrotaTests/Fixtures are current.`);
} else {
  for (const [name, text] of files) writeFileSync(join(fixtures, name), text);
  console.log(`make-inputs-goldens: wrote ${files.size} files (${SCRIPT.length} steps, ${counter} ids)`);
}
