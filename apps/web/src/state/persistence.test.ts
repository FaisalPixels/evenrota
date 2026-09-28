import { set } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { newDepartmentRecord } from './factory';
import { loadState, migrate, saveState, StateVersionError } from './persistence';
import { SCHEMA_VERSION } from './types';
import type { AppState } from './types';

function stateWith(...names: string[]): AppState {
  const departments = names.map((n) => newDepartmentRecord(n, 'saudi-scfhs'));
  return { schemaVersion: SCHEMA_VERSION, departments, activeDepartmentId: departments[0]?.department.id ?? null, lastBackupAt: null };
}

describe('IndexedDB persistence', () => {
  it('saves and loads the same document', async () => {
    const state = stateWith('Surgery', 'Medicine');
    await saveState(state);
    expect(await loadState()).toEqual(state);
  });

  it('refuses a document written by a newer version', async () => {
    await set('rota:state', { schemaVersion: 99, departments: [] });
    await expect(loadState()).rejects.toBeInstanceOf(StateVersionError);
  });
});

describe('migrate', () => {
  it('fills fields missing from an older document with defaults', () => {
    const record = newDepartmentRecord('Surgery', 'generic') as Partial<ReturnType<typeof newDepartmentRecord>>;
    delete record.requestCapPerMonth;
    delete record.estimatedHolidays;
    const migrated = migrate({ schemaVersion: 1, departments: [record], activeDepartmentId: null, lastBackupAt: null });
    expect(migrated.departments[0]!.requestCapPerMonth).toBe(2);
    expect(migrated.departments[0]!.estimatedHolidays).toEqual({});
  });

  it('keeps the department data itself', () => {
    const record = newDepartmentRecord('Surgery', 'generic');
    const migrated = migrate({ schemaVersion: 1, departments: [record], activeDepartmentId: null, lastBackupAt: null });
    expect(migrated.departments[0]!.department).toEqual(record.department);
  });

  it('rejects things that are not app-state documents', () => {
    expect(() => migrate(null)).toThrow();
    expect(() => migrate({ departments: [] })).toThrow();
    expect(() => migrate({ schemaVersion: 1, departments: [{ presetId: 'generic' }] })).toThrow();
  });
});
