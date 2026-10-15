/**
 * The rota-import operations in the Evenrota core (plan 207, DECISIONS §44).
 * Swift collects input and shows results; every read, derivation and write
 * is made here, by the web's own shared modules
 * (apps/web/src/import/rota/*, features/import-rota/*), unchanged.
 *
 * Same shape as setup.ts: `{ …, deps }` in, `{ value, idsUsed }` out; ids
 * and the clock reach the pure operations through `deps`. Swift's ids and
 * clock keep the goldens deterministic. Nothing here reads the device: the
 * file bytes arrive as base64, and the review state as JSON.
 */
import type { Department, Id, MonthKey } from '@rota/engine';
import { applyRotaImport, slotNameKey, type ImportPlan } from '../../apps/web/src/import/rota/apply';
import {
  buildPlan,
  buildUnitPlan,
  fileCards,
  initFiles,
  initReview,
  monthLabel,
  peopleGradeError,
  refreshPeople,
  signatureCount,
  slotsGradeError,
  staffingWarnings,
  unmatchedUnitNames,
  type ReviewState,
  type RotaFileSource,
} from '../../apps/web/src/features/import-rota/review';
import { suggestMerges, suggestPerson } from '../../apps/web/src/import/rota/identity';
import { readRotaPdf, rotasFromPages, type PdfPage } from '../../apps/web/src/import/rota/pdf';
import type { UnitsGrade } from '../../apps/web/src/import/rota/parse';
import type { AppState, DepartmentRecord } from '../../apps/web/src/state/types';
import { corePdfjs } from './pdfjsCore';

export const IMPORT_KINDS = [
  'readRotaPdf',
  'readRotaBoxes',
  'rotaFilesInit',
  'reviewInit',
  'reviewHelpers',
  'buildPlan',
  'applyRotaImport',
] as const;

export type ImportKind = (typeof IMPORT_KINDS)[number];

export function isImportKind(kind: string): kind is ImportKind {
  return (IMPORT_KINDS as readonly string[]).includes(kind);
}

/** Every import reply: the operation's own result, and how many of the given ids it used. */
export interface ImportReply {
  value: unknown;
  idsUsed: number;
}

/** `deps` as Swift sends it: ids in order, and the device's clock as an ISO instant. */
interface DepsInput {
  /** New ids, used in order; a request that needs more than it was given fails. */
  ids?: string[];
  /** Now on the device's clock, for the revisions an apply writes without a revisionDate. */
  now?: string;
}

class Deps {
  used = 0;
  constructor(private readonly input: DepsInput) {}
  newId(): string {
    const ids = this.input.ids ?? [];
    if (this.used >= ids.length) throw new Error(`The request needed more than the ${ids.length} new id(s) it was given.`);
    return ids[this.used++]!;
  }
  now(): string {
    if (!this.input.now) throw new Error('The request has no "now".');
    return this.input.now;
  }
}

/** The store's updateRecord(): the department's record replaced, every other byte of the state kept. */
function updateRecord(state: AppState, departmentId: Id, update: (r: DepartmentRecord) => DepartmentRecord): AppState {
  if (!state.departments.some((r) => r.department.id === departmentId)) {
    throw new Error(`There is no department "${departmentId}".`);
  }
  return { ...state, departments: state.departments.map((r) => (r.department.id === departmentId ? update(r) : r)) };
}

function recordOf(state: AppState, departmentId: Id): DepartmentRecord {
  const record = state.departments.find((r) => r.department.id === departmentId);
  if (!record) throw new Error(`There is no department "${departmentId}".`);
  return record;
}

