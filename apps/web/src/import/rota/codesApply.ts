/**
 * Applying a reviewed codes import (plan 217b Step 2): the staged-draft
 * writer of Contract 5. Mirrors applyRotaImport's shape — nothing is
 * written before the caller confirms, months need an explicit
 * `replaceExisting` to replace, published Revisions are never rewritten and
 * imported Calls never enter `record.history` — but reads a person × date
 * grid through the reviewed conventions instead of Slot name columns.
 */
import type { Call, MonthKey, Slot } from '@rota/engine';
import { callsForSlotDate, slotStaffingCount } from '@rota/engine';
import { t } from '../../i18n';
import { nameKey } from '../names';
import { codeTokenKey, resolveCodeMeaning, type CodeConventions, type CodeMeaning, type RememberedCodeMeaning, type TokenSplitConvention } from './codes';
import { parsePersonGrid } from './personGrid';
import { personKey } from './identity';
import { newSlotProblems, proposedCodesCalls, unresolvedCodesTokens, codesPeopleGradeError, codesSlotGradeError } from '../../features/import-rota/codesReview';
import type { RotaApplyDeps } from './apply';
import type { DepartmentRecord, Revision } from '../../state/types';

/** One reviewed codes file: the wizard's CodesFileReview satisfies this structurally. */
export interface CodesApplyFile {
  fileName: string;
  month: MonthKey;
  grid: string[][];
  split: TokenSplitConvention;
  conventions: CodeConventions;
}

export interface CodesApplyPerson {
  key: string;
  name: string;
  gradeId?: string;
}

export interface CodesApplyPlan {
  files: CodesApplyFile[];
  people: CodesApplyPerson[];
  /** The Grade of a Slot created from a token, keyed by the token's fold. */
  slotGrades: Record<string, string | undefined>;
  /** Explicit per-month authorisation to replace an existing MonthRecord (F4). */
  replaceMonths: Record<string, boolean>;
  firstMonth: MonthKey;
}

/** A Slot the review decided to create from a token (CodesApplyFile's meaning shape). */
type NewSlotMeaning = Extract<CodeMeaning, { kind: 'slot' }> & { newSlot: Pick<Slot, 'name' | 'code' | 'hours' | 'count'> };

