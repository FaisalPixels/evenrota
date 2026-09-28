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
  /** 'error' means the saved document could not be loaded; only Settings (restore) stays usable. */
  status: 'loading' | 'ready' | 'error';
  error?: string;
  /** Set when autosave fails. The app keeps working; the header asks the Scheduler to download a backup. */
  saveError?: string;
  /** True from a change until it is written to IndexedDB; the header shows "Saving…" meanwhile. */
  pendingSave: boolean;
  /** Loads the saved document from IndexedDB. Called once, on app start. */
  load(): Promise<void>;
  /** Creates a department from a Preset, makes it active, and returns its id. */
  createDepartment(name: string, presetId: 'saudi-scfhs' | 'generic'): string;
  /** Adds a ready-made department record (e.g. the sample department), makes it active, and returns its id. */
  addDepartment(record: DepartmentRecord): string;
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
  // Never lock the Scheduler out over a failed save: keep the app usable so they can download a backup.
  useAppStore.setState({ saveError: t('state.saveFailed') });
}

function saveSucceeded() {
  // A newer change may already be waiting; it will clear the flag when it lands.
  if (saveTimer) return;
  useAppStore.setState({ saveError: undefined, pendingSave: false });
}

function scheduleSave(state: AppState) {
  if (!useAppStore.getState().pendingSave) useAppStore.setState({ pendingSave: true });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveState(state).then(saveSucceeded, saveFailed);
  }, AUTOSAVE_DEBOUNCE_MS);
}

/** Saves immediately, skipping the debounce — used when the tab is hidden or closed. */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  void saveState(useAppStore.getState().state).then(saveSucceeded, saveFailed);
}

export const useAppStore = create<Store>((set) => ({
  state: emptyState(),
  status: 'loading',
  error: undefined,
  saveError: undefined,
  pendingSave: false,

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

  addDepartment(record) {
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

// 'visibilitychange' fires earlier than 'pagehide' (switching tabs, locking the
// screen, starting to close), which gives the IndexedDB write time to finish.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave();
  });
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
