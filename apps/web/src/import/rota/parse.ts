/**
 * The source-independent rota parser (plan 007). Plan 008 turns a PDF into
 * the same grid plus extraLines and reuses this file unchanged.
 */
import type { ISODate, MonthKey } from '@rota/engine';
import { fromDayNumber, monthOf, toDayNumber } from '@rota/engine';
import { cellTokens, type CellNameMode } from './cellNames';
import { t } from '../../i18n';
import { asciiDigits, cleanName, isMarkerCell, looksLikeName, nameKey, normalisePhone } from '../names';

export type GradeHint = 'consultant' | 'assistant' | 'senior' | 'junior' | 'unknown';

export interface SlotColumn {
  col: number;
  header: string;
  gradeHint: GradeHint;
  empty: boolean;
}

/** One row of a Units table: a consultant and the people on the same row. */
export interface UnitRow {
  consultant?: string;
  assistant: string[];
  seniors: string[];
  juniors: string[];
}

export interface ParsedRota {
  /** The majority month of the parsed rows; null when nothing parsed (F8). */
  month: MonthKey | null;
  /**
   * A second month the sheet also held, when every row outside the majority
   * month falls in it with at least seven dated rows (plan 206i): the
   * minority month goes through review like any other, instead of being
   * spilled. Its rows are excluded from `rows`.
   */
  extraMonth?: { month: MonthKey; rows: { date: ISODate; names: (string | null)[] }[] };
  nameModes?: CellNameMode[];
  slotColumns: SlotColumn[];
  rows: { date: ISODate; names: (string | null)[] }[];
  contacts: { name: string; phone?: string; section?: GradeHint }[];
  units: {
    unit: string;
    /** The Unit's first consultant (kept for display; Attachments come from `rows`). */
    consultant?: string;
    assistant: string[];
    seniors: string[];
    juniors: string[];
    notes: string[];
    /**
     * One entry per table row: each consultant with the assistant, seniors and
     * juniors written on the same row. A row whose consultant cell is blank
     * (a merged cell) belongs to the consultant of the row above.
     */
    rows: UnitRow[];
  }[];
  header: { organisation?: string; title?: string; revisionLabel?: string; revisionDate?: ISODate };
  signatures: { name: string; title: string }[];
  warnings: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Internal marker parseDateCell pushes per ambiguous cell; collapsed to one warning per file. */
const AMBIGUOUS_DAY_MONTH = 'ambiguous-day-month';
/** Internal marker prefix parseDateCell pushes per impossible date cell, followed by the cell text. */
const INVALID_DATE = 'invalid-date:';

function gradeHintOf(header: string): GradeHint {
  const text = header.toLowerCase();
  // "Assitant Consultant" and "Specialists" must not read as consultant.
  if (/assi|asst|specialist/.test(text)) return 'assistant';
  if (/consult/.test(text)) return 'consultant';
  if (/senior/.test(text)) return 'senior';
  if (/jun|jon/.test(text)) return 'junior';
  return 'unknown';
}

interface DateParts {
  year: number;
  month: number;
  day: number;
  /** D/M/YYYY with both parts at most 12: read as day/month, with a warning. */
  ambiguous: boolean;
}

/**
 * The date SHAPES the parser accepts, per the plan, without judging whether
 * the day exists: YYYY-MM-DD, an Excel serial, D-Mon-YY / DD-Mon-YYYY and
 * D/M/YYYY (read as day/month). Unknown shapes give null.
 */
function readDateParts(text: string): DateParts | null {
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]), ambiguous: false };
  if (/^\d{4,5}$/.test(text)) {
    const serial = Number(text);
    if (serial >= 20000 && serial <= 80000) {
      const date = fromDayNumber(toDayNumber('1899-12-30') + serial);
      return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)), ambiguous: false };
    }
  }
  const dMonY = text.match(/^(\d{1,2})-([A-Za-z]{3,})-(\d{2}|\d{4})$/);
  if (dMonY) {
    const month = MONTHS.findIndex((m) => m === dMonY[2]!.slice(0, 3).toLowerCase()) + 1;
    if (month > 0) {
      const year = Number(dMonY[3]) < 100 ? 2000 + Number(dMonY[3]) : Number(dMonY[3]);
      return { year, month, day: Number(dMonY[1]), ambiguous: false };
    }
  }
  const dmy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    return { year: Number(dmy[3]), month, day, ambiguous: day <= 12 && month <= 12 };
  }
  return null;
}

