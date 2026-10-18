/**
 * The setup operations and table reading in the Evenrota core (plan 206,
 * DECISIONS §44). Swift collects input and shows results; every change to a
 * department is made here, by the web's own shared operations
 * (apps/web/src/features/setup/ops.ts, import-doctors/apply.ts), unchanged.
 *
 * This file only adapts them to the core's JSON protocol:
 *   - `deps` arrives as data: `ids`, the new ids Swift made (UUID, lower case,
 *     as crypto.randomUUID), handed out in order; `today`, the device's local
 *     date. Every reply says how many ids it used (`idsUsed`), so a
 *     deterministic id sequence in the tests advances exactly as the web's
 *     `newId()` counter would.
 *   - Record operations take the whole AppState and a department id, and
 *     return the new AppState: the record is replaced as the web store's
 *     updateRecord() replaces it. Creating a department appends it and makes
 *     it active, as the store's createDepartment()/addDepartment() do.
 *   - Read-only helpers (Grade users, the current Attachment, date ranges,
 *     the inherited-sessions summary, column detection, the review rows)
 *     return the web functions' own results.
 *
 * apple/scripts/make-setup-goldens.mts calls these same functions in Node,
 * which is how the parity goldens prove Apple and the web write the same bytes.
 */
import { PACKS, RULES, checkDepartment, monthOf, rulePack, rulePackDiff } from '@rota/engine';
import type { AcademicDay, Department, Grade, Id, ISODate, RulePack, RuleSettings, Slot } from '@rota/engine';
import { inheritedSummary } from '../../apps/web/src/features/setup/DoctorForm';
import { createsPostCallDay, endTime } from '../../apps/web/src/features/setup/callHours';
import { dateRange, thisMonthRange, thisQuarterRange } from '../../apps/web/src/features/setup/dates';
import { UNIT_LABELS, unitLabel, unitLabelPlural } from '../../apps/web/src/features/setup/labels';
import { lastDaysBefore, openingBalanceResolved, trainingYearStart } from '../../apps/web/src/features/setup/openingBalance';
import * as ops from '../../apps/web/src/features/setup/ops';
import type { DoctorFormInput, OpDeps, SlotFormInput } from '../../apps/web/src/features/setup/ops';
import { latestCalls } from '../../apps/web/src/state/selectors';
import { applyDoctorImport, includedRows, unitNameKey } from '../../apps/web/src/features/import-doctors/apply';
import { buildRows, detectColumns, type DetectedColumns, type ImportRow } from '../../apps/web/src/features/import-doctors/model';
import { readPastedText, readTableFile, type Grid } from '../../apps/web/src/import/table';
import { newDepartmentRecord, sampleDepartmentRecord } from '../../apps/web/src/state/factory';
import type { AppState, DepartmentRecord } from '../../apps/web/src/state/types';

/** `deps` as Swift sends it. */
export interface DepsInput {
  /** New ids, used in order; a request that needs more than it was given fails. */
  ids?: string[];
  /** Today on the device's own clock, YYYY-MM-DD. */
  today?: ISODate;
}

/** Every setup reply: the operation's own result, and how many of the given ids it used. */
export interface SetupReply {
  value: unknown;
  idsUsed: number;
}

