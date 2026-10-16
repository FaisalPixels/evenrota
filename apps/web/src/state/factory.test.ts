import { describe, expect, it } from 'vitest';
import { demoDepartment } from '../engine/demo';
import { sampleDepartment } from '../engine/sample';
import { demoDepartmentRecord, emptyMonth, emptyState, newDepartmentRecord } from './factory';
import { SCHEMA_VERSION } from './types';

describe('newDepartmentRecord', () => {
  it('seeds a Saudi department from the SCFHS Preset', () => {
    const r = newDepartmentRecord('General Surgery', 'saudi-scfhs');
    expect(r.presetId).toBe('saudi-scfhs');
    expect(r.department.weekendDays).toEqual([5, 6]);
    expect(r.department.grades).toHaveLength(4);
    expect(r.department.academicDay).toEqual({ weekday: 4, start: '12:00', end: '15:00' });
    expect(r.requestCapPerMonth).toBe(2);
    expect(r.exportLayout.includePhonesInHtml).toBe(false);
    expect(r.exportLayout.title).toBe('GENERAL SURGERY ROTA');
  });

  it('starts empty and not set up', () => {
    const r = newDepartmentRecord('Medicine', 'generic');
    expect(r.department.doctors).toEqual([]);
    expect(r.department.slots).toEqual([]);
    expect(r.setupComplete).toBe(false);
    expect(r.firstMonth).toBeNull();
    expect(r.months).toEqual({});
  });

  it('gives every department its own id', () => {
    expect(newDepartmentRecord('A', 'generic').department.id).not.toBe(newDepartmentRecord('A', 'generic').department.id);
  });
});

describe('demoDepartmentRecord (share-ready demo)', () => {
  it('is a complete record of invented full names in the sample shape', () => {
    const r = demoDepartmentRecord({ newId: () => 'demo-test-id' });
    expect(r.department.id).toBe('demo-test-id');
    expect(r.department.name).toBe('Example General Hospital: General Surgery (invented)');
    expect(r.presetId).toBe('generic');
    expect(r.setupComplete).toBe(true);
    expect(r.firstMonth).toBe('2026-04');
    expect(r.months).toEqual({});

    const names = r.department.doctors.map((d) => d.name);
    expect(names).toHaveLength(16);
    expect(new Set(names).size).toBe(16);
    // Full names, never the sample's single-letter codes.
    for (const name of names) expect(name).toMatch(/^\S+ \S+$/);
    // Same ids, Grades, Slots and rules as the sample, so generation
    // behaviour is the sample's and only display names differ.
    const demo = demoDepartment();
    const sample = sampleDepartment();
    expect(demo.doctors.map((d) => [d.id, d.gradeId])).toEqual(sample.doctors.map((d) => [d.id, d.gradeId]));
    expect(demo.slots).toEqual(sample.slots);
    expect(demo.grades).toEqual(sample.grades);
    expect(demo.rules).toEqual(sample.rules);
    expect(demo.doctors.filter((d) => d.phone).map((d) => d.id)).toEqual([]);
  });

  it('gives every demo its own id', () => {
    expect(demoDepartmentRecord({ newId: () => 'one' }).department.id).not.toBe(
      demoDepartmentRecord({ newId: () => 'two' }).department.id,
    );
  });
});

describe('emptyMonth and emptyState', () => {
  it('build blank documents', () => {
    expect(emptyMonth('2026-05')).toEqual({ month: '2026-05', draft: [], pinned: [], revisions: [] });
    expect(emptyState()).toEqual({ schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null });
  });
});

it.each([
  ['emergency-3x8h', ['Morning', 'Evening', 'Night'], ['07:00', '15:00', '23:00'], 8, 20],
  ['medicine-2x12h', ['Day', 'Night'], ['08:00', '20:00'], 12, 16],
] as const)('216b seeds %s as an editable starting point', (id, names, starts, hours, limit) => {
  const r = newDepartmentRecord('Shift department', id);
  expect(r.department.slots.map(s => s.name)).toEqual(names);
  expect(r.department.slots.map(s => s.hours.weekday)).toEqual(starts.map(start => ({ start, hours })));
  expect(r.department.rules.callGap.minDays).toBe(1);
  expect(r.department.rules.minRest.hours).toBe(10);
  expect(r.department.rules.maxCallsPerMonth.default).toBe(limit);
  expect(r.department.rules.maxWeekendsPerMonth.default).toBe(8);
  expect(r.department.doctors).toEqual([]);
});

it.each(['emergency-3x8h', 'medicine-2x12h'] as const)('216b %s preserves weekend, wording, Off posture posture', async id => {
  const { presetById, genericPreset } = await import('@rota/engine');
  const preset = presetById(id);
  expect(preset.weekendDays).toEqual(genericPreset().weekendDays);
  expect(preset.notes.join(' ')).toMatch(/editable starting point, not a compliance standard or certification/i);
  expect(preset.notes.join(' ')).toMatch(/Every rule value is the department/);
  for (const key of ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength'] as const) expect(preset.rules[key].strength).toBe('off');

});
