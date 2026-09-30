/**
 * Loads and saves the one AppState document to IndexedDB (via idb-keyval),
 * and migrates a document written by an older, but not newer, schema.
 */
import { get, set } from 'idb-keyval';
import type { Department } from '@rota/engine';
import { defaultDepartmentRecordFields } from './factory';
import { SCHEMA_VERSION } from './types';
import type { AppState, DepartmentRecord, ExportLayout } from './types';

const STORAGE_KEY = 'rota:state';

/** Thrown when a saved document's schema is newer than this build of the app understands. */
export class StateVersionError extends Error {
  constructor(public readonly storedVersion: number) {
    super(`Saved data is schema version ${storedVersion}; this app understands up to version ${SCHEMA_VERSION}.`);
    this.name = 'StateVersionError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Rebuilds the export layout field by field instead of spreading it (plan
 * 012, schema v2): a v1 document carries the removed
 * `includePhonesInPdf` toggle, and a spread would keep it in the stored
 * and restored data forever. Everything else is kept; anything missing
 * falls back to the factory defaults.
 */
function migrateExportLayout(raw: unknown, departmentName: string): ExportLayout {
  const layout = isRecord(raw) ? raw : {};
  const signatures = Array.isArray(layout.signatures)
    ? layout.signatures
        .filter((entry) => isRecord(entry) && typeof entry.name === 'string' && typeof entry.title === 'string')
        .map((entry) => ({ name: entry.name as string, title: entry.title as string }))
    : [];
  return {
    organisation: typeof layout.organisation === 'string' ? layout.organisation : '',
    title: typeof layout.title === 'string' ? layout.title : departmentName.toUpperCase() + ' ROTA',
    signatures,
    includePhonesInHtml: layout.includePhonesInHtml === true,
  };
}

/**
 * Fills any DepartmentRecord field missing from `raw` with Step 2's
 * defaults, so a document saved before that field existed still loads.
 * `department` and `presetId` are the record's actual data, so they must
 * already be present — they are never defaulted.
 */
function migrateDepartmentRecord(raw: unknown): DepartmentRecord {
  if (!isRecord(raw) || !isRecord(raw.department)) {
    throw new Error('Not a Rota department record: missing "department".');
  }
  const name = typeof raw.department.name === 'string' ? raw.department.name : '';
  const presetId = typeof raw.presetId === 'string' ? raw.presetId : 'generic';
  const department = raw.department as unknown as Department;
  return {
    ...defaultDepartmentRecordFields(name),
    ...raw,
    department,
    presetId,
    exportLayout: migrateExportLayout(raw.exportLayout, name),
  } as unknown as DepartmentRecord;
}

/**
 * Validates that `raw` is at least the outline of an AppState document
 * (an object with a `schemaVersion` and a `departments` array), then fills
 * any gaps left by an older schema. Used both when loading from IndexedDB
 * and when importing a backup file.
 */
export function migrate(raw: unknown): AppState {
  if (!isRecord(raw) || typeof raw.schemaVersion !== 'number' || !Array.isArray(raw.departments)) {
    throw new Error('Not a Rota app-state document.');
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    departments: raw.departments.map(migrateDepartmentRecord),
    activeDepartmentId: typeof raw.activeDepartmentId === 'string' ? raw.activeDepartmentId : null,
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
  };
}

/**
 * Loads the saved document, or null when nothing has been saved yet.
 * Throws StateVersionError when the stored schema is newer than
 * SCHEMA_VERSION — that document must not be overwritten by this build.
 */
export async function loadState(): Promise<AppState | null> {
  const raw = await get(STORAGE_KEY);
  if (raw === undefined) return null;
  if (isRecord(raw) && typeof raw.schemaVersion === 'number' && raw.schemaVersion > SCHEMA_VERSION) {
    throw new StateVersionError(raw.schemaVersion);
  }
  return migrate(raw);
}

/** Saves the whole document, overwriting whatever was there before. */
export async function saveState(state: AppState): Promise<void> {
  await set(STORAGE_KEY, state);
}

/**
 * Asks the browser not to evict this site's storage under pressure. Purely
 * best-effort: the API may be unavailable, or the browser may say no, and
 * either way this is silently ignored.
 */
export function requestPersistentStorage(): void {
  try {
    navigator.storage?.persist?.()?.catch(() => {
      // Best-effort only: the browser may decline.
    });
  } catch {
    // Best-effort only: the API may not exist.
  }
}