/** Whether the day exists: months 1–12, days within the month, 29 February in leap years only. */
export function isRealDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Whether a cell is shaped like a date the parser reads, real or not. The PDF
 * gridifier anchors rows on it, so a row with an impossible date still forms
 * its own row (and the parser then drops it with a warning) instead of
 * lending its names to a neighbour.
 */
export function looksLikeDateCell(cell: string): boolean {
  return readDateParts(asciiDigits(cell.trim())) !== null;
}

/**
 * Dates the parser accepts, per the plan. Unknown shapes give null; an
 * impossible day (31/04/2026, month 13, 29 February outside a leap year)
 * also gives null and records the cell for the file's one warning.
 */
export function parseDateCell(cell: string, warnings: string[]): ISODate | null {
  const text = asciiDigits(cell.trim());
  if (!text) return null;
  const parts = readDateParts(text);
  if (!parts) return null;
  if (!isRealDate(parts.year, parts.month, parts.day)) {
    warnings.push(`${INVALID_DATE}${cell.trim()}`);
    return null;
  }
  if (parts.ambiguous) warnings.push(AMBIGUOUS_DAY_MONTH);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/** Rows dated outside the parsed rota's own month (plan 017 F5). */
export function spillRows(rota: ParsedRota): ParsedRota['rows'] {
  if (!rota.month) return [];
  return rota.rows.filter((row) => monthOf(row.date) !== rota.month);
}

/**
 * The spill warning for a parsed rota: how many rows were ignored, and —
 * from plan 206i — the months they fell in, with their counts.
 */
export function spillSummary(rota: ParsedRota): string | null {
  const spill = spillRows(rota);
  if (rota.month === null || spill.length === 0) return null;
  const counts = new Map<MonthKey, number>();
  for (const row of spill) counts.set(monthOf(row.date), (counts.get(monthOf(row.date)) ?? 0) + 1);
  const detail = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([m, n]) => `${m}: ${n}`).join(', ');
  return t('importRota.rowsOutside', { n: spill.length, month: rota.month, counts: detail });
}

function sectionHint(cell: string): GradeHint | null {
  const text = cell.trim().toLowerCase();
  if (/^consultant$/.test(text)) return 'consultant';
  // The real files label the section "SPECIALISTS" (plan 017w): a section of
  // its own, never the neighbouring Consultant column's Grade.
  if (/^specialists?$/.test(text)) return 'assistant';
  if (/^senior resident$/.test(text)) return 'senior';
  if (/^junior resident$/.test(text)) return 'junior';
  // The Generic Preset's top Grade, as the Excel export writes it: a label,
  // whose people keep the 'unknown' hint its Slot column gives them.
  if (/^attendings?$/.test(text)) return 'unknown';
  return null;
}

/**
 * The label the Excel export writes above its signature block. Pairs below
 * it are read back exactly as written ("Dr." kept or absent as stored), so
 * signatures round-trip whatever their form; without the label the parser
 * reads the department's own "Dr …" name/title pairs.
 */
export const SIGNATURES_LABEL = 'Signatures';

interface ContactPair {
  nameCol: number;
  phoneCol: number;
}

function findHeader(grid: string[][]): { row: number; dateCol: number } {
  for (let row = 0; row < grid.length; row++) {
    const dateCol = grid[row]!.findIndex((cell) => /^date$/i.test(cell.trim()));
    if (dateCol === -1) continue;
    // The Day column must sit to the right of the Date header.
    if (grid[row]!.slice(dateCol + 1).some((cell) => /^day$/i.test(cell.trim()))) return { row, dateCol };
  }
  return { row: -1, dateCol: -1 };
}

/** Whether the grid has the rota header row (Date, then Day to its right). */
export function hasRotaHeader(grid: string[][]): boolean {
  return findHeader(grid).row >= 0;
}

function findContactPairs(grid: string[][]): { row: number; pairs: ContactPair[] } {
  for (let r = 0; r < grid.length; r++) {
    const pairs: ContactPair[] = [];
    for (let c = 0; c < grid[r]!.length - 1; c++) {
      if (/^name$/i.test(grid[r]![c]!.trim()) && /^(mobile|phone)$/i.test(grid[r]![c + 1]!.trim())) {
        pairs.push({ nameCol: c, phoneCol: c + 1 });
      }
    }
    if (pairs.length) return { row: r, pairs };
  }
  return { row: -1, pairs: [] };
}

