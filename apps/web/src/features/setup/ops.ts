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
import type { Department, Grade, ISODate, Id, Preset, Weekday } from '@rota/engine';
import type { DepartmentRecord, UnitLabel } from '../../state/types';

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
