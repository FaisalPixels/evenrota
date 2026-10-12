/**
 * Phase-1 in-memory directory store (plan 230a): the Extensions screen reads
 * and writes here through the pure ops. It is deliberately NOT persisted —
 * no IndexedDB, no backup — because the schema step (phase 2, 4→5) does not
 * exist yet, and writing `hospitals` to saved documents now would let older
 * builds silently drop the directory. Phase 2 moves this state into
 * `AppState.hospitals` with a `migrate()` step and deletes this file's
 * contents in favour of store actions.
 */
import { create } from 'zustand';
import { localDate } from '../../lib/month';
import {
  addEntry,
  createHospital,
  deleteEntry,
  deleteHospital,
  markChecked,
  reopenEntry,
  retireEntry,
  renameHospital,
  updateEntry,
} from './ops';
import type { EntryDraft, EntryPatch } from './ops';
import type { HospitalRecord } from './types';

interface DirectoryStore {
  hospitals: HospitalRecord[];
  activeHospitalId: string | null;
  setActiveHospital(id: string): void;
  addHospital(name: string, nameAr?: string): string;
  renameHospital(id: string, name: string, nameAr?: string): void;
  removeHospital(id: string): void;
  addEntry(hospitalId: string, draft: EntryDraft): string;
  updateEntry(hospitalId: string, entryId: string, patch: EntryPatch): void;
  removeEntry(hospitalId: string, entryId: string): void;
  retireEntry(hospitalId: string, entryId: string): void;
  reopenEntry(hospitalId: string, entryId: string): void;
  markChecked(hospitalId: string, entryId: string, reviewDue?: string): void;
  /** Test and E2E helper: resets the in-memory directory. */
  reset(): void;
}

function updateHospital(hospitals: HospitalRecord[], id: string, update: (h: HospitalRecord) => HospitalRecord): HospitalRecord[] {
  let found = false;
  const next = hospitals.map((h) => {
    if (h.id !== id) return h;
    found = true;
    return update(h);
  });
  if (!found) throw new Error('Unknown hospital id.');
  return next;
}

const directoryDeps = {
  newId: () => crypto.randomUUID(),
  today: () => localDate(),
};

export const useDirectoryStore = create<DirectoryStore>()((set, get) => ({
  hospitals: [],
  activeHospitalId: null,

  setActiveHospital: (id) => {
    if (!get().hospitals.some((h) => h.id === id)) throw new Error('Unknown hospital id.');
    set({ activeHospitalId: id });
  },

  addHospital: (name, nameAr) => {
    const next = createHospital(get().hospitals, { name, nameAr }, directoryDeps);
    const created = next[next.length - 1]!;
    set({ hospitals: next, activeHospitalId: created.id });
    return created.id;
  },

  renameHospital: (id, name, nameAr) => {
    set({ hospitals: renameHospital(get().hospitals, id, { name, nameAr }) });
  },

  removeHospital: (id) => {
    const hospitals = deleteHospital(get().hospitals, id);
    set({ hospitals, activeHospitalId: get().activeHospitalId === id ? (hospitals[0]?.id ?? null) : get().activeHospitalId });
  },

  addEntry: (hospitalId, draft) => {
    const id = directoryDeps.newId();
    set({ hospitals: updateHospital(get().hospitals, hospitalId, (h) => addEntry(h, draft, { ...directoryDeps, newId: () => id })) });
    return id;
  },

  updateEntry: (hospitalId, entryId, patch) => {
    set({ hospitals: updateHospital(get().hospitals, hospitalId, (h) => updateEntry(h, entryId, patch)) });
  },

  removeEntry: (hospitalId, entryId) => {
    set({ hospitals: updateHospital(get().hospitals, hospitalId, (h) => deleteEntry(h, entryId)) });
  },

  retireEntry: (hospitalId, entryId) => {
    set({ hospitals: updateHospital(get().hospitals, hospitalId, (h) => retireEntry(h, entryId)) });
  },

  reopenEntry: (hospitalId, entryId) => {
    set({ hospitals: updateHospital(get().hospitals, hospitalId, (h) => reopenEntry(h, entryId)) });
  },

  markChecked: (hospitalId, entryId, reviewDue) => {
    set({ hospitals: updateHospital(get().hospitals, hospitalId, (h) => markChecked(h, entryId, directoryDeps, reviewDue)) });
  },

  reset: () => set({ hospitals: [], activeHospitalId: null }),
}));

/** The active hospital, or null when none exists yet. */
export function activeHospital(hospitals: HospitalRecord[], activeHospitalId: string | null): HospitalRecord | null {
  return hospitals.find((h) => h.id === activeHospitalId) ?? null;
}
