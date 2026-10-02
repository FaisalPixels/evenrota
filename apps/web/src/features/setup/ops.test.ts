import { describe, expect, it } from 'vitest';
import { genericPreset, saudiScfhsPreset } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import type { OpDeps } from './ops';
import {
  addGrade,
  gradeUsers,
  newGradeId,
  reapplyPreset,
  removeGrade,
  renameGrade,
  setDepartmentName,
  setGradeResident,
  setTrainingYearStartMonth,
  setUnitLabel,
  setWeekendDays,
} from './ops';

/** Ids id-1, id-2… and a fixed date, so every result is exact. */
function fakeDeps(today = '2026-04-15'): OpDeps & { issued: string[] } {
  const issued: string[] = [];
  return {
    issued,
    newId: () => {
      const id = `id-${issued.length + 1}`;
      issued.push(id);
      return id;
    },
    today: () => today,
  };
}

function generic(): DepartmentRecord {
  const record = newDepartmentRecord('Ops Test', 'generic');
  return { ...record, department: { ...record.department, id: 'dept-1' } };
}

function saudi(): DepartmentRecord {
  const record = newDepartmentRecord('Ops Saudi', 'saudi-scfhs');
  return { ...record, department: { ...record.department, id: 'dept-2' } };
}

/** Deep-frozen copies prove an operation never mutates its input. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

describe('Department step operations', () => {
  it('setDepartmentName, setWeekendDays, setTrainingYearStartMonth and setUnitLabel write one field', () => {
    const deps = fakeDeps();
    const before = frozen(generic());
    let r = setDepartmentName(before, { name: 'قسم الجراحة ١٢' }, deps);
    r = setWeekendDays(r, { weekendDays: [5, 6] }, deps);
    r = setTrainingYearStartMonth(r, { month: 9 }, deps);
    r = setUnitLabel(r, { unitLabel: 'Team' }, deps);
    expect(r.department.name).toBe('قسم الجراحة ١٢');
    expect(r.department.weekendDays).toEqual([5, 6]);
    expect(r.department.trainingYearStartMonth).toBe(9);
    expect(r.unitLabel).toBe('Team');
    expect(Object.keys(r)).toEqual(Object.keys(before));
    expect(Object.keys(r.department)).toEqual(Object.keys(before.department));
    expect(setWeekendDays(before, { weekendDays: [] }, deps).department.weekendDays).toEqual([]);
    expect(deps.issued).toEqual([]);
  });

  it('newGradeId slugs the name, or asks for a new id on a clash or an empty slug', () => {
    const deps = fakeDeps();
    const grades = generic().department.grades;
    expect(newGradeId('  Fellow Two ', grades, deps)).toBe('fellow-two');
    expect(newGradeId('Attending', grades, deps)).toBe('id-1');
    expect(newGradeId('زميل', grades, deps)).toBe('id-2');
    expect(newGradeId('٣', grades, deps)).toBe('id-3');
  });

  it('addGrade trims, adds a non-resident Grade, and ignores a blank name', () => {
    const deps = fakeDeps();
    const before = frozen(generic());
    const r = addGrade(before, { name: '  Fellow  ' }, deps);
    expect(r.department.grades.at(-1)).toEqual({ id: 'fellow', name: 'Fellow', isResident: false });
    expect(Object.keys(r.department.grades.at(-1)!)).toEqual(['id', 'name', 'isResident']);
    expect(addGrade(before, { name: '   ' }, deps)).toBe(before);
    expect(addGrade(r, { name: 'زميل' }, deps).department.grades.at(-1)).toEqual({ id: 'id-1', name: 'زميل', isResident: false });
  });

  it('renameGrade and setGradeResident change only that Grade', () => {
    const deps = fakeDeps();
    const before = frozen(generic());
    const r = setGradeResident(renameGrade(before, { gradeId: 'attending', name: 'Consultant' }, deps), { gradeId: 'attending', isResident: true }, deps);
    expect(r.department.grades[0]).toEqual({ id: 'attending', name: 'Consultant', isResident: true });
    expect(r.department.grades.slice(1)).toEqual(before.department.grades.slice(1));
  });

  it('gate a: removeGrade removes an unused Grade, down to zero, and keeps a used one', () => {
    const deps = fakeDeps();
    let r = frozen(generic());
    for (const g of r.department.grades) r = removeGrade(r, { gradeId: g.id }, deps);
    expect(r.department.grades).toEqual([]);

    const used: DepartmentRecord = frozen({
      ...generic(),
      department: {
        ...generic().department,
        doctors: [{ id: 'dr-1', name: 'Dr One', gradeId: 'attending' }],
        slots: [{ id: 's-1', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '16:00', hours: 15 } } }],
      },
    });
    expect(gradeUsers(used.department, 'attending')).toEqual(['Dr One']);
    expect(gradeUsers(used.department, 'junior')).toEqual(['Junior Ward']);
    expect(gradeUsers(used.department, 'senior')).toEqual([]);
    expect(removeGrade(used, { gradeId: 'attending' }, deps)).toBe(used);
    expect(removeGrade(used, { gradeId: 'junior' }, deps)).toBe(used);
    expect(removeGrade(used, { gradeId: 'senior' }, deps).department.grades.map((g) => g.id)).toEqual(['attending', 'junior']);
  });

  it('reapplyPreset resets Grades, rules, weekend and Academic Day, and nothing else', () => {
    const deps = fakeDeps();
    const base = saudi();
    const before = frozen({
      ...base,
      department: {
        ...base.department,
        grades: [],
        weekendDays: [],
        academicDay: undefined,
        rules: { ...base.department.rules, callGap: { ...base.department.rules.callGap, minDays: 9 } },
        trainingYearStartMonth: 3,
      },
    });
    const r = reapplyPreset(before, {}, deps);
    const preset = saudiScfhsPreset();
    expect(r.department.grades).toEqual(preset.grades);
    expect(r.department.rules).toEqual(preset.rules);
    expect(r.department.weekendDays).toEqual(preset.weekendDays);
    expect(r.department.academicDay).toEqual(preset.academicDay);
    expect(r.department.trainingYearStartMonth).toBe(3);
    // The Generic Preset has no Academic Day: re-applying clears it.
    const g = reapplyPreset({ ...generic(), department: { ...generic().department, academicDay: { weekday: 1, start: '12:00', end: '15:00' } } }, {}, deps);
    expect(g.department.academicDay).toBe(genericPreset().academicDay);
    expect(JSON.parse(JSON.stringify(g.department))).not.toHaveProperty('academicDay');
  });
});
