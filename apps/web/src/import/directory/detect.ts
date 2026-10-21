/**
 * Repeated-pair column detection for the directory import (plan 230b).
 * Printed phone lists pair a service column with a number column side by
 * side, two or three times across the page; the doctor importer records
 * only the first column per field, which would lose every later pair. This
 * detector returns every (service, number) couple plus the optional
 * singleton columns. Pure functions over header rows only — no UI, no
 * store, no reading of data rows.
 */
import { asciiDigits, unitNameKey } from '../names';
import type { Grid } from '../table';
import type { ContactType } from '../../features/directory/types';

/** Header synonyms, planner-settled (2026-10-12 decision 3; owner review skipped 2026-10-14). */
const SERVICE_SYNONYMS = ['department', 'dept', 'service', 'section', 'الوحدة', 'القسم', 'الخدمة'];

/** Number synonyms carry the contact type their header implies. */
const NUMBER_SYNONYMS: { label: string; contactType: ContactType }[] = [
  { label: 'ext', contactType: 'extension' },
  { label: 'extension', contactType: 'extension' },
  { label: 'no', contactType: 'extension' },
  { label: 'number', contactType: 'extension' },
  { label: 'ext no', contactType: 'extension' },
  { label: 'extension no', contactType: 'extension' },
  { label: 'extension number', contactType: 'extension' },
  { label: 'tel', contactType: 'extension' },
  { label: 'tel no', contactType: 'extension' },
  { label: 'telephone', contactType: 'extension' },
  { label: 'phone', contactType: 'extension' },
  { label: 'هاتف', contactType: 'extension' },
  { label: 'الهاتف', contactType: 'extension' },
  { label: 'التحويلة', contactType: 'extension' },
  { label: 'الرقم', contactType: 'extension' },
  { label: 'رقم التحويلة', contactType: 'extension' },
  { label: 'direct', contactType: 'direct' },
  { label: 'pager', contactType: 'pager' },
  { label: 'البيجر', contactType: 'pager' },
  { label: 'المقسم', contactType: 'switchboard' },
];

const HOURS_SYNONYMS = ['hours', 'hours of work', 'timings', 'الساعات', 'الدوام'];
const NOTES_SYNONYMS = ['notes', 'note', 'remarks', 'comments', 'ملاحظات'];
const TYPE_SYNONYMS = ['type', 'kind', 'line', 'النوع'];

/** A type column's cell values map to a contact type with these synonyms. */
const TYPE_VALUES: { labels: string[]; contactType: ContactType }[] = [
  { labels: ['extension', 'ext', 'internal', 'تحويلة', 'داخلي'], contactType: 'extension' },
  { labels: ['direct', 'direct line', 'external', 'مباشر', 'خط مباشر'], contactType: 'direct' },
  { labels: ['switchboard', 'operator', 'المقسم', 'مقسم'], contactType: 'switchboard' },
  { labels: ['pager', 'beeper', 'البيجر', 'بيجر'], contactType: 'pager' },
];

export interface DirectoryPairColumns {
  service: number;
  number: number;
  /** Guessed from the number column's header; the review can change it. */
  contactType: ContactType;
}

export interface DetectedDirectoryColumns {
  /** Every (service-column, number-column) couple found in the header. */
  pairs: DirectoryPairColumns[];
  hours?: number;
  notes?: number;
  type?: number;
  /** True when a header row was found, so it (and any title rows above it) is not data. */
  headerRow: boolean;
  /** The header's row index in the grid: 0 unless title rows sit above it. */
  headerRowIndex?: number;
}

/** How far down a sheet a header row is looked for, under title rows. */
const HEADER_SCAN_ROWS = 5;

