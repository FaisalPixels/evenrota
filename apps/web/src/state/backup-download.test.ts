import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { downloadBackup } from './backup';
import { newDepartmentRecord } from './factory';
import { useAppStore } from './store';
import { SCHEMA_VERSION } from './types';
import type { AppState } from './types';

/**
 * The download guard (plan 011 gate e, Safari defect): a publish backup must
 * never serialise a pre-hydration or department-less store — real Safari
 * produced a 207-byte empty-shell backup that way.
 */
describe('downloadBackup guard', () => {
  let clicks: HTMLAnchorElement[] = [];

  beforeAll(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} }));
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      clicks.push(this);
    };
  });

  afterEach(() => {
    clicks = [];
    useAppStore.setState({ status: 'ready', state: { schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
  });

  function readyState(departments: AppState['departments'] = []): void {
    useAppStore.setState({ status: 'ready', state: { schemaVersion: SCHEMA_VERSION, departments, hospitals: [], activeDepartmentId: departments[0]?.department.id ?? null, lastBackupAt: null } });
  }

  it('refuses to download a publish backup while the store has not hydrated', () => {
    useAppStore.setState({ status: 'loading', state: { schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
    expect(downloadBackup('publish')).toBe(false);
    expect(clicks).toHaveLength(0);
    expect(useAppStore.getState().state.lastBackupAt).toBeNull();
  });

  it('refuses a publish backup that would not contain the publishing department', () => {
    readyState([]);
    expect(downloadBackup('publish', { expectDepartmentId: 'dept-gone' })).toBe(false);
    expect(clicks).toHaveLength(0);
  });

  it('downloads and marks the backup when the department is present', () => {
    const record = newDepartmentRecord('Guard Dept', 'saudi-scfhs');
    readyState([record]);
    expect(downloadBackup('publish', { expectDepartmentId: record.department.id })).toBe(true);
    expect(clicks).toHaveLength(1);
    expect(clicks[0]!.download).toMatch(/^rota-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(useAppStore.getState().state.lastBackupAt).not.toBeNull();
  });
});
