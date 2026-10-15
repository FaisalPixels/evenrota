// Rule for later plans: features never mutate state in place; they call
// updateRecord(id, r => ({ ...r, … })) with new objects.
import type { PresetId } from '@rota/engine';
import { create } from 'zustand';
import { t } from '../i18n';
import type { HospitalRecord } from '../features/directory/types';
import { emptyState, newDepartmentRecord } from './factory';
import { loadDocument, readSaveVersion, requestPersistentStorage, SaveConflictError, saveState, StateVersionError } from './persistence';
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
  /**
   * True once another tab has saved a newer version than this tab's copy
   * (review finding 3). This tab then never saves again — no silent
   * overwrite, ever — and the app shows a blocking banner asking to reload.
   */
  conflict: boolean;
  /** Loads the saved document from IndexedDB. Called once, on app start. */
  load(): Promise<void>;
  /** Creates a department from a Preset, makes it active, and returns its id. */
  createDepartment(name: string, presetId: PresetId): string;
  /** Adds a ready-made department record (e.g. the sample department), makes it active, and returns its id. */
  addDepartment(record: DepartmentRecord): string;
  setActiveDepartment(id: string): void;
  deleteDepartment(id: string): void;
  /** Functional update of one department record; the only way features change data. */
  updateRecord(id: string, update: (r: DepartmentRecord) => DepartmentRecord): void;
  /** Adds a ready-made hospital record (plan 230) and returns its id. */
  addHospital(record: HospitalRecord): string;
  /** Functional update of one hospital's directory; the directory's updateRecord. */
  updateHospital(id: string, update: (h: HospitalRecord) => HospitalRecord): void;
  /**
   * Deletes the hospital's directory and unlinks every department that used
   * it — a department is never deleted with its hospital.
   */
  deleteHospital(id: string): void;
  /** Replaces the whole document, e.g. after a backup import. */
  replaceState(next: AppState): void;
  markBackup(at: string): void;
}

const AUTOSAVE_DEBOUNCE_MS = 400;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Several tabs may hold the same document (review finding 3). Each save
 * names the save version this tab's copy is based on (the one it loaded or
 * last wrote) and is refused when storage holds a newer one — the check
 * runs inside the write's own transaction, so it also covers a missed
 * message. After every save, the tab tells the others on a BroadcastChannel;
 * a tab that hears of a newer version confirms it in storage and blocks
 * itself at once, before it even tries to save.
 */
let knownVersion = 0;
/** False until load() has read the document: before that this tab is not stale, only empty. */
let hasLoaded = false;
/** The state last loaded or written, so loading never writes the document back unchanged. */
let persisted: AppState | null = null;
/** This tab's IndexedDB reads and writes, one at a time, so its own saves never race each other. */
let io: Promise<unknown> = Promise.resolve();

function queued<T>(task: () => Promise<T>): Promise<T> {
  const run = io.then(task, task);
  io = run.catch(() => undefined);
  return run;
}

const CHANNEL_NAME = 'rota:state';
const channel: BroadcastChannel | null = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL_NAME) : null;
if (channel) {
  channel.onmessage = (event: MessageEvent<{ saveVersion?: unknown }>) => {
    const heard = event.data?.saveVersion;
    if (typeof heard === 'number' && heard > knownVersion) checkStorage();
  };
  // Node (the unit tests) keeps a listening channel's process alive; browsers have no unref.
  (channel as unknown as { unref?: () => void }).unref?.();
}

function markConflict() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  useAppStore.setState({ conflict: true });
}

/** Blocks this tab when storage holds a newer save than its copy (the message is only a prompt; storage decides). */
function checkStorage() {
  void queued(async () => {
    if (!hasLoaded || useAppStore.getState().conflict) return;
    if ((await readSaveVersion()) > knownVersion) markConflict();
  }).catch(() => undefined);
}

function saveFailed() {
  // Never lock the Scheduler out over a failed save: keep the app usable so they can download a backup.
  // The failure also ends the "Saving…" state — no save is coming any more (plan 206y step 3).
  useAppStore.setState({ saveError: t('state.saveFailed'), pendingSave: false });
}

function saveSucceeded() {
  // A newer change may already be waiting; it will clear the flag when it lands.
  if (saveTimer) return;
  useAppStore.setState({ saveError: undefined, pendingSave: false });
}

/** Writes the current state as the next version, unless another tab saved first. */
function saveNow(): Promise<void> {
  return queued(async () => {
    if (useAppStore.getState().conflict) return;
    const state = useAppStore.getState().state;
    try {
      knownVersion = await saveState(state, knownVersion);
      persisted = state;
      channel?.postMessage({ saveVersion: knownVersion });
      saveSucceeded();
    } catch (err) {
      if (err instanceof SaveConflictError) markConflict();
      else saveFailed();
    }
  });
}

function scheduleSave() {
  // A stale tab never saves again: reloading is the only way forward.
  if (useAppStore.getState().conflict) return;
  if (!useAppStore.getState().pendingSave) useAppStore.setState({ pendingSave: true });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveNow();
  }, AUTOSAVE_DEBOUNCE_MS);
}

/** Saves immediately, skipping the debounce — used when the tab is hidden or closed. */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  void saveNow();
}

export const useAppStore = create<Store>((set) => ({
  state: emptyState(),
  status: 'loading',
  error: undefined,
  saveError: undefined,
  pendingSave: false,
  conflict: false,

  async load() {
    set({ status: 'loading', error: undefined });
    requestPersistentStorage();
    try {
      const loaded = await queued(async () => {
        const doc = await loadDocument();
        knownVersion = doc.saveVersion;
        hasLoaded = true;
        return doc;
      });
      const state = loaded.state ?? emptyState();
      // The loaded document supersedes any change still waiting to be saved.
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      persisted = state;
      set({ state, status: 'ready', error: undefined, pendingSave: false });
    } catch (err) {
      // Settings stays usable to restore a backup over what is stored; that
      // restore builds on the stored version, so it is a deliberate
      // replacement, never a stale tab's overwrite.
      knownVersion = await readSaveVersion().catch(() => knownVersion);
      hasLoaded = true;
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

  addHospital(record) {
    set((s) => ({
      state: {
        ...s.state,
        hospitals: [...s.state.hospitals, record],
      },
    }));
    return record.id;
  },

  updateHospital(id, update) {
    set((s) => ({
      state: {
        ...s.state,
        hospitals: s.state.hospitals.map((h) => (h.id === id ? update(h) : h)),
      },
    }));
  },

  deleteHospital(id) {
    set((s) => ({
      state: {
        ...s.state,
        hospitals: s.state.hospitals.filter((h) => h.id !== id),
        // Unlink, never delete: the key is removed so the saved document
        // stays exactly what a department without a hospital looks like.
        departments: s.state.departments.map((r) => {
          if (r.hospitalId !== id) return r;
          const { hospitalId: _unlinked, ...rest } = r;
          return rest;
        }),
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
// immediately when the tab is about to be hidden or closed. The document
// just loaded is not written back: opening a tab must not bump the version
// under the tabs already open.
useAppStore.subscribe((curr, prev) => {
  if (curr.state !== prev.state && curr.state !== persisted) scheduleSave();
});

// 'visibilitychange' fires earlier than 'pagehide' (switching tabs, locking the
// screen, starting to close), which gives the IndexedDB write time to finish.
// Coming back to a tab re-checks storage, in case a message was missed.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave();
    else checkStorage();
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
