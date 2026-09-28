import { describe, expect, it } from 'vitest';
import { backupFileName, parseBackup, serialiseBackup } from './backup';
import { newDepartmentRecord } from './factory';
import { SCHEMA_VERSION } from './types';
import type { AppState } from './types';

describe('backups', () => {
  it('round-trips the whole document', () => {
    const record = newDepartmentRecord('Surgery', 'saudi-scfhs');
    const state: AppState = { schemaVersion: SCHEMA_VERSION, departments: [record], activeDepartmentId: record.department.id, lastBackupAt: null };
    expect(parseBackup(serialiseBackup(state))).toEqual(state);
  });

  it('marks the file as a Rota backup', () => {
    const parsed = JSON.parse(serialiseBackup({ schemaVersion: SCHEMA_VERSION, departments: [], activeDepartmentId: null, lastBackupAt: null }));
    expect(parsed.app).toBe('rota');
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(typeof parsed.exportedAt).toBe('string');
  });

  it('rejects files that are not Rota backups', () => {
    expect(() => parseBackup('{"app":"other"}')).toThrow('This file is not a Rota backup.');
    expect(() => parseBackup('not json')).toThrow();
  });

  it('names files by local date and time', () => {
    expect(backupFileName(new Date(2026, 4, 3, 9, 7))).toBe('rota-backup-2026-05-03-0907.json');
    expect(backupFileName(new Date(2026, 11, 31, 23, 59))).toBe('rota-backup-2026-12-31-2359.json');
  });
});
