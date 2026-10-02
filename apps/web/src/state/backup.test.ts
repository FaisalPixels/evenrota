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
    expect(() => parseBackup('{"app":"other"}')).toThrow('This file is not an Evenrota backup.');
    expect(() => parseBackup('not json')).toThrow();
  });

  it('names files by local date and time', () => {
    expect(backupFileName(new Date(2026, 4, 3, 9, 7))).toBe('rota-backup-2026-05-03-0907.json');
    expect(backupFileName(new Date(2026, 11, 31, 23, 59))).toBe('rota-backup-2026-12-31-2359.json');
  });
});

/**
 * The rebrand to Evenrota (plan 202) keeps every stored identifier: backups
 * taken before it, marked `app: 'rota'` and named `rota-backup-*.json`, still
 * restore, and new backups keep that marker and name.
 */
describe('backups from before the Evenrota rebrand', () => {
  function oldBackupFile(schemaVersion: 1 | 2): File {
    const record = newDepartmentRecord('Invented Surgery', 'saudi-scfhs');
    const departments = [schemaVersion === 1 ? { ...record, exportLayout: { ...record.exportLayout, includePhonesInPdf: true } } : record];
    const state = { schemaVersion, departments, activeDepartmentId: record.department.id, lastBackupAt: null };
    const json = JSON.stringify({ app: 'rota', schemaVersion, exportedAt: '2026-01-01T09:00:00.000Z', state }, null, 2);
    return new File([json], 'rota-backup-2026-01-01-0900.json', { type: 'application/json' });
  }

  it.each([1, 2] as const)('restores a v%i backup file named rota-backup-2026-01-01-0900.json', async (version) => {
    const file = oldBackupFile(version);
    expect(file.name).toBe('rota-backup-2026-01-01-0900.json');
    const state = parseBackup(await file.text());
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.departments.map((r) => r.department.name)).toEqual(['Invented Surgery']);
    expect(state.activeDepartmentId).toBe(state.departments[0]!.department.id);
    expect('includePhonesInPdf' in state.departments[0]!.exportLayout).toBe(false);
  });

  it('still writes the app: rota marker and the rota-backup-* file name', () => {
    const parsed = JSON.parse(serialiseBackup({ schemaVersion: SCHEMA_VERSION, departments: [], activeDepartmentId: null, lastBackupAt: null }));
    expect(parsed.app).toBe('rota');
    expect(backupFileName(new Date(2026, 0, 1, 9, 0))).toBe('rota-backup-2026-01-01-0900.json');
  });
});
