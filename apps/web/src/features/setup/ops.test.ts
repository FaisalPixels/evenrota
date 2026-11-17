import { afterEach, describe, expect, it, vi } from 'vitest';
import { genericPreset, saudiScfhsPreset } from '@rota/engine';
import { localDate } from '../../lib/month';
import { emptyState, newDepartmentRecord, sampleDepartmentRecord } from '../../state/factory';
import type { AppState, DepartmentRecord } from '../../state/types';
import type { OpDeps } from './ops';
import type { SessionDraft } from './ops';
import { webOpDeps } from './opDeps';
import { runSetup } from '../../../../../apple/core/setup';
import {
  applyRulePack,
  readable,
  completeSetup,
  ensureFirstMonth,
  setFirstMonth,
  setHolidayWorked,
  setOpeningCell,
  setOpeningTotal,
  skipOpeningBalance,
  gradeSelection,
  patchRule,
  presetFor,
  resetRulesToPreset,
  setClinicPostCallPart,
  setRule,
  setRuleGradeLimit,
  setTrainingLevelLimit,
  addAcademicDoctor,
  addTemplateSlots,
  matchingGrades,
  moveSlot,
  patchAcademicDay,
  removeAcademicDoctor,
  removeSlot,
  setAcademicDayEnabled,
  setAcademicGradeReleased,
  slotFromForm,
  templateSlots,
  upsertSlot,
  addUnit,
  currentAttachment,
  deleteDoctor,
  doctorFromForm,
  removeUnit,
  renameUnit,
  upsertDoctor,
  upsertResident,
  addGrade,
  gradeUsers,
  newGradeId,
  reapplyPreset,
  removeGrade,
  renameGrade,
  setDepartmentName,
  setBurdenWeight,
  setLateFinishAfter,
  setSessionHours,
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

  it('refuses all seven weekend days through the operation and shared core without mutation', async () => {
    const record = frozen(generic());
    const state: AppState = { ...emptyState(), departments: [record], activeDepartmentId: record.department.id };
    const original = structuredClone(state);
    const weekendDays = [0, 1, 2, 3, 4, 5, 6] as DepartmentRecord['department']['weekendDays'];
    const problem = 'Weekend days must leave at least one non-weekend day.';

    expect(() => setWeekendDays(record, { weekendDays }, fakeDeps())).toThrow(problem);
    expect(record).toEqual(original.departments[0]);
    await expect(runSetup('setWeekendDays', {
      state,
      departmentId: record.department.id,
      input: { weekendDays },
      deps: {},
    })).rejects.toThrow(problem);
    expect(state).toEqual(original);
  });

  it('setLateFinishAfter writes a real HH:MM threshold, refuses malformed drafts, and removes the key when cleared (221b)', () => {
    const deps = fakeDeps();
    let r = frozen(generic());
    r = setLateFinishAfter(r, { value: '18:30' }, deps);
    expect(r.department.lateFinishAfter).toBe('18:30');
    // A malformed draft writes nothing at all.
    const malformed = setLateFinishAfter(r, { value: '25:99' }, deps);
    expect(malformed.department.lateFinishAfter).toBe('18:30');
    expect(setLateFinishAfter(r, { value: '6pm' }, deps).department.lateFinishAfter).toBe('18:30');
    // Whitespace trims; empty clears the key from the JSON.
    const trimmed = setLateFinishAfter(r, { value: ' 19:00 ' }, deps);
    expect(trimmed.department.lateFinishAfter).toBe('19:00');
    const cleared = setLateFinishAfter(trimmed, { value: '' }, deps);
    expect('lateFinishAfter' in cleared.department).toBe(false);
    expect(JSON.stringify(cleared.department)).not.toContain('lateFinishAfter');
    // Clearing an unset department changes nothing.
    expect(setLateFinishAfter(cleared, { value: undefined }, deps).department).toBe(cleared.department);
  });

  it('setBurdenWeight prices a class, refuses bad drafts, preserves stored order and removes the key when emptied (221b)', () => {
    const deps = fakeDeps();
    let r = frozen(generic());
    r = setBurdenWeight(r, { name: ' hot ', value: 5 }, deps);
    r = setBurdenWeight(r, { name: 'take', value: 2 }, deps);
    expect(JSON.stringify(r.department.rules.fairness.burdenWeights)).toBe('{"hot":5,"take":2}');
    // A blank name and a negative price write nothing.
    expect(setBurdenWeight(r, { name: '  ', value: 1 }, deps).department.rules.fairness.burdenWeights).toEqual({ hot: 5, take: 2 });
    expect(setBurdenWeight(r, { name: 'hot', value: -1 }, deps).department.rules.fairness.burdenWeights).toEqual({ hot: 5, take: 2 });
    // Repricing keeps the stored order; removing an unknown name writes nothing.
    r = setBurdenWeight(r, { name: 'hot', value: 0 }, deps);
    expect(JSON.stringify(r.department.rules.fairness.burdenWeights)).toBe('{"hot":0,"take":2}');
    expect(setBurdenWeight(r, { name: 'ghost', value: undefined }, deps)).toBe(r);
    // Removing the last class removes the burdenWeights key entirely.
    r = setBurdenWeight(r, { name: 'hot', value: undefined }, deps);
    r = setBurdenWeight(r, { name: 'take', value: undefined }, deps);
    expect(JSON.stringify(r.department.rules.fairness)).not.toContain('burdenWeights');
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

function emptySessions(): SessionDraft {
  return { orWeekdays: [], orDates: [], orCancelled: [], clinics: [], clinicDates: [], clinicCancelled: [] };
}

function form(overrides: Partial<Parameters<typeof doctorFromForm>[0]> = {}): Parameters<typeof doctorFromForm>[0] {
  return {
    initial: null,
    resident: false,
    name: 'Dr New',
    gradeId: 'attending',
    unitId: '',
    phone: '',
    activeFrom: '',
    activeTo: '',
    trainingLevel: '',
    sessions: emptySessions(),
    maxCalls: '',
    maxWeekends: '',
    blockedWeekdays: [],
    excludedSlotIds: [],
    attachments: [],
    ...overrides,
  };
}

describe('Units and doctors operations', () => {
  it('addUnit names the Unit with the unit word and position; renameUnit renames it', () => {
    const deps = fakeDeps();
    let r: DepartmentRecord = frozen({ ...generic(), unitLabel: 'Team' });
    r = addUnit(r, {}, deps);
    r = addUnit(r, {}, deps);
    expect(r.department.units).toEqual([{ id: 'id-1', name: 'Team 1' }, { id: 'id-2', name: 'Team 2' }]);
    r = renameUnit(r, { unitId: 'id-1', name: 'فريق ٣' }, deps);
    expect(r.department.units[0]).toEqual({ id: 'id-1', name: 'فريق ٣' });
  });

  it('addUnit reuses the lowest free "Unit N" after a deletion, by unitNameKey (plan 206y step 7)', () => {
    const deps = fakeDeps();
    let r = generic();
    r = addUnit(r, {}, deps);
    r = addUnit(r, {}, deps);
    r = addUnit(r, {}, deps);
    expect(r.department.units.map((u) => u.name)).toEqual(['Unit 1', 'Unit 2', 'Unit 3']);
    r = removeUnit(r, { unitId: r.department.units[1]!.id }, deps);
    // The gap fills: not "Unit 3" again.
    r = addUnit(r, {}, deps);
    expect(r.department.units.map((u) => u.name)).toEqual(['Unit 1', 'Unit 3', 'Unit 2']);
    // A differently-spelt or cased "unit 2" still takes the number (DECISIONS §46 key).
    r = removeUnit(r, { unitId: r.department.units[2]!.id }, deps);
    r = renameUnit(r, { unitId: r.department.units[1]!.id, name: 'UNIT  2' }, deps);
    r = addUnit(r, {}, deps);
    expect(r.department.units.map((u) => u.name)).toEqual(['Unit 1', 'UNIT  2', 'Unit 3']);
  });

  it('gate a: removeUnit clears that Unit from its doctors, down to zero Units', () => {
    const deps = fakeDeps();
    const base = generic();
    const before = frozen({
      ...base,
      department: {
        ...base.department,
        units: [{ id: 'u-1', name: 'Unit 1' }, { id: 'u-2', name: 'Unit 2' }],
        doctors: [
          { id: 'dr-1', name: 'Dr One', gradeId: 'attending', unitId: 'u-1', phone: '0500000001' },
          { id: 'dr-2', name: 'Dr Two', gradeId: 'attending', unitId: 'u-2' },
        ],
      },
    });
    const one = removeUnit(before, { unitId: 'u-1' }, deps);
    expect(one.department.units).toEqual([{ id: 'u-2', name: 'Unit 2' }]);
    expect(JSON.stringify(one.department.doctors[0])).toBe('{"id":"dr-1","name":"Dr One","gradeId":"attending","phone":"0500000001"}');
    expect(one.department.doctors[1]).toBe(before.department.doctors[1]);
    const zero = removeUnit(one, { unitId: 'u-2' }, deps);
    expect(zero.department.units).toEqual([]);
    expect(zero.department.doctors.every((doc) => doc.unitId === undefined)).toBe(true);
  });

  it('upsertDoctor appends a new doctor and replaces one in place', () => {
    const deps = fakeDeps();
    const before = frozen(generic());
    const added = upsertDoctor(before, { doctor: { id: 'dr-1', name: 'Dr One', gradeId: 'attending' } }, deps);
    const again = upsertDoctor(added, { doctor: { id: 'dr-2', name: 'Dr Two', gradeId: 'attending' } }, deps);
    const replaced = upsertDoctor(again, { doctor: { id: 'dr-1', name: 'Dr Uno', gradeId: 'attending' } }, deps);
    expect(replaced.department.doctors.map((d) => d.name)).toEqual(['Dr Uno', 'Dr Two']);
  });

  it('upsertResident replaces only that resident\'s Attachments; gate a: down to zero', () => {
    const deps = fakeDeps();
    const base = generic();
    const before = frozen({
      ...base,
      department: {
        ...base.department,
        doctors: [{ id: 'dr-r', name: 'Res', gradeId: 'junior' }, { id: 'dr-o', name: 'Other', gradeId: 'junior' }],
        attachments: [
          { residentId: 'dr-r', consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' },
          { residentId: 'dr-o', consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' },
        ],
      },
    });
    const next = { residentId: 'dr-r', consultantId: 'dr-c', from: '2026-05-01', to: '2026-05-31' };
    const r = upsertResident(before, { doctor: { id: 'dr-r', name: 'Res', gradeId: 'junior', trainingLevel: 2 }, attachments: [next] }, deps);
    expect(r.department.attachments).toEqual([before.department.attachments[1], next]);
    const none = upsertResident(r, { doctor: { id: 'dr-r', name: 'Res', gradeId: 'junior' }, attachments: [] }, deps);
    expect(none.department.attachments).toEqual([before.department.attachments[1]]);
    expect(Object.keys(none.department.doctors[0]!)).toEqual(['id', 'name', 'gradeId']);
  });

  it('gate a: deleteDoctor drops the doctor, their Attachments and Academic Day entries, down to zero doctors', () => {
    const deps = fakeDeps();
    const base = saudi();
    const before = frozen({
      ...base,
      department: {
        ...base.department,
        doctors: [{ id: 'dr-c', name: 'Dr C', gradeId: 'consultant' }, { id: 'dr-r', name: 'Dr R', gradeId: 'junior' }],
        attachments: [{ residentId: 'dr-r', consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' }],
        academicDay: { ...base.department.academicDay!, alsoReleased: ['dr-c'], notReleased: ['dr-r'] },
      },
    });
    const one = deleteDoctor(before, { doctorId: 'dr-c' }, deps);
    expect(one.department.doctors.map((d) => d.id)).toEqual(['dr-r']);
    expect(one.department.attachments).toEqual([]);
    expect(one.department.academicDay!.alsoReleased).toEqual([]);
    const zero = deleteDoctor(one, { doctorId: 'dr-r' }, deps);
    expect(zero.department.doctors).toEqual([]);
    expect(zero.department.academicDay!.notReleased).toEqual([]);
  });

  it('currentAttachment: the one covering today, else the earliest, else nothing', () => {
    const dept = {
      ...generic().department,
      attachments: [
        { residentId: 'r', consultantId: 'c2', from: '2026-07-01', to: '2026-07-31' },
        { residentId: 'r', consultantId: 'c1', from: '2026-06-01', to: '2026-06-30' },
        { residentId: 'r', consultantId: 'c3', from: '2026-04-01', to: '2026-04-30' },
      ],
    };
    expect(currentAttachment(dept, 'r', '2026-04-30')!.consultantId).toBe('c3');
    expect(currentAttachment(dept, 'r', '2026-05-01')!.consultantId).toBe('c3');
    expect(currentAttachment({ ...dept, attachments: dept.attachments.slice(0, 2) }, 'r', '2026-05-01')!.consultantId).toBe('c1');
    expect(currentAttachment(dept, 'nobody', '2026-05-01')).toBeUndefined();
  });
});

describe('doctorFromForm', () => {
  it('needs a name, then a Grade', () => {
    const deps = fakeDeps();
    expect(doctorFromForm(form({ name: '   ', gradeId: '' }), deps)).toEqual({ ok: false, error: 'nameRequired' });
    expect(doctorFromForm(form({ gradeId: '' }), deps)).toEqual({ ok: false, error: 'gradeRequired' });
    expect(deps.issued).toEqual([]);
  });

  it('records current operation behavior for syntactically valid reversed active dates', () => {
    const result = doctorFromForm(form({
      name: 'Dr Audit',
      activeFrom: '2026-04-02',
      activeTo: '2026-04-01',
    }), fakeDeps());
    console.info(`Reversed active-date form probe: accepted=${result.ok}`);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected the current operation result');
    expect(result.doctor.activeFrom).toBe('2026-04-02');
    expect(result.doctor.activeTo).toBe('2026-04-01');
  });

  it('gate b: keeps Arabic names and both Arabic digit families, trimmed, with exact key order', () => {
    const deps = fakeDeps();
    const result = doctorFromForm(
      form({ name: '  د. سارة ٠١٢ ۴۵۶  ', unitId: 'u-1', phone: ' ٠٥٠٠٠٠٠٠٠١ ', activeFrom: '2026-05-01', maxCalls: '3', excludedSlotIds: ['s-1'], sessions: { ...emptySessions(), orWeekdays: [0] } }),
      deps,
    );
    if (!result.ok) throw new Error('expected ok');
    expect(JSON.stringify(result.doctor)).toBe(
      '{"id":"id-1","name":"د. سارة ٠١٢ ۴۵۶","gradeId":"attending","unitId":"u-1","phone":"٠٥٠٠٠٠٠٠٠١","activeFrom":"2026-05-01","sessions":{"orWeekdays":[0]},"exception":{"maxCallsPerMonth":3,"excludedSlotIds":["s-1"]}}',
    );
    expect(result.attachments).toEqual([]);
  });

  it('gate a: emptying every field on an edit omits them all from the JSON', () => {
    const deps = fakeDeps();
    const initial = {
      id: 'dr-1',
      name: 'Dr One',
      gradeId: 'attending',
      unitId: 'u-1',
      phone: '0500000001',
      activeFrom: '2026-01-01',
      activeTo: '2026-12-31',
      sessions: { orWeekdays: [1 as const] },
      exception: { maxCallsPerMonth: 3, maxWeekendsPerMonth: 1 },
    };
    const result = doctorFromForm(form({ initial, name: 'Dr One', maxCalls: '0' }), deps);
    if (!result.ok) throw new Error('expected ok');
    // A typed 0 is not blank: the zero limit stays, everything else is omitted.
    expect(JSON.stringify(result.doctor)).toBe('{"id":"dr-1","name":"Dr One","gradeId":"attending","exception":{"maxCallsPerMonth":0}}');
    const cleared = doctorFromForm(form({ initial, name: 'Dr One' }), deps);
    if (!cleared.ok) throw new Error('expected ok');
    expect(JSON.stringify(cleared.doctor)).toBe('{"id":"dr-1","name":"Dr One","gradeId":"attending"}');
    expect(deps.issued).toEqual([]);
  });

  it('residents: Training Level only for residents, blank level written as undefined, complete Attachments only', () => {
    const deps = fakeDeps();
    const resident = doctorFromForm(
      form({
        resident: true,
        gradeId: 'junior',
        trainingLevel: '2',
        attachments: [
          { consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' },
          { consultantId: '', from: '2026-05-01', to: '2026-05-31' },
          { consultantId: 'dr-c', from: '', to: '2026-05-31' },
        ],
      }),
      deps,
    );
    if (!resident.ok) throw new Error('expected ok');
    expect(resident.doctor.trainingLevel).toBe(2);
    expect(resident.attachments).toEqual([{ residentId: 'id-1', consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' }]);

    const blank = doctorFromForm(form({ resident: true, initial: resident.doctor, name: 'Dr New', gradeId: 'junior' }), deps);
    if (!blank.ok) throw new Error('expected ok');
    expect('trainingLevel' in blank.doctor).toBe(true);
    expect(JSON.stringify(blank.doctor)).toBe('{"id":"id-1","name":"Dr New","gradeId":"junior"}');

    const consultant = doctorFromForm(form({ trainingLevel: '3', attachments: [{ consultantId: 'x', from: 'a', to: 'b' }] }), deps);
    if (!consultant.ok) throw new Error('expected ok');
    expect('trainingLevel' in consultant.doctor).toBe(false);
    expect(consultant.attachments).toEqual([]);
  });

  it('a doctor saved as a non-resident drops the Training Level they had as a resident: the key leaves the JSON (plan 206y step 5)', () => {
    const deps = fakeDeps();
    const wasResident = doctorFromForm(form({ resident: true, gradeId: 'junior', trainingLevel: '3' }), deps);
    if (!wasResident.ok) throw new Error('expected ok');
    expect(JSON.stringify(wasResident.doctor)).toContain('"trainingLevel":3');
    const demoted = doctorFromForm(form({ initial: wasResident.doctor, gradeId: 'attending' }), deps);
    if (!demoted.ok) throw new Error('expected ok');
    expect(demoted.doctor.trainingLevel).toBeUndefined();
    expect(JSON.stringify(demoted.doctor)).toBe('{"id":"id-1","name":"Dr New","gradeId":"attending"}');
  });
});

function slotForm(overrides: Partial<Parameters<typeof slotFromForm>[0]> = {}): Parameters<typeof slotFromForm>[0] {
  return {
    initial: null,
    otherSlots: [],
    name: 'Ward',
    gradeIds: ['junior'],
    weekdayHours: { start: '16:00', hours: '15' },
    weekendDifferent: false,
    weekendHours: { start: '07:00', hours: '24' },
    holidayDifferent: false,
    holidayHours: { start: '07:00', hours: '24' },
    runsOn: [0, 1, 2, 3, 4, 5, 6],
    balanceGroup: '',
    weekendBlock: false,
    nightFloat: false,
    blockLength: '',
    restDaysBefore: '0',
    restDaysAfter: '2',
    releasedFromDayWork: true,
    countsAsCall: true,
    ...overrides,
  };
}

const WARD = { id: 's-ward', name: 'Ward', gradeIds: ['junior'], hours: { weekday: { start: '16:00', hours: 15 } } };
const ER = { id: 's-er', name: 'ER', gradeIds: ['junior'], hours: { weekday: { start: '16:00', hours: 15 } } };

describe('Slot operations', () => {
  it('templates take ids from deps, in order, and match Grades by name', () => {
    const deps = fakeDeps();
    expect(templateSlots().map((tpl) => tpl.id)).toEqual(['consultant', 'senior', 'junior-balanced', 'night-float']);
    let r = frozen(generic());
    r = addTemplateSlots(r, { templateId: 'junior-balanced' }, deps);
    r = addTemplateSlots(r, { templateId: 'consultant' }, deps);
    expect(JSON.stringify(r.department.slots)).toBe(
      '[{"id":"id-1","name":"Junior Ward","gradeIds":["junior"],"hours":{"weekday":{"start":"16:00","hours":15},"weekend":{"start":"07:00","hours":24},"holiday":{"start":"07:00","hours":24}},"balanceGroup":"junior"},' +
        '{"id":"id-2","name":"Junior ER","gradeIds":["junior"],"hours":{"weekday":{"start":"16:00","hours":15},"weekend":{"start":"07:00","hours":24},"holiday":{"start":"07:00","hours":24}},"balanceGroup":"junior"},' +
        '{"id":"id-3","name":"Consultant","gradeIds":[],"hours":{"weekday":{"start":"07:00","hours":24}},"weekendBlock":true}]',
    );
    const grades = saudi().department.grades;
    expect(matchingGrades(grades, 'consultant')).toEqual(['consultant']);
    expect(matchingGrades(grades, 'senior')).toEqual(['senior']);
    expect(matchingGrades([{ id: 'ac', name: 'Assistant Consultant', isResident: false }], 'consultant')).toEqual([]);
  });

  it('moveSlot swaps neighbours and ignores moves past either end', () => {
    const deps = fakeDeps();
    const before = frozen({ ...generic(), department: { ...generic().department, slots: [WARD, ER] } });
    expect(moveSlot(before, { index: 0, delta: 1 }, deps).department.slots.map((x) => x.id)).toEqual(['s-er', 's-ward']);
    expect(moveSlot(before, { index: 0, delta: -1 }, deps).department.slots).toEqual(before.department.slots);
    expect(moveSlot(before, { index: 1, delta: 1 }, deps).department.slots).toEqual(before.department.slots);
  });

  it('upsertSlot appends or replaces in place', () => {
    const deps = fakeDeps();
    const before = frozen({ ...generic(), department: { ...generic().department, slots: [WARD, ER] } });
    const renamed = upsertSlot(before, { slot: { ...WARD, name: 'Ward 2' } }, deps);
    expect(renamed.department.slots.map((x) => x.name)).toEqual(['Ward 2', 'ER']);
    expect(upsertSlot(before, { slot: { ...WARD, id: 's-new' } }, deps).department.slots).toHaveLength(3);
  });

  it('gate a: removeSlot strips the Slot from excludedSlotIds, down to zero Slots and an empty list', () => {
    const deps = fakeDeps();
    const base = generic();
    const before = frozen({
      ...base,
      department: {
        ...base.department,
        slots: [WARD, ER],
        doctors: [
          { id: 'dr-x', name: 'Dr X', gradeId: 'junior', exception: { maxCallsPerMonth: 4, excludedSlotIds: ['s-ward', 's-er'] } },
          { id: 'dr-z', name: 'Dr Z', gradeId: 'junior' },
        ],
      },
    });
    const one = removeSlot(before, { slotId: 's-ward' }, deps);
    expect(JSON.stringify(one.department.doctors[0])).toBe('{"id":"dr-x","name":"Dr X","gradeId":"junior","exception":{"maxCallsPerMonth":4,"excludedSlotIds":["s-er"]}}');
    expect(one.department.doctors[1]).toBe(before.department.doctors[1]);
    const zero = removeSlot(one, { slotId: 's-er' }, deps);
    expect(zero.department.slots).toEqual([]);
    expect(zero.department.doctors[0]!.exception!.excludedSlotIds).toEqual([]);
  });

  it('removeSlot strips the Slot\'s Calls from every month\'s draft and pins, and never rewrites Revisions or history (plan 206y step 4)', () => {
    const deps = fakeDeps();
    const base = generic();
    const revisionCalls = [
      { date: '2026-03-02', slotId: 's-ward', doctorId: 'dr-x' },
      { date: '2026-03-02', slotId: 's-er', doctorId: 'dr-z' },
    ];
    const before = frozen({
      ...base,
      history: [{ date: '2026-02-28', slotId: 's-ward', doctorId: 'dr-x' }],
      department: { ...base.department, slots: [WARD, ER] },
      months: {
        '2026-03': {
          month: '2026-03',
          draft: [
            { date: '2026-03-02', slotId: 's-ward', doctorId: 'dr-x' },
            { date: '2026-03-02', slotId: 's-er', doctorId: 'dr-z' },
          ],
          pinned: [{ date: '2026-03-02', slotId: 's-ward', doctorId: 'dr-x' }],
          revisions: [{ number: 0, publishedAt: '2026-03-01T10:00:00.000Z', calls: revisionCalls, changes: [] }],
        },
        '2026-04': {
          month: '2026-04',
          draft: [{ date: '2026-04-01', slotId: 's-ward', doctorId: 'dr-z' }],
          pinned: [],
          revisions: [],
        },
      },
    });
    const after = removeSlot(before, { slotId: 's-ward' }, deps);
    expect(after.department.slots.map((s) => s.id)).toEqual(['s-er']);
    // The working Drafts and Pins lose the Slot's Calls everywhere…
    expect(after.months['2026-03']!.draft).toEqual([{ date: '2026-03-02', slotId: 's-er', doctorId: 'dr-z' }]);
    expect(after.months['2026-03']!.pinned).toEqual([]);
    expect(after.months['2026-04']!.draft).toEqual([]);
    // …but published Revisions and the Opening-Balance history are the record: untouched, references and all.
    expect(after.months['2026-03']!.revisions).toBe(before.months['2026-03']!.revisions);
    expect(after.history).toBe(before.history);
  });

  it('slotFromForm validates name, uniqueness, Grades and hours in that order', () => {
    const deps = fakeDeps();
    expect(slotFromForm(slotForm({ name: '  ', gradeIds: [] }), deps)).toEqual({ ok: false, error: 'nameRequired' });
    expect(slotFromForm(slotForm({ name: ' er ', otherSlots: [ER] }), deps)).toEqual({ ok: false, error: 'nameTaken' });
    expect(slotFromForm(slotForm({ name: 'ER', otherSlots: [ER], initial: ER }), deps).ok).toBe(true);
    expect(slotFromForm(slotForm({ gradeIds: [] }), deps)).toEqual({ ok: false, error: 'gradesRequired' });
    expect(slotFromForm(slotForm({ weekdayHours: { start: '', hours: '0' }, weekendDifferent: true, weekendHours: { start: '', hours: '' } }), deps)).toEqual({
      ok: false,
      error: 'hours',
      badHours: { weekday: true, weekend: true, holiday: false },
    });
    // An empty start still defaults to 07:00, the existing behaviour.
    expect(slotFromForm(slotForm({ weekdayHours: { start: '', hours: '24' } }), deps)).toMatchObject({ ok: true, slot: { hours: { weekday: { start: '07:00', hours: 24 } } } });
  });

  it('slotFromForm carries an optional burden class: omitted keeps the stored tag, empty removes it, whitespace means absent (221b)', () => {
    const deps = fakeDeps();
    // Absent by default: the key never appears in the JSON.
    const plain = slotFromForm(slotForm(), deps);
    if (!plain.ok) throw new Error('expected ok');
    expect('burdenClass' in plain.slot).toBe(false);
    expect(JSON.stringify(plain.slot)).not.toContain('burdenClass');
    // A written tag trims and persists.
    const tagged = slotFromForm(slotForm({ burdenClass: ' hot ' }), deps);
    if (!tagged.ok) throw new Error('expected ok');
    expect(tagged.slot.burdenClass).toBe('hot');
    // Omitted preserves the stored tag (the backward-compatible pattern).
    const kept = slotFromForm(slotForm({ initial: tagged.slot }), deps);
    if (!kept.ok) throw new Error('expected ok');
    expect(kept.slot.burdenClass).toBe('hot');
    // An explicitly empty draft removes it; whitespace-only is empty too.
    const removed = slotFromForm(slotForm({ initial: tagged.slot, burdenClass: '   ' }), deps);
    if (!removed.ok) throw new Error('expected ok');
    expect('burdenClass' in removed.slot).toBe(false);
  });

  it('slotFromForm accepts only HH:MM start times, and flags exactly the bad groups (plan 206y step 6)', () => {
    const deps = fakeDeps();
    expect(slotFromForm(slotForm({ weekdayHours: { start: '25:00', hours: '24' } }), deps)).toEqual({
      ok: false,
      error: 'times',
      badTimes: { weekday: true, weekend: false, holiday: false },
    });
    expect(slotFromForm(slotForm({ weekendDifferent: true, weekendHours: { start: '9:5', hours: '24' } }), deps)).toEqual({
      ok: false,
      error: 'times',
      badTimes: { weekday: false, weekend: true, holiday: false },
    });
    expect(slotFromForm(slotForm({ holidayDifferent: true, holidayHours: { start: '12:60', hours: '24' } }), deps)).toEqual({
      ok: false,
      error: 'times',
      badTimes: { weekday: false, weekend: false, holiday: true },
    });
    expect(slotFromForm(slotForm({ weekdayHours: { start: '23:59', hours: '24' } }), deps).ok).toBe(true);
    expect(slotFromForm(slotForm({ weekdayHours: { start: '00:00', hours: '24' } }), deps).ok).toBe(true);
    // A group that is not shown is not judged.
    expect(slotFromForm(slotForm({ weekendHours: { start: '99:99', hours: '24' } }), deps).ok).toBe(true);
  });

  it('slotFromForm writes the call-type identity only away from defaults, after the code key (plan 220b)', () => {
    const deps = fakeDeps();
    const plain = slotFromForm(slotForm({ presence: 'inHouse', tier: 'primary', primarySlotId: null }), deps);
    if (!plain.ok) throw new Error('expected ok');
    expect(JSON.stringify(plain.slot)).toBe('{"id":"id-1","name":"Ward","gradeIds":["junior"],"hours":{"weekday":{"start":"16:00","hours":15}}}');
    const linked = slotFromForm(slotForm({ presence: 'home', tier: 'backup', primarySlotId: 's-er', codeEnabled: true, code: 'B', otherSlots: [ER] }), deps);
    if (!linked.ok) throw new Error('expected ok');
    expect(JSON.stringify(linked.slot)).toBe(
      '{"id":"id-2","name":"Ward","gradeIds":["junior"],"hours":{"weekday":{"start":"16:00","hours":15}},"code":"B","presence":"home","tier":"backup","primarySlotId":"s-er"}',
    );
    // An edit back to in-house primary removes every key again.
    const cleared = slotFromForm(slotForm({ initial: linked.slot, presence: 'inHouse', tier: 'primary', primarySlotId: null }), deps);
    if (!cleared.ok) throw new Error('expected ok');
    expect(JSON.stringify(cleared.slot)).toBe('{"id":"id-2","name":"Ward","gradeIds":["junior"],"hours":{"weekday":{"start":"16:00","hours":15}},"code":"B"}');
  });

  it('slotFromForm preserves a stored identity when the drafts are omitted (the 215 pattern)', () => {
    const deps = fakeDeps();
    const initial = { ...WARD, presence: 'home' as const, tier: 'backup' as const, primarySlotId: 's-er' };
    const kept = slotFromForm(slotForm({ initial, otherSlots: [ER], name: 'Ward' }), deps);
    if (!kept.ok) throw new Error('expected ok');
    expect(kept.slot.presence).toBe('home');
    expect(kept.slot.tier).toBe('backup');
    expect(kept.slot.primarySlotId).toBe('s-er');
  });

  it('slotFromForm refuses a malformed backup link with no id consumed and nothing written', () => {
    const deps = fakeDeps();
    const backupTier = { ...ER, tier: 'backup' as const };
    const cases: { presence: 'inHouse' | 'home'; tier: 'primary' | 'backup' | 'escalation'; primarySlotId: string }[] = [
      { presence: 'home', tier: 'backup', primarySlotId: 's-missing' },
      { presence: 'home', tier: 'backup', primarySlotId: 's-ward-self' },
      { presence: 'home', tier: 'primary', primarySlotId: 's-er' },
      { presence: 'home', tier: 'backup', primarySlotId: 's-other-backup' },
      { presence: 'home', tier: 'escalation', primarySlotId: ' ' },
    ];
    for (const input of cases) {
      const result = slotFromForm(slotForm({
        ...input,
        initial: { ...WARD, id: 's-ward-self' },
        otherSlots: [ER, backupTier, { id: 's-other-backup', name: 'Other', gradeIds: ['junior'], hours: WARD.hours, tier: 'backup' }],
      }), deps);
      expect(result).toEqual({ ok: false, error: 'link' });
    }
    expect(deps.issued).toEqual([]);
    // A backup whose link names a primary-tier Slot is accepted, and a
    // backup without any link is allowed (the engine judges links, not tiers).
    const linked = slotFromForm(slotForm({ presence: 'home', tier: 'backup', primarySlotId: 's-er', otherSlots: [ER, backupTier] }), deps);
    expect(linked.ok).toBe(true);
    const unlinked = slotFromForm(slotForm({ presence: 'home', tier: 'backup', otherSlots: [ER] }), deps);
    expect(unlinked.ok).toBe(true);
  });

  it('slotFromForm writes only the keys that differ from defaults, in a fixed order', () => {
    const deps = fakeDeps();
    const plain = slotFromForm(slotForm(), deps);
    if (!plain.ok) throw new Error('expected ok');
    expect(JSON.stringify(plain.slot)).toBe('{"id":"id-1","name":"Ward","gradeIds":["junior"],"hours":{"weekday":{"start":"16:00","hours":15}}}');
    const full = slotFromForm(
      slotForm({
        name: ' ليلي ٢ ',
        weekdayHours: { start: '', hours: '12' },
        weekendDifferent: true,
        holidayDifferent: true,
        runsOn: [6, 0, 1],
        balanceGroup: ' seniors ',
        weekendBlock: true,
        nightFloat: true,
        blockLength: '5',
        restDaysBefore: '1',
        restDaysAfter: '0',
        releasedFromDayWork: false,
        countsAsCall: true,
      }),
      deps,
    );
    if (!full.ok) throw new Error('expected ok');
    expect(JSON.stringify(full.slot)).toBe(
      '{"id":"id-2","name":"ليلي ٢","gradeIds":["junior"],"hours":{"weekday":{"start":"07:00","hours":12},"weekend":{"start":"07:00","hours":24},"holiday":{"start":"07:00","hours":24}},' +
        '"weekdays":[0,1,6],"balanceGroup":"seniors","weekendBlock":true,"nightFloat":{"blockLength":5,"restDaysBefore":1,"restDaysAfter":0,"releasedFromDayWork":false},"countsAsCall":true}',
    );
  });
});

describe('Academic Day operations', () => {
  it('on, patch, and gate a: off removes the key', () => {
    const deps = fakeDeps();
    const on = setAcademicDayEnabled(frozen(generic()), { on: true }, deps);
    expect(JSON.stringify(on.department.academicDay)).toBe('{"weekday":0,"start":"12:00","end":"15:00"}');
    const patched = patchAcademicDay(on, { change: { weekday: 3, noCallDayBefore: true } }, deps);
    expect(patched.department.academicDay).toEqual({ weekday: 3, start: '12:00', end: '15:00', noCallDayBefore: true });
    const unticked = patchAcademicDay(patched, { change: { noCallDayBefore: undefined } }, deps);
    expect(JSON.stringify(unticked.department.academicDay)).toBe('{"weekday":3,"start":"12:00","end":"15:00"}');
    const off = setAcademicDayEnabled(unticked, { on: false }, deps);
    expect(JSON.parse(JSON.stringify(off.department))).not.toHaveProperty('academicDay');
  });

  it('with the Academic Day off, patching it changes nothing: the same record, no fabricated object (plan 206y step 8)', () => {
    const deps = fakeDeps();
    const off = frozen(setAcademicDayEnabled(generic(), { on: false }, deps));
    expect(patchAcademicDay(off, { change: { start: '13:00' } }, deps)).toBe(off);
    // The operations built on patchAcademicDay are no-ops too, not fabricators.
    expect(setAcademicGradeReleased(off, { gradeId: 'junior', on: false }, deps)).toBe(off);
    expect(addAcademicDoctor(off, { list: 'alsoReleased', doctorId: 'dr-1' }, deps)).toBe(off);
    expect(removeAcademicDoctor(off, { list: 'alsoReleased', doctorId: 'dr-1' }, deps)).toBe(off);
    expect(JSON.parse(JSON.stringify(off.department))).not.toHaveProperty('academicDay');
  });

  it('gate a: released Grades keep Grade order, omit the key for "every resident Grade", and reach zero', () => {
    const deps = fakeDeps();
    let r = setAcademicDayEnabled(frozen(generic()), { on: true }, deps);
    r = setAcademicGradeReleased(r, { gradeId: 'senior', on: false }, deps);
    expect(r.department.academicDay!.releasedGradeIds).toEqual(['junior']);
    r = setAcademicGradeReleased(r, { gradeId: 'junior', on: false }, deps);
    expect(r.department.academicDay!.releasedGradeIds).toEqual([]);
    r = setAcademicGradeReleased(r, { gradeId: 'junior', on: true }, deps);
    r = setAcademicGradeReleased(r, { gradeId: 'senior', on: true }, deps);
    expect(JSON.stringify(r.department.academicDay)).toBe('{"weekday":0,"start":"12:00","end":"15:00"}');
  });

  it('gate a: doctors add to and remove from each list, down to an empty list', () => {
    const deps = fakeDeps();
    let r = setAcademicDayEnabled(frozen(generic()), { on: true }, deps);
    r = addAcademicDoctor(r, { list: 'alsoReleased', doctorId: 'dr-1' }, deps);
    r = addAcademicDoctor(r, { list: 'alsoReleased', doctorId: 'dr-2' }, deps);
    r = addAcademicDoctor(r, { list: 'notReleased', doctorId: 'dr-3' }, deps);
    expect(r.department.academicDay).toMatchObject({ alsoReleased: ['dr-1', 'dr-2'], notReleased: ['dr-3'] });
    r = removeAcademicDoctor(r, { list: 'alsoReleased', doctorId: 'dr-1' }, deps);
    r = removeAcademicDoctor(r, { list: 'alsoReleased', doctorId: 'dr-2' }, deps);
    r = removeAcademicDoctor(r, { list: 'notReleased', doctorId: 'dr-3' }, deps);
    expect(JSON.stringify(r.department.academicDay)).toBe('{"weekday":0,"start":"12:00","end":"15:00","alsoReleased":[],"notReleased":[]}');
  });
});

describe('Rules operations', () => {
  it('216b shift-rule weights refuse invalid edits before persistence, preserving zero', () => {
    const before = frozen(generic());
    const deps = fakeDeps();
    const ids = ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength'] as const;
    for (const id of ids) {
      for (const weight of [-1, NaN, Infinity, -Infinity]) {
        expect(patchRule(before, { id, change: { weight } }, deps)).toBe(before);
      }
      expect(patchRule(before, { id, change: { weight: 0 } }, deps).department.rules[id]?.weight).toBe(0);
      expect(patchRule(before, { id, change: { weight: 1.5 } }, deps).department.rules[id]?.weight).toBe(1.5);
    }
  });

  it('221b fairness weights refuse invalid edits before persistence (a saved -2 would refuse to load)', () => {
    const before = frozen(generic());
    const deps = fakeDeps();
    for (const key of ['total', 'weekend', 'holiday', 'night', 'lateFinish', 'home', 'backup'] as const) {
      for (const weight of [-2, NaN, Infinity]) {
        expect(patchRule(before, { id: 'fairness', change: { [key]: weight } }, deps)).toBe(before);
      }
      expect(patchRule(before, { id: 'fairness', change: { [key]: 0 } }, deps).department.rules.fairness[key]).toBe(0);
    }
    // The required weights cannot be cleared; the optional ones can.
    expect(patchRule(before, { id: 'fairness', change: { total: undefined } }, deps)).toBe(before);
    const priced = patchRule(before, { id: 'fairness', change: { night: 2 } }, deps);
    expect(priced.department.rules.fairness.night).toBe(2);
  });

  it('221b a cleared rule field is deleted, not kept as an undefined key (the engine reads key presence)', () => {
    const deps = fakeDeps();
    const priced = patchRule(frozen(generic()), { id: 'fairness', change: { night: 2, weekendUnit: 'days' } }, deps);
    const cleared = patchRule(priced, { id: 'fairness', change: { night: undefined, weekendUnit: undefined } }, deps);
    expect(Object.hasOwn(cleared.department.rules.fairness, 'night')).toBe(false);
    expect(Object.hasOwn(cleared.department.rules.fairness, 'weekendUnit')).toBe(false);
    expect(structuredClone(cleared.department.rules.fairness)).toEqual(JSON.parse(JSON.stringify(cleared.department.rules.fairness)));
  });

  it('setRule replaces one rule in place; patchRule changes some fields', () => {
    const deps = fakeDeps();
    const before = frozen(generic());
    const r = setRule(before, { id: 'callGap', value: { strength: 'soft', weight: 1, minDays: 5 } }, deps);
    expect(r.department.rules.callGap).toEqual({ strength: 'soft', weight: 1, minDays: 5 });
    expect(Object.keys(r.department.rules)).toEqual(Object.keys(before.department.rules));
    const p = patchRule(before, { id: 'callGap', change: { minDays: 6 } }, deps);
    expect(p.department.rules.callGap).toEqual({ ...before.department.rules.callGap, minDays: 6 });
    const cleared = patchRule(before, { id: 'maxCallsPerMonth', change: { default: undefined } }, deps);
    expect(JSON.parse(JSON.stringify(cleared.department.rules.maxCallsPerMonth))).not.toHaveProperty('default');
  });

  it('gate a: per-Grade and per-level limits set, clear, and an empty map becomes undefined', () => {
    const deps = fakeDeps();
    let r = frozen(generic());
    r = setRuleGradeLimit(r, { rule: 'maxCallsPerMonth', gradeId: 'attending', value: 6 }, deps);
    r = setRuleGradeLimit(r, { rule: 'maxCallsPerMonth', gradeId: 'junior', value: 0 }, deps);
    r = setRuleGradeLimit(r, { rule: 'maxWeekendsPerMonth', gradeId: 'attending', value: 2 }, deps);
    r = setTrainingLevelLimit(r, { key: '1', value: 9 }, deps);
    expect(r.department.rules.maxCallsPerMonth.byGrade).toEqual({ attending: 6, junior: 0 });
    expect(r.department.rules.maxWeekendsPerMonth.byGrade).toEqual({ attending: 2 });
    expect(r.department.rules.maxCallsPerMonth.byTrainingLevel).toEqual({ '1': 9 });
    r = setRuleGradeLimit(r, { rule: 'maxCallsPerMonth', gradeId: 'attending', value: undefined }, deps);
    expect(r.department.rules.maxCallsPerMonth.byGrade).toEqual({ junior: 0 });
    r = setRuleGradeLimit(r, { rule: 'maxCallsPerMonth', gradeId: 'junior', value: undefined }, deps);
    r = setRuleGradeLimit(r, { rule: 'maxWeekendsPerMonth', gradeId: 'attending', value: undefined }, deps);
    r = setTrainingLevelLimit(r, { key: '1', value: undefined }, deps);
    expect(JSON.stringify(r.department.rules.maxCallsPerMonth)).toBe(JSON.stringify(generic().department.rules.maxCallsPerMonth));
    expect(JSON.stringify(r.department.rules.maxWeekendsPerMonth)).toBe(JSON.stringify(generic().department.rules.maxWeekendsPerMonth));
  });

  it('gate a: clinic parts — morning first, afternoon last, down to none', () => {
    const deps = fakeDeps();
    let r = frozen(generic());
    expect(r.department.rules.clinicPostCall.parts).toEqual(['pm']);
    r = setClinicPostCallPart(r, { part: 'am', on: true }, deps);
    expect(r.department.rules.clinicPostCall.parts).toEqual(['am', 'pm']);
    r = setClinicPostCallPart(r, { part: 'pm', on: false }, deps);
    r = setClinicPostCallPart(r, { part: 'pm', on: true }, deps);
    expect(r.department.rules.clinicPostCall.parts).toEqual(['am', 'pm']);
    r = setClinicPostCallPart(r, { part: 'am', on: false }, deps);
    r = setClinicPostCallPart(r, { part: 'pm', on: false }, deps);
    expect(r.department.rules.clinicPostCall.parts).toEqual([]);
  });

  it('gate a: gradeSelection keeps Grade order, omits "exactly the residents", and reaches zero', () => {
    const grades = generic().department.grades;
    expect(gradeSelection(grades, undefined, 'attending', true)).toEqual(['attending', 'senior', 'junior']);
    expect(gradeSelection(grades, undefined, 'senior', false)).toEqual(['junior']);
    expect(gradeSelection(grades, ['junior'], 'senior', true)).toBeUndefined();
    expect(gradeSelection(grades, ['junior'], 'junior', false)).toEqual([]);
  });

  it('resetRulesToPreset copies the Preset rules afresh', () => {
    const deps = fakeDeps();
    const edited = patchRule(frozen(saudi()), { id: 'callGap', change: { minDays: 9 } }, deps);
    const r = resetRulesToPreset(edited, {}, deps);
    expect(r.department.rules).toEqual(saudiScfhsPreset().rules);
    expect(resetRulesToPreset(edited, {}, deps).department.rules).not.toBe(r.department.rules);
  });
});

describe('Opening Balance operations', () => {
  function withWindow(): DepartmentRecord {
    return frozen({ ...generic(), firstMonth: '2026-04' });
  }

  it('ensureFirstMonth uses today\'s month only when none is set; setFirstMonth sets or clears it', () => {
    const deps = fakeDeps('2026-04-15');
    expect(ensureFirstMonth(frozen(generic()), {}, deps).firstMonth).toBe('2026-04');
    const set = withWindow();
    expect(ensureFirstMonth(set, {}, deps)).toBe(set);
    expect(setFirstMonth(set, { month: '2027-01' }, deps).firstMonth).toBe('2027-01');
    expect(setFirstMonth(set, { month: null }, deps).firstMonth).toBeNull();
  });

  it.each(['2026-102026-11', '2026-0', '2026-00', '2026-13', ''])('rejects invalid first month %s without changing the record', (month) => {
    const record = withWindow();
    expect(setFirstMonth(record, { month }, fakeDeps())).toBe(record);
  });

  it('gate a: setOpeningCell sets, replaces and clears a cell; filling un-skips; history outside the window stays', () => {
    const deps = fakeDeps();
    const outside = { date: '2026-01-10', slotId: 'att', doctorId: 'dr-9' };
    let r: DepartmentRecord = frozen({ ...withWindow(), history: [outside], openingBalanceSkipped: true });
    r = setOpeningCell(r, { date: '2026-03-29', slotId: 'att', doctorId: 'dr-1' }, deps);
    expect(r.openingBalanceSkipped).toBe(false);
    r = setOpeningCell(r, { date: '2026-03-30', slotId: 'att', doctorId: 'dr-2' }, deps);
    r = setOpeningCell(r, { date: '2026-03-29', slotId: 'att', doctorId: 'dr-3' }, deps);
    expect(r.history).toEqual([outside, { date: '2026-03-30', slotId: 'att', doctorId: 'dr-2' }, { date: '2026-03-29', slotId: 'att', doctorId: 'dr-3' }]);
    r = skipOpeningBalance(r, {}, deps);
    r = setOpeningCell(r, { date: '2026-03-29', slotId: 'att', doctorId: '' }, deps);
    r = setOpeningCell(r, { date: '2026-03-30', slotId: 'att', doctorId: '' }, deps);
    expect(r.history).toEqual([outside]);
    expect(r.openingBalanceSkipped).toBe(true);
    const noMonth = frozen(generic());
    expect(setOpeningCell(noMonth, { date: '2026-03-29', slotId: 'att', doctorId: 'dr-1' }, deps)).toBe(noMonth);
  });

  it('gate a: setOpeningTotal upserts, floors at zero, and drops an all-zero row', () => {
    const deps = fakeDeps();
    let r = withWindow();
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'total', raw: '4' }, deps);
    r = setOpeningTotal(r, { doctorId: 'dr-2', field: 'weekend', raw: '-2' }, deps);
    expect(r.openingTotals).toEqual([{ doctorId: 'dr-1', total: 4, weekend: 0, holiday: 0 }]);
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'holiday', raw: '1' }, deps);
    expect(JSON.stringify(r.openingTotals)).toBe('[{"doctorId":"dr-1","total":4,"weekend":0,"holiday":1}]');
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'total', raw: '' }, deps);
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'holiday', raw: '0' }, deps);
    expect(r.openingTotals).toEqual([]);
  });

  it('gate a: setOpeningTotal stores 0 for any non-finite value, never NaN (plan 206y step 1)', () => {
    const deps = fakeDeps();
    let r = withWindow();
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'total', raw: '4' }, deps);
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'weekend', raw: 'abc' }, deps);
    r = setOpeningTotal(r, { doctorId: 'dr-2', field: 'total', raw: '4x' }, deps);
    expect(r.openingTotals).toEqual([{ doctorId: 'dr-1', total: 4, weekend: 0, holiday: 0 }]);
    // A lone unreadable edit on an empty row leaves nothing behind either.
    r = setOpeningTotal(r, { doctorId: 'dr-3', field: 'holiday', raw: 'oops' }, deps);
    expect(r.openingTotals).toEqual([{ doctorId: 'dr-1', total: 4, weekend: 0, holiday: 0 }]);
    // Number() reads no Arabic digit family, so those are non-finite too: 0, never NaN.
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'weekend', raw: '٤' }, deps);
    r = setOpeningTotal(r, { doctorId: 'dr-1', field: 'weekend', raw: '۴' }, deps);
    expect(r.openingTotals).toEqual([{ doctorId: 'dr-1', total: 4, weekend: 0, holiday: 0 }]);
  });

  it('gate a and b: setHolidayWorked ticks and unticks, down to none, with an Arabic Holiday name', () => {
    const deps = fakeDeps('2026-04-15');
    let r = withWindow();
    r = setHolidayWorked(r, { holidayName: 'عيد الفطر', doctorId: 'dr-1', on: true }, deps);
    r = setHolidayWorked(r, { holidayName: 'عيد الفطر', doctorId: 'dr-1', on: true }, deps);
    expect(r.holidayHistory).toEqual([{ doctorId: 'dr-1', holidayName: 'عيد الفطر', year: 2025 }]);
    r = setHolidayWorked(r, { holidayName: 'عيد الفطر', doctorId: 'dr-1', on: false }, deps);
    expect(r.holidayHistory).toEqual([]);
    expect(setHolidayWorked(frozen(generic()), { holidayName: 'Eid', doctorId: 'dr-1', on: true }, fakeDeps('2030-01-01')).holidayHistory[0]!.year).toBe(2029);
  });

  it('skipOpeningBalance and completeSetup set their flags', () => {
    const deps = fakeDeps();
    expect(skipOpeningBalance(withWindow(), {}, deps).openingBalanceSkipped).toBe(true);
    expect(completeSetup(withWindow(), {}, deps).setupComplete).toBe(true);
  });
});

