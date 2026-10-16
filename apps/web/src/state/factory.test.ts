import { describe, expect, it } from 'vitest';
import { emptyMonth, emptyState, newDepartmentRecord } from './factory';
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
