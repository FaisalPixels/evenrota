// Rule for later plans: features never mutate state in place; they call
// updateRecord(id, r => ({ ...r, … })) with new objects.
import { create } from 'zustand';
import { t } from '../i18n';
import { emptyState, newDepartmentRecord } from './factory';
import { loadState, requestPersistentStorage, saveState, StateVersionError } from './persistence';
import { SCHEMA_VERSION } from './types';
import type { AppState, DepartmentRecord } from './types';

interface Store {
  state: AppState;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  /** Loads the saved document from IndexedDB. Called once, on app start. */
  load(): Promise<void>;
  /** Creates a department from a Preset, makes it active, and returns its id. */
  createDepartment(name: string, presetId: 'saudi-scfhs' | 'generic'): string;
  setActiveDepartment(id: string): void;
  deleteDepartment(id: string): void;
  /** Functional update of one department record; the only way features change data. */
  updateRecord(id: string, update: (r: DepartmentRecord) => DepartmentRecord): void;
  /** Replaces the whole document, e.g. after a backup import. */
  replaceState(next: AppState): void;
  markBackup(at: string): void;
}

const AUTOSAVE_DEBOUNCE_MS = 400;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function saveFailed() {
  useAppStore.setState({ status: 'error', error: t('state.saveFailed') });
}

function scheduleSave(state: AppState) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveState(state).catch(saveFailed);
  }, AUTOSAVE_DEBOUNCE_MS);
}

/** Saves immediately, skipping the debounce — used on pagehide. */
function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  void saveState(useAppStore.getState().state).catch(saveFailed);
}

export const useAppStore = create<Store>((set) => ({
  state: emptyState(),
  status: 'loading',
  error: undefined,

  async load() {
    set({ status: 'loading', error: undefined });
    requestPersistentStorage();
    try {
      const loaded = await loadState();
      set({ state: loaded ?? emptyState(), status: 'ready', error: undefined });
    } catch (err) {
      if (err instanceof StateVersionError) {
        set({ status: 'error', error: t('state.versionTooNew', { stored: err.storedVersion, current: SCHEMA_VERSION }) });
      } else {
        const message = err instanceof Error ? err.message : String(err);
        set({ status: 'error', error: t('state.loadFailed', { message }) });
      }
    }
  },

  createDepartment(name, presetId) {
    const record = newDepartmentRecord(name, presetId);
    set((s) => ({
      state: {
        ...s.state,
        departments: [...s.state.departments, record],
        activeDepartmentId: record.department.id,
      },
    }));
    return record.department.id;
  },

  setActiveDepartment(id) {
    set((s) => ({ state: { ...s.state, activeDepartmentId: id } }));
  },

  deleteDepartment(id) {
    set((s) => ({
      state: {
        ...s.state,
        departments: s.state.departments.filter((r) => r.department.id !== id),
        activeDepartmentId: s.state.activeDepartmentId === id ? null : s.state.activeDepartmentId,
      },
    }));
  },

  updateRecord(id, update) {
    set((s) => ({
      state: {
        ...s.state,
        departments: s.state.departments.map((r) => (r.department.id === id ? update(r) : r)),
      },
    }));
  },

  replaceState(next) {
    set({ state: next, status: 'ready', error: undefined });
  },

  markBackup(at) {
    set((s) => ({ state: { ...s.state, lastBackupAt: at } }));
  },
}));

// Autosave: whenever `state` changes identity, save it to IndexedDB after a
// short debounce (so rapid edits coalesce into one write), and flush
// immediately when the tab is about to be hidden or closed.
useAppStore.subscribe((curr, prev) => {
  if (curr.state !== prev.state) scheduleSave(curr.state);
});

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSave);
}

/** The active department's record, or undefined before one is created or chosen. */
export function useActiveRecord(): DepartmentRecord | undefined {
  return useAppStore((s) => s.state.departments.find((r) => r.department.id === s.state.activeDepartmentId));
}

/** The active department's id, or null. */
export function useActiveDepartmentId(): string | null {
  return useAppStore((s) => s.state.activeDepartmentId);
}

/** Non-hook equivalent of useActiveRecord(), for use in event handlers. */
export function getActiveRecord(): DepartmentRecord | undefined {
  const { state } = useAppStore.getState();
  return state.departments.find((r) => r.department.id === state.activeDepartmentId);
}