describe('gate c: today-dependent operations in New York and Riyadh', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTz;
    vi.useRealTimers();
  });

  // 22:30 UTC on New Year's Eve: still 31 December in New York, already 1 January in Riyadh.
  const instant = new Date('2026-12-31T22:30:00Z');
  const cases = [
    { tz: 'America/New_York', today: '2026-12-31', month: '2026-12', holidayYear: 2025, current: 'c-dec' },
    { tz: 'Asia/Riyadh', today: '2027-01-01', month: '2027-01', holidayYear: 2026, current: 'c-jan' },
  ];

  for (const c of cases) {
    it(`${c.tz}: webOpDeps.today, ensureFirstMonth, the Holiday year and currentAttachment follow the local date`, () => {
      process.env.TZ = c.tz;
      vi.useFakeTimers({ toFake: ['Date'], now: instant });
      expect(localDate()).toBe(c.today);
      expect(webOpDeps.today()).toBe(c.today);
      expect(ensureFirstMonth(frozen(generic()), {}, webOpDeps).firstMonth).toBe(c.month);
      expect(setHolidayWorked(frozen(generic()), { holidayName: 'Eid', doctorId: 'dr-1', on: true }, webOpDeps).holidayHistory[0]!.year).toBe(c.holidayYear);
      const dept = {
        ...generic().department,
        attachments: [
          { residentId: 'r', consultantId: 'c-dec', from: '2026-12-01', to: '2026-12-31' },
          { residentId: 'r', consultantId: 'c-jan', from: '2027-01-01', to: '2027-01-31' },
        ],
      };
      expect(currentAttachment(dept, 'r', webOpDeps.today())!.consultantId).toBe(c.current);
    });
  }
});