function readContacts(grid: string[][], startRow: number, pairs: ContactPair[]): ParsedRota['contacts'] {
  const contacts: ParsedRota['contacts'] = [];
  const sections: (GradeHint | null)[] = pairs.map(() => null);
  const firstCol = Math.min(...pairs.map((p) => p.nameCol));
  for (let r = startRow + 1; r < grid.length; r++) {
    const row = grid[r]!;
    // The stop label ends the contact block wherever in the row it sits —
    // our own export writes it in the first column, left of every pair.
    if (UNITS_LABEL.test(row.join(' '))) break;
    // Section labels (plan 017w). One label on a row is a stacked-section
    // header — the workbooks put it in the first pair's name cell, the PDF
    // text layer shifts it one grid column right — and switches every pair
    // from here down. Several labels on one row are side-by-side sections:
    // the k-th label (left to right) belongs to the k-th pair, by order, so
    // a label landing on a neighbouring phone cell still binds to its own
    // pair. Rows without labels keep the section they are under.
    const labelsInRow = new Map<number, GradeHint>();
    for (let c = firstCol; c < row.length; c++) {
      const hint = sectionHint(row[c] ?? '');
      if (hint) labelsInRow.set(c, hint);
    }
    if (labelsInRow.size === 1) {
      const hint = [...labelsInRow.values()][0]!;
      pairs.forEach((_, i) => {
        sections[i] = hint;
      });
    } else if (labelsInRow.size > 1) {
      const hints = [...labelsInRow.entries()].sort((a, b) => a[0] - b[0]).map(([, hint]) => hint);
      pairs.forEach((_, i) => {
        if (i < hints.length) sections[i] = hints[i]!;
      });
    }
    pairs.forEach((pair, i) => {
      const rawName = (row[pair.nameCol] ?? '').trim();
      const rawPhone = (row[pair.phoneCol] ?? '').trim();
      if (!rawName && !rawPhone) return;
      // Section labels ("Specialist", "Senior Resident" …) head a section;
      // they are never people, whatever looksLikeName thinks of them.
      if (sectionHint(rawName) !== null) return;
      if (!looksLikeName(rawName)) return; // header words
      contacts.push({ name: cleanName(rawName), phone: normalisePhone(rawPhone) || undefined, section: sections[i] ?? undefined });
    });
  }
  return contacts;
}

function findUnitsHeaderRow(grid: string[][]): number {
  return grid.findIndex((row) => {
    const unitCol = row.findIndex((cell) => /^units?$/i.test(cell.trim()));
    if (unitCol === -1) return false;
    return row.slice(unitCol + 1).some((cell) => /^consultant$/i.test(cell.trim()));
  });
}

/** The label that heads the Units table on our own exports and the department's sheets. */
const UNITS_LABEL = /units distribution/i;

/** The Grades a Units-table header is mapped against (plan 206i). */
export interface UnitsGrade {
  name: string;
  isResident: boolean;
}

/** Which grid columns play which role in a Units table. */
interface UnitsColumns {
  unitCol: number;
  consultantCol: number;
  assistantCol: number;
  /** Every column of resident Seniors, in column order (206i). */
  seniorCols: number[];
  /** Every column of resident Juniors, in column order (206i). */
  juniorCols: number[];
}

/**
 * Maps a Units-table header's columns to roles. The department's own Grade
 * names come first (the export writes exactly those, so they round-trip
 * whatever the department calls its Grades and its Units); today's regex
 * vocabulary (plan 007) stays the fallback for sheets written in the DMC
 * words or without Grades to match against.
 */
