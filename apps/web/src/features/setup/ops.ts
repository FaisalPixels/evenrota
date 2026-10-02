/**
 * Setup edits as pure operations (plan 206w, DECISIONS §44). Every rule that
 * changes a department during setup lives here, so the web screens and the
 * Apple core run one implementation and write identical records: the same
 * values, the same omitted fields and the same key order.
 *
 * Each record operation takes `(record, input, deps)` and returns a new
 * DepartmentRecord; nothing is mutated. `deps` supplies new ids and today's
 * date, so callers (and tests) decide where those come from.
 */
import { genericPreset, saudiScfhsPreset } from '@rota/engine';
import type { Attachment, Department, Doctor, Grade, ISODate, Id, Preset, SessionPattern, Weekday } from '@rota/engine';
import type { DepartmentRecord, UnitLabel } from '../../state/types';
import { departmentWithoutDoctor } from './departmentWithoutDoctor';
import { unitLabel } from './labels';

export interface OpDeps {
  /** A new, unique id (the web passes crypto.randomUUID). */
  newId(): string;
  /** Today on the Scheduler's own clock, as YYYY-MM-DD. */
  today(): ISODate;
}

/** Rewrites the department inside a record, keeping every other field. */
function withDepartment(record: DepartmentRecord, fn: (d: Department) => Department): DepartmentRecord {
  return { ...record, department: fn(record.department) };
}

// ── Department step ──────────────────────────────────────────────────────

export function presetFor(presetId: string): Preset {
  return presetId === 'saudi-scfhs' ? saudiScfhsPreset() : genericPreset();
}

/** A new Grade's id is a slug of its name, unless that clashes, when a new id is used. */
export function newGradeId(name: string, existing: Grade[], deps: OpDeps): string {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!slug) return deps.newId();
  return existing.some((g) => g.id === slug) ? deps.newId() : slug;
}

/** The doctors, then the Slots, that use a Grade: a Grade in use cannot be removed. */
export function gradeUsers(dept: Department, gradeId: Id): string[] {
  const users = dept.doctors.filter((doc) => doc.gradeId === gradeId).map((doc) => doc.name);
  const slots = dept.slots.filter((slot) => slot.gradeIds.includes(gradeId)).map((slot) => slot.name);
  return [...users, ...slots];
}

export function setDepartmentName(record: DepartmentRecord, input: { name: string }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({ ...d, name: input.name }));
}

export function setWeekendDays(record: DepartmentRecord, input: { weekendDays: Weekday[] }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({ ...d, weekendDays: input.weekendDays }));
}

export function setTrainingYearStartMonth(record: DepartmentRecord, input: { month: number }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({ ...d, trainingYearStartMonth: input.month }));
}

export function setUnitLabel(record: DepartmentRecord, input: { unitLabel: UnitLabel }, _deps: OpDeps): DepartmentRecord {
  return { ...record, unitLabel: input.unitLabel };
}

/** Adds a non-resident Grade named `name` (trimmed); a blank name changes nothing. */
export function addGrade(record: DepartmentRecord, input: { name: string }, deps: OpDeps): DepartmentRecord {
  const name = input.name.trim();
  if (!name) return record;
  return withDepartment(record, (d) => ({ ...d, grades: [...d.grades, { id: newGradeId(name, d.grades, deps), name, isResident: false }] }));
}

export function renameGrade(record: DepartmentRecord, input: { gradeId: Id; name: string }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({
    ...d,
    grades: d.grades.map((g) => (g.id === input.gradeId ? { ...g, name: input.name } : g)),
  }));
}

export function setGradeResident(record: DepartmentRecord, input: { gradeId: Id; isResident: boolean }, _deps: OpDeps): DepartmentRecord {
  const { isResident } = input;
  return withDepartment(record, (d) => ({
    ...d,
    grades: d.grades.map((g) => (g.id === input.gradeId ? { ...g, isResident } : g)),
  }));
}

/** Removes a Grade nobody uses; a Grade still used by a doctor or Slot stays. */
export function removeGrade(record: DepartmentRecord, input: { gradeId: Id }, _deps: OpDeps): DepartmentRecord {
  if (gradeUsers(record.department, input.gradeId).length > 0) return record;
  return withDepartment(record, (d) => ({ ...d, grades: d.grades.filter((g) => g.id !== input.gradeId) }));
}

/** Re-apply Preset: Grades, rules, weekend and Academic Day go back to the Preset's. */
export function reapplyPreset(record: DepartmentRecord, _input: Record<string, never>, _deps: OpDeps): DepartmentRecord {
  const preset = presetFor(record.presetId);
  return withDepartment(record, (d) => ({
    ...d,
    grades: preset.grades,
    rules: preset.rules,
    weekendDays: preset.weekendDays,
    academicDay: preset.academicDay,
  }));
}

// ── Units, consultants and residents ─────────────────────────────────────

/** Adds a Unit named after the department's unit word and its position: "Unit 3". */
export function addUnit(record: DepartmentRecord, _input: Record<string, never>, deps: OpDeps): DepartmentRecord {
  const unitWord = unitLabel(record);
  return withDepartment(record, (d) => ({ ...d, units: [...d.units, { id: deps.newId(), name: `${unitWord} ${d.units.length + 1}` }] }));
}

export function renameUnit(record: DepartmentRecord, input: { unitId: Id; name: string }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({ ...d, units: d.units.map((u) => (u.id === input.unitId ? { ...u, name: input.name } : u)) }));
}