describe('readable and sampleDepartmentRecord', () => {
  it('readable swaps known doctor ids for names and leaves unknown ids', () => {
    const names = new Map([['dr-r', 'د. رنا ٣']]);
    expect(readable('Resident "dr-r" has overlapping Attachments.', names)).toBe('Resident "د. رنا ٣" has overlapping Attachments.');
    expect(readable('An Attachment for "dr-r" names an unknown consultant "ghost".', names)).toBe('An Attachment for "د. رنا ٣" names an unknown consultant "ghost".');
    expect(readable('Resident "ghost" has overlapping Attachments.', names)).toBe('Resident "ghost" has overlapping Attachments.');
    expect(readable('Duplicate doctor id "dr-r".', names)).toBe('Duplicate doctor id "dr-r".');
  });

  it('sampleDepartmentRecord takes a fresh department id from deps every time', () => {
    const deps = fakeDeps();
    const a = sampleDepartmentRecord(deps);
    const b = sampleDepartmentRecord(deps);
    expect([a.department.id, b.department.id]).toEqual(['id-1', 'id-2']);
    expect(a).toMatchObject({ presetId: 'generic', setupComplete: true, firstMonth: '2026-04' });
    expect(a.department.doctors).not.toBe(b.department.doctors);
  });
});

describe('staffing forms and Opening Balance', () => {
  it('saves Arabic counts independently, retains an override 1, and preserves count on legacy re-edit', () => {
    const deps = fakeDeps();
    const result = slotFromForm({ ...slotForm(), weekdayCount: '٢', weekendCountDifferent: true, weekendCount: '۳', holidayCountDifferent: true, holidayCount: '١' }, deps);
    expect(result).toMatchObject({ ok: true, slot: { count: { weekday: 2, weekend: 3, holiday: 1 } } });
    if (!result.ok) throw new Error('save refused');
    expect(slotFromForm(slotForm({ initial: result.slot }), deps)).toMatchObject({ ok: true, slot: { count: result.slot.count } });
    const reset = slotFromForm({ ...slotForm({ initial: result.slot }), weekdayCount: '1', weekendCountDifferent: false, holidayCountDifferent: false }, deps);
    expect(reset.ok && reset.slot.count).toBeUndefined();
  });
  it('refuses every invalid enabled count before consuming an id', () => {
    const deps = fakeDeps();
    for (const raw of ['', '0', '-1', '1.5', '1e2', 'NaN', '9007199254740992']) {
      expect(slotFromForm({ ...slotForm(), weekdayCount: raw }, deps)).toMatchObject({ ok: false, error: 'counts', badCounts: { weekday: true } });
    }
    expect(slotFromForm({ ...slotForm(), weekdayCount: '1' }, deps)).toMatchObject({ ok: true, slot: { id: 'id-1' } });
  });
  it('edits a history holder by identity, adds vacancies and preserves all other history dates', () => {
    const deps = fakeDeps();
    const r = generic();
    r.firstMonth = '2026-04';
    r.department.slots = [{ ...WARD, count: { weekday: 2 } }];
    r.department.doctors = ['a', 'b', 'c'].map(id => ({ id, name: `Doctor ${id}`, gradeId: 'junior' }));
    const cell = { date: '2026-03-31' as const, slotId: WARD.id };
    const old = { date: '2026-02-01' as const, slotId: WARD.id, doctorId: 'a' };
    r.history = [old, { ...cell, doctorId: 'a' }, { ...cell, doctorId: 'b' }];
    expect(setOpeningCell(r, { ...cell, doctorId: 'c', replaceDoctorId: 'b' }, deps).history).toEqual([old, { ...cell, doctorId: 'a' }, { ...cell, doctorId: 'c' }]);
    expect(setOpeningCell(r, { ...cell, doctorId: '' }, deps)).toBe(r);
    const removed = setOpeningCell(r, { ...cell, doctorId: '', replaceDoctorId: 'b' }, deps);
    expect(removed.history).toEqual([old, { ...cell, doctorId: 'a' }]);
    expect(setOpeningCell(removed, { ...cell, doctorId: 'c', mode: 'add' }, deps).history).toHaveLength(3);
    expect(setOpeningCell(r, { ...cell, doctorId: 'c', mode: 'add' }, deps)).toBe(r);
    expect(setOpeningCell(r, { ...cell, doctorId: 'a', replaceDoctorId: 'b' }, deps)).toBe(r);
  });
});