function classifyUnitsColumns(header: string[], unitCol: number, grades?: readonly UnitsGrade[]): Omit<UnitsColumns, 'unitCol'> {
  let consultantCol = -1;
  let assistantCol = -1;
  const seniorCols: number[] = [];
  const juniorCols: number[] = [];
  header.forEach((cell, col) => {
    const text = cell.trim();
    if (col === unitCol || text === '') return;
    const grade = grades?.find((candidate) => nameKey(candidate.name) === nameKey(text));
    if (grade) {
      // A second non-resident Grade column takes the assistant role, the
      // shape Consultant / Assistant Consultant already has.
      if (!grade.isResident) {
        if (consultantCol === -1) consultantCol = col;
        else if (assistantCol === -1) assistantCol = col;
      } else if (/senior/i.test(grade.name)) seniorCols.push(col);
      else juniorCols.push(col);
      return;
    }
    if (assistantCol === -1 && /assi|a\.?\s?consultant|specialist/i.test(text)) assistantCol = col;
    else if (consultantCol === -1 && /^consultant$/i.test(text)) consultantCol = col;
    else if (/senior/i.test(text)) seniorCols.push(col);
    else if (/jun|jon/i.test(text)) juniorCols.push(col);
  });
  return { consultantCol, assistantCol, seniorCols, juniorCols };
}

const nonBlankCount = (row: string[]): number => row.filter((cell) => cell.trim() !== '').length;

/**
 * Where the Units table's header row sits and what its columns are. First
 * the plan 007 shape (a "Unit(s)" column with "Consultant" after it); then,
 * from plan 206i, the "Units distribution" label: the next non-blank row is
 * the header whatever its words. Null when neither is found.
 */
function findUnitsHeader(grid: string[][], grades?: readonly UnitsGrade[]): { row: number; columns: UnitsColumns } | null {
  const legacyRow = findUnitsHeaderRow(grid);
  if (legacyRow >= 0) {
    const header = grid[legacyRow]!;
    const unitCol = header.findIndex((cell) => /^units?$/i.test(cell.trim()));
    return { row: legacyRow, columns: { unitCol, ...classifyUnitsColumns(header, unitCol, grades) } };
  }
  const labelRow = grid.findIndex((row) => row.some((cell) => UNITS_LABEL.test(cell)));
  if (labelRow === -1) return null;
  let headerRow = -1;
  for (let r = labelRow + 1; r < grid.length; r++) {
    if (nonBlankCount(grid[r]!) > 0) {
      headerRow = r;
      break;
    }
  }
  // A header needs a Unit column and at least one more column; anything
  // less is a table whose columns could not be matched (warned by the caller).
  if (headerRow === -1 || nonBlankCount(grid[headerRow]!) < 2) return null;
  const header = grid[headerRow]!;
  const unitCol = header.findIndex((cell) => cell.trim() !== '');
  return { row: headerRow, columns: { unitCol, ...classifyUnitsColumns(header, unitCol, grades) } };
}

/** "Hazim OR" → name "Hazim" with the note "Hazim: OR"; cells split on "/". */
function readPeopleCell(cell: string, notes: string[]): string[] {
  return cell
    .split('/')
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      const withNote = token.match(/^(.*?)\s+(OR|OPD)$/i);
      if (withNote) {
        notes.push(`${withNote[1]}: ${withNote[2]!.toUpperCase()}`);
        return withNote[1]!;
      }
      return token;
    })
    // A date typed into a people column ("25-Jun-26") or a stray header word
    // is never a person.
    .filter((token) => parseDateCell(token, []) === null && looksLikeName(token));
}

