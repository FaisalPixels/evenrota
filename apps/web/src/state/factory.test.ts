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
    expect(r.exportLayout.includePhonesInPdf).toBe(true);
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
    expect(emptyState()).toEqual({ schemaVersion: SCHEMA_VERSION, departments: [], activeDepartmentId: null, lastBackupAt: null });
  });
});
