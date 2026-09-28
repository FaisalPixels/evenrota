import { useCallback } from 'react';
import type { Department } from '@rota/engine';
import { useActiveRecord, useAppStore } from '../../state/store';
import type { DepartmentRecord } from '../../state/types';

export interface DepartmentEditor {
  /** The active department's record, or undefined before one is created or chosen. */
  record: DepartmentRecord | undefined;
  dept: Department | undefined;
  /** Rewrites the department itself (Grades, Doctors, sessions…). */
  update(fn: (d: Department) => Department): void;
  /** Rewrites the whole record (unitLabel, setupComplete, months…). */
  updateRecord(fn: (r: DepartmentRecord) => DepartmentRecord): void;
}

/**
 * The one way setup screens change the active department: both helpers wrap
 * the store's updateRecord() with new objects, never mutation.
 */
export function useDepartmentEditor(): DepartmentEditor {
  const record = useActiveRecord();
  const updateRecordFromStore = useAppStore((s) => s.updateRecord);

  const updateRecord = useCallback(
    (fn: (r: DepartmentRecord) => DepartmentRecord) => {
      if (!record) return;
      updateRecordFromStore(record.department.id, fn);
    },
    [record, updateRecordFromStore],
  );

  const update = useCallback(
    (fn: (d: Department) => Department) => {
      updateRecord((r) => ({ ...r, department: fn(r.department) }));
    },
    [updateRecord],
  );

  return { record, dept: record?.department, update, updateRecord };
}
