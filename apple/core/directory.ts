/**
 * The extensions-directory operations in the Evenrota core (plan 230c,
 * DECISIONS §44 / ADR 0002): Swift collects input and shows results; every
 * change to a hospital's directory is made here, by the web's own shared
 * operations (apps/web/src/features/directory/ops.ts), unchanged.
 *
 * Same JSON-protocol adaptation as setup.ts: `deps` arrives as data
 * (`ids`, `today`), every reply is `{ value, idsUsed }`, and the record
 * operations take the whole AppState and return the new AppState — the
 * hospital is replaced exactly as the web store's updateHospital()
 * replaces it, deleteHospital() unlinks departments the same way, and no
 * operation ever touches a DepartmentRecord's roster.
 *
 * apple/scripts/make-directory-goldens.mts runs the same script through
 * the web ops in Node, which is how the parity goldens prove Apple and
 * the web write identical bytes.
 */
import * as ops from '../../apps/web/src/features/directory/ops';
import type { DirectoryOpDeps, EntryDraft, EntryPatch, HospitalDraft } from '../../apps/web/src/features/directory/ops';
import { searchEntries } from '../../apps/web/src/features/directory/search';
import type { DirectoryEntry, EntryStatus, HospitalRecord } from '../../apps/web/src/features/directory/types';
import type { DirectoryImportRow } from '../../apps/web/src/import/directory/rows';
import type { AppState } from '../../apps/web/src/state/types';
import type { DepsInput } from './setup';

export const DIRECTORY_KINDS = [
  'directoryHospitalUpsert',
  'directoryHospitalDelete',
  'directoryEntryUpsert',
  'directoryEntryRetire',
  'directoryEntryReopen',
  'directoryEntryDelete',
  'directoryMarkChecked',
  'directoryApplyImport',
  'directorySearch',
] as const;

export type DirectoryKind = (typeof DIRECTORY_KINDS)[number];

export function isDirectoryKind(kind: string): kind is DirectoryKind {
  return (DIRECTORY_KINDS as readonly string[]).includes(kind);
}

/** Every directory reply: the operation's own result, and how many of the given ids it used. */
export interface DirectoryReply {
  value: unknown;
  idsUsed: number;
}

class Deps implements DirectoryOpDeps {
  used = 0;
  constructor(private readonly input: DepsInput) {}
  newId(): string {
    const ids = this.input.ids ?? [];
    if (this.used >= ids.length) throw new Error(`The request needed more than the ${ids.length} new id(s) it was given.`);
    return ids[this.used++]!;
  }
  today(): string {
    if (!this.input.today) throw new Error('The request has no "today".');
    return this.input.today;
  }
}

/** The store's updateHospital(): one hospital replaced, every other byte of the state kept. */
function updateHospital(state: AppState, hospitalId: string, update: (h: HospitalRecord) => HospitalRecord): AppState {
  if (!state.hospitals.some((h) => h.id === hospitalId)) {
    throw new Error(`There is no hospital "${hospitalId}".`);
  }
  return { ...state, hospitals: state.hospitals.map((h) => (h.id === hospitalId ? update(h) : h)) };
}

/** The store's deleteHospital(): the directory goes, every linked department is unlinked, none deleted. */
function deleteHospital(state: AppState, hospitalId: string): AppState {
  if (!state.hospitals.some((h) => h.id === hospitalId)) {
    throw new Error(`There is no hospital "${hospitalId}".`);
  }
  return {
    ...state,
    hospitals: state.hospitals.filter((h) => h.id !== hospitalId),
    departments: state.departments.map((r) => {
      if (r.hospitalId !== hospitalId) return r;
      const { hospitalId: _unlinked, ...rest } = r;
      return rest;
    }),
  };
}

// The payload shapes Swift sends.
interface HospitalUpsertInput {
  state: AppState;
  /** Absent to create; present to rename. */
  hospitalId?: string;
  draft: HospitalDraft;
}

interface HospitalIdInput {
  state: AppState;
  hospitalId: string;
}

interface EntryUpsertInput {
  state: AppState;
  hospitalId: string;
  /** Absent to add; present to patch. `status` applies to adds only. */
  entryId?: string;
  draft: EntryPatch & { service?: string; contactType?: DirectoryEntry['contactType']; number?: string };
  status?: EntryStatus;
}

interface EntryIdInput {
  state: AppState;
  hospitalId: string;
  entryId: string;
}

interface MarkCheckedInput extends EntryIdInput {
  reviewDue?: string;
}

interface ApplyImportInput {
  state: AppState;
  hospitalId: string;
  rows: DirectoryImportRow[];
}

interface SearchInput {
  entries: DirectoryEntry[];
  query: string;
  includeRetired?: boolean;
}

async function run(kind: DirectoryKind, p: Record<string, unknown>, deps: DirectoryOpDeps): Promise<unknown> {
  switch (kind) {
    case 'directoryHospitalUpsert': {
      const { state, hospitalId, draft } = p as unknown as HospitalUpsertInput;
      return hospitalId === undefined
        ? { ...state, hospitals: ops.createHospital(state.hospitals, draft, deps) }
        : { ...state, hospitals: ops.renameHospital(state.hospitals, hospitalId, draft) };
    }
    case 'directoryHospitalDelete': {
      const { state, hospitalId } = p as unknown as HospitalIdInput;
      return deleteHospital(state, hospitalId);
    }
    case 'directoryEntryUpsert': {
      const { state, hospitalId, entryId, draft, status } = p as unknown as EntryUpsertInput;
      return updateHospital(state, hospitalId, (h) =>
        entryId === undefined ? ops.addEntry(h, draft as EntryDraft, deps, status) : ops.updateEntry(h, entryId, draft),
      );
    }
    case 'directoryEntryRetire': {
      const { state, hospitalId, entryId } = p as unknown as EntryIdInput;
      return updateHospital(state, hospitalId, (h) => ops.retireEntry(h, entryId));
    }
    case 'directoryEntryReopen': {
      const { state, hospitalId, entryId } = p as unknown as EntryIdInput;
      return updateHospital(state, hospitalId, (h) => ops.reopenEntry(h, entryId));
    }
    case 'directoryEntryDelete': {
      const { state, hospitalId, entryId } = p as unknown as EntryIdInput;
      return updateHospital(state, hospitalId, (h) => ops.deleteEntry(h, entryId));
    }
    case 'directoryMarkChecked': {
      const { state, hospitalId, entryId, reviewDue } = p as unknown as MarkCheckedInput;
      return updateHospital(state, hospitalId, (h) => ops.markChecked(h, entryId, deps, reviewDue));
    }
    case 'directoryApplyImport': {
      const { state, hospitalId, rows } = p as unknown as ApplyImportInput;
      return updateHospital(state, hospitalId, (h) => ops.applyDirectoryImport(h, rows, deps));
    }
    case 'directorySearch': {
      const { entries, query, includeRetired } = p as unknown as SearchInput;
      return searchEntries(entries, query, includeRetired);
    }
  }
}

/** Runs one directory request. `payload` is the parsed JSON Swift sent. */
export async function runDirectory(kind: DirectoryKind, payload: unknown): Promise<DirectoryReply> {
  const p = payload as Record<string, unknown> & { deps?: DepsInput };
  const deps = new Deps(p.deps ?? {});
  const value = await run(kind, p, deps);
  return { value, idsUsed: deps.used };
}