/** Removes a Unit; its doctors keep their place but lose the Unit. */
export function removeUnit(record: DepartmentRecord, input: { unitId: Id }, _deps: OpDeps): DepartmentRecord {
  const { unitId } = input;
  return withDepartment(record, (d) => ({
    ...d,
    units: d.units.filter((u) => u.id !== unitId),
    doctors: d.doctors.map((doc) => (doc.unitId === unitId ? { ...doc, unitId: undefined } : doc)),
  }));
}

/** Replaces the doctor with the same id, or appends a new one. */
export function upsertDoctor(record: DepartmentRecord, input: { doctor: Doctor }, _deps: OpDeps): DepartmentRecord {
  const { doctor } = input;
  return withDepartment(record, (d) => ({
    ...d,
    doctors: d.doctors.some((doc) => doc.id === doctor.id) ? d.doctors.map((doc) => (doc.id === doctor.id ? doctor : doc)) : [...d.doctors, doctor],
  }));
}

/** upsertDoctor for a resident, whose Attachments are replaced by `attachments`. */
export function upsertResident(record: DepartmentRecord, input: { doctor: Doctor; attachments: Attachment[] }, _deps: OpDeps): DepartmentRecord {
  const { doctor, attachments } = input;
  return withDepartment(record, (d) => ({
    ...d,
    doctors: d.doctors.some((doc) => doc.id === doctor.id) ? d.doctors.map((doc) => (doc.id === doctor.id ? doctor : doc)) : [...d.doctors, doctor],
    attachments: [...d.attachments.filter((a) => a.residentId !== doctor.id), ...attachments],
  }));
}

/** Deletes a doctor with their Attachments and Academic Day list entries (departmentWithoutDoctor). */
export function deleteDoctor(record: DepartmentRecord, input: { doctorId: Id }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => departmentWithoutDoctor(d, input.doctorId));
}

/** The resident's Attachment covering `today`, else their earliest, else nothing. */
export function currentAttachment(dept: Department, residentId: Id, today: ISODate): Attachment | undefined {
  const own = dept.attachments.filter((a) => a.residentId === residentId);
  return own.find((a) => a.from <= today && today <= a.to) ?? [...own].sort((a, b) => (a.from < b.from ? -1 : 1))[0];
}

/** Every session list the doctor form edits, empty lists included. */
export type SessionDraft = Required<Pick<SessionPattern, 'orWeekdays' | 'orDates' | 'orCancelled' | 'clinics' | 'clinicDates' | 'clinicCancelled'>>;

/** The doctor form's fields as typed: strings for inputs, '' for blank. */
export interface DoctorFormInput {
  /** The doctor being edited, or null for a new one. */
  initial: Doctor | null;
  /** Residents carry a Training Level and Attachments. */
  resident: boolean;
  name: string;
  gradeId: string;
  unitId: string;
  phone: string;
  activeFrom: string;
  activeTo: string;
  trainingLevel: string;
  sessions: SessionDraft;
  maxCalls: string;
  maxWeekends: string;
  blockedWeekdays: Weekday[];
  excludedSlotIds: string[];
  attachments: { consultantId: string; from: string; to: string }[];
}

export type DoctorFormResult =
  | { ok: true; doctor: Doctor; attachments: Attachment[] }
  | { ok: false; error: 'nameRequired' | 'gradeRequired' };

/**
 * The doctor form's save: trims text, writes undefined for blank fields (so
 * JSON omits them), keeps sessions and the Exception only when non-empty,
 * a Training Level for residents only, and complete Attachments only.
 */
export function doctorFromForm(input: DoctorFormInput, deps: OpDeps): DoctorFormResult {
  const { initial, resident, sessions } = input;
  if (!input.name.trim()) return { ok: false, error: 'nameRequired' };
  if (!input.gradeId) return { ok: false, error: 'gradeRequired' };

  const cleanSessions: SessionPattern = {};
  if (sessions.orWeekdays.length) cleanSessions.orWeekdays = sessions.orWeekdays;
  if (sessions.orDates.length) cleanSessions.orDates = sessions.orDates;
  if (sessions.orCancelled.length) cleanSessions.orCancelled = sessions.orCancelled;
  if (sessions.clinics.length) cleanSessions.clinics = sessions.clinics;
  if (sessions.clinicDates.length) cleanSessions.clinicDates = sessions.clinicDates;
  if (sessions.clinicCancelled.length) cleanSessions.clinicCancelled = sessions.clinicCancelled;

  const exception: Doctor['exception'] = {};
  if (input.maxCalls) exception.maxCallsPerMonth = Number(input.maxCalls);
  if (input.maxWeekends) exception.maxWeekendsPerMonth = Number(input.maxWeekends);
  if (input.blockedWeekdays.length) exception.blockedWeekdays = input.blockedWeekdays;
  if (input.excludedSlotIds.length) exception.excludedSlotIds = input.excludedSlotIds;

  const doctor: Doctor = {
    ...(initial ?? { id: deps.newId() }),
    name: input.name.trim(),
    gradeId: input.gradeId,
    unitId: input.unitId || undefined,
    phone: input.phone.trim() || undefined,
    activeFrom: input.activeFrom || undefined,
    activeTo: input.activeTo || undefined,
    ...(resident && input.trainingLevel ? { trainingLevel: Number(input.trainingLevel) } : resident ? { trainingLevel: undefined } : {}),
    // Written unconditionally so emptied sessions/exception override the initial spread.
    sessions: Object.keys(cleanSessions).length ? cleanSessions : undefined,
    exception: Object.keys(exception).length ? exception : undefined,
  };

  const attachments: Attachment[] = resident
    ? input.attachments
        .filter((a) => a.consultantId && a.from && a.to)
        .map((a) => ({ residentId: initial?.id ?? doctor.id, consultantId: a.consultantId, from: a.from, to: a.to }))
    : [];
  return { ok: true, doctor, attachments };
}