describe('216b Slot overrides', () => {
  it('validates enabled drafts before consuming an id, including both Arabic digit families', () => {
    const deps = fakeDeps();
    for (const raw of ['', '0', '-1', '1.5', 'Infinity', '9007199254740992']) {
      expect(slotFromForm(slotForm({ callGapOverride: true, callGapMinDays: raw }), deps)).toMatchObject({ ok: false, error: 'rules-override' });
    }
    expect(deps.issued).toEqual([]);
    expect(slotFromForm(slotForm({ callGapOverride: true, callGapMinDays: '٣', nightCapOverride: true, maxConsecutiveNights: '۲' }), deps)).toMatchObject({ ok: true, slot: { callGapMinDays: 3, maxConsecutiveNights: 2 } });
  });
  it('preserves omitted drafts, removes disabled/default overrides and leaves existing identity intact', () => {
    const initial = { ...ER, code: 'Q', callGapMinDays: 3, maxConsecutiveNights: 2 };
    expect(slotFromForm(slotForm({ initial, name: initial.name }), fakeDeps())).toMatchObject({ ok: true, slot: initial });
    const cleared = slotFromForm(slotForm({ initial, callGapOverride: false, nightCapOverride: true, maxConsecutiveNights: '4', inheritedNightCap: 4 }), fakeDeps());
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.slot).not.toHaveProperty('callGapMinDays');
      expect(cleared.slot).not.toHaveProperty('maxConsecutiveNights');
      expect(cleared.slot.code).toBe('Q');
    }
  });
});

