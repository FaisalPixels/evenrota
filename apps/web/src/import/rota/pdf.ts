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
import { itemsToGrid, type TextItem } from './pdfGrid';
import { parseRotaGrid, type ParsedRota } from './parse';

export type PdfjsModule = typeof PdfjsLib;

export interface PdfPage {
  items: TextItem[];
  width: number;
  height: number;
}

/** A PDF without extractable text: refused, never OCR'd or silently empty. */
export class ScannedPdfError extends Error {}

/**
 * The parser reads a page only when it finds its header; keep the same
 * judgement here so headerless pages (covers, letters) are skipped.
 */
function hasHeaderRow(grid: string[][]): boolean {
  return grid.some((row) => {
    const dateCol = row.findIndex((cell) => /^date$/i.test(cell.trim()));
    return dateCol !== -1 && row.slice(dateCol + 1).some((cell) => /^day$/i.test(cell.trim()));
  });
}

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

/** One ParsedRota per page that carries a rota table. */
export async function readRotaPdf(file: File, pdfjs?: PdfjsModule): Promise<ParsedRota[]> {
  const { pages } = await readPdfText(await file.arrayBuffer(), pdfjs);
  const rotas: ParsedRota[] = [];
  for (const page of pages) {
    const { grid, top, bottom } = itemsToGrid(page.items, page.width);
    if (!hasHeaderRow(grid)) continue;
    rotas.push(parseRotaGrid(grid, { top, bottom }));
  }
  return rotas;
}
