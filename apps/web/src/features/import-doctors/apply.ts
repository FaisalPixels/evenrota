/**
 * The doctor import's Confirm (plan 005) as a pure operation (plan 206w):
 * the web dialog and the Apple core both call it, so imported doctors are
 * written identically.
 */
import type { Doctor } from '@rota/engine';
import type { DepartmentRecord } from '../../state/types';
import type { OpDeps } from '../setup/ops';
import type { ImportRow } from './model';

/** The rows Confirm adds: ticked, with a Grade. */
export function includedRows(rows: ImportRow[]): ImportRow[] {
  return rows.filter((row) => row.include && row.gradeId);
}

/**
 * Adds the included rows as doctors. Units named by a row but not yet in the
 * department are created first (one per name, matched case-insensitively
 * afterwards). Each doctor's keys are id, name, gradeId, unitId, phone, plus
 * trainingLevel for a resident Grade only.
 */
export function applyDoctorImport(record: DepartmentRecord, rows: ImportRow[], deps: OpDeps): DepartmentRecord {
  const included = includedRows(rows);
  const newUnitNames = [...new Set(included.filter((row) => row.unitName && !row.unitId).map((row) => row.unitName!))];
  const d = record.department;
  const createdUnits = newUnitNames.map((name) => ({ id: deps.newId(), name }));
  const unitIdByName = new Map([...d.units, ...createdUnits].map((unit) => [unit.name.toLowerCase(), unit.id]));
  const doctors: Doctor[] = included.map((row) => {
    const grade = d.grades.find((g) => g.id === row.gradeId);
    return {
      id: deps.newId(),
      name: row.name,
      gradeId: row.gradeId!,
      unitId: row.unitName ? unitIdByName.get(row.unitName.toLowerCase()) : undefined,
      phone: row.phone,
      // Training Level applies to resident Grades only.
      ...(grade?.isResident && row.trainingLevel !== undefined ? { trainingLevel: row.trainingLevel } : {}),
    };
  });
  return { ...record, department: { ...d, units: [...d.units, ...createdUnits], doctors: [...d.doctors, ...doctors] } };
}
