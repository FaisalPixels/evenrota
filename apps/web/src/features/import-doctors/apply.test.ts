import { describe, expect, it } from 'vitest';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import type { OpDeps } from '../setup/ops';
import { buildRows, detectColumns } from './model';
import { applyDoctorImport, includedRows, unitNameKey } from './apply';
import type { ImportRow } from './model';

function fakeDeps(): OpDeps {
  let n = 0;
  return { newId: () => `id-${++n}`, today: () => '2026-04-15' };
}

function record(): DepartmentRecord {
  const r = newDepartmentRecord('Import Ops', 'generic');
  return { ...r, department: { ...r.department, id: 'dept-1', units: [{ id: 'u-old', name: 'Unit Old' }] } };
}

function row(overrides: Partial<ImportRow>): ImportRow {
  return { include: true, name: 'Test', problems: [], ...overrides };
}

describe('applyDoctorImport', () => {
  it('adds included rows with a Grade only, creating each new Unit once, Units first then doctors', () => {
    const rows = [
      row({ name: 'Test A', gradeId: 'junior', trainingLevel: 2, phone: '0500000001', unitName: 'unit old', unitId: 'u-old' }),
      row({ name: 'Test B', gradeId: 'attending', trainingLevel: 3, phone: '0500000002', unitName: 'Unit New' }),
      row({ name: 'Test C', gradeId: 'senior', unitName: 'unit new' }),
      row({ name: 'Test D', unitName: 'Unit Never' }),
      row({ name: 'Test E', gradeId: 'junior', include: false, unitName: 'Unit Skipped' }),
    ];
    expect(includedRows(rows).map((r) => r.name)).toEqual(['Test A', 'Test B', 'Test C']);
    const r = applyDoctorImport(record(), rows, fakeDeps());
    expect(r.department.units).toEqual([
      { id: 'u-old', name: 'Unit Old' },
      { id: 'id-1', name: 'Unit New' },
    ]);
    expect(JSON.stringify(r.department.doctors)).toBe(
      '[{"id":"id-2","name":"Test A","gradeId":"junior","unitId":"u-old","phone":"0500000001","trainingLevel":2},' +
        '{"id":"id-3","name":"Test B","gradeId":"attending","unitId":"id-1","phone":"0500000002"},' +
        '{"id":"id-4","name":"Test C","gradeId":"senior","unitId":"id-1"}]',
    );
  });

  it('new Unit names that differ only in case or spacing make one Unit, named with the first spelling seen', () => {
    const rows = [
      row({ name: 'Test A', gradeId: 'junior', unitName: 'Unit New' }),
      row({ name: 'Test B', gradeId: 'junior', unitName: 'unit new' }),
      row({ name: 'Test C', gradeId: 'junior', unitName: '  UNIT  new ' }),
    ];
    const r = applyDoctorImport(record(), rows, fakeDeps());
    expect(r.department.units).toEqual([
      { id: 'u-old', name: 'Unit Old' },
      { id: 'id-1', name: 'Unit New' },
    ]);
    expect(r.department.doctors.map((d) => d.unitId)).toEqual(['id-1', 'id-1', 'id-1']);
  });

  it('numbered new Units stay distinct: "Unit 1" and "Unit 2" make two Units', () => {
    const rows = [
      row({ name: 'Test A', gradeId: 'junior', unitName: 'Unit 1' }),
      row({ name: 'Test B', gradeId: 'junior', unitName: 'Unit 2' }),
    ];
    const r = applyDoctorImport(record(), rows, fakeDeps());
    expect(r.department.units.slice(1)).toEqual([
      { id: 'id-1', name: 'Unit 1' },
      { id: 'id-2', name: 'Unit 2' },
    ]);
    expect(r.department.doctors.map((d) => d.unitId)).toEqual(['id-1', 'id-2']);
  });

  it('gate b: Arabic Unit names group across both digit families and keep their numbers apart', () => {
    const rows = [
      row({ name: 'سارة أحمد', gradeId: 'junior', unitName: 'وحدة ١' }),
      row({ name: 'محمد علي', gradeId: 'junior', unitName: 'وحدة ۱' }),
      row({ name: 'خالد حسن', gradeId: 'junior', unitName: 'وحدة ٢' }),
    ];
    const r = applyDoctorImport(record(), rows, fakeDeps());
    expect(r.department.units.slice(1)).toEqual([
      { id: 'id-1', name: 'وحدة ١' },
      { id: 'id-2', name: 'وحدة ٢' },
    ]);
    expect(r.department.doctors.map((d) => d.unitId)).toEqual(['id-1', 'id-1', 'id-2']);
  });

  it('a pasted "UNIT  old" matches the existing Unit Old and creates no Unit', () => {
    const before = record();
    const grid = [
      ['Name', 'Grade', 'Unit'],
      ['Test A', 'Junior Resident', 'UNIT  old'],
    ];
    const rows = buildRows(grid, detectColumns(grid[0]!), before.department);
    expect(rows[0]!.unitId).toBe('u-old');
    const r = applyDoctorImport(before, rows, fakeDeps());
    expect(r.department.units).toEqual(before.department.units);
    expect(r.department.doctors.map((d) => d.unitId)).toEqual(['u-old']);
  });

  it('unitNameKey ignores spacing, case and digit form, and keeps digits and punctuation', () => {
    expect(['Unit New', 'unit new', '  UNIT  new '].map(unitNameKey)).toEqual(['unit new', 'unit new', 'unit new']);
    expect(['Unit 1', 'Unit 2', 'وحدة ١', 'وحدة ۱', 'Unit-A', 'Unit A'].map(unitNameKey)).toEqual([
      'unit 1',
      'unit 2',
      'وحدة 1',
      'وحدة 1',
      'unit-a',
      'unit a',
    ]);
  });

  it('gate a: no included rows adds nothing', () => {
    const before = record();
    const r = applyDoctorImport(before, [row({ include: false, gradeId: 'junior' }), row({})], fakeDeps());
    expect(r.department.units).toEqual(before.department.units);
    expect(r.department.doctors).toEqual([]);
    expect(applyDoctorImport(before, [], fakeDeps()).department.doctors).toEqual([]);
  });

  it('gate b: Arabic names, Arabic-Indic and Eastern Arabic-Indic digits come through as read', async () => {
    const before = record();
    const grid = [
      ['Name', 'Grade', 'Level', 'Mobile', 'Unit'],
      ['سارة أحمد', 'Junior Resident', 'R٢', '٠٥٠٠٠٠٠٠٠١', 'وحدة ١'],
      ['محمد علي', 'Senior Resident', 'R۳', '۰۵۰۰۰۰۰۰۰۲', 'وحدة ١'],
    ];
    const rows = buildRows(grid, detectColumns(grid[0]!), before.department);
    const r = applyDoctorImport(before, rows, fakeDeps());
    expect(r.department.units.at(-1)).toEqual({ id: 'id-1', name: 'وحدة ١' });
    expect(r.department.doctors.map((d) => [d.name, d.trainingLevel, d.phone, d.unitId])).toEqual([
      ['سارة أحمد', 2, '0500000001', 'id-1'],
      ['محمد علي', 3, '0500000002', 'id-1'],
    ]);
  });
});


it('218b writes only valid optional FTE and refuses invalid rows before allocating ids', () => {
  const before = record();
  const rows = [row({gradeId: 'junior', contractedFraction: 0.6}), row({gradeId: 'junior', contractedFraction: 0}), row({gradeId: 'junior', contractedFraction: 1.1}), row({gradeId: 'junior', fte: 'invalid'})];
  const result = applyDoctorImport(before, rows, fakeDeps());
  expect(result.department.doctors).toEqual([{id: 'id-1', name: 'Test', gradeId: 'junior', unitId: undefined, phone: undefined, contractedFraction: 0.6}]);
  expect(before.department.doctors).toEqual([]);
});