describe('217b Slot code form', () => {
  it('keeps omitted drafts byte-identical, trims a reviewed code and removes it explicitly', () => {
    const original = slotFromForm(slotForm(), fakeDeps());
    if (!original.ok) throw new Error('fixture');
    const initial = {...original.slot, code:'و۲'};
    const saved = slotFromForm(slotForm({initial, codeEnabled:true, code:' و۲ '}), fakeDeps());
    expect(saved).toMatchObject({ok:true,slot:{code:'و۲'}});
    expect(slotFromForm(slotForm({initial}), fakeDeps())).toEqual({ok:true,slot:initial});
    const removed = slotFromForm(slotForm({initial, codeEnabled:false}), fakeDeps());
    expect(removed).toEqual(original);
  });
  it('refuses empty, invalid, long and folded duplicate codes', () => {
    for (const code of ['', '  ', 'ABCDE', 'D/N', 'N1']) {
      const other = {...slotFromForm(slotForm(), fakeDeps())};
      if (!other.ok) throw new Error('fixture');
      expect(slotFromForm(slotForm({codeEnabled:true,code,otherSlots:[{...other.slot,id:'other',name:'Other',code:'n١'}]}), fakeDeps())).toMatchObject({ok:false,error:'code'});
    }
  });
});

describe('222b rule packs: apply, provenance lifecycle', () => {
  it('a new department carries no pack key at all', () => {
    for (const preset of ['generic', 'saudi-scfhs'] as const) {
      const record = newDepartmentRecord('Fresh Department', preset);
      expect(record.rulePack).toBeUndefined();
      expect('rulePack' in record).toBe(false);
      expect(JSON.stringify(record)).not.toContain('rulePack');
    }
  });

  it('applying England writes only the pack rules plus provenance, preserving weights', () => {
    const deps = fakeDeps('2026-05-04');
    const before = frozen(generic());
    const customised = patchRule(before, { id: 'callGap', change: { weight: 111 } }, deps);
    const applied = applyRulePack(customised, { packId: 'eng-tcs' }, deps);
    expect(applied.rulePack).toEqual({
      id: 'eng-tcs',
      version: 1,
      appliedAt: '2026-05-04',
      pending: ['eng-weekly-48', 'eng-exception-long-5', 'eng-exception-days-8'],
    });
    // Spot values from Appendix A.
    expect(applied.department.rules.rollingHours).toMatchObject({ strength: 'strict', max: 72, windowHours: 168 });
    expect(applied.department.rules.maxConsecutiveNights).toMatchObject({ strength: 'strict', max: 4, restHoursAfter: 46 });
    expect(applied.department.rules.maxContinuousHours.hours).toBe(13);
    // The untouched weight survives; the 48 h average stays the department's own (unconfirmed).
    expect(applied.department.rules.callGap.weight).toBe(111);
    expect(applied.department.rules.weeklyHours).toEqual(customised.department.rules.weeklyHours);
    // Nothing outside rules + rulePack moved.
    const { department: beforeDept, ...beforeRest } = customised;
    const { department: afterDept, ...afterRest } = applied;
    const { rules: _b, ...beforeDeptRest } = beforeDept;
    const { rules: _a, ...afterDeptRest } = afterDept;
    expect(afterDeptRest).toEqual(beforeDeptRest);
    expect(afterRest).toEqual({ ...beforeRest, rulePack: applied.rulePack });
    const beforeMap = beforeDept.rules as unknown as Record<string, unknown>;
    const afterMap = afterDept.rules as unknown as Record<string, unknown>;
    const changedKeys = Object.keys(beforeMap).filter((k) => JSON.stringify(beforeMap[k]) !== JSON.stringify(afterMap[k]));
    expect(new Set(changedKeys)).toEqual(new Set([
      'rollingHours', 'maxContinuousHours', 'maxShiftLength', 'minRest',
      'maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays',
    ]));
    // Idempotent: applying twice is applying once.
    expect(applyRulePack(applied, { packId: 'eng-tcs' }, deps)).toEqual(applied);
  });

  it('the EM overlay applies the general base in one write and records the overlay id', () => {
    const deps = fakeDeps('2026-05-04');
    const applied = applyRulePack(frozen(generic()), { packId: 'acgme-em' }, deps);
    expect(applied.rulePack?.id).toBe('acgme-em');
    expect(applied.rulePack?.version).toBe(1);
    expect(applied.department.rules.weeklyHours).toMatchObject({ maxAverage: 80, windowDays: 28 });
    expect(applied.department.rules.maxContinuousHours.hours).toBe(12);
    expect(applied.department.rules.dayOffPer7).toMatchObject({ mode: 'each-7' });
    expect(applyRulePack(applied, { packId: 'acgme-em' }, deps)).toEqual(applied);
  });

  it('patchRule marks modifiedAt; resetRulesToPreset clears provenance; unknown packs write nothing', () => {
    const deps = fakeDeps('2026-05-04');
    const applied = applyRulePack(frozen(generic()), { packId: 'eng-tcs' }, deps);
    expect(applied.rulePack?.modifiedAt).toBeUndefined();
    const edited = patchRule(applied, { id: 'minRest', change: { hours: 12 } }, fakeDeps('2026-05-09'));
    expect(edited.rulePack).toMatchObject({ id: 'eng-tcs', version: 1, appliedAt: '2026-05-04', modifiedAt: '2026-05-09' });
    expect(edited.department.rules.minRest.hours).toBe(12);
    const reset = resetRulesToPreset(edited, {}, deps);
    expect(reset.rulePack).toBeUndefined();
    expect('rulePack' in reset).toBe(false);
    expect(reset.department.rules).toEqual(presetFor(reset.presetId).rules);
    // Reset on a pack-free department is the same object shape as before.
    const plain = resetRulesToPreset(frozen(generic()), {}, deps);
    expect('rulePack' in plain).toBe(false);
    // Reapplying the Preset also replaces the rules, so it clears provenance too.
    const reapplied = reapplyPreset(edited, {}, deps);
    expect('rulePack' in reapplied).toBe(false);
    expect(reapplied.department.rules).toEqual(presetFor(reapplied.presetId).rules);
    // An unknown pack throws and the input record is untouched.
    const before = frozen(generic());
    expect(() => applyRulePack(before, { packId: 'no-such-pack' as never }, deps)).toThrow();
    expect(before.rulePack).toBeUndefined();
  });
});