function readUnits(grid: string[][], headerRow: number, columns: UnitsColumns): { units: ParsedRota['units']; endRow: number } {
  const { unitCol, consultantCol, assistantCol, seniorCols, juniorCols } = columns;
  const units: ParsedRota['units'] = [];
  let blanks = 0;
  let endRow = headerRow;
  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r]!;
    endRow = r;
    // Our own export follows the table with its signature block or the
    // export-only footer: neither row belongs to the table, so with a
    // tolerated blank row between, both end it explicitly.
    if (row.some((cell) => cell.trim().toLowerCase() === SIGNATURES_LABEL.toLowerCase()) || /^exported from/i.test(row.join(' ').trim())) break;
    const unitName = (row[unitCol] ?? '').trim();
    if (row.every((cell) => !cell.trim())) {
      // One blank row inside the table is tolerated; two end it (206i).
      if (units.length === 0) continue;
      blanks += 1;
      if (blanks >= 2) break;
      // A single blank row counts as inside only when a table-shaped row —
      // one holding a consultant or a resident — follows it. Trailing prose
      // (a signature block without the label, the export footer) does not.
      const peopleCols = [consultantCol, assistantCol, ...seniorCols, ...juniorCols];
      const nextNonBlank = grid.slice(r + 1).find((candidate) => candidate.some((cell) => cell.trim() !== ''));
      const tableShaped =
        !!nextNonBlank && peopleCols.some((col) => col >= 0 && (nextNonBlank[col] ?? '').trim() !== '');
      if (!tableShaped) break;
      continue;
    }
    blanks = 0;
    if (!unitName && units.length === 0) continue;
    const notes: string[] = [];
    const consultantCell = consultantCol >= 0 ? cleanName((row[consultantCol] ?? '').trim()) || undefined : undefined;
    const consultant = consultantCell && looksLikeName(consultantCell) ? consultantCell : undefined;
    const rowEntry: UnitRow = {
      consultant,
      assistant: assistantCol >= 0 ? readPeopleCell(row[assistantCol] ?? '', notes) : [],
      // Every senior and junior column is read, not just the first (206i).
      seniors: seniorCols.flatMap((col) => readPeopleCell(row[col] ?? '', notes)),
      juniors: juniorCols.flatMap((col) => readPeopleCell(row[col] ?? '', notes)),
    };
    const last = units[units.length - 1];
    if (!unitName && last) {
      // Continuation row: same Unit, its own consultant (or the one above,
      // when the consultant cell is merged down from the previous row).
      if (!rowEntry.consultant) rowEntry.consultant = last.rows[last.rows.length - 1]?.consultant;
      last.rows.push(rowEntry);
      last.assistant.push(...rowEntry.assistant);
      last.seniors.push(...rowEntry.seniors);
      last.juniors.push(...rowEntry.juniors);
      last.notes.push(...notes);
      if (!last.consultant && rowEntry.consultant) last.consultant = rowEntry.consultant;
    } else {
      units.push({
        unit: unitName || last!.unit,
        consultant: rowEntry.consultant,
        assistant: [...rowEntry.assistant],
        seniors: [...rowEntry.seniors],
        juniors: [...rowEntry.juniors],
        notes,
        rows: [rowEntry],
      });
    }
  }
  return { units, endRow };
}

function isAllCapsText(line: string): boolean {
  const text = line.trim();
  return text.length >= 4 && text === text.toUpperCase() && !/\d/.test(text) && /\p{L}/u.test(text);
}

