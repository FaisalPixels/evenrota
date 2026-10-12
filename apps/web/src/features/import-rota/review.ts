/**
 * The rota import's review derivations (plan 007, extracted by plan 207
 * step 2.2): every pure rule the wizard's review stages run on. The wizard
 * keeps only rendering and state; the Apple core calls these same functions,
 * so both apps review identically (DECISIONS §44).
 *
 * Everything here is JSON-serializable in and out: the review state crosses
 * the core bridge as data, never as components or closures.
 */
import type { Department, ISODate, MonthKey, Slot } from '@rota/engine';
import { monthDates, slotStaffingCount } from '@rota/engine';
import { t } from '../../i18n';
import { nameKey } from '../../import/names';
import { hasRotaHeader, parseRotaGrid, spillRows, spillSummary, type GradeHint, type ParsedRota, type UnitsGrade } from '../../import/rota/parse';
import type { PdfRota } from '../../import/rota/pdf';
import { collectPeople, personKey, suggestPerson, type Person } from '../../import/rota/identity';
import { cellNames, hasListSeparator } from '../../import/rota/cellNames';
import { staffingFromForm } from '../setup/ops';
import { slotNameKey, thirdMonthEnd, uniqueSignatures, type ImportPlan, type ImportSlotChoice, type SlotHours } from '../../import/rota/apply';
import { attachmentRanges, type MonthPairing } from '../../import/rota/attachments';
import { mostWeekendsSingle } from './prefill';
import type { DepartmentRecord } from '../../state/types';

/** One accepted file: its review label and its month's parsed rota. */
export interface ReviewFile {
  fileName: string;
  /** Accepted files always carry a month: a sheet without one is rejected at load (F8). */
  rota: ParsedRota & { month: MonthKey };
}

/** One failing file, never a library stack: the message names the file. */
export interface FileError {
  fileName: string;
  message: string;
}

/** A Slot column's review state: the ImportSlotChoice plus wizard-only fields. */
export interface ReviewSlotChoice extends Omit<ImportSlotChoice, 'col'> {
  header: string;
  needsMode: boolean;
  weekdayCount: string;
  weekendCountDifferent: boolean;
  weekendCount: string;
  holidayCountDifferent: boolean;
  holidayCount: string;
  empty: boolean;
  /** The parsed column index, per file that carries this header. */
  cols: { fileName: string; col: number }[];
}

/** An imported person with the Scheduler's review choices. */
export interface ReviewPerson extends Person {
  gradeId?: string;
  unitId?: string;
  restore?: boolean;
  /** When set, this person is the same as the target key and creates no Doctor. */
  mergedIntoKey?: string;
}

/** The whole review: every useState the wizard held, as data. */
export interface ReviewState {
  files: ReviewFile[];
  slotChoices: ReviewSlotChoice[];
  people: ReviewPerson[];
  restoreAll: boolean;
  attachmentEnds: Record<string, ISODate>;
  firstMonth: MonthKey | null;
  useHeading: boolean;
  useSignatures: boolean;
  /** Explicit per-month authorisation to replace an existing MonthRecord (F4). */
  replaceMonths: Record<string, boolean>;
  /**
   * Units-table names that match no imported person, mapped by the
   * Scheduler to the person they mean ('' = not mapped). Keyed by the
   * name's own person key; only mapped names form Attachments.
   */
  unitNameMap: Record<string, string>;
}

const TYPO_MAP: [RegExp, string][] = [
  [/assitant/gi, 'assistant'],
  [/jonior/gi, 'junior'],
];