describe('219b anchored cycle drafts', () => {
  const cycle = { anchorDate: '2026-03-29', onDays: 7, offDays: 7, phases: [{ doctorId: 'a', line: 0 }] };
  it('preserves an omitted legacy draft, removes an explicitly disabled cycle, and keeps Revisions', () => {
    const initial = { id: 's', name: 'Day', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 12 } }, cycle };
    const kept = slotFromForm(slotForm({ initial }), fakeDeps());
    expect(kept.ok && kept.slot.cycle).toEqual(cycle);
    const cleared = slotFromForm(slotForm({ initial, cycleEnabled: false }), fakeDeps());
    expect(cleared.ok && JSON.parse(JSON.stringify(cleared.slot))).not.toHaveProperty('cycle');
    const record = generic();
    record.department.slots = [initial];
    record.months['2026-03'] = { month: '2026-03', draft: [], pinned: [], revisions: [{ calls: [{ date: '2026-03-29', slotId: 's', doctorId: 'a' }], changes: [] }] } as never;
    const before = frozen(record);
    if (cleared.ok) expect(upsertSlot(before, { slot: cleared.slot }, fakeDeps()).months).toBe(before.months);
  });
  it('normalises both Arabic digit families and one-based displayed lines, omitting defaults', () => {
    const result = slotFromForm(slotForm({ cycleEnabled: true, cycleAnchorDate: '2026-03-29', cycleOnDays: '٧', cycleOffDays: '۷', cyclePhases: [{ doctorId: 'a', line: '١' }, { doctorId: 'b', line: '۲' }], cycleFairnessUnit: 'calls', doctorIds: ['a','b'] }), fakeDeps());
    expect(result.ok && result.slot.cycle).toEqual({ ...cycle, phases: [{ doctorId: 'a', line: 0 }, { doctorId: 'b', line: 1 }] });
    const blank = slotFromForm(slotForm({ cycleEnabled: true, cycleAnchorDate: '2026-03-29', cycleOnDays: '1', cycleOffDays: '3', cyclePhases: [], cycleFairnessUnit: 'blocks' }), fakeDeps());
    expect(blank.ok && blank.slot.cycle).toEqual({ anchorDate: '2026-03-29', onDays: 1, offDays: 3, fairnessUnit: 'blocks' });
  });
  it.each([
    { cycleAnchorDate: '' }, { cycleAnchorDate: '2026-02-30' }, { cycleOnDays: '' }, { cycleOnDays: '0' }, { cycleOffDays: '-1' },
    { cycleOnDays: '4', cycleOffDays: '3' }, { cycleFairnessUnit: 'other' }, { nightFloat: true },
    { cyclePhases: [{ doctorId: 'a', line: '' }] }, { cyclePhases: [{ doctorId: 'a', line: '0' }] },
    { cyclePhases: [{ doctorId: 'a', line: '3' }] }, { cyclePhases: [{ doctorId: 'unknown', line: '1' }] },
    { cyclePhases: [{ doctorId: 'a', line: '1' }, { doctorId: 'a', line: '2' }] },
  ])('refuses malformed or mutually exclusive drafts before issuing any id: %j', patch => {
    const deps = fakeDeps();
    const input = frozen(slotForm({ cycleEnabled: true, cycleAnchorDate: '2026-03-29', cycleOnDays: '7', cycleOffDays: '7', doctorIds: ['a'], ...patch }));
    expect(slotFromForm(input, deps)).toMatchObject({ ok: false, error: 'cycle' });
    expect(deps.issued).toEqual([]);
  });
});

