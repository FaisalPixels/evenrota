/**
 * The codes import's review derivations (plan 217b): every pure rule the
 * wizard's codes stage runs on, in the plan-207 review.ts pattern so a
 * future Apple core can call the same functions. Everything here is
 * JSON-serializable in and out: grids, conventions and choices cross a core
 * bridge as data, never as components or closures.
 *
 * Nothing in this module decides a token's meaning. `CodeConventions` hold
 * the Scheduler's reviewed choices; the derivations only surface what is
 * unresolved, conflicting or about to be written.
 */
import type { Department, ISODate, MonthKey, Slot } from '@rota/engine';
import { t } from '../../i18n';
import { parsePersonGrid, type ParsedPersonGrid } from '../../import/rota/personGrid';
import {
  codeTokenKey,
  diffCodesImport,
  prefillCodeConventions,
  resolveCodeMeaning,
  type CodeConventions,
  type CodeMeaning,
  type TokenSplitConvention,
} from '../../import/rota/codes';
import { slotNameKey } from '../../import/rota/apply';
import { personKey } from '../../import/rota/identity';
import { nameKey } from '../../import/names';
import type { GradeHint } from '../../import/rota/parse';
import { DEFAULT_HOURS, gradeForHint, nextMonth, type FileError } from './review';
import type { DepartmentRecord } from '../../state/types';

/** One month of one sheet, accepted into codes review (the initFiles shape). */
export interface CodesFileReview {
  fileName: string;
  /** The legend-sliced grid; parsing is derived so split changes re-read it. */
  grid: string[][];
  month: MonthKey;
  split: TokenSplitConvention;
  /** This file's reviewed conventions: token meanings and the blank rule. */
  conventions: CodeConventions;
}

/** A person collected from the codes files, with the Scheduler's Grade. */
export interface CodesPersonChoice {
  key: string;
  name: string;
  hint: GradeHint;
  gradeId?: string;
  appearances: number;
}

export interface CodesReviewState {
  files: CodesFileReview[];
  people: CodesPersonChoice[];
  /** The Grade of a Slot created from a token, keyed by the token's fold. */
  slotGrades: Record<string, string | undefined>;
  /** Explicit per-month authorisation to replace an existing MonthRecord. */
  replaceMonths: Record<string, boolean>;
  firstMonth: MonthKey | null;
}

export type CodesSource =
  | { kind: 'workbook'; fileName: string; sheets: { sheetName: string | null; grid: string[][] }[] }
  | { kind: 'pdf'; fileName: string; grid: string[][]; legend: string[][] };

/** Where a grid's legend starts: the first row whose first non-empty cell names it. */
export function legendStart(grid: string[][]): number {
  return grid.findIndex((row) => /^(?:legend|key|مفتاح|الدليل)$/i.test((row.find((cell) => cell.trim()) ?? '').trim()));
}

/** One legend line as data: a code, the Slot it names, and optional detail columns. */
export interface LegendEntry {
  code: string;
  name: string;
  hours?: string;
  weekdays?: string;
}

/** The legend rows the codes exports write (code | name | hours | weekdays), junk rows dropped. */
export function legendEntries(rows: string[][]): LegendEntry[] {
  return rows.flatMap((row) => {
    const [code, name, hours, weekdays] = row.map((cell) => cell.trim());
    // An old Slot without a code exports its full name as the token. The
    // department confirms that spelling through legendConventions; it is
    // never validated as a new Slot code or inferred from page furniture.
    if (!code || !name || (code === t('export.codes.code') && name === t('export.codes.slot'))) return [];
    return [{ code, name, ...(hours ? { hours } : {}), ...(weekdays ? { weekdays } : {}) }];
  });
}

/**
 * The legend's own claim, offered as prefill: a code resolves to the
 * department's Slot with that code, else with that name. Anything the
 * department cannot confirm stays unknown — the legend is a suggestion
 * from a file, never truth about this department.
 */
export function legendConventions(entries: LegendEntry[], slots: Pick<Department, 'slots'>['slots']): CodeConventions {
  return {
    tokens: entries.map((entry) => {
      const byCode = slots.find((slot) => slot.code !== undefined && codeTokenKey(slot.code) === codeTokenKey(entry.code));
      const byName = slots.find((slot) => slotNameKey(slot.name) === slotNameKey(entry.name));
      const slot = byCode ?? byName;
      return { token: entry.code, meaning: slot ? ({ kind: 'slot', slotId: slot.id } as const) : ({ kind: 'unknown' } as const) };
    }),
    blank: { kind: 'unknown' },
  };
}

