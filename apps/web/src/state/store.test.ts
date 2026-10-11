import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyState, newDepartmentRecord } from './factory';
import * as persistence from './persistence';
import { getActiveRecord, useAppStore } from './store';

beforeEach(() => {
  useAppStore.setState({ state: emptyState(), status: 'ready', error: undefined, saveError: undefined, pendingSave: false });
});

describe('the app store', () => {
  it('createDepartment adds a department and makes it active', () => {
    const id = useAppStore.getState().createDepartment('Surgery', 'saudi-scfhs');
    const { state } = useAppStore.getState();
    expect(state.departments.map((r) => r.department.id)).toEqual([id]);
    expect(state.activeDepartmentId).toBe(id);
    expect(getActiveRecord()?.department.name).toBe('Surgery');
  });

  it('addDepartment adds a ready-made record and makes it active', () => {
    const record = newDepartmentRecord('Sample', 'generic');
    const id = useAppStore.getState().addDepartment(record);
    expect(id).toBe(record.department.id);
    expect(useAppStore.getState().state.activeDepartmentId).toBe(id);
  });

  it('updateRecord replaces objects rather than mutating them', () => {
    const id = useAppStore.getState().createDepartment('Surgery', 'generic');
    const before = useAppStore.getState().state;
    const recordBefore = before.departments[0]!;
    useAppStore.getState().updateRecord(id, (r) => ({ ...r, requestCapPerMonth: 3 }));
    const after = useAppStore.getState().state;
    expect(after).not.toBe(before);
    expect(after.departments[0]!.requestCapPerMonth).toBe(3);
    expect(recordBefore.requestCapPerMonth).toBe(2);
  });

  it('updateRecord leaves other departments untouched', () => {
    const a = useAppStore.getState().createDepartment('A', 'generic');
    useAppStore.getState().createDepartment('B', 'generic');
    const bBefore = useAppStore.getState().state.departments[1];
    useAppStore.getState().updateRecord(a, (r) => ({ ...r, unitLabel: 'Team' }));
    expect(useAppStore.getState().state.departments[1]).toBe(bBefore);
  });

  it('deleteDepartment clears the active id only when the active one is deleted', () => {
    const a = useAppStore.getState().createDepartment('A', 'generic');
    const b = useAppStore.getState().createDepartment('B', 'generic');
    useAppStore.getState().deleteDepartment(a);
    expect(useAppStore.getState().state.activeDepartmentId).toBe(b);
    useAppStore.getState().deleteDepartment(b);
    expect(useAppStore.getState().state.activeDepartmentId).toBeNull();
    expect(useAppStore.getState().state.departments).toEqual([]);
  });

  it('markBackup records the time', () => {
    useAppStore.getState().markBackup('2026-05-03T09:07:00.000Z');
    expect(useAppStore.getState().state.lastBackupAt).toBe('2026-05-03T09:07:00.000Z');
  });

  it('shows a pending save until IndexedDB has the change', async () => {
    vi.useFakeTimers();
    try {
      useAppStore.getState().createDepartment('A', 'generic');
      expect(useAppStore.getState().pendingSave).toBe(true);
      await vi.advanceTimersByTimeAsync(500);
      await vi.waitFor(() => expect(useAppStore.getState().pendingSave).toBe(false));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed autosave keeps the app usable and shows a save error', async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(persistence, 'saveState').mockRejectedValue(new Error('disk full'));
    try {
      useAppStore.getState().createDepartment('A', 'generic');
      await vi.advanceTimersByTimeAsync(500);
      expect(useAppStore.getState().status).toBe('ready');
      expect(useAppStore.getState().saveError).toBeTruthy();
      // "Saving…" does not outlive the failed save (plan 206y step 3): the
      // header must not claim a save is still coming.
      expect(useAppStore.getState().pendingSave).toBe(false);
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });
});
