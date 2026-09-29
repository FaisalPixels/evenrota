/**
 * Turns pasted text and uploaded files into rectangular string grids. Shared
 * by the doctor import (plan 005) and the rota import (plan 007): no UI or
 * store code here.
 */
import Papa from 'papaparse';
import ExcelJS from 'exceljs';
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
    return [{ grid: parseDelimited(await file.text()) }];
  }
  if (name.endsWith('.xlsx')) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    return workbook.worksheets.map((sheet) => ({ grid: sheetGrid(sheet), sheetName: sheet.name }));
  }
  throw new Error(t('import.unsupportedType'));
}

/** Tab-separated when any tab is present, else CSV. */
export function readPastedText(text: string): Grid {
  return parseDelimited(text);
}

function parseDelimited(text: string): Grid {
  const delimiter = text.includes('\t') ? '\t' : ',';
  const parsed = Papa.parse<string[]>(text.trim(), { delimiter, skipEmptyLines: false });
  return parsed.data.map((row) => (Array.isArray(row) ? row.map((cell) => cellText(cell)) : []));
}

/** Row by row, keeping blank rows so row positions survive (plan 007 needs them). */
function sheetGrid(sheet: ExcelJS.Worksheet): Grid {
  const grid: Grid = [];
  sheet.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      cells[column - 1] = cellText(cell.value);
    });
    // eachCell skips holes; fill them so the grid stays rectangular.
    grid.push(Array.from({ length: cells.length }, (_, i) => cells[i] ?? ''));
  });
  return grid;
}

/** ExcelJS cell values come in several shapes; reduce each to trimmed text. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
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
