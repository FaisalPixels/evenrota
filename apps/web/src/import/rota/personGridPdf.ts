/**
 * The person-major PDF reader (plan 217b): turns a person × date table's
 * text items into the rectangular string grid `parsePersonGrid` reads. The
 * date-major gridifier (pdfGrid.ts) anchors on a Date/Day header and is
 * left untouched; this sibling keeps the same line and merge conventions
 * (lines by y within a fraction of the median height, near neighbours
 * merged with a space) but clusters columns by x, because a codes sheet has
 * no Date column to anchor on. Rows continue while they hold no cell in the
 * first column (a wrapped cell's second line), and the legend label ends
 * the grid exactly where the codes exports start it.
 */
import { parseDateCell } from './parse';
import type { TextItem } from './pdfGrid';
import { readPdfText, ScannedPdfError, type PdfjsModule } from './pdf';
import { personHeader } from './personGrid';

interface Cell {
  text: string;
  x0: number;
  x1: number;
}

/** Same line when y differs by at most this fraction of the median height (pdfGrid's constant). */
const LINE_TOLERANCE = 0.35;
/** Neighbours closer than this fraction of the median height are one cell (pdfGrid's constant). */
const MERGE_GAP = 0.9;
/** Column x-positions further apart than this many median heights are different columns. */
const COLUMN_GAP = 1.5;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Lines of merged cells, top to bottom: the pdfGrid conventions, no Date anchor. */
function linesOf(items: TextItem[]): { y: number; cells: Cell[] }[] {
  const lines: { y: number; cells: Cell[] }[] = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    let line = lines.at(-1);
    if (!line || item.y - line.y > LINE_TOLERANCE * item.height) {
      line = { y: item.y, cells: [] };
      lines.push(line);
    }
    const x1 = item.x + item.width;
    const prev = line.cells.at(-1);
    if (prev && item.x - prev.x1 < MERGE_GAP * item.height) {
      prev.text = `${prev.text} ${item.text}`;
      prev.x1 = Math.max(prev.x1, x1);
    } else {
      line.cells.push({ text: item.text, x0: item.x, x1 });
    }
  }
  return lines;
}

/** Distinct column starts, left to right: x positions clustered by gap. */
function columnsOf(lines: { cells: Cell[] }[], height: number): number[] {
  const starts = lines.flatMap((line) => line.cells.map((cell) => cell.x0)).sort((a, b) => a - b);
  const columns: number[] = [];
  for (const x of starts) {
    const prev = columns.at(-1);
    if (prev === undefined || x - prev > COLUMN_GAP * height) columns.push(x);
  }
  return columns;
}

/** The line's cells placed in the columns: one string per column, '' for gaps. */
function placed(line: { cells: Cell[] }, columns: number[]): string[] {
  const row = columns.map(() => '');
  for (const cell of line.cells) {
    const index = columns.reduce((best, x, i) => (Math.abs(cell.x0 - x) < Math.abs(cell.x0 - columns[best]!) ? i : best), 0);
    row[index] = row[index] ? `${row[index]} ${cell.text}` : cell.text;
  }
  // Trailing empties help nobody; parsePersonGrid tolerates short rows.
  while (row.length > 0 && row.at(-1) === '') row.pop();
  return row;
}

export interface PersonPdfGrid {
  /** Header and data rows only: titles above and the legend below are kept out. */
  grid: string[][];
  /** The legend block's rows, read back for convention prefill. */
  legend: string[][];
}

/** A repeated page header: a Person-header row that also holds date columns. */
function isRepeatedHeader(row: string[]): boolean {
  const warnings: string[] = [];
  return row.length > 1 && personHeader(row[0] ?? '') && row.slice(1).some((cell) => parseDateCell(cell, warnings) !== null);
}

/** One page's items into grid + legend rows (the legend label ends the grid). */
export function personItemsToGrid(items: TextItem[]): PersonPdfGrid {
  const text = items.filter((item) => item.text.trim() !== '');
  if (text.length === 0) return { grid: [], legend: [] };
  const height = median(text.map((item) => item.height));
  const lines = linesOf(text);
  const legendIndex = lines.findIndex((line) => /^(?:legend|key|مفتاح|الدليل)$/i.test(line.cells[0]?.text.trim() ?? ''));
  const tableLines = legendIndex === -1 ? lines : lines.slice(0, legendIndex);
  const legendLines = legendIndex === -1 ? [] : lines.slice(legendIndex + 1);
  // The grid starts at its header: the first line whose leading cell is a
  // person header beside at least one date column. Titles above it are page
  // furniture and never reach the parser.
  const headerIndex = tableLines.findIndex((line) => line.cells.length > 1 && isRepeatedHeader(line.cells.map((cell) => cell.text)));
  const gridLines = headerIndex === -1 ? [] : tableLines.slice(headerIndex);
  const columns = gridLines[0]?.cells.map(cell => cell.x0) ?? [];
  const placedRows = gridLines.map((line) => placed(line, columns));
  // A row starts in the first column (the person's name); a line without a
  // first-column cell continues the row above (a wrapped cell's next line).
  const grid: string[][] = [];
  for (const row of placedRows) {
    if (grid.length > 0 && row[0] === '') {
      const target = grid.at(-1)!;
      row.forEach((cell, index) => {
        if (cell !== '') target[index] = target[index] ? `${target[index]}\n${cell}` : cell;
      });
      continue;
    }
    if (grid.length > 0 && isRepeatedHeader(row)) continue;
    grid.push(row);
  }
  return { grid, legend: legendLines.map((line) => placed(line, columnsOf(legendLines, height || 1))) };
}

/** Every page of a person-major PDF: pages concatenate, repeated headers drop. */
export async function readPersonGridPdf(file: File, pdfjs?: PdfjsModule): Promise<PersonPdfGrid> {
  const { pages } = await readPdfText(await file.arrayBuffer(), pdfjs);
  const dates: string[] = [];
  const people = new Map<string, Map<string, string>>();
  const legend: string[][] = [];
  for (const page of pages) {
    const part = personItemsToGrid(page.items.filter(item => item.y < page.height - 28));
    legend.push(...part.legend);
    const header = part.grid[0];
    if (!header || !isRepeatedHeader(header)) continue;
    const columns = header.slice(1);
    for (const date of columns) if (!dates.includes(date)) dates.push(date);
    for (const row of part.grid.slice(1)) {
      if (isRepeatedHeader(row)) continue;
      const name = row[0]?.trim();
      if (!name) continue;
      const cells = people.get(name) ?? new Map<string, string>();
      columns.forEach((date, index) => {
        const value = row[index + 1] ?? '';
        if (value) cells.set(date, cells.get(date) ? `${cells.get(date)}\n${value}` : value);
      });
      people.set(name, cells);
    }
  }
  return {grid: dates.length ? [['Person', ...dates], ...[...people].map(([name,cells]) => [name, ...dates.map(date => cells.get(date) ?? '')])] : [], legend};
}

export { ScannedPdfError };