/** "1st", "2nd", "3rd", "4th" … with 11, 12 and 13 (and 111, 112 …) taking "th". */
function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`;
}

/** A DD/MM/YYYY revision date as ISO, or undefined when the day does not exist. */
function revisionDateOf(match: RegExpMatchArray): ISODate | undefined {
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return isRealDate(year, month, day) ? `${match[3]}-${match[2]}-${match[1]}` : undefined;
}

function readHeaderLines(lines: string[]): ParsedRota['header'] {
  const header: ParsedRota['header'] = {};
  let seenTitle = false;
  for (const line of lines) {
    const text = line.trim();
    if (!text) continue;
    // Revision label and date are matched on ASCII digits, so a date written
    // in Arabic-Indic digits reads too; titles keep the text as written.
    const digits = asciiDigits(text);
    const revision = digits.match(/(\d+)(?:st|nd|rd|th)\s+revis/i);
    if (revision) {
      header.revisionLabel = `${ordinal(Number(revision[1]))} revise`;
      const nearby = digits.match(/(\d{2})\/(\d{2})\/(\d{4})/);
      const nearbyDate = nearby ? revisionDateOf(nearby) : undefined;
      if (nearbyDate) header.revisionDate = nearbyDate;
      continue;
    }
    const date = digits.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (date && header.revisionLabel && !header.revisionDate) {
      const revisionDate = revisionDateOf(date);
      if (revisionDate) header.revisionDate = revisionDate;
      continue;
    }
    if (!seenTitle && /rota/i.test(text)) {
      header.title = text;
      seenTitle = true;
      continue;
    }
    if (!header.organisation && !seenTitle && isAllCapsText(text)) {
      header.organisation = text;
    }
  }
  return header;
}

/**
 * The export's labelled signature block: name/title pairs in the two cells
 * under the SIGNATURES_LABEL cell, one pair per row, until a row without
 * both. Null when the grid has no such label below the header row.
 */
function readLabelledSignatures(grid: string[][], headerRow: number): ParsedRota['signatures'] | null {
  for (let r = headerRow + 1; r < grid.length; r++) {
    const col = grid[r]!.findIndex((cell) => cell.trim().toLowerCase() === SIGNATURES_LABEL.toLowerCase());
    if (col === -1) continue;
    const signatures: ParsedRota['signatures'] = [];
    for (let next = r + 1; next < grid.length; next++) {
      const name = (grid[next]![col] ?? '').trim();
      const title = (grid[next]![col + 1] ?? '').trim();
      if (!name || !title) break;
      signatures.push({ name, title });
    }
    return signatures;
  }
  return null;
}

function readSignatures(lines: string[]): ParsedRota['signatures'] {
  const signatures: ParsedRota['signatures'] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!.trim();
    if (/^dr/i.test(text)) {
      const title = lines
        .slice(i + 1)
        .map((l) => l.trim())
        .find(Boolean);
      if (title) signatures.push({ name: cleanName(text), title });
    }
  }
  return signatures;
}

export function parseRotaGrid(
  grid: string[][],
  extraLines: { top: string[]; bottom: string[] } = { top: [], bottom: [] },
  grades?: readonly UnitsGrade[],
  nameModes?: CellNameMode[],
): ParsedRota {
  const warnings: string[] = [];
  const { row: headerRow, dateCol } = findHeader(grid);

  let slotColumns: SlotColumn[] = [];
  let rows: ParsedRota['rows'] = [];
  let contacts: ParsedRota['contacts'] = [];
  let units: ParsedRota['units'] = [];
  let belowTables: string[] = [];

  if (headerRow >= 0) {
    const headerCells = grid[headerRow]!;
    const dayCol = headerCells.findIndex((cell) => /^day$/i.test(cell.trim()));
    let col = dayCol + 1;
    while (col < headerCells.length) {
      const text = (headerCells[col] ?? '').trim();
      if (!text) {
        // One blank spacer column between Slot headers is skipped; two
        // consecutive blank columns end the main table.
        if (!(headerCells[col + 1] ?? '').trim()) break;
        col += 1;
        continue;
      }
      if (/^name$/i.test(text)) break; // contact list starts
      slotColumns.push({ col, header: text, gradeHint: gradeHintOf(text), empty: true });
      col += 1;
    }

    let markerCells = 0;
    const markerTokens = new Map<string, string>();
    // Date-column cells whose shape the parser cannot read ("25/6/26",
    // "June 25") drop their rows: counted and named, never silent (206i).
    const unreadableDates: string[] = [];
    // The Units table and everything below it are not date rows; a blank row
    // after the main table (as our own export writes) ends the counting.
    const unitsHeader = findUnitsHeader(grid, grades);
    let mainTableEnded = false;
    grid.slice(headerRow + 1).forEach((row, offset) => {
      const rowIndex = headerRow + 1 + offset;
      if (row.every((cell) => !cell.trim())) mainTableEnded = true;
      // The dates live under the Date header, whatever column it is in.
      const cell = (row[dateCol] ?? '').trim();
      const date = parseDateCell(row[dateCol] ?? '', warnings);
      if (!date) {
        // A date-shaped cell that failed (31/04/2026) already has its own
        // warning; only unreadable shapes are counted here.
        if (cell !== '' && !mainTableEnded && !(unitsHeader && rowIndex >= unitsHeader.row) && !looksLikeDateCell(cell)) unreadableDates.push(cell);
        return;
      }
      const names = slotColumns.map((slot, position) => {
        const value = (row[slot.col] ?? '').trim();
        if (!value) return null;
        // A marker ("OFF", "-", "لا يوجد") is read as empty and counted,
        // never kept as a Doctor (plan 206i).
        if (isMarkerCell(value)) {
          markerCells += 1;
          if (!markerTokens.has(value.toLowerCase())) markerTokens.set(value.toLowerCase(), value);
          return null;
        }
        if (nameModes?.[position] === 'list') {
          for (const token of cellTokens(value, 'list').filter(isMarkerCell)) {
            markerCells += 1;
            if (!markerTokens.has(token.toLowerCase())) markerTokens.set(token.toLowerCase(), token);
          }
        }
        slot.empty = false;
        return value;
      });
      rows.push({ date, names });
    });
    if (unreadableDates.length > 0) {
      const cells = [...new Set(unreadableDates)];
      const shown = cells.slice(0, 3).map((cellText) => `"${cellText}"`).join(', ');
      warnings.push(t('importRota.warning.unreadableDate', { n: unreadableDates.length, cells: cells.length > 3 ? `${shown}, …` : shown }));
    }
    if (markerCells > 0) {
      const tokens = [...markerTokens.values()];
      const shown = tokens.slice(0, 5).map((token) => `"${token}"`).join(', ');
      const listed = tokens.length > 5 ? `${shown}, …` : shown;
      warnings.push(
        markerCells === 1
          ? t('importRota.warning.markerOne', { tokens: listed })
          : t('importRota.warning.markers', { n: markerCells, tokens: listed }),
      );
    }
    if (rows.length === 0) warnings.push(t('importRota.warning.noDatedRows'));

    const contactBlock = findContactPairs(grid);
    if (contactBlock.row >= 0) contacts = readContacts(grid, contactBlock.row, contactBlock.pairs);

    if (unitsHeader) {
      const read = readUnits(grid, unitsHeader.row, unitsHeader.columns);
      units = read.units;
      belowTables = grid
        .slice(read.endRow + 1)
        .flatMap((row) => row.filter((cell) => cell.trim()));
    } else if (grid.some((row) => row.some((cell) => UNITS_LABEL.test(cell)))) {
      // The label promised a table the reader could not use: say so, never
      // drop it silently (plan 206i).
      warnings.push(t('importRota.warning.unitsUnmatched'));
    }
  }

  const topLines = [
    ...grid.slice(0, Math.max(headerRow, 0)).flatMap((row) => row.filter((cell) => cell.trim())),
    ...extraLines.top,
  ];
  const header = readHeaderLines(topLines);
  const labelled = headerRow >= 0 ? readLabelledSignatures(grid, headerRow) : null;
  const signatures = labelled ? [...labelled, ...readSignatures(extraLines.bottom)] : readSignatures([...belowTables, ...extraLines.bottom]);

  const counts = new Map<MonthKey, number>();
  for (const row of rows) counts.set(monthOf(row.date), (counts.get(monthOf(row.date)) ?? 0) + 1);
  // No rows means no month: never an invented date or a century string (F8).
  const month = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // A sheet that holds two whole months keeps both (206i): when every row
  // outside the majority month falls in one other month of seven or more
  // dated rows, that minority becomes a second parsed month. Anything less
  // is spill, warned about by name in the review.
  let extraMonth: ParsedRota['extraMonth'];
  if (month !== null) {
    const outside = rows.filter((row) => monthOf(row.date) !== month);
    const byMonth = new Map<MonthKey, number>();
    for (const row of outside) byMonth.set(monthOf(row.date), (byMonth.get(monthOf(row.date)) ?? 0) + 1);
    if (byMonth.size === 1 && [...byMonth.values()][0]! >= 7) {
      const [secondMonth] = byMonth.keys();
      extraMonth = { month: secondMonth!, rows: outside };
      rows = rows.filter((row) => monthOf(row.date) === month);
    }
  }

  // One generic ambiguous-day/month warning per file, however many cells
  // were ambiguous; the day/month interpretation itself is retained.
  const ambiguous = warnings.filter((warning) => warning === AMBIGUOUS_DAY_MONTH).length;
  // Impossible dates: one warning per file naming the cells; their rows
  // were never added.
  const invalidCells = [...new Set(warnings.filter((warning) => warning.startsWith(INVALID_DATE)).map((warning) => warning.slice(INVALID_DATE.length)))];
  const finalWarnings = warnings.filter((warning) => warning !== AMBIGUOUS_DAY_MONTH && !warning.startsWith(INVALID_DATE));
  if (ambiguous > 0) finalWarnings.push(t('importRota.warning.ambiguousDate'));
  if (invalidCells.length > 0) {
    const shown = invalidCells.slice(0, 5).join(', ');
    finalWarnings.push(t('importRota.warning.invalidDate', { cells: invalidCells.length > 5 ? `${shown}, …` : shown }));
  }

  return { month, extraMonth, ...(nameModes ? { nameModes } : {}), slotColumns, rows, contacts, units, header, signatures, warnings: finalWarnings };
}
