/**
 * Reads rota PDFs into the shared parser's input (plan 008). Text PDFs only:
 * a PDF with (almost) no text is a scan or photo, which the web refuses —
 * the Apple apps own scan reading (spec §2).
 *
 * `pdfjs` is injectable so Node tests and private owner tools pass the
 * legacy build; the browser passes nothing and gets the lazy app-local
 * adapter from `pdfjsBrowser`.
 */
import type * as PdfjsLib from 'pdfjs-dist';
import { t } from '../../i18n';
import { uniqueSignatures } from './apply';
import { itemsToGrid, type GridLayout, type TextItem } from './pdfGrid';
import { parseRotaGrid, type ParsedRota, type UnitsGrade } from './parse';

export type PdfjsModule = typeof PdfjsLib;

export interface PdfPage {
  items: TextItem[];
  width: number;
  height: number;
}

/** One month's table read from a PDF, with the pages it was read from. */
export interface PdfRota extends ParsedRota {
  pages: number[];
}

/** A PDF without extractable text: refused, never OCR'd or silently empty. */
export class ScannedPdfError extends Error {}

export async function readPdfText(data: ArrayBuffer, pdfjs?: PdfjsModule): Promise<{ pages: PdfPage[] }> {
  // Dynamic import on purpose: pdfjsBrowser (and through it the whole
  // pdfjs-dist bundle) must never enter the main chunk — this boundary is
  // what keeps the library out of every visitor's first load.
  const browser = pdfjs ? undefined : await import('./pdfjsBrowser');
  const lib = pdfjs ?? browser!.getPdfjs();
  const doc = await lib.getDocument({
    data: new Uint8Array(data.slice(0)),
    ...(browser ? browser.browserDocumentOptions() : {}),
  }).promise;
  const pages: PdfPage[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const [, , c, d, e, f] = item.transform;
      // PDF.js y grows from the bottom; the gridifier works from the top.
      const height = item.height || Math.hypot(c, d);
      items.push({ text: item.str, x: e, y: viewport.height - f - height, width: item.width, height });
    }
    pages.push({ items, width: viewport.width, height: viewport.height });
  }
  const totalChars = pages.reduce((sum, page) => sum + page.items.reduce((acc, item) => acc + item.text.length, 0), 0);
  if (totalChars < 20) throw new ScannedPdfError(t('importRota.scannedPdf'));
  return { pages };
}

/** A table as read so far: a page with its own header and the pages that continue it. */
interface Segment {
  grid: string[][];
  top: string[];
  bottom: string[];
  pages: number[];
  notes: string[];
}

function unplacedNote(page: number, n: number): string {
  return n === 1 ? t('importRota.warning.pageUnplacedOne', { page }) : t('importRota.warning.pageUnplaced', { page, n });
}

const headerKey = (header: string): string => header.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Merges a later table of the same month into an earlier one: Slot columns
 * match by header text (a new header becomes a new column), rows append (a
 * date already read is kept once, with a warning), side tables, signatures
 * and warnings join without repeats, and the earlier heading wins.
 */