class Deps implements OpDeps {
  used = 0;
  constructor(private readonly input: DepsInput) {}
  newId(): string {
    const ids = this.input.ids ?? [];
    if (this.used >= ids.length) throw new Error(`The request needed more than the ${ids.length} new id(s) it was given.`);
    return ids[this.used++]!;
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

/** The store's addDepartment(): appended, and made the active department. */
function addDepartment(state: AppState, record: DepartmentRecord): AppState {
  return { ...state, departments: [...state.departments, record], activeDepartmentId: record.department.id };
}

function recordOf(state: AppState, departmentId: Id): DepartmentRecord {
  const record = state.departments.find((r) => r.department.id === departmentId);
  if (!record) throw new Error(`There is no department "${departmentId}".`);
  return record;
}

/**
 * newDepartmentRecord() takes its id from crypto.randomUUID(). The core hands
 * it the id Swift made instead, by lending crypto a randomUUID for this one call.
 */
function withRandomUUID<T>(next: () => string, body: () => T): T {
  const target = globalThis.crypto as Crypto & { randomUUID: () => string };
  const own = Object.getOwnPropertyDescriptor(target, 'randomUUID');
  Object.defineProperty(target, 'randomUUID', { value: next, configurable: true, writable: true });
  try {
    return body();
  } finally {
    if (own) Object.defineProperty(target, 'randomUUID', own);
    else delete (target as { randomUUID?: unknown }).randomUUID;
  }
}

/** The record operations steps 1–3 and the doctor import use, by request kind. */
const RECORD_OPS = {
  setDepartmentName: ops.setDepartmentName,
  setWeekendDays: ops.setWeekendDays,
  setLateFinishAfter: (record: DepartmentRecord, input: { value: string | null }, deps: OpDeps) =>
    ops.setLateFinishAfter(record, { value: input.value ?? undefined }, deps),
  setBurdenWeight: (record: DepartmentRecord, input: { name: string; value: number | null }, deps: OpDeps) =>
    ops.setBurdenWeight(record, { name: input.name, value: input.value ?? undefined }, deps),
  setSessionHours: ops.setSessionHours,
  setTrainingYearStartMonth: ops.setTrainingYearStartMonth,
  setUnitLabel: ops.setUnitLabel,
  addGrade: ops.addGrade,
  renameGrade: ops.renameGrade,
  setGradeResident: ops.setGradeResident,
  removeGrade: ops.removeGrade,
  reapplyPreset: ops.reapplyPreset,
  addUnit: ops.addUnit,
  renameUnit: ops.renameUnit,
  removeUnit: ops.removeUnit,
  upsertDoctor: ops.upsertDoctor,
  upsertResident: ops.upsertResident,
  deleteDoctor: ops.deleteDoctor,
  applyDoctorImport: (record: DepartmentRecord, input: { rows: ImportRow[] }, deps: OpDeps) => applyDoctorImport(record, input.rows, deps),
  addTemplateSlots: ops.addTemplateSlots,
  moveSlot: ops.moveSlot,
  upsertSlot: ops.upsertSlot,
  removeSlot: ops.removeSlot,
  setAcademicDayEnabled: ops.setAcademicDayEnabled,
  patchAcademicDay: (record: DepartmentRecord, input: { change: Partial<AcademicDay> }, deps: OpDeps) =>
    ops.patchAcademicDay(record, { change: withoutNulls(input.change) }, deps),
  setAcademicGradeReleased: ops.setAcademicGradeReleased,
  addAcademicDoctor: ops.addAcademicDoctor,
  removeAcademicDoctor: ops.removeAcademicDoctor,
  patchRule: (record: DepartmentRecord, input: { id: keyof RuleSettings; change: Record<string, unknown> }, deps: OpDeps) =>
    ops.patchRule(record, { id: input.id, change: withoutNulls(input.change) } as never, deps),
  setRuleGradeLimit: (
    record: DepartmentRecord,
    input: { rule: 'maxCallsPerMonth' | 'maxWeekendsPerMonth'; gradeId: Id; value: number | null },
    deps: OpDeps,
  ) => ops.setRuleGradeLimit(record, { ...input, value: input.value ?? undefined }, deps),
  setTrainingLevelLimit: (record: DepartmentRecord, input: { key: string; value: number | null }, deps: OpDeps) =>
    ops.setTrainingLevelLimit(record, { ...input, value: input.value ?? undefined }, deps),
  setClinicPostCallPart: ops.setClinicPostCallPart,
  resetRulesToPreset: ops.resetRulesToPreset,
  applyRulePack: (record: DepartmentRecord, input: { packId: RulePack['id'] }, deps: OpDeps) =>
    ops.applyRulePack(record, input, deps),
  ensureFirstMonth: ops.ensureFirstMonth,
  setFirstMonth: (record: DepartmentRecord, input: { month: string | null }, deps: OpDeps) =>
    ops.setFirstMonth(record, { month: input.month ?? null }, deps),
  setOpeningCell: ops.setOpeningCell,
  setOpeningTotal: ops.setOpeningTotal,
  setHolidayWorked: ops.setHolidayWorked,
  skipOpeningBalance: ops.skipOpeningBalance,
  completeSetup: ops.completeSetup,
} as const satisfies Record<string, (record: DepartmentRecord, input: never, deps: OpDeps) => DepartmentRecord>;

/**
 * One rule's parameter changes as display text ("max: 72, windowHours: 168"),
 * so Swift renders the diff without interpreting rule shapes (§44).
 */
function formatParams(value: object | undefined): string {
  if (!value) return '—';
  const entries = Object.entries(value);
  if (entries.length === 0) return '—';
  return entries.map(([key, v]) => `${key}: ${JSON.stringify(v)}`).join(', ');
}

/**
 * JSON has no undefined: Swift sends null for an omitted patch member, and
 * the web reads undefined as "omit this key". Shallow: the patch members are
 * scalars, arrays and grade maps the operations replace whole.
 */
function withoutNulls<T extends Record<string, unknown>>(change: T): { [K in keyof T]: Exclude<T[K], null> | undefined } {
  return Object.fromEntries(Object.entries(change).map(([key, value]) => [key, value ?? undefined])) as {
    [K in keyof T]: Exclude<T[K], null> | undefined;
  };
}

export type RecordOpKind = keyof typeof RECORD_OPS;
export const RECORD_OP_KINDS = Object.keys(RECORD_OPS) as RecordOpKind[];

/** The read-only and state-level kinds. */
export const SETUP_HELPER_KINDS = [
  'newDepartmentRecord',
  'sampleDepartmentRecord',
  'addDepartment',
  'doctorFromForm',
  'sessionHoursInputProblem',
  'setupView',
  'gradeUsers',
  'presetFor',
  'currentAttachment',
  'dateRange',
  'thisMonthRange',
  'thisQuarterRange',
  'inheritedSummary',
  'readable',
  'readTableFile',
  'readPastedText',
  'detectColumns',
  'buildRows',
  'importSummary',
  'slotFromForm',
  'cyclePreview',
  'gradeSelection',
  'templateSlots',
  'callHoursEnd',
  'createsPostCallDay',
  'rulesCatalog',
  'rulePacks',
  'rulePackDiff',
  'openingBalanceView',
] as const;

export type SetupHelperKind = (typeof SETUP_HELPER_KINDS)[number];
export type SetupKind = RecordOpKind | SetupHelperKind;
export const SETUP_KINDS: readonly SetupKind[] = [...RECORD_OP_KINDS, ...SETUP_HELPER_KINDS];

export function isSetupKind(kind: string): kind is SetupKind {
  return (SETUP_KINDS as readonly string[]).includes(kind);
}

/** A local-noon Date on `today` (YYYY-MM-DD): dates.ts reads the local calendar, which then gives `today` in any time zone. */
function localNoon(today: ISODate): Date {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
}

function base64Bytes(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// The payload shapes Swift sends (apple/Evenrota/Setup/SetupCore.swift).
interface StateInput {
  state: AppState;
  departmentId: Id;
}

/** Runs one setup request. `payload` is the parsed JSON Swift sent. */
export async function runSetup(kind: SetupKind, payload: unknown): Promise<SetupReply> {
  const p = payload as Record<string, unknown> & { deps?: DepsInput };
  const deps = new Deps(p.deps ?? {});
  const value = await run(kind, p, deps);
  return { value, idsUsed: deps.used };
}

async function run(kind: SetupKind, p: Record<string, unknown>, deps: Deps): Promise<unknown> {
  if (kind in RECORD_OPS) {
    const { state, departmentId, input } = p as unknown as StateInput & { input: unknown };
    const op = RECORD_OPS[kind as RecordOpKind] as (record: DepartmentRecord, input: unknown, deps: OpDeps) => DepartmentRecord;
    return updateRecord(state, departmentId, (r) => op(r, input ?? {}, deps));
  }
  switch (kind as SetupHelperKind) {
    case 'newDepartmentRecord': {
      const { name, presetId } = p as { name: string; presetId: 'saudi-scfhs' | 'generic' };
      return withRandomUUID(() => deps.newId(), () => newDepartmentRecord(name, presetId));
    }
    case 'sampleDepartmentRecord':
      return sampleDepartmentRecord(deps);
    case 'addDepartment': {
      const { state, record } = p as { state: AppState; record: DepartmentRecord };
      return addDepartment(state, record);
    }
    case 'sessionHoursInputProblem': return ops.sessionHoursInputProblem((p as {raw: string}).raw) ?? null;
    case 'doctorFromForm': {
      // The doctor being edited is looked up in the department, as the web
      // form receives it, so its keys keep their stored order.
      const { state, departmentId, doctorId, form } = p as unknown as StateInput & {
        doctorId: Id | null;
        form: Omit<DoctorFormInput, 'initial'>;
      };
      const record = recordOf(state, departmentId);
      const initial = doctorId === null ? null : record.department.doctors.find((d) => d.id === doctorId);
      if (initial === undefined) throw new Error(`There is no doctor "${doctorId}".`);
      return ops.doctorFromForm({ ...form, initial }, deps);
    }
    case 'setupView':
      return setupView(p as unknown as StateInput, deps);
    case 'gradeUsers': {
      const { state, departmentId, gradeId } = p as unknown as StateInput & { gradeId: Id };
      return ops.gradeUsers(recordOf(state, departmentId).department, gradeId);
    }
    case 'presetFor':
      return ops.presetFor((p as { presetId: string }).presetId);
    case 'currentAttachment': {
      const { state, departmentId, residentId } = p as unknown as StateInput & { residentId: Id };
      return ops.currentAttachment(recordOf(state, departmentId).department, residentId, deps.today()) ?? null;
    }
    case 'dateRange': {
      const { from, to } = p as { from: ISODate; to: ISODate };
      return dateRange(from, to);
    }
    case 'thisMonthRange':
      return thisMonthRange(localNoon(deps.today()));
    case 'thisQuarterRange':
      return thisQuarterRange(localNoon(deps.today()));
    case 'inheritedSummary': {
      const { state, departmentId, consultantId, from, to } = p as unknown as StateInput & { consultantId: Id; from: ISODate; to: ISODate };
      const consultant = recordOf(state, departmentId).department.doctors.find((d) => d.id === consultantId);
      if (!consultant) throw new Error(`There is no doctor "${consultantId}".`);
      return inheritedSummary(consultant, { from, to });
    }
    case 'readable': {
      const { problem, names } = p as { problem: string; names: Record<string, string> };
      return ops.readable(problem, new Map(Object.entries(names)));
    }
    case 'readTableFile': {
      // A File built from the bytes, as the web's file input hands it over.
      const { name, bytes } = p as { name: string; bytes: string };
      return readTableFile(new File([base64Bytes(bytes)], name));
    }
    case 'readPastedText':
      return readPastedText((p as { text: string }).text);
    case 'detectColumns':
      return detectColumns((p as { header: string[] }).header);
    case 'buildRows': {
      const { state, departmentId, grid, columns } = p as unknown as StateInput & { grid: Grid; columns: DetectedColumns };
      return buildRows(grid, columns, recordOf(state, departmentId).department);
    }
    case 'importSummary': {
      // The review's summary line, as ImportDoctorsDialog counts it.
      const rows = (p as { rows: ImportRow[] }).rows;
      const included = includedRows(rows);
      const newUnits = new Set(included.filter((row) => row.unitName && !row.unitId).map((row) => unitNameKey(row.unitName!))).size;
      return { doctors: included.length, newUnits };
    }
    case 'cyclePreview':
    case 'slotFromForm': {
      // SlotForm's save: the Slot edited (null for a new one) is looked up
      // in the department, as the web form receives it, and the unique-name
      // check runs against the department's Slots, as SlotsStep passes them
      // (minus the Slot edited, which the operation excludes by id anyway).
      const { state, departmentId, slotId, ...fields } = p as unknown as StateInput & {
        slotId: Id | null;
      } & Omit<SlotFormInput, 'initial' | 'otherSlots'>;
      const dept = recordOf(state, departmentId).department;
      const initial: Slot | null | undefined = slotId === null ? null : dept.slots.find((s) => s.id === slotId);
      if (initial === undefined) throw new Error(`There is no slot "${slotId}".`);
      const input = { ...fields, initial, otherSlots: dept.slots, doctorIds: dept.doctors.map(d => d.id) };
      return kind === 'cyclePreview' ? ops.cyclePreview(input) : ops.slotFromForm(input, deps);
    }
    case 'gradeSelection': {
      const { grades, selected, gradeId, on } = p as unknown as { grades: Grade[]; selected: Id[] | null; gradeId: Id; on: boolean };
      return ops.gradeSelection(grades, selected ?? undefined, gradeId, on) ?? null;
    }
    case 'templateSlots':
      // The "Start from a template" menu's entries, names as the core's t() writes them (206y §18(iv)).
      return ops.templateSlots().map(({ id, name }) => ({ id, name }));
    case 'callHoursEnd': {
      const { start, hours } = p as { start: string; hours: number };
      return endTime({ start, hours });
    }
    case 'createsPostCallDay': {
      const { start, hours } = p as { start: string; hours: number };
      return createsPostCallDay({ start, hours });
    }
    case 'rulesCatalog':
      // The configurable rules (RULES minus the structural rows):
      // fairness and maxContinuousHours keep their words in the String Catalog.
      return Object.values(RULES)
        .filter((rule) => !rule.structural)
        .map(({ id, title, description, structural }) => ({ id, title, description, structural }));
    case 'rulePacks':
      // The pack cards (plan 222b): display fields only; provision text and
      // the diff travel through rulePackDiff. No pack applies itself.
      return PACKS.map((pack) => ({
        id: pack.id,
        version: pack.version,
        published: pack.published,
        jurisdiction: pack.jurisdiction,
        scope: pack.scope,
        effectiveFrom: pack.effective.from,
        effectiveTo: pack.effective.to ?? null,
        base: pack.base ?? null,
        sourceTitle: pack.source.title,
        sourceUrl: pack.source.url,
        sourceLocator: (pack.source as { locator?: string }).locator ?? null,
      }));
    case 'rulePackDiff': {
      // The preview rows for one pack against the department's stored rules,
      // flattened so Swift stays presentational (no logic in Swift, §44).
      const { state, departmentId, packId } = p as unknown as StateInput & { packId: RulePack['id'] };
      const pack = rulePack(packId);
      return rulePackDiff(recordOf(state, departmentId).department.rules, pack).map((row) => ({
        packId: row.packId,
        version: row.version,
        provisionId: row.provisionId,
        label: row.label,
        kind: row.kind,
        rowKind: row.rowKind,
        rule: row.rule ?? null,
        status: row.status ?? null,
        currentText: formatParams(row.currentValue),
        packText: formatParams(row.packValue),
        note: row.note ?? null,
        reason: row.reason ?? null,
        citationTitle: row.citation.title,
        citationUrl: row.citation.url,
        citationLocator: row.citation.locator ?? null,
      }));
    }
    case 'openingBalanceView':
      return openingBalanceView(p as unknown as StateInput);
  }
}

/**
 * What the setup screens show for one department, computed once per change
 * by the web's own helpers: the Unit words, the Preset's notes and Grades,
 * who uses each Grade, each resident's current Attachment and every
 * Attachment's date range.
 */
function setupView({ state, departmentId }: StateInput, deps: Deps) {
  const record = recordOf(state, departmentId);
  const dept: Department = record.department;
  const preset = ops.presetFor(record.presetId);
  const gradeUsers: Record<string, string[]> = {};
  for (const grade of dept.grades) gradeUsers[grade.id] = ops.gradeUsers(dept, grade.id);
  const currentAttachments: Record<string, { consultantId: Id; from: ISODate; to: ISODate; range: string }> = {};
  const residentGradeIds = new Set(dept.grades.filter((g) => g.isResident).map((g) => g.id));
  for (const doctor of dept.doctors) {
    if (!residentGradeIds.has(doctor.gradeId)) continue;
    const attachment = ops.currentAttachment(dept, doctor.id, deps.today());
    if (attachment) {
      currentAttachments[doctor.id] = { consultantId: attachment.consultantId, from: attachment.from, to: attachment.to, range: dateRange(attachment.from, attachment.to) };
    }
  }
  // The set-up checks (SetupChecks.tsx): the engine's problems with ids
  // replaced by names, so the card needs no second call and stays in step
  // with every autosave.
  const names = new Map(dept.doctors.map((doc) => [doc.id, doc.name]));
  return {
    unitLabel: unitLabel(record),
    unitLabelPlural: unitLabelPlural(record),
    unitLabels: UNIT_LABELS,
    presetNotes: preset.notes,
    presetGradeIds: preset.grades.map((g) => g.id),
    gradeUsers,
    currentAttachments,
    attachmentRanges: dept.attachments.map((a) => dateRange(a.from, a.to)),
    checkProblems: checkDepartment(dept).map((problem) => ops.readable(problem, names)),
  };
}

/**
 * Everything OpeningBalanceStep derives from the record on every render,
 * in one call so Swift stays out of the arithmetic: the required window,
 * the previous month's imported Calls when they exist, each Slot's eligible
 * doctors, the totals doctors, the holiday names, the carry-over badge, the
 * Training Year hint, whether the step is resolved or skipped, the typed
 * Calls on the window's dates, the saved totals and the Holidays worked.
 */
function openingBalanceView({ state, departmentId }: StateInput) {
  const record = recordOf(state, departmentId);
  const dept: Department = record.department;
  const firstMonth = record.firstMonth ?? null;
  const dates = firstMonth ? lastDaysBefore(firstMonth) : [];
  const previousMonth = firstMonth && dates[0] ? monthOf(dates[0]) : null;
  const importedMonth = previousMonth ? record.months[previousMonth] : undefined;
  const eligible = (slotGradeIds: string[]) => dept.doctors.filter((doc) => slotGradeIds.includes(doc.gradeId)).map((doc) => doc.id);
  const slotDoctors = new Set(dept.slots.flatMap((slot) => eligible(slot.gradeIds)));
  return {
    firstMonth,
    dates,
    previousMonth,
    imported: importedMonth !== undefined,
    importedCalls: importedMonth ? latestCalls(importedMonth) : [],
    slots: dept.slots.map((slot) => ({ id: slot.id, name: slot.name, doctorIds: eligible(slot.gradeIds) })),
    totalsDoctors: dept.doctors.filter((doc) => slotDoctors.has(doc.id)).map((doc) => ({ id: doc.id, name: doc.name })),
    holidayNames: [...new Set(dept.holidays.map((holiday) => holiday.name))],
    carryOver: dept.rules.fairness.carryOver,
    trainingYearStart: firstMonth ? trainingYearStart(firstMonth, dept.trainingYearStartMonth) : null,
    resolved: openingBalanceResolved(record),
    skipped: record.openingBalanceSkipped,
    listCells: dates.flatMap(date => dept.slots.map(slot => ops.openingCellView(record, date, slot.id))),
    cells: record.history.filter((call) => dates.includes(call.date)),
    totals: record.openingTotals,
    holidaysWorked: record.holidayHistory,
  };
}
