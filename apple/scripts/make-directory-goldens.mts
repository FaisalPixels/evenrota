/**
 * Plan 230c step 1: the directory parity goldens. A script of directory
 * edits runs here, in Node, through the WEB's own shared operations
 * (apps/web/src/features/directory/ops.ts and search.ts), with ids from a
 * counter (id-1, id-2, …) and a fixed "today". The Apple unit test
 * (EvenrotaTests/DirectoryParityTests) runs the same script through Swift
 * and the core, and the AppState after every step must be byte-identical
 * to the golden.
 *
 * Invented data only — `05000…` numbers, no real hospitals. Writes into
 * apple/EvenrotaTests/Fixtures/ (the unit-test target; never the app bundle):
 *
 *   directory-script.json    { today, seed, steps: [{ kind, ids, input }] } —
 *                            `seed` is JSON.stringify(AppState) to start from;
 *                            each `input` is the literal JSON fields the core
 *                            receives — Swift adds `state` (the running state)
 *                            and `deps: { ids, today }` itself.
 *   directory-goldens.json   { today, steps: [{ kind, idsUsed, state }] } —
 *                            `state` is JSON.stringify(AppState) after the
 *                            step; read-only steps keep the previous state
 *                            and carry `value` for the result comparison.
 *
 *   npx tsx apple/scripts/make-directory-goldens.mts           write them
 *   npx tsx apple/scripts/make-directory-goldens.mts --check   exit 1, naming each file, if any is stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as dir from '../../apps/web/src/features/directory/ops';
import type { DirectoryOpDeps } from '../../apps/web/src/features/directory/ops';
import { searchEntries } from '../../apps/web/src/features/directory/search';
import type { HospitalRecord } from '../../apps/web/src/features/directory/types';
import type { DirectoryImportRow } from '../../apps/web/src/import/directory/rows';
import { emptyState, newDepartmentRecord } from '../../apps/web/src/state/factory';
import type { AppState } from '../../apps/web/src/state/types';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', 'EvenrotaTests', 'Fixtures');
const TODAY = '2026-04-15';

type Step =
  | { kind: 'directoryHospitalUpsert'; ids?: string[]; draft: dir.HospitalDraft; hospitalId?: string }
  | { kind: 'directoryHospitalDelete'; hospitalId: string }
  | { kind: 'directoryEntryUpsert'; ids?: string[]; hospitalId: string; entryId?: string; draft: Record<string, unknown>; status?: dir.EntryStatus }
  | { kind: 'directoryEntryRetire' | 'directoryEntryReopen' | 'directoryEntryDelete'; hospitalId: string; entryId: string }
  | { kind: 'directoryMarkChecked'; hospitalId: string; entryId: string; reviewDue?: string }
  | { kind: 'directoryApplyImport'; ids: string[]; hospitalId: string; rows: DirectoryImportRow[] }
  | { kind: 'directorySearch'; hospitalId: string; query: string; includeRetired?: boolean };

// ids are pre-allocated per step so the Swift replay hands the core the same
// sequence; the golden records how many each step used.
const SCRIPT: Step[] = [
  { kind: 'directoryHospitalUpsert', ids: ['id-1'], draft: { name: 'Riyadh General', nameAr: 'مستشفى الرياض العام' } },
  { kind: 'directoryHospitalUpsert', ids: ['id-2'], draft: { name: 'North Clinic' } },
  { kind: 'directoryHospitalUpsert', hospitalId: 'id-2', draft: { name: 'North Medical Centre', nameAr: 'المركز الطبي الشمالي' } },
  { kind: 'directoryEntryUpsert', ids: ['id-3'], hospitalId: 'id-1', draft: { service: 'ICU', serviceAr: 'العناية المركزة', aliases: ['Intensive care'], contactType: 'extension', number: '2345', provenance: 'manual' }, status: 'confirmed' },
  { kind: 'directoryEntryUpsert', ids: ['id-4'], hospitalId: 'id-1', draft: { service: 'Emergency reception', contactType: 'direct', number: '+966110002345', diallingContext: 'Dial as written', provenance: 'manual' } },
  { kind: 'directoryEntryUpsert', ids: ['id-5'], hospitalId: 'id-1', draft: { service: 'Main switchboard', contactType: 'switchboard', number: '٠١١٤٦٧٠٠٠٠', hours: '24/7', notes: 'Ask for the ward by name', provenance: 'manual' } },
  { kind: 'directoryEntryUpsert', ids: ['id-6'], hospitalId: 'id-1', draft: { service: 'Surgery pager', contactType: 'pager', number: '009876', provenance: 'manual' } },
  { kind: 'directoryEntryUpsert', hospitalId: 'id-1', entryId: 'id-4', draft: { service: 'Emergency reception', notes: 'Evenings only' } },
  { kind: 'directoryMarkChecked', hospitalId: 'id-1', entryId: 'id-4' },
  { kind: 'directoryMarkChecked', hospitalId: 'id-1', entryId: 'id-6', reviewDue: '2026-10-01' },
  {
    kind: 'directoryApplyImport',
    ids: ['id-7', 'id-8', 'id-9'],
    hospitalId: 'id-2',
    rows: [
      { include: true, service: 'Paediatrics', serviceAr: 'الأطفال', aliases: ['Children ward'], contactType: 'extension', number: '٣٤٥٦', hours: '08:00–17:00' },
      { include: true, service: 'Pharmacy', contactType: 'extension', number: ' 3 4 5 7 ', notes: 'Inpatient pharmacy' },
      { include: false, service: 'Skipped row', contactType: 'extension', number: '9999' },
    ],
  },
  { kind: 'directorySearch', hospitalId: 'id-1', query: 'switchboard' },
  { kind: 'directorySearch', hospitalId: 'id-1', query: '٠١١٤٦٧' },
  { kind: 'directorySearch', hospitalId: 'id-2', query: 'الأطفال' },
  { kind: 'directoryEntryRetire', hospitalId: 'id-1', entryId: 'id-6' },
  { kind: 'directorySearch', hospitalId: 'id-1', query: 'pager', includeRetired: true },
  { kind: 'directoryEntryReopen', hospitalId: 'id-1', entryId: 'id-6' },
  { kind: 'directoryEntryDelete', hospitalId: 'id-1', entryId: 'id-3' },
  { kind: 'directoryHospitalDelete', hospitalId: 'id-2' },
];

class Deps implements DirectoryOpDeps {
  used = 0;
  constructor(private readonly ids: string[]) {}
  newId(): string {
    if (this.used >= this.ids.length) throw new Error(`The step needed more than the ${this.ids.length} new id(s) it was given.`);
    return this.ids[this.used++]!;
  }
  today(): string {
    return TODAY;
  }
}

function updateHospital(state: AppState, hospitalId: string, update: (h: HospitalRecord) => HospitalRecord): AppState {
  if (!state.hospitals.some((h) => h.id === hospitalId)) throw new Error(`There is no hospital "${hospitalId}".`);
  return { ...state, hospitals: state.hospitals.map((h) => (h.id === hospitalId ? update(h) : h)) };
}

function run(state: AppState, step: Step): { state: AppState; idsUsed: number; value?: unknown } {
  const deps = new Deps('ids' in step && step.ids ? step.ids : []);
  switch (step.kind) {
    case 'directoryHospitalUpsert':
      return {
        state:
          step.hospitalId === undefined
            ? { ...state, hospitals: dir.createHospital(state.hospitals, step.draft, deps) }
            : { ...state, hospitals: dir.renameHospital(state.hospitals, step.hospitalId, step.draft) },
        idsUsed: deps.used,
      };
    case 'directoryHospitalDelete': {
      if (!state.hospitals.some((h) => h.id === step.hospitalId)) throw new Error(`There is no hospital "${step.hospitalId}".`);
      return {
        state: {
          ...state,
          hospitals: state.hospitals.filter((h) => h.id !== step.hospitalId),
          departments: state.departments.map((r) => {
            if (r.hospitalId !== step.hospitalId) return r;
            const { hospitalId: _unlinked, ...rest } = r;
            return rest;
          }),
        },
        idsUsed: 0,
      };
    }
    case 'directoryEntryUpsert':
      return {
        state: updateHospital(state, step.hospitalId, (h) =>
          step.entryId === undefined ? dir.addEntry(h, step.draft as dir.EntryDraft, deps, step.status) : dir.updateEntry(h, step.entryId, step.draft),
        ),
        idsUsed: deps.used,
      };
    case 'directoryEntryRetire':
      return { state: updateHospital(state, step.hospitalId, (h) => dir.retireEntry(h, step.entryId)), idsUsed: 0 };
    case 'directoryEntryReopen':
      return { state: updateHospital(state, step.hospitalId, (h) => dir.reopenEntry(h, step.entryId)), idsUsed: 0 };
    case 'directoryEntryDelete':
      return { state: updateHospital(state, step.hospitalId, (h) => dir.deleteEntry(h, step.entryId)), idsUsed: 0 };
    case 'directoryMarkChecked':
      return { state: updateHospital(state, step.hospitalId, (h) => dir.markChecked(h, step.entryId, deps, step.reviewDue)), idsUsed: 0 };
    case 'directoryApplyImport':
      return { state: updateHospital(state, step.hospitalId, (h) => dir.applyDirectoryImport(h, step.rows, deps)), idsUsed: deps.used };
    case 'directorySearch': {
      const hospital = state.hospitals.find((h) => h.id === step.hospitalId);
      if (!hospital) throw new Error(`There is no hospital "${step.hospitalId}".`);
      return { state, idsUsed: 0, value: searchEntries(hospital.entries, step.query, step.includeRetired) };
    }
  }
}

// A department linked to 'id-2' proves deleteHospital unlinks it and keeps it.
// newDepartmentRecord() mints its ids from crypto.randomUUID, lent here.
function seedState(): AppState {
  const state = emptyState();
  const real = crypto.randomUUID.bind(crypto);
  Object.defineProperty(globalThis.crypto, 'randomUUID', { value: () => 'id-0', configurable: true, writable: true });
  try {
    const record: AppState['departments'][number] = { ...newDepartmentRecord('General Medicine', 'generic'), hospitalId: 'id-2' };
    return { ...state, departments: [record], activeDepartmentId: record.department.id };
  } finally {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: real, configurable: true, writable: true });
  }
}

function main(): void {
  const seed = seedState();
  let state = seed;
  const steps: { kind: string; idsUsed: number; state: string; value?: string }[] = [];
  for (const step of SCRIPT) {
    const out = run(state, step);
    state = out.state;
    const golden: (typeof steps)[number] = { kind: step.kind, idsUsed: out.idsUsed, state: JSON.stringify(state) };
    if (out.value !== undefined) golden.value = JSON.stringify(out.value);
    steps.push(golden);
  }
  const script = SCRIPT.map((step) => {
    const { kind, ids, ...input } = step as Step & { ids?: string[] };
    return { kind, ids: ids ?? [], input };
  });
  const files = new Map<string, string>([
    ['directory-script.json', JSON.stringify({ today: TODAY, seed: JSON.stringify(seed), steps: script }, null, 2) + '\n'],
    ['directory-goldens.json', JSON.stringify({ today: TODAY, steps }, null, 2) + '\n'],
  ]);
  const check = process.argv.includes('--check');
  const stale: string[] = [];
  for (const [name, text] of files) {
    const path = join(fixtures, name);
    if (check) {
      let current = '';
      try {
        current = readFileSync(path, 'utf8');
      } catch {
        /* missing is stale */
      }
      if (current !== text) stale.push(name);
    } else {
      writeFileSync(path, text);
    }
  }
  if (check) {
    if (stale.length > 0) {
      console.error(`make-directory-goldens: stale fixtures: ${stale.join(', ')} — run without --check`);
      process.exit(1);
    }
    console.log(`make-directory-goldens: ${files.size} fixtures up to date`);
  } else {
    console.log(`make-directory-goldens: wrote ${files.size} files (${SCRIPT.length} steps, ${steps.at(-1)!.idsUsed} ids in last step)`);
  }
}

main();