function base64Bytes(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// The payload shapes Swift sends (apple/Evenrota/Setup/ImportCore.swift, plan 207 step 4).
interface StateInput {
  state: AppState;
  departmentId: Id;
}

/**
 * Runs one import request. `payload` is the parsed JSON Swift sent. A text
 * PDF with no extractable text throws the web's own ScannedPdfError, whose
 * message travels back inside the protocol reply — never a throw past it.
 */
export async function runImport(kind: ImportKind, payload: unknown): Promise<ImportReply> {
  const p = payload as Record<string, unknown> & { deps?: DepsInput };
  const deps = new Deps(p.deps ?? {});
  const value = await run(kind, p, deps);
  return { value, idsUsed: deps.used };
}

async function run(kind: ImportKind, p: Record<string, unknown>, deps: Deps): Promise<unknown> {
  switch (kind) {
    case 'readRotaBoxes': {
      const { pages, grades } = p as unknown as { pages: PdfPage[]; grades?: UnitsGrade[] };
      return rotasFromPages(pages, grades);
    }
    case 'readRotaPdf': {
      // A File built from the bytes, as the web's file input hands it over.
      const { name, bytes, grades } = p as unknown as { name: string; bytes: string; grades?: UnitsGrade[] };
      const file = new File([base64Bytes(bytes)], name, { type: 'application/pdf' });
      return readRotaPdf(file, corePdfjs(), grades);
    }
    case 'rotaFilesInit': {
      // The files stage's decisions over already-read sources: two-month
      // splits, per-month labels, duplicate-month and skipReason rejections.
      const { sources, department, existingMonths } = p as unknown as {
        sources: RotaFileSource[];
        department: Department;
        existingMonths: MonthKey[];
      };
      return initFiles(sources, department.grades, existingMonths);
    }
    case 'reviewInit': {
      const { files, department, presetId } = p as unknown as {
        files: ReviewState['files'];
        department: Department;
        presetId: string;
      };
      return initReview(files, department, presetId);
    }
    case 'reviewHelpers': {
      // The pure recomputes the stages need after each edit. `people` is
      // the recollected doctors-stage list (the web's continueToDoctors):
      // Swift adopts it when entering the doctors stage, never under
      // typed edits, so a renamed person is not recollected away.
      const { state, department, presetId, suggestFor } = p as unknown as {
        state: ReviewState;
        department: Department;
        presetId: string;
        suggestFor?: { name: string; hint: 'consultant' | 'senior' | 'junior' };
      };
      return {
        merges: suggestMerges(state.people),
        suggested: suggestFor ? (suggestPerson(suggestFor.name, suggestFor.hint, state.people)?.key ?? '') : null,
        people: refreshPeople(state.slotChoices, state.files, state.people, department, presetId),
        monthLabels: state.files.map((file) => ({ fileName: file.fileName, label: monthLabel(file.rota, state.slotChoices) })),
        fileCards: fileCards(state.files),
        signatureCount: signatureCount(state.files),
        unmatched: unmatchedUnitNames(state.files, state.people),
        units: buildUnitPlan(state),
        matchedSlots: state.slotChoices
          .filter((choice) => department.slots.some((slot) => slotNameKey(slot.name) === slotNameKey(choice.name)))
          .map((choice) => choice.header),
        staffingWarnings: staffingWarnings(state.slotChoices, state.files, department),
        peopleGradeError: peopleGradeError(state.people, department.grades),
        slotsGradeError: slotsGradeError(state.slotChoices, department.grades),
      };
    }
    case 'buildPlan': {
      const { state, departmentId, review } = p as unknown as StateInput & { review: ReviewState };
      return buildPlan(review, recordOf(state, departmentId));
    }
    case 'applyRotaImport': {
      const { state, departmentId, plan, warnings } = p as unknown as StateInput & { plan: ImportPlan; warnings: string[] };
      const collected: string[] = [...warnings];
      const next = updateRecord(state, departmentId, (r) =>
        applyRotaImport(
          r,
          plan,
          collected,
          {
            newId: () => deps.newId(),
            now: () => deps.now(),
          },
        ),
      );
      return { state: next, warnings: collected };
    }
  }
}