export function fixSlotName(header: string): string {
  const fixed = TYPO_MAP.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), header.trim());
  // Keep acronyms (ER, PHC, OR) as written; only fully lowercase words are title-cased.
  return fixed
    .split(/\s+/)
    .map((word) => (word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}

export function gradeForHint(hint: GradeHint, grades: { id: string; name: string }[]): string | undefined {
  const text = (name: string): boolean => {
    const lower = name.toLowerCase();
    if (hint === 'assistant') return /assi|specialist/.test(lower);
    if (hint === 'consultant') return /consult/.test(lower) && !/assi/.test(lower);
    if (hint === 'senior') return /senior/.test(lower);
    return /jun|jon/.test(lower);
  };
  return grades.find((g) => text(g.name))?.id;
}

export const DEFAULT_HOURS: SlotHours = {
  weekday: { start: '16:00', hours: 15 },
  weekend: { start: '07:00', hours: 24 },
  holiday: { start: '07:00', hours: 24 },
};

export function nextMonth(month: MonthKey): MonthKey {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return (m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`) as MonthKey;
}

/**
 * Why a parsed sheet or PDF table cannot be imported, or null when it can.
 * Every skip is shown with its file (and sheet) name: nothing is dropped
 * silently. `grid` is passed for spreadsheet sheets, whose header row may be
 * missing altogether.
 */
export function skipReason(rota: ParsedRota, grid?: string[][]): string | null {
  if (grid && !hasRotaHeader(grid)) return t('importRota.reason.noHeader');
  if (rota.rows.length === 0) return t('importRota.reason.noDatedRows');
  if (rota.slotColumns.length === 0) return t('importRota.reason.noSlots');
  if (rota.month === null) return t('importRota.reason.noMonth');
  return null;
}

/** A name the Units tables give for a consultant or a resident, keyed like a person. */
export interface UnitTableName {
  key: string;
  name: string;
  hint: 'consultant' | 'senior' | 'junior';
  units: string[];
}

/** Every consultant, senior and junior named in the files' Units tables, once per person key. */
export function unitTableNames(rotas: ParsedRota[]): UnitTableName[] {
  const byKey = new Map<string, UnitTableName>();
  const add = (name: string, hint: UnitTableName['hint'], unit: string): void => {
    const key = personKey(name, hint);
    const entry = byKey.get(key) ?? { key, name, hint, units: [] };
    if (!entry.units.includes(unit)) entry.units.push(unit);
    byKey.set(key, entry);
  };
  for (const rota of rotas) {
    for (const unit of rota.units) {
      for (const row of unit.rows) {
        if (row.consultant) add(row.consultant, 'consultant', unit.unit);
        row.seniors.forEach((name) => add(name, 'senior', unit.unit));
        row.juniors.forEach((name) => add(name, 'junior', unit.unit));
      }
    }
  }
  return [...byKey.values()];
}

/** An Attachment's identity in the review: resident, consultant and first day. */
export function attachmentId(attachment: { residentKey: string; consultantKey: string; from: ISODate }): string {
  return `${attachment.residentKey}|${attachment.consultantKey}|${attachment.from}`;
}

/** The rota's spill rows as a set, so the filters stay cheap and consistent. */
export function spillSet(rota: ParsedRota): Set<ParsedRota['rows'][number]> {
  return new Set(spillRows(rota));
}

/** One file's parsed rotas as the review's file loader hands them over. */
export type RotaFileSource =
  | { kind: 'workbook'; fileName: string; sheets: { sheetName: string | null; grid: string[][] }[] }
  | { kind: 'pdf'; fileName: string; rotas: PdfRota[] };

/**
 * The files stage's decisions (the wizard's loadFiles minus the byte
 * reading, which stays with the file input on the web and in the core's
 * readTableFile/readRotaPdf kinds): two-month splits, per-month labels, and
 * duplicate-month and skipReason rejections. `existingMonths` are the months
 * already in review; sources run in order, so a month a sibling file brought
 * earlier in the same batch still counts as duplicate.
 */
export function initFiles(
  sources: RotaFileSource[],
  grades: readonly UnitsGrade[] | undefined,
  existingMonths: MonthKey[],
): { files: ReviewFile[]; errors: FileError[] } {
  const files: ReviewFile[] = [];
  const errors: FileError[] = [];
  /**
   * One parsed rota can hold two months (a two-month sheet, 206i): each
   * month enters review on its own, with the per-month duplicate check.
   * `skipMessage` is the already-formed rejection message, or null when
   * the rota is usable.
   */
  const addRota = (rota: ParsedRota, labelFor: (month: MonthKey) => string, skipMessage: string | null): void => {
    const usable = rota.month !== null && skipMessage === null;
    const parts: { month: MonthKey; rows: ParsedRota['rows'] }[] =
      usable && rota.extraMonth
        ? [
            { month: rota.month!, rows: rota.rows },
            { month: rota.extraMonth.month, rows: rota.extraMonth.rows },
          ]
        : usable
          ? [{ month: rota.month!, rows: rota.rows }]
          : [];
    if (parts.length === 0) {
      errors.push({ fileName: labelFor(rota.month ?? ('' as MonthKey)), message: skipMessage ?? t('importRota.reason.noMonth') });
      return;
    }
    for (const part of parts) {
      const fileName = parts.length > 1 ? labelFor(part.month) : labelFor(rota.month!);
      if (existingMonths.includes(part.month) || files.some((f) => f.rota.month === part.month)) {
        errors.push({ fileName, message: t('importRota.duplicateMonth', { month: part.month, name: fileName }) });
        continue;
      }
      files.push({ fileName, rota: { ...rota, month: part.month, rows: part.rows, extraMonth: undefined } });
    }
  };
  for (const source of sources) {
    if (source.kind === 'pdf') {
      const rotas = source.rotas;
      if (rotas.length === 0) {
        errors.push({ fileName: source.fileName, message: t('importRota.skippedFile', { file: source.fileName, reason: t('importRota.reason.noHeader') }) });
        continue;
      }
      // readRotaPdf returns one rota per month (a month continued or
      // repeated over pages is merged), so the duplicate check below only
      // ever rejects a month that another FILE already brought.
      rotas.forEach((rota) => {
        const pdfPart = t('importRota.pdfPart', { file: source.fileName, pages: rota.pages.join(', ') });
        // Only a two-month table needs the month spelled out in its name;
        // a month-per-page PDF is already named by its pages.
        const labelFor = (month: MonthKey): string =>
          rota.extraMonth ? `${pdfPart} — ${month}` : rotas.length > 1 ? pdfPart : source.fileName;
        const reason = skipReason(rota);
        const skipMessage = reason !== null || rota.month === null
          ? t('importRota.skippedFile', { file: labelFor(rota.month ?? ('' as MonthKey)), reason: reason ?? t('importRota.reason.noMonth') })
          : null;
        addRota(rota, labelFor, skipMessage);
      });
      continue;
    }
    source.sheets.forEach((sheet, index) => {
      const rota = parseRotaGrid(sheet.grid, undefined, grades);
      const sheetLabel = sheet.sheetName ?? String(index + 1);
      const baseName = source.sheets.length > 1 ? `${source.fileName} — ${sheetLabel}` : source.fileName;
      // An unusable sheet (no header, no dated rows, no Slot columns) is
      // rejected before any date arithmetic (F6) with a message naming
      // the file, the sheet and the reason; valid sibling sheets still load.
      const reason = skipReason(rota, sheet.grid);
      const skipMessage =
        reason !== null || rota.month === null
          ? t('importRota.skippedSheet', { file: source.fileName, sheet: sheetLabel, reason: reason ?? t('importRota.reason.noMonth') })
          : null;
      addRota(rota, (month) => (rota.extraMonth ? `${baseName} — ${month}` : baseName), skipMessage);
    });
  }
  return { files, errors };
}

/**
 * What the files stage shows under each month: the parse warnings and, when
 * any rows fell outside the month, the spill summary. The applied report
 * shows the spill lines again beside the apply's own warnings.
 */
export function fileCards(files: ReviewFile[]): { fileName: string; warnings: string[]; spill: string | null }[] {
  return files.map((file) => ({ fileName: file.fileName, warnings: file.rota.warnings, spill: spillSummary(file.rota) }));
}

/** The label the files stage shows per month: what will be imported. */
export function monthCalls(rota: ReviewFile['rota'], slotChoices: ReviewSlotChoice[]): number {
  // The label describes what will be imported: the month's own rows only.
  const spill = spillSet(rota);
  return rota.rows.reduce((sum, row) => (spill.has(row) ? sum : sum + row.names.reduce((n, raw, col) => n + new Set(cellNames(raw, slotChoices.find(s => s.header.toLowerCase() === rota.slotColumns[col]!.header.toLowerCase())?.nameMode).map(nameKey)).size, 0)), 0);
}

export function monthLabel(rota: ReviewFile['rota'], slotChoices: ReviewSlotChoice[]): string {
  return `${monthDates(rota.month).length} days, ${monthCalls(rota, slotChoices)} Calls`;
}

/** The latest month in review, or undefined when no file is loaded. */
export function latestReviewMonth(files: ReviewFile[]): MonthKey | undefined {
  return files.map((file) => file.rota.month).slice().sort().at(-1);
}

/** The month after the latest import: the summary stage's first-month suggestion. */
export function suggestFirstMonth(files: ReviewFile[]): MonthKey | null {
  const latestMonth = latestReviewMonth(files);
  return latestMonth ? nextMonth(latestMonth) : null;
}

/**
 * A Units-table spelling that matches nobody starts mapped to the close
 * spelling the merge rule suggests, if any; otherwise it stays unmapped.
 */
export function defaultUnitNameMap(rotas: ParsedRota[], collected: Person[]): Record<string, string> {
  const defaults: Record<string, string> = {};
  for (const entry of unitTableNames(rotas)) {
    if (collected.some((person) => person.key === entry.key)) continue;
    defaults[entry.key] = suggestPerson(entry.name, entry.hint, collected)?.key ?? '';
  }
  return defaults;
}

/**
 * The review's initial state (the wizard's startReview): one Slot row per
 * unique header across files, the collected people with Grade and Saudi
 * restore defaults, the unit-name mappings, and the summary defaults.
 */
export function initReview(
  files: ReviewFile[],
  dept: Pick<Department, 'slots' | 'grades' | 'weekendDays'>,
  presetId: string,
): ReviewState {
  const all = files.map((f) => f.rota);
  // One slot row per unique header across files.
  const byHeader = new Map<string, ReviewSlotChoice>();
  for (const file of files) {
    file.rota.slotColumns.forEach((slot, position) => {
      const key = slot.header.toLowerCase();
      if (!byHeader.has(key)) {
        const weekendBlock = slot.gradeHint === 'consultant' && mostWeekendsSingle(file.rota.rows, position, dept.weekendDays);
        byHeader.set(key, {
          header: slot.header,
          needsMode: files.some(f => f.rota.slotColumns.some((s, col) => s.header.toLowerCase() === key && f.rota.rows.some(row => hasListSeparator(row.names[col])))),
          nameMode: files.some(f => f.rota.slotColumns.some((s, col) => s.header.toLowerCase() === key && f.rota.rows.some(row => hasListSeparator(row.names[col])))) ? undefined : 'single',
          weekdayCount: String(dept.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.weekday ?? 1),
          weekendCountDifferent: dept.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.weekend !== undefined,
          weekendCount: String(dept.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.weekend ?? 1),
          holidayCountDifferent: dept.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.holiday !== undefined,
          holidayCount: String(dept.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.holiday ?? 1),
          cols: [],
          empty: slot.empty,
          include: !slot.empty,
          name: fixSlotName(slot.header),
          gradeHint: slot.gradeHint,
          gradeId: gradeForHint(slot.gradeHint, dept.grades),
          hours: DEFAULT_HOURS,
          // Two or more junior columns share a balance group (plan 007).
          ...(slot.gradeHint === 'junior' && file.rota.slotColumns.filter((s) => s.gradeHint === 'junior').length >= 2
            ? { balanceGroup: 'junior' }
            : {}),
          weekendBlock,
        });
      }
      byHeader.get(key)!.cols.push({ fileName: file.fileName, col: position });
    });
  }
  const slotChoices = [...byHeader.values()];

  const collected = collectPeople(all);
  const isSaudi = presetId === 'saudi-scfhs';
  const people = collected.map((p) => ({ ...p, gradeId: gradeForHint(p.hint, dept.grades), restore: isSaudi }));

  return {
    files,
    slotChoices,
    people,
    restoreAll: isSaudi,
    attachmentEnds: {},
    firstMonth: suggestFirstMonth(files),
    useHeading: !!all.some((rota) => rota.header.organisation && rota.header.title),
    useSignatures: all.some((rota) => rota.signatures.length > 0),
    replaceMonths: {},
    unitNameMap: defaultUnitNameMap(all, collected),
  };
}

/** The files' rotas with the reviewed single/list mode per column. */
export function reviewedRotas(slotChoices: ReviewSlotChoice[], files: ReviewFile[]): ParsedRota[] {
  return files.map(file => ({ ...file.rota, nameModes: file.rota.slotColumns.map(column => slotChoices.find(s => s.header.toLowerCase() === column.header.toLowerCase())?.nameMode ?? 'single') }));
}

/**
 * The doctors stage's people after a Slot edit (the wizard's
 * continueToDoctors): the Scheduler's Grades, restores and merges survive
 * onto the recollected people; anything new takes the Grade and Saudi
 * restore defaults.
 */
export function refreshPeople(
  slotChoices: ReviewSlotChoice[],
  files: ReviewFile[],
  people: ReviewPerson[],
  dept: Pick<Department, 'grades'>,
  presetId: string,
): ReviewPerson[] {
  const collected = collectPeople(reviewedRotas(slotChoices, files));
  return collected.map(p => ({ ...people.find(old => old.key === p.key), ...p, gradeId: people.find(old => old.key === p.key)?.gradeId ?? gradeForHint(p.hint, dept.grades), restore: people.find(old => old.key === p.key)?.restore ?? presetId === 'saudi-scfhs' }));
}

/** Changing a Slot's single/list mode invalidates the Unit mappings and attachment ends. */
export function withoutNameModeDependents(state: ReviewState): ReviewState {
  return { ...state, unitNameMap: {}, attachmentEnds: {} };
}

/** The Slots stage's capacity warnings, in the wizard's words. */
export function staffingWarnings(
  slotChoices: ReviewSlotChoice[],
  files: ReviewFile[],
  dept: Pick<Department, 'slots' | 'weekendDays' | 'holidays'>,
): string[] {
  return slotChoices.filter(s => s.include).flatMap(choice => {
    if (choice.needsMode && !choice.nameMode) return [t('importRota.staffing.chooseMode')];
    const parsedCount = staffingFromForm({ ...choice, initial: null });
    if (!parsedCount.ok) return [t('setup.slot.count.invalid')];
    const existing = dept.slots.find(s => slotNameKey(s.name) === slotNameKey(choice.name));
    const effective: Slot = existing && !choice.updateExistingCount ? existing : { id: existing?.id ?? choice.header, name: choice.name, gradeIds: [], hours: choice.hours, ...(parsedCount.count ? { count: parsedCount.count } : {}) };
    const warnings: string[] = [];
    for (const col of choice.cols) {
      const file = files.find(f => f.fileName === col.fileName)!;
      for (const row of file.rota.rows.filter(row => !spillSet(file.rota).has(row))) {
        const assigned = new Set(cellNames(row.names[col.col], choice.nameMode).map(nameKey)).size;
        const required = slotStaffingCount(effective, row.date, dept.weekendDays, dept.holidays.some(h => h.from <= row.date && row.date <= h.to));
        if (assigned > required) warnings.push(t('importRota.staffing.capacity', { date: row.date, slot: choice.name, assigned, required }));
      }
    }
    return warnings;
  });
}

/** The most names any one of the Slot's cells holds: the observed staffing. */
export function observedCount(choice: ReviewSlotChoice, files: ReviewFile[]): number {
  return Math.max(0, ...choice.cols.flatMap(col => files.find(f => f.fileName === col.fileName)!.rota.rows.map(row => new Set(cellNames(row.names[col.col], choice.nameMode).map(nameKey)).size)));
}

/** F7: every non-merged person needs a Grade of this department. */
export function peopleGradeError(people: ReviewPerson[], grades: { id: string }[]): string | null {
  const gradeIds = new Set(grades.map((g) => g.id));
  const gradeless = people.filter((p) => !p.mergedIntoKey && (p.gradeId === undefined || !gradeIds.has(p.gradeId)));
  return gradeless.length > 0 ? t('importRota.error.gradeRequired', { names: gradeless.map((p) => p.name).join(', ') }) : null;
}

/** 206i: every included Slot needs a Grade too, with the same Confirm gate. */
export function slotsGradeError(slotChoices: ReviewSlotChoice[], grades: { id: string }[]): string | null {
  const gradeIds = new Set(grades.map((g) => g.id));
  const gradelessSlots = slotChoices.filter((slot) => slot.include && (slot.gradeId === undefined || !gradeIds.has(slot.gradeId)));
  return gradelessSlots.length > 0 ? t('importRota.error.slotGradeRequired', { names: gradelessSlots.map((slot) => slot.name).join(', ') }) : null;
}

/** The imported person a Units-table name means: the same person key, else the Scheduler's mapping. */
export function unitPerson(name: string, hint: UnitTableName['hint'], people: ReviewPerson[], unitNameMap: Record<string, string>): ReviewPerson | undefined {
  const key = personKey(name, hint);
  const exact = people.find((p) => p.key === key);
  if (exact) return exact;
  const mapped = unitNameMap[key];
  return mapped ? people.find((p) => p.key === mapped) : undefined;
}

/**
 * Units and Attachments (finding 17). Each file's Units table describes
 * its own month, so a pairing read from month M covers M; the same
 * pairing in consecutive months is one Attachment, and a pairing in the
 * latest imported month runs to the editable end (default: the last day
 * of the third month after it).
 */
export function buildUnitPlan(state: ReviewState): ImportPlan['units'] {
  const { files, people, unitNameMap, attachmentEnds } = state;
  const byName = new Map<string, ImportPlan['units'][number]>();
  const pairings: MonthPairing[] = [];
  for (const file of files) {
    for (const unit of file.rota.units) {
      if (!byName.has(unit.unit)) byName.set(unit.unit, { name: unit.unit, attachments: [] });
      // Row by row: each consultant takes the residents written on their
      // own row of the Units table, never the whole Unit's.
      for (const row of unit.rows) {
        const consultantPerson = row.consultant ? unitPerson(row.consultant, 'consultant', people, unitNameMap) : undefined;
        if (!consultantPerson) continue;
        const residents = [...row.juniors.map((name) => unitPerson(name, 'junior', people, unitNameMap)), ...row.seniors.map((name) => unitPerson(name, 'senior', people, unitNameMap))];
        for (const resident of residents) {
          if (resident) pairings.push({ month: file.rota.month, unit: unit.unit, residentKey: resident.key, consultantKey: consultantPerson.key });
        }
      }
    }
  }
  const latestMonth = latestReviewMonth(files);
  if (!latestMonth) return [...byName.values()];
  for (const range of attachmentRanges(pairings, latestMonth, defaultEnd(files))) {
    byName.get(range.unit)!.attachments.push({
      residentKey: range.residentKey,
      consultantKey: range.consultantKey,
      from: range.from,
      end: attachmentEnds[attachmentId(range)] ?? range.to,
    });
  }
  return [...byName.values()];
}

/** The attachment-end default: the last day of the THIRD month after the latest import (April → 31 July). */
export function defaultEnd(files: ReviewFile[]): ISODate {
  // Only reachable once files are loaded, so the latest month is set.
  return thirdMonthEnd(latestReviewMonth(files)!);
}

/** The distinct signature blocks across files, stored once. */
export function signatureCount(files: ReviewFile[]): number {
  return uniqueSignatures(files.flatMap((file) => file.rota.signatures)).length;
}

/** Units-table names that match no imported person: the Scheduler maps them. */
export function unmatchedUnitNames(files: ReviewFile[], people: ReviewPerson[]): UnitTableName[] {
  return unitTableNames(files.map((file) => file.rota)).filter((entry) => !people.some((p) => p.key === entry.key));
}

/** Strips wizard-only fields so the choice matches ImportSlotChoice by identity. */
export function stripState(slot: ReviewSlotChoice): ImportSlotChoice {
  const { header: _header, empty: _empty, cols: _cols, needsMode: _needsMode, weekdayCount: _weekday, weekendCountDifferent: _weekendOn, weekendCount: _weekend, holidayCountDifferent: _holidayOn, holidayCount: _holiday, ...choice } = slot;
  const staffing = staffingFromForm({ ...slot, initial: null });
  if (!staffing.ok) throw new Error(t('setup.slot.count.invalid'));
  // Swift's JSONEncoder may reorder these keys. Construct the saved hours
  // in the same order as DEFAULT_HOURS rather than carrying wire order into
  // AppState. Keep missing weekend/holiday overrides missing.
  const part = (value: SlotHours['weekday']): SlotHours['weekday'] => ({ start: value.start, hours: value.hours });
  const hours: SlotHours = {
    weekday: part(choice.hours.weekday),
    ...(choice.hours.weekend ? { weekend: part(choice.hours.weekend) } : {}),
    ...(choice.hours.holiday ? { holiday: part(choice.hours.holiday) } : {}),
  };
  return { ...choice, hours, ...(staffing.count ? { count: staffing.count } : {}) };
}

/** The reviewed state as the apply's ImportPlan. */
export function buildPlan(state: ReviewState, record: DepartmentRecord): ImportPlan {
  const { files, slotChoices, people, restoreAll, replaceMonths, firstMonth, useHeading, useSignatures } = state;
  const all = files.map((f) => f.rota);
  const converted = new Map(
    slotChoices.filter((slot) => slot.include).map((slot) => [slot, stripState(slot)] as const),
  );
  return {
    slots: slotChoices.filter((slot) => slot.include).map((slot) => converted.get(slot)!),
    people: people.map((p) => ({
      key: p.key,
      name: p.name,
      hint: p.hint,
      gradeId: p.gradeId,
      phone: p.phone,
      restoreLeadingZero: restoreAll && p.restore === true,
      unitId: p.unitId,
      mergedIntoKey: p.mergedIntoKey,
    })),
    units: buildUnitPlan(state),
    months: files.map((file) => ({
      month: file.rota.month,
      fileName: file.fileName,
      revisionLabel: file.rota.header.revisionLabel,
      revisionDate: file.rota.header.revisionDate,
      replaceExisting: !!replaceMonths[file.rota.month],
      // Spill rows never enter the month (plan 017 F5); apply filters
      // again for its other callers.
      rows: file.rota.rows.filter((row) => !spillSet(file.rota).has(row)),
      slotChoices: file.rota.slotColumns.flatMap((slot, position) => {
        const choice = slotChoices.find((s) => s.header.toLowerCase() === slot.header.toLowerCase());
        return choice && choice.include ? [{ col: position, slot: converted.get(choice)! }] : [];
      }),
    })),
    firstMonth: firstMonth!,
    heading: useHeading
      ? {
          organisation: all.map((rota) => rota.header.organisation).find(Boolean) ?? record.exportLayout.organisation,
          title: all.map((rota) => rota.header.title).find(Boolean) ?? record.exportLayout.title,
        }
      : undefined,
    // Several months' files usually repeat one signature block: store it once.
    // As with hours, saved field order must not inherit JSONEncoder's order.
    signatures: useSignatures
      ? uniqueSignatures(all.flatMap((rota) => rota.signatures)).map(({ name, title }) => ({ name, title }))
      : undefined,
  };
}

