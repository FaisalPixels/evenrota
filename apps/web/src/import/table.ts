/**
 * Turns pasted text and uploaded files into rectangular string grids. Shared
 * by the doctor import (plan 005) and the rota import (plan 007): no UI or
 * store code here.
 *
 * exceljs and papaparse load lazily: a top-level import of either put ~950 kB
 * into the main bundle that every visitor pays for.
 */
import type * as ExcelJSTypes from 'exceljs';
import { t } from '../i18n';

/** A rectangular grid of trimmed cell strings (empty string for blank). */
export type Grid = string[][];

export interface Sheet {
  grid: Grid;
  sheetName?: string;
}

/** Reads .csv, .txt or .xlsx; one entry per sheet (CSV: exactly one). */
export async function readTableFile(file: File): Promise<Sheet[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    return [{ grid: await parseDelimited(await file.text()) }];
  }
  if (name.endsWith('.xlsx')) {
    const { default: ExcelJS } = await import('exceljs');
    const { repairXlsxMerges } = await import('./xlsxMerges');
    const workbook = new ExcelJS.Workbook();
    // Files edited by hand can repeat a merge range, which ExcelJS rejects;
    // repair the merge table before ExcelJS sees the buffer (plan 017 F1).
    await workbook.xlsx.load(await repairXlsxMerges(await file.arrayBuffer()));
    return workbook.worksheets.map((sheet) => ({ grid: sheetGrid(sheet), sheetName: sheet.name }));
  }
  throw new Error(t('import.unsupportedType'));
}

/** Tab-separated when any tab is present, else CSV. */
export async function readPastedText(text: string): Promise<Grid> {
  return parseDelimited(text);
}

async function parseDelimited(text: string): Promise<Grid> {
  const { default: Papa } = await import('papaparse');
  const delimiter = text.includes('\t') ? '\t' : ',';
  const parsed = Papa.parse<string[]>(text.trim(), { delimiter, skipEmptyLines: false });
  return parsed.data.map((row) => (Array.isArray(row) ? row.map((cell) => cellText(cell)) : []));
}

/** Row by row, keeping blank rows so row positions survive (plan 007 needs them). */
function sheetGrid(sheet: ExcelJSTypes.Worksheet): Grid {
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      // A merged slave would repeat the master's value; only the master keeps it.
      const mergedSlave = cell.isMerged && cell.master.address !== cell.address;
      cells[column - 1] = mergedSlave ? '' : zeroPadded(cell.value, cell.numFmt) ?? cellText(cell.value);
    });
    // eachCell skips holes; fill them so the grid stays rectangular.
    rows.push(Array.from({ length: cells.length }, (_, i) => cells[i] ?? ''));
  });
  const width = Math.max(0, ...rows.map((row) => row.length));
  return rows.map((row) => (row.length === width ? row : [...row, ...Array.from({ length: width - row.length }, () => '')]));
}

/**
 * A whole number shown through a zero-padding format ("0000", or Excel's
 * quoted '"0"000') as the sheet shows it: extension 0123 stored as the
 * number 123 reads "0123", never "123". Any other format reads as before.
 */
function zeroPadded(value: unknown, numFmt: string | undefined): string | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || numFmt === undefined) return undefined;
  const format = numFmt.replaceAll('"0"', '0').replaceAll('\\0', '0');
  if (!/^0{2,}$/.test(format)) return undefined;
  return String(value).padStart(format.length, '0');
}

/** ExcelJS cell values come in several shapes; reduce each to trimmed text. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    // ExcelJS builds date cells at UTC midnight; local getters shift the day
    // in every zone west of UTC.
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    return `${value.getUTCFullYear()}-${month}-${day}`;
  }
  if (typeof value === 'object') {
    // Narrow with `in`: ExcelJS unions rich text, formula results and hyperlinks.
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('').trim();
    }
    if ('formula' in value && 'result' in value) return cellText(value.result);
    if ('text' in value) return cellText(value.text);
    return '';
  }
  return String(value).trim();
}