it('219b Apple bridge validates department-owned phases and returns the shared calendar preview without ids', async () => {
  const { runSetup } = await import('../../../../../apple/core/setup');
  const record = generic();
  record.department.doctors = [{ id: 'a', name: 'Doctor A', gradeId: 'junior' }];
  const state = { schemaVersion: 6, departments: [record], activeDepartmentId: record.department.id, lastBackupAt: null };
  const fields = slotForm({ cycleEnabled: true, cycleAnchorDate: '2026-03-29', cycleOnDays: '٧', cycleOffDays: '۷', cyclePhases: [{ doctorId: 'a', line: '١' }] });
  const payload = { ...fields, state, departmentId: record.department.id, slotId: null, deps: { ids: ['new-cycle'], today: '2026-04-01' } };
  const result = await runSetup('slotFromForm', payload);
  expect(result).toEqual({ value: { ok: true, slot: { id: 'new-cycle', name: 'Ward', gradeIds: ['junior'], hours: { weekday: { start: '16:00', hours: 15 } }, cycle: { anchorDate: '2026-03-29', onDays: 7, offDays: 7, phases: [{ doctorId: 'a', line: 0 }] } } }, idsUsed: 1 });
  const preview = await runSetup('cyclePreview' as never, payload);
  expect(preview.idsUsed).toBe(0);
  expect(preview.value).toHaveLength(5);
  expect((preview.value as unknown[])[0]).toMatchObject({ line: 0, start: '2026-03-01', end: '2026-03-07' });
  expect((preview.value as unknown[])[4]).toMatchObject({ line: 0, start: '2026-03-29', end: '2026-04-04' });
});