/** The name identity a new Slot is matched by (applyRotaImport's slotNameKey, inlined to avoid a cycle). */
function slotNameKeyOf(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** File-scoped Grade choices, including identical tokens in different files. */
export function codesSlotKey(fileName: string, token: string): string {
  return JSON.stringify([fileName, codeTokenKey(token)]);
}

/** A pure preflight used by both Confirm and direct/core callers. */
export function codesApplyProblems(record: DepartmentRecord, plan: CodesApplyPlan): string[] {
  const files = plan.files.map(file => ({ ...file }));
  const people = plan.people.map(person => ({ ...person, hint: 'unknown' as const, appearances: 1 }));
  const errors = [codesPeopleGradeError(people, record.department.grades), codesSlotGradeError(files, plan.slotGrades, record.department.grades, record.department.slots), ...newSlotProblems(files)].filter((p): p is string => p !== null);
  const newCodes = new Map<string, string>();
  for (const file of files) {
    if (unresolvedCodesTokens(file).length) errors.push(t('importRota.codes.unresolved', {tokens: unresolvedCodesTokens(file).join(', ')}));
    const parsed = parsePersonGrid(file.grid, {months: [file.month], split: file.split});
    for (const {token, meaning} of file.conventions.tokens) {
      if (!parsed.tokens.some(entry => codeTokenKey(entry.token) === codeTokenKey(token))) continue;
      if (meaning.kind === 'slot' && 'slotId' in meaning && !record.department.slots.some(slot => slot.id === meaning.slotId)) errors.push(t('importRota.codes.missingSlot', {token}));
      if (meaning.kind === 'slot' && 'newSlot' in meaning) {
        const key = codeTokenKey(meaning.newSlot.code ?? '');
        const name = slotNameKeyOf(meaning.newSlot.name);
        if (newCodes.has(key) && newCodes.get(key) !== name) errors.push(t('importRota.codes.newSlot.invalid', {token}));
        newCodes.set(key, name);
      }
    }
    const calls = proposedCodesCalls(record, file, people);
    const occupied = new Map<string, string>();
    for (const call of calls) {
      const key = JSON.stringify([call.date, call.doctorId]);
      if (occupied.has(key) && occupied.get(key) !== call.slotId) errors.push(t('importRota.codes.conflicts'));
      occupied.set(key, call.slotId);
      const slot = record.department.slots.find(slot => slot.id === call.slotId) ?? file.conventions.tokens.flatMap(({meaning}) => meaning.kind === 'slot' && 'newSlot' in meaning && `newslot:${codeTokenKey(meaning.newSlot.code ?? meaning.newSlot.name)}` === call.slotId ? [{...meaning.newSlot, id:call.slotId, gradeIds:[]}] : [])[0];
      if (!slot) continue;
      const assigned = callsForSlotDate(calls, call.date, call.slotId).length;
      const required = slotStaffingCount(slot, call.date, record.department.weekendDays, record.department.holidays.some(h => h.from <= call.date && call.date <= h.to));
      if (assigned > required) errors.push(t('importRota.staffing.capacity', {date: call.date, slot: slot.name, assigned, required}));
    }
  }
  return [...new Set(errors)];
}

/**
 * Applies the codes plan. Warnings (kept months, unmatched rows, duplicate
 * and over-capacity cells) are appended to the optional `warnings` array so
 * the caller can show them. An invalid plan returns the record unchanged.
 */
export function applyCodesImport(record: DepartmentRecord, plan: CodesApplyPlan, warnings: string[] = [], deps: RotaApplyDeps = {}): DepartmentRecord {
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const now = deps.now ?? (() => new Date().toISOString());
  // F7: a person needs a real Grade of this department, exactly as the name
  // grid's apply demands, before anything is built.
  const gradeIds = new Set(record.department.grades.map((g) => g.id));
  const gradeless = plan.people
    .filter((person) => person.gradeId === undefined || !gradeIds.has(person.gradeId))
    .map((person) => person.name);
  if (gradeless.length > 0) throw new Error(t('importRota.error.gradeRequired', { names: gradeless.join(', ') }));
  const activeFiles = plan.files.filter(file => {
    if (!record.months[file.month] || plan.replaceMonths[file.month] === true) return true;
    warnings.push(t('importRota.warning.monthKept', {month:file.month}));
    return false;
  });
  if (!activeFiles.length) return record;
  plan = { ...plan, files: activeFiles };
  const problems = codesApplyProblems(record, plan);
  if (problems.length) { warnings.push(...problems); return record; }

  // Doctors: link existing ones by cleanName identity and Grade, create the rest.
  const doctors = [...record.department.doctors];
  const doctorIds = new Map<string, string>();
  for (const person of plan.people) {
    const existing = doctors.find((doc) => nameKey(doc.name) === nameKey(person.name) && doc.gradeId === person.gradeId);
    if (existing) {
      doctorIds.set(person.key, existing.id);
      continue;
    }
    const id = newId();
    doctorIds.set(person.key, id);
    doctors.push({ id, name: person.name, gradeId: person.gradeId! });
  }

  // Slots: each newSlot meaning that matches no existing Slot by name, then
  // by code, creates one Slot carrying its code. Two tokens wanting the same
  // Slot share it; a duplicate code can never be created.
  const slots = [...record.department.slots];
  const slotIds = new Map<string, string>();
  const slotIdOfNew = (meaning: NewSlotMeaning): string => {
    const key = codeTokenKey(meaning.newSlot.code ?? meaning.newSlot.name);
    const found = slotIds.get(key);
    if (found) return found;
    const existing = slots.find((slot) => slotNameKeyOf(slot.name) === slotNameKeyOf(meaning.newSlot.name))
      ?? slots.find((slot) => slot.code !== undefined && codeTokenKey(slot.code) === key);
    const id = existing ? existing.id : newId();
    slotIds.set(key, id);
    return id;
  };
  for (const file of plan.files) {
    for (const { token, meaning } of file.conventions.tokens) {
      if (meaning.kind !== 'slot' || !('newSlot' in meaning)) continue;
      const key = codeTokenKey(meaning.newSlot.code ?? meaning.newSlot.name);
      const id = slotIdOfNew(meaning);
      if (slots.some((slot) => slot.id === id)) continue;
      const gradeId = plan.slotGrades[codesSlotKey(file.fileName, token)] ?? plan.slotGrades[codeTokenKey(token)] ?? plan.slotGrades[key];
      slots.push({
        id,
        name: meaning.newSlot.name,
        gradeIds: gradeId ? [gradeId] : [],
        hours: meaning.newSlot.hours,
        ...(meaning.newSlot.count ? { count: meaning.newSlot.count } : {}),
        ...(meaning.newSlot.code !== undefined ? { code: meaning.newSlot.code } : {}),
      });
    }
  }

  // Months: one Call per slot-meaning token of a kept (non-spill) cell. An
  // existing MonthRecord is skipped unless the plan explicitly replaces it.
  const months = { ...record.months };
  const leaves = [...record.leaves];
  for (const file of plan.files) {
    if (record.months[file.month] && plan.replaceMonths[file.month] !== true) {
      warnings.push(t('importRota.warning.monthKept', { month: file.month }));
      continue;
    }
    const parsed = parsePersonGrid(file.grid, { months: [file.month], split: file.split });
    const calls: Call[] = [];
    for (const row of parsed.rows) {
      const person = plan.people.find((p) => p.key === personKey(row.name, row.hint));
      const doctorId = person ? doctorIds.get(person.key) : undefined;
      if (!doctorId) {
        warnings.push(t('importRota.warning.callUnmatched', { date: row.cells[0]?.date ?? `${file.month}-01`, name: row.name }));
        continue;
      }
      for (const cell of row.cells) {
        if (cell.spill) continue;
        for (const token of cell.tokens) {
          const meaning = resolveCodeMeaning(token, file.conventions);
          if (meaning.kind === 'leave') {
            if (!leaves.some(leave => leave.doctorId === doctorId && leave.from === cell.date && leave.to === cell.date && leave.type === meaning.type)) leaves.push({id:newId(), doctorId, from:cell.date, to:cell.date, type:meaning.type});
            continue;
          }
          if (meaning.kind !== 'slot') continue;
          const slotId = 'slotId' in meaning ? meaning.slotId : slotIdOfNew(meaning);
          if (calls.some((c) => c.date === cell.date && c.slotId === slotId && c.doctorId === doctorId)) {
            warnings.push(t('importRota.staffing.duplicate', { date: cell.date, name: row.name }));
            continue;
          }
          calls.push({ date: cell.date, slotId, doctorId });
        }
      }
    }
    // The same capacity line the name grid refuses to cross: more doctors in
    // a Slot-date than its reviewed staffing count allows aborts the import.
    for (const call of calls) {
      const slot = slots.find((s) => s.id === call.slotId);
      if (!slot) continue;
      const assigned = calls.filter((c) => c.date === call.date && c.slotId === call.slotId).length;
      const required = slotStaffingCount(slot, call.date, record.department.weekendDays, record.department.holidays.some((h) => h.from <= call.date && call.date <= h.to));
      if (assigned > required) {
        warnings.push(t('importRota.staffing.capacity', { date: call.date, slot: slot.name, assigned, required }));
        return record;
      }
    }
    // Imported revision zero can be replaced by a fresh reading. A first
    // publication also has number zero, and must remain in the history.
    const archived = record.months[file.month]?.revisions.filter(revision => revision.number > 0 || !revision.importedFrom) ?? [];
    const revision: Revision = { number: archived.length ? Math.max(...archived.map(revision => revision.number)) + 1 : 0, publishedAt: now(), calls, changes: [], importedFrom: file.fileName };
    months[file.month] = { month: file.month, draft: calls, pinned: [], revisions: [...archived, revision] };
  }

  // Remembered conventions (Step 5): the confirmed meanings of this review
  // teach the department, latest review winning per token fold, beside what
  // earlier imports taught it. A new-Slot draft resolves to the id it was
  // actually given; a meaning whose Slot no longer exists after the write is
  // dropped rather than kept stale, and a department left with nothing
  // confirmed carries no key at all.
  const remembered = new Map<string, { token: string; meaning: RememberedCodeMeaning }>();
  for (const { token, meaning } of record.codeConventions?.tokens ?? []) remembered.set(codeTokenKey(token), { token, meaning });
  for (const file of plan.files) {
    for (const { token, meaning } of file.conventions.tokens) {
      if (meaning.kind === 'unknown') continue;
      if (meaning.kind === 'slot' && 'newSlot' in meaning) {
        remembered.set(codeTokenKey(token), { token, meaning: { kind: 'slot', slotId: slotIdOfNew(meaning) } });
        continue;
      }
      remembered.set(codeTokenKey(token), { token, meaning });
    }
  }
  const slotIdsLive = new Set(slots.map(slot => slot.id));
  const tokens = [...remembered.values()].filter(({ meaning }) => meaning.kind !== 'slot' || slotIdsLive.has(meaning.slotId));
  const { codeConventions: _previous, ...rest } = record;
  const next: DepartmentRecord = {
    ...rest,
    department: { ...record.department, slots, doctors },
    months, leaves,
    firstMonth: plan.firstMonth,
  };
  return tokens.length > 0 ? { ...next, codeConventions: { tokens } } : next;
}