/** The month's parse: derived, never stored, so split changes re-read the grid. */
export function parseCodesFile(file: CodesFileReview): ParsedPersonGrid {
  return parsePersonGrid(file.grid, { months: [file.month], split: file.split });
}

/** The tokens the import will actually read: distinct, counted, spill cells excluded. */
export function keptTokens(parsed: ParsedPersonGrid): { token: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of parsed.rows) {
    for (const cell of row.cells) {
      if (cell.spill) continue;
      for (const token of cell.tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  return [...counts.entries()].map(([token, count]) => ({ token, count }));
}

/** Present-in-file tokens still unresolved: the Confirm gate's input. */
export function unresolvedCodesTokens(file: CodesFileReview): string[] {
  const parsed = parseCodesFile(file);
  return keptTokens(parsed).filter(({ token }) => resolveCodeMeaning(token, file.conventions).kind === 'unknown').map(({ token }) => token);
}

/** A per-cell preview for the token table: who held it, where, and the raw cell. */
export function tokenPreviews(file: CodesFileReview, token: string, limit = 2): { person: string; date: ISODate; value: string }[] {
  const key = codeTokenKey(token);
  const previews: { person: string; date: ISODate; value: string }[] = [];
  for (const row of parseCodesFile(file).rows) {
    for (const cell of row.cells) {
      if (cell.spill || !cell.tokens.some((entry) => codeTokenKey(entry) === key)) continue;
      previews.push({ person: row.name, date: cell.date, value: cell.value || '(blank)' });
      if (previews.length >= limit) return previews;
    }
  }
  return previews;
}

/** One person-date holding two or more Slot meanings: surfaced, never reconciled here. */
export interface CodesConflict {
  person: string;
  date: ISODate;
  value: string;
  tokens: string[];
}

/** The one-Call-per-person-per-date conflicts the review must surface. */
export function codesConflicts(file: CodesFileReview): CodesConflict[] {
  const conflicts: CodesConflict[] = [];
  for (const row of parseCodesFile(file).rows) {
    for (const cell of row.cells) {
      if (cell.spill) continue;
      const slots = cell.tokens.map((token) => resolveCodeMeaning(token, file.conventions)).filter((meaning): meaning is Extract<CodeMeaning, { kind: 'slot' }> => meaning.kind === 'slot');
      const ids = new Set(slots.map((slot) => ('slotId' in slot ? slot.slotId : JSON.stringify(slot.newSlot))));
      if (ids.size > 1) conflicts.push({ person: row.name, date: cell.date, value: cell.value, tokens: [...cell.tokens] });
    }
  }
  return conflicts;
}

/** True when a cell holds '+' or ',': splitting on them needs the review's confirmation (ruling T). */
export function needsSplitConfirmations(files: CodesFileReview[]): boolean {
  return files.some((file) => parseCodesFile(file).rows.some((row) => row.cells.some((cell) => !cell.spill && /[+,]/.test(cell.value))));
}

/** The people across codes files, once per person key, in first-seen order. */
export function collectCodesPeople(files: CodesFileReview[]): CodesPersonChoice[] {
  const byKey = new Map<string, CodesPersonChoice>();
  for (const file of files) {
    for (const row of parseCodesFile(file).rows) {
      if (row.cells.every((cell) => cell.spill || cell.tokens.every((token) => !token.trim()))) continue;
      const key = personKey(row.name, row.hint);
      const entry = byKey.get(key);
      if (entry) entry.appearances += 1;
      else byKey.set(key, { key, name: row.name, hint: row.hint, appearances: 1 });
    }
  }
  return [...byKey.values()];
}

/** The leave types the ambiguity question offers: the department's own, then the standard list. */
export function leaveVocabulary(record: DepartmentRecord): string[] {
  return [...new Set([...record.leaves.map((leave) => leave.type ?? 'other'), 'annual', 'sick', 'study', 'emergency', 'eid', 'maternity', 'conference'])];
}

/** F7 for the codes mode: every person needs a Grade of this department. */
export function codesPeopleGradeError(people: CodesPersonChoice[], grades: { id: string }[]): string | null {
  const gradeIds = new Set(grades.map((grade) => grade.id));
  const gradeless = people.filter((person) => person.gradeId === undefined || !gradeIds.has(person.gradeId));
  return gradeless.length > 0 ? t('importRota.error.gradeRequired', { names: gradeless.map((person) => person.name).join(', ') }) : null;
}

/** 206i for the codes mode: a Slot created from a token needs a Grade too. */
export function codesSlotGradeError(files: CodesFileReview[], slotGrades: Record<string, string | undefined>, grades: { id: string }[], slots: Slot[] = []): string | null {
  const gradeIds = new Set(grades.map((grade) => grade.id));
  const gradeless: string[] = [];
  for (const file of files) {
    for (const { token, meaning } of file.conventions.tokens) {
      if (meaning.kind !== 'slot' || !('newSlot' in meaning)) continue;
      if (slots.some(slot => slotNameKey(slot.name) === slotNameKey(meaning.newSlot.name) || slot.code && codeTokenKey(slot.code) === codeTokenKey(meaning.newSlot.code ?? ''))) continue;
      const gradeId = slotGrades[JSON.stringify([file.fileName, codeTokenKey(token)])] ?? slotGrades[codeTokenKey(token)];
      if (gradeId === undefined || !gradeIds.has(gradeId)) gradeless.push(`${meaning.newSlot.name} (${token})`);
    }
  }
  return gradeless.length > 0 ? t('importRota.error.slotGradeRequired', { names: [...new Set(gradeless)].join(', ') }) : null;
}

/** A Slot created from a token, checked like the Slot form checks it. */
export function newSlotProblems(files: CodesFileReview[]): string[] {
  const problems: string[] = [];
  for (const file of files) {
    for (const { token, meaning } of file.conventions.tokens) {
      if (meaning.kind !== 'slot' || !('newSlot' in meaning)) continue;
      const slot = meaning.newSlot;
      const code = slot.code ?? '';
      const badHours = (['weekday', 'weekend', 'holiday'] as const).some((group) => {
        const part = slot.hours[group] ?? slot.hours.weekday;
        return !Number.isFinite(part.hours) || part.hours <= 0 || (part.start !== '' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(part.start));
      });
      if (!slot.name.trim() || code !== code.trim() || !/^[\p{L}\p{Nd}]{1,4}$/u.test(code) || badHours || Object.values(slot.count ?? {weekday:1}).some(n => !Number.isSafeInteger(n) || n < 1)) {
        problems.push(t('importRota.codes.newSlot.invalid', { token }));
      }
    }
  }
  return problems;
}

/** A new Slot's reviewed defaults: the wizard's DEFAULT_HOURS, editable in the token row. */
export function newSlotDefaults(token: string): Pick<Slot, 'name' | 'code' | 'hours' | 'count'> {
  return { name: token, code: token, hours: structuredClone(DEFAULT_HOURS), count: { weekday: 1 } };
}

/**
 * The files stage's codes decisions (initFiles' codes twin): each sheet that
 * parses as a person grid enters review once per month it holds, with the
 * legend sliced off and its conventions offered as prefill. A month another
 * file (or the name-grid review) already brought is rejected, not merged.
 */
export function initCodesFiles(
  sources: CodesSource[],
  existingMonths: MonthKey[],
  slots: Pick<Department, 'slots'>['slots'],
  saved?: DepartmentRecord['codeConventions'],
): { files: CodesFileReview[]; errors: FileError[] } {
  const files: CodesFileReview[] = [];
  const errors: FileError[] = [];
  // A remembered meaning whose Slot has since been deleted teaches nothing:
  // it is dropped here (and never written back), so the review offers the
  // legend's suggestion instead of a mapping to a missing Slot.
  const rememberedLive = (saved?.tokens ?? []).filter(({ meaning }) => meaning.kind !== 'slot' || slots.some(slot => slot.id === meaning.slotId));
  const savedConventions: CodeConventions | undefined = saved ? { tokens: rememberedLive, blank: { kind: 'unknown' } } : undefined;
  for (const source of sources) {
    // A workbook reads sheet by sheet; a PDF's pages were already joined
    // into one grid by the reader, legend and all.
    const parts: { label: string; grid: string[][]; legend: string[][] }[] =
      source.kind === 'pdf'
        ? [{ label: source.fileName, grid: source.grid, legend: source.legend }]
        : source.sheets.map((sheet, index) => ({
            label: source.sheets.length > 1 ? `${source.fileName} — ${sheet.sheetName ?? String(index + 1)}` : source.fileName,
            grid: sheet.grid,
            legend: [],
          }));
    for (const part of parts) {
      const baseName = part.label;
      const legendAt = legendStart(part.grid);
      const grid = legendAt === -1 ? part.grid : part.grid.slice(0, legendAt);
      const legend = legendAt === -1 ? part.legend : [...part.grid.slice(legendAt + 1), ...part.legend];
      const parsed = parsePersonGrid(grid);
      if (parsed.headerRow < 0 || parsed.rows.length === 0 || parsed.months.length === 0) {
        errors.push({ fileName: baseName, message: t('importRota.codes.reason.unreadable', { file: baseName }) });
        continue;
      }
      const prefill = prefillCodeConventions(parsed, savedConventions);
      const fromLegend = legendConventions(legendEntries(legend), slots);
      const rememberedAll = savedConventions ?? { tokens: [], blank: { kind: 'unknown' } as const };
      // The legend proposes; a remembered convention confirms. Where both
      // speak, the remembered review wins; where only the legend does, it is
      // still only a suggestion until the Scheduler keeps it.
      const merged: CodeConventions = {
        tokens: prefill.tokens.map(({ token }) => {
          const remembered = resolveCodeMeaning(token, rememberedAll);
          return { token, meaning: remembered.kind !== 'unknown' ? remembered : resolveCodeMeaning(token, fromLegend) };
        }),
        blank: { kind: 'unknown' },
      };
      for (const month of parsed.months) {
        if (existingMonths.includes(month) || files.some((file) => file.month === month)) {
          errors.push({ fileName: baseName, message: t('importRota.duplicateMonth', { month, name: baseName }) });
          continue;
        }
        files.push({ fileName: parsed.months.length > 1 ? `${baseName} — ${month}` : baseName, grid, month, split: {}, conventions: structuredClone(merged) });
      }
    }
  }
  return { files, errors };
}

/** The review's initial state: prefilled conventions and Grade defaults. */
export function initCodesReview(
  files: CodesFileReview[],
  dept: Pick<Department, 'slots' | 'grades'>,
): CodesReviewState {
  const people = collectCodesPeople(files).map((person) => ({ ...person, gradeId: gradeForHint(person.hint, dept.grades) }));
  const latest = [...files.map((file) => file.month)].sort().at(-1);
  return {
    files,
    people,
    slotGrades: {},
    replaceMonths: {},
    firstMonth: latest ? nextMonth(latest) : null,
  };
}

/** People after an edit: the recollected people keep reviewed Grades and names. */
export function refreshCodesPeople(files: CodesFileReview[], people: CodesPersonChoice[], dept: Pick<Department, 'grades'>): CodesPersonChoice[] {
  return collectCodesPeople(files).map((person) => {
    const old = people.find((entry) => entry.key === person.key);
    return { ...person, name: old?.name ?? person.name, gradeId: old?.gradeId ?? gradeForHint(person.hint, dept.grades) };
  });
}

/** The proposed Calls of one file's month, with existing ids where the department already holds them. */
export function proposedCodesCalls(
  record: DepartmentRecord,
  file: CodesFileReview,
  people: CodesPersonChoice[],
): { date: ISODate; slotId: string; doctorId: string }[] {
  const parsed = parseCodesFile(file);
  // The same identity the name-grid apply links by: cleanName strips the
  // "Dr" prefix the parser already stripped from the grid's spelling.
  const doctorIdOf = (person: { name: string; gradeId?: string }): string => {
    const doctor = record.department.doctors.find((doc) => doc.gradeId === person.gradeId && nameKey(doc.name) === nameKey(person.name));
    return doctor?.id ?? `person:${JSON.stringify([nameKey(person.name), person.gradeId])}`;
  };
  const slotIdOf = (meaning: Extract<CodeMeaning, { kind: 'slot' }>): string => {
    if ('slotId' in meaning) return meaning.slotId;
    // A new Slot must not duplicate a code the department already holds
    // (check.ts refuses it): the name match wins, then the code match.
    const existing = record.department.slots.find((slot) => slotNameKey(slot.name) === slotNameKey(meaning.newSlot.name))
      ?? record.department.slots.find((slot) => slot.code !== undefined && codeTokenKey(slot.code) === codeTokenKey(meaning.newSlot.code ?? meaning.newSlot.name));
    return existing?.id ?? `newslot:${codeTokenKey(meaning.newSlot.code ?? meaning.newSlot.name)}`;
  };
  const calls: { date: ISODate; slotId: string; doctorId: string }[] = [];
  for (const row of parsed.rows) {
    const person = people.find((entry) => entry.key === personKey(row.name, row.hint));
    if (!person) continue;
    for (const cell of row.cells) {
      if (cell.spill) continue;
      for (const token of cell.tokens) {
        const meaning = resolveCodeMeaning(token, file.conventions);
        if (meaning.kind !== 'slot') continue;
        const call = { date: cell.date, slotId: slotIdOf(meaning), doctorId: doctorIdOf(person) };
        if (!calls.some((existing) => existing.date === call.date && existing.slotId === call.slotId && existing.doctorId === call.doctorId)) calls.push(call);
      }
    }
  }
  return calls;
}

/** The month label for the files table: what the codes review found. */
export function codesMonthLabel(file: CodesFileReview): string {  const parsed = parseCodesFile(file);
  const people = new Set(parsed.rows.map((row) => row.name)).size;
  const tokens = keptTokens(parsed).filter(({ token }) => token.trim()).length;
  return t('importRota.codes.monthSummary', { month: file.month, people, tokens });
}

/** Spill cells kept out of the import, summarised for the file card. */
export function codesSpillCount(file: CodesFileReview): number {
  return parseCodesFile(file).rows.reduce((sum, row) => sum + row.cells.filter((cell) => cell.spill).length, 0);
}

/** The parser warnings worth showing under a codes file, as words. */
export function codesWarnings(file: CodesFileReview): string[] {
  return parseCodesFile(file).warnings.flatMap((warning) => {
    if (warning.kind === 'totals-row') return [t('importRota.codes.warning.totals', { row: warning.row + 1 })];
    if (warning.kind === 'spill-row') return [t('importRota.codes.warning.spillRow', { row: warning.row + 1 })];
    if (warning.kind === 'person-missing') return [t('importRota.codes.warning.personMissing', { row: warning.row + 1 })];
    if (warning.kind === 'duplicate-date') return [t('importRota.codes.warning.duplicateDate', { col: warning.col + 1 })];
    if (warning.kind === 'unread-column') return [t('importRota.codes.warning.unread', { col: warning.col + 1, value: warning.value })];
    return [];
  });
}

/** A re-import's reviewable diff: per cell, names — never raw ids. */
export interface CodesMonthDiffView {
  month: MonthKey;
  counts: { added: number; removed: number; kept: number };
  cells: { date: ISODate; slotName: string; added: string[]; removed: string[] }[];
}

/**
 * The diff before apply for one codes file whose month already exists
 * (Contract 5): proposed Calls against the month's latest Calls, with the
 * Slot and doctor names the Scheduler reads.
 */
export function codesMonthDiff(record: DepartmentRecord, file: CodesFileReview, people: CodesPersonChoice[]): CodesMonthDiffView {
  const existing = record.months[file.month];
  const current = existing ? (existing.revisions.at(-1)?.calls ?? existing.draft) : [];
  const diff = diffCodesImport(current, proposedCodesCalls(record, file, people));
  const slotName = (slotId: string): string => {
    const slot = record.department.slots.find((s) => s.id === slotId);
    if (slot) return slot.name;
    for (const { meaning } of file.conventions.tokens) {
      if (meaning.kind === 'slot' && 'newSlot' in meaning && `newslot:${codeTokenKey(meaning.newSlot.code ?? meaning.newSlot.name)}` === slotId) {
        return meaning.newSlot.name;
      }
    }
    return slotId;
  };
  const doctorName = (doctorId: string): string => {
    const doctor = record.department.doctors.find((d) => d.id === doctorId);
    if (doctor) return doctor.name;
    return people.find((p) => `person:${JSON.stringify([nameKey(p.name), p.gradeId])}` === doctorId)?.name ?? doctorId;
  };
  return {
    month: file.month,
    counts: diff.counts,
    cells: diff.cells
      .filter((cell) => cell.added.length > 0 || cell.removed.length > 0)
      .map((cell) => ({
        date: cell.date,
        slotName: slotName(cell.slotId),
        added: cell.added.map((call) => doctorName(call.doctorId)),
        removed: cell.removed.map((call) => doctorName(call.doctorId)),
      })),
  };
}
