import { describe, expect, it } from 'vitest';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import type { OpDeps } from '../setup/ops';
import { buildRows, detectColumns } from './model';
import { applyDoctorImport, includedRows } from './apply';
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
      { id: 'id-2', name: 'unit new' },
    ]);
    expect(JSON.stringify(r.department.doctors)).toBe(
      '[{"id":"id-3","name":"Test A","gradeId":"junior","unitId":"u-old","phone":"0500000001","trainingLevel":2},' +
        '{"id":"id-4","name":"Test B","gradeId":"attending","unitId":"id-2","phone":"0500000002"},' +
        '{"id":"id-5","name":"Test C","gradeId":"senior","unitId":"id-2"}]',
    );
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
