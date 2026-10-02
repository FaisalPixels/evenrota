/**
 * The doctor import's Confirm (plan 005) as a pure operation (plan 206w):
 * the web dialog and the Apple core both call it, so imported doctors are
 * written identically.
 */
import type { Doctor } from '@rota/engine';
import type { DepartmentRecord } from '../../state/types';
import type { OpDeps } from '../setup/ops';
import type { ImportRow } from './model';
import { asciiDigits } from '../../import/names';

/**
 * A Unit name's identity in the doctor import (DECISIONS §46): spacing, case
 * and digit form ignored; letters, digits and punctuation kept, so "Unit 1"
 * and "Unit 2" stay two Units.
 */
export function unitNameKey(name: string): string {
  return asciiDigits(name).trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The rows Confirm adds: ticked, with a Grade. */
export function includedRows(rows: ImportRow[]): ImportRow[] {
  return rows.filter((row) => row.include && row.gradeId);
}

/**
 * Adds the included rows as doctors. Units named by a row but not yet in the
 * department are created first: one per unitNameKey, named with the first
 * spelling seen in row order. Each doctor's keys are id, name, gradeId,
 * unitId, phone, plus trainingLevel for a resident Grade only.
 */
export function applyDoctorImport(record: DepartmentRecord, rows: ImportRow[], deps: OpDeps): DepartmentRecord {
  const included = includedRows(rows);
  const firstSpellingByKey = new Map<string, string>();
  for (const row of included) {
    if (!row.unitName || row.unitId) continue;
    const key = unitNameKey(row.unitName);
    if (!firstSpellingByKey.has(key)) firstSpellingByKey.set(key, row.unitName);
  }
  const d = record.department;
  const createdUnits = [...firstSpellingByKey.values()].map((name) => ({ id: deps.newId(), name }));
  const createdIdByKey = new Map(createdUnits.map((unit) => [unitNameKey(unit.name), unit.id]));
  const doctors: Doctor[] = included.map((row) => {
    const grade = d.grades.find((g) => g.id === row.gradeId);
    return {
      id: deps.newId(),
      name: row.name,
      gradeId: row.gradeId!,
      unitId: row.unitId ?? (row.unitName ? createdIdByKey.get(unitNameKey(row.unitName)) : undefined),
      phone: row.phone,
      // Training Level applies to resident Grades only.
      ...(grade?.isResident && row.trainingLevel !== undefined ? { trainingLevel: row.trainingLevel } : {}),
    };
  });
  return { ...record, department: { ...d, units: [...d.units, ...createdUnits], doctors: [...d.doctors, ...doctors] } };
}