describe('218b duty-hours form boundaries', () => {
  it('refuses invalid FTE before issuing an id, accepts both digit families and drops full-time', () => {
    const deps = fakeDeps();
    for (const contractedFraction of ['', '0', '-0.1', '1.1', 'NaN', 'Infinity', 'wrong', '0x1']) {
      expect(doctorFromForm(form({ contractedFraction }), deps)).toEqual({ ok: false, error: 'fte' });
    }
    expect(deps.issued).toEqual([]);
    for (const contractedFraction of ['0.6', '٠.٦', '۰.۶', '٠٫٦']) {
      const result = doctorFromForm(form({ contractedFraction }), deps);
      expect(result.ok && result.doctor.contractedFraction).toBe(0.6);
    }
    const initial = { id: 'd', name: 'Doctor A', gradeId: 'attending', contractedFraction: 0.6 };
    const unchanged = doctorFromForm(form({ initial }), deps);
    expect(unchanged.ok && unchanged.doctor.contractedFraction).toBe(0.6);
    const fullTime = doctorFromForm(form({ initial, contractedFraction: '1.0' }), deps);
    expect(fullTime.ok && JSON.stringify(fullTime.doctor)).not.toContain('contractedFraction');
  });

  it('session edits refuse without writes, preserve unrelated data and omit zero defaults', () => {
    const deps = fakeDeps();
    const before = frozen(saudi());
    for (const raw of ['-1', '25', 'NaN', 'Infinity', 'wrong', '0x1']) {
      expect(setSessionHours(before, { key: 'orDay', raw }, deps)).toBe(before);
    }
    let next = setSessionHours(before, { key: 'orDay', raw: '٨' }, deps);
    next = setSessionHours(next, { key: 'opdAm', raw: '۴.۵' }, deps);
    expect(next.department.sessionHours).toEqual({ orDay: 8, opdAm: 4.5 });
    expect(next.history).toBe(before.history);
    expect(next.months).toBe(before.months);
    next = setSessionHours(next, { key: 'orDay', raw: '' }, deps);
    next = setSessionHours(next, { key: 'opdAm', raw: '0' }, deps);
    expect(JSON.stringify(next)).toBe(JSON.stringify(before));
    expect(deps.issued).toEqual([]);
  });
});