function mergeRotas(a: PdfRota, b: PdfRota): PdfRota {
  const slotColumns = a.slotColumns.map((slot) => ({ ...slot }));
  const target = b.slotColumns.map((slot) => {
    const index = slotColumns.findIndex((existing) => headerKey(existing.header) === headerKey(slot.header));
    if (index !== -1) {
      slotColumns[index]!.empty = slotColumns[index]!.empty && slot.empty;
      return index;
    }
    slotColumns.push({ ...slot });
    return slotColumns.length - 1;
  });
  const widen = (names: (string | null)[]): (string | null)[] => [...names, ...slotColumns.slice(names.length).map(() => null)];
  const rows = a.rows.map((row) => ({ date: row.date, names: widen(row.names) }));
  const seen = new Set(rows.map((row) => row.date));
  let repeated = 0;
  for (const row of b.rows) {
    if (seen.has(row.date)) {
      repeated += 1;
      continue;
    }
    seen.add(row.date);
    const names: (string | null)[] = slotColumns.map(() => null);
    row.names.forEach((name, i) => {
      names[target[i]!] = name;
    });
    rows.push({ date: row.date, names });
  }
  const contactKey = (c: ParsedRota['contacts'][number]): string => `${c.name}|${c.phone ?? ''}|${c.section ?? ''}`;
  const contacts = [...a.contacts, ...b.contacts.filter((c) => !a.contacts.some((existing) => contactKey(existing) === contactKey(c)))];
  const units = [...a.units, ...b.units.filter((u) => !a.units.some((existing) => JSON.stringify(existing) === JSON.stringify(u)))];
  // A two-month sheet's minority month travels with its rota; when both
  // halves hold one, the same month's rows join without repeating dates.
  const extraMonth =
    a.extraMonth && b.extraMonth
      ? a.extraMonth.month === b.extraMonth.month
        ? {
            month: a.extraMonth.month,
            rows: [...a.extraMonth.rows, ...b.extraMonth.rows.filter((row) => !a.extraMonth!.rows.some((seen) => seen.date === row.date))],
          }
        : a.extraMonth
      : (a.extraMonth ?? b.extraMonth);
  const warnings = [...new Set([...a.warnings, ...b.warnings])];
  if (repeated > 0) warnings.push(t('importRota.warning.repeatedDates', { n: repeated, pages: b.pages.join(', ') }));
  return {
    month: a.month,
    extraMonth,
    slotColumns,
    rows,
    contacts,
    units,
    header: { ...b.header, ...Object.fromEntries(Object.entries(a.header).filter(([, value]) => value !== undefined)) },
    signatures: uniqueSignatures([...a.signatures, ...b.signatures]),
    warnings,
    pages: [...a.pages, ...b.pages],
  };
}

/**
 * One rota per month table in the file. A page with its own Date/Day header
 * starts a table; a page without one continues the previous page's table,
 * its text placed in that page's columns by x-position. Tables of the same
 * month (a long month whose later pages repeat the header) merge into one
 * rota — a file never offers the same month twice. Every page whose text
 * could not all be placed adds a visible warning to its rota.
 */
export async function readRotaPdf(file: File, pdfjs?: PdfjsModule, grades?: readonly UnitsGrade[]): Promise<PdfRota[]> {
  const { pages } = await readPdfText(await file.arrayBuffer(), pdfjs);
  return rotasFromPages(pages, grades);
}

/** Pure pages-to-rotas seam shared by text PDFs and Apple Vision boxes. */
export function rotasFromPages(pages: PdfPage[], grades?: readonly UnitsGrade[]): PdfRota[] {
  const segments: Segment[] = [];
  /** Notes about pages before the first table, given to the first rota. */
  const orphanNotes: string[] = [];
  let layout: GridLayout | null = null;
  pages.forEach((page, index) => {
    const pageNumber = index + 1;
    const result = itemsToGrid(page.items, page.width, layout ?? undefined);
    let segment: Segment | undefined;
    if (result.hasHeader) {
      segment = { grid: result.grid, top: result.top, bottom: result.bottom, pages: [pageNumber], notes: [] };
      segments.push(segment);
      layout = result.layout;
    } else if (result.layout && segments.length > 0) {
      segment = segments.at(-1)!;
      segment.grid.push(...result.grid);
      segment.bottom.push(...result.bottom);
      segment.pages.push(pageNumber);
    }
    if (result.unplaced === 0) return;
    if (segment) segment.notes.push(unplacedNote(pageNumber, result.unplaced));
    else orphanNotes.push(t('importRota.warning.pageNoTable', { page: pageNumber }));
  });

  const rotas: PdfRota[] = [];
  for (const segment of segments) {
    const parsed = parseRotaGrid(segment.grid, { top: segment.top, bottom: segment.bottom }, grades);
    const rota: PdfRota = { ...parsed, warnings: [...parsed.warnings, ...segment.notes], pages: segment.pages };
    const sameMonth = rota.month === null ? -1 : rotas.findIndex((existing) => existing.month === rota.month);
    if (sameMonth === -1) rotas.push(rota);
    else rotas[sameMonth] = mergeRotas(rotas[sameMonth]!, rota);
  }
  if (orphanNotes.length > 0 && rotas.length > 0) rotas[0] = { ...rotas[0]!, warnings: [...orphanNotes, ...rotas[0]!.warnings] };
  return rotas;
}