function headerLabel(raw: string): string {
  // "Ext.", "Tel:", "No. (#)" read as their words.
  return unitNameKey(asciiDigits(raw)).replace(/[.:#()]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The contact type a type-column cell names, when it names one at all. */
export function contactTypeFromValue(raw: string): ContactType | undefined {
  const label = headerLabel(raw);
  return TYPE_VALUES.find((entry) => entry.labels.includes(label))?.contactType;
}

/**
 * Finds every service/number pair in the header. A service column pairs
 * with the next number column before the next service column, so a Type
 * column sitting between them is skipped by the scan (it is detected as a
 * singleton). With no recognizable header at all but digits in row 1, the
 * sheet is headerless data and the first two columns are proposed; a row 1
 * without directory headers or digits (a Name/Grade/Phone sheet) proposes
 * zero pairs, which the wizard refuses.
 */
export function detectDirectoryColumns(header: string[]): DetectedDirectoryColumns {
  const labels = header.map(headerLabel);
  const serviceColumns: number[] = [];
  const numberColumns: number[] = [];
  let hours: number | undefined;
  let notes: number | undefined;
  let type: number | undefined;
  labels.forEach((label, index) => {
    if (SERVICE_SYNONYMS.includes(label)) serviceColumns.push(index);
    else if (NUMBER_SYNONYMS.some((s) => s.label === label)) numberColumns.push(index);
    else if (hours === undefined && HOURS_SYNONYMS.includes(label)) hours = index;
    else if (notes === undefined && NOTES_SYNONYMS.includes(label)) notes = index;
    else if (type === undefined && TYPE_SYNONYMS.includes(label)) type = index;
  });

  const pairs: DirectoryPairColumns[] = [];
  const pair = (service: number, number: number) => {
    const guess = NUMBER_SYNONYMS.find((s) => s.label === labels[number])!;
    pairs.push({ service, number, contactType: guess.contactType });
  };
  // Most lists put the number to the right of its service; one whose first
  // number column comes before any service column ("Ext | Department") puts
  // it to the left.
  const numberFirst = numberColumns.length > 0 && serviceColumns.length > 0 && numberColumns[0]! < serviceColumns[0]!;
  const unpaired: number[] = [];
  serviceColumns.forEach((service, i) => {
    const number = numberFirst
      ? numberColumns.filter((column) => column < service && column > (serviceColumns[i - 1] ?? -1)).at(-1)
      : numberColumns.find((column) => column > service && column < (serviceColumns[i + 1] ?? Number.POSITIVE_INFINITY));
    if (number === undefined) unpaired.push(service);
    else pair(service, number);
  });
  // A service column with no number of its own is a language twin
  // ("Department | Ext | القسم"): it shares the nearest number column to its
  // left, and the rows step merges the two names into one bilingual entry.
  for (const service of unpaired) {
    const number = numberColumns.filter((column) => column < service).at(-1);
    if (number !== undefined && pairs.some((p) => p.number === number)) pair(service, number);
  }

  const sawDirectoryHeaders = pairs.length > 0 || hours !== undefined || notes !== undefined || type !== undefined;
  if (sawDirectoryHeaders) return { pairs, ...(hours !== undefined ? { hours } : {}), ...(notes !== undefined ? { notes } : {}), ...(type !== undefined ? { type } : {}), headerRow: true };

  // No directory header anywhere. Digits in row 1 mean the sheet starts
  // with data: propose the first two columns as one pair.
  const rowHasDigits = header.some((cell) => /\d/.test(asciiDigits(cell)));
  if (rowHasDigits && header.length >= 2) {
    return { pairs: [{ service: 0, number: 1, contactType: 'extension' }], headerRow: false };
  }
  // A header row of some other vocabulary (Name/Grade/Phone): no proposal.
  return { pairs: [], headerRow: true };
}

/**
 * Detection over a grid: the first of the top rows whose headers name at
 * least one service/number pair is the header, so a title row ("Hospital
 * directory 2026") above it is skipped. With none, row 1 decides as before.
 */
export function detectDirectoryColumnsInGrid(grid: Grid): DetectedDirectoryColumns {
  for (let index = 0; index < Math.min(HEADER_SCAN_ROWS, grid.length); index += 1) {
    const detected = detectDirectoryColumns(grid[index] ?? []);
    if (detected.headerRow && detected.pairs.length > 0) return index === 0 ? detected : { ...detected, headerRowIndex: index };
  }
  return detectDirectoryColumns(grid[0] ?? []);
}
