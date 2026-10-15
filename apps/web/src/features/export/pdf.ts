/**
 * The PDF export (plan 012): the department's own landscape sheet as a
 * one-page A4 document. `buildPdfDefinition` is pure and testable; only
 * `exportPdf` loads pdfmake and the vendored Droid Naskh+Serif faces —
 * lazily, from local bytes, never from a CDN, and with pdfmake's own
 * default-font payload left out of the bundle entirely.
 */
import type { Content, TableCell, TCreatedPdf, TDocumentDefinitions } from 'pdfmake/interfaces';
import { PRODUCT_NAME } from '../../brand';
import { PDF_FILLS } from '../../styles/tokens.generated';
import { hasRtl, visualPieces } from './bidi';
import { ELLIPSIS, textWidth } from './fontMetrics';
import { modelFileName, type ExportModel } from './model';

/** The sheet's colours: weekend shading and a holiday tint. */
const WEEKEND_FILL = PDF_FILLS.weekendFill;
const HOLIDAY_FILL = PDF_FILLS.holidayFill;
const HEADER_FILL = PDF_FILLS.headerFill;
const GRID_LINE = PDF_FILLS.gridLine;
/** Beyond six Slots the text drops to the 6 pt minimum, or nothing fits. */
export const MIN_FONT_SIZE = 6;
export const BODY_FONT_SIZE = 7;
/**
 * A name too long for its column shrinks, never wraps (a wrapped name
 * makes its row taller and pushes the month onto a second page). It stops
 * at this size; only a name that still does not fit is cut with "…".
 */
export const NAME_FLOOR_SIZE = 4;

/** A4 landscape (841.89 pt) less the 12 pt side margins. */
const CONTENT_WIDTH = 841.89 - 2 * 12;
/** pdfmake's default table layout (the body and rail tables): 4 pt padding, 1 pt rules. */
const DEFAULT_PADDING = 4;
const DEFAULT_RULE = 1;
/** GRID_LAYOUT's padding and rules (below). */
const GRID_PADDING = 2;
const GRID_RULE = 0.5;
/** The Date and Day columns' fixed width. */
const DATE_COLUMN_WIDTH = 36;
/** Points left free beyond the measured text, for kerning and rounding. */
const FIT_SLACK = 1;

/**
 * pdfmake's default cell padding (5 pt on every side) makes a 31-row table
 * overflow the page; the sheet uses hairline rules and 1 pt vertical
 * padding so the whole month fits on one page.
 */
const GRID_LAYOUT = {
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  hLineColor: () => GRID_LINE,
  vLineColor: () => GRID_LINE,
  paddingLeft: () => 2,
  paddingRight: () => 2,
  paddingTop: () => 0.5,
  paddingBottom: () => 0.5,
};

export const FONT_FAMILY = 'Droid';
const REGULAR_FILE = 'DroidNaskhSerif-Regular.ttf';
const BOLD_FILE = 'DroidNaskhSerif-Bold.ttf';

/** The pdfmake 0.3 browser singleton, typed structurally: pdfmake itself stays a lazy import. */
interface PdfMakeApi {
  clearFonts(): void;
  addVirtualFileSystem(vfs: Record<string, string>): void;
  addFonts(fonts: Record<string, Record<string, string>>): void;
  createPdf(documentDefinitions: TDocumentDefinitions): TCreatedPdf;
}

let pdfMakePromise: Promise<PdfMakeApi> | null = null;

/** Strips a `data:…;base64,` URL down to its payload. */
function base64Of(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
}

/**
 * Loads pdfmake once and registers the vendored fonts in its virtual file
 * system: `addVirtualFileSystem` + `addFonts`, the documented 0.3 API,
 * with every face a local asset inlined into this lazy chunk.
 */
export function loadPdfMake(): Promise<PdfMakeApi> {
  pdfMakePromise ??= (async () => {
    const [module, regular, bold] = await Promise.all([
      import('pdfmake/build/pdfmake'),
      import('./fonts/DroidNaskhSerif-Regular.ttf?inline') as Promise<{ default: string }>,
      import('./fonts/DroidNaskhSerif-Bold.ttf?inline') as Promise<{ default: string }>,
    ]);
    // The webpack UMD build exports the instance as `default`; calling the
    // namespace's re-exported methods binds `this` to the namespace proxy,
    // where every fonts assignment fails ("Cannot redefine property").
    const pdfMake = ((module as { default?: PdfMakeApi }).default ?? (module as unknown as PdfMakeApi));
    // addFonts merges into the default font dictionary. clearFonts() is
    // deliberately not called: resetting the UMD module's live `fonts`
    // export breaks under ES-module interop. The default Roboto *names*
    // stay registered, but the Roboto *bytes* are never imported —
    // nothing of them ships in the bundle — so any accidental Roboto
    // reference fails loudly at render time.
    pdfMake.addVirtualFileSystem({
      [REGULAR_FILE]: base64Of(regular.default),
      [BOLD_FILE]: base64Of(bold.default),
    });
    pdfMake.addFonts({
      [FONT_FAMILY]: {
        normal: REGULAR_FILE,
        bold: BOLD_FILE,
        // The family ships no italic faces; regular/bold carry both.
        italics: REGULAR_FILE,
        bolditalics: BOLD_FILE,
      },
    });
    return pdfMake;
  })();
  return pdfMakePromise;
}

/** The main table's font: 7 pt, reduced to the 6 pt minimum beyond six Slots. */
export function tableFontSize(slotCount: number): number {
  return slotCount > 6 ? MIN_FONT_SIZE : BODY_FONT_SIZE;
}

/**
 * One font size for a column's texts: `base`, shrunk just enough for the
 * longest to fit `width` on one line, never below NAME_FLOOR_SIZE.
 */
export function columnFontSize(texts: string[], width: number, base: number, bold = false): number {
  const room = width - FIT_SLACK;
  const longest = Math.max(0, ...texts.map((text) => textWidth(text, base, bold)));
  if (longest <= room) return base;
  return Math.max(NAME_FLOOR_SIZE, Math.floor(((base * room) / longest) * 10) / 10);
}

/** The text as is when it fits `width` at `fontSize`; otherwise cut with an ellipsis until it does. */
export function fitText(text: string, width: number, fontSize: number, bold = false): string {
  const room = width - FIT_SLACK;
  if (textWidth(text, fontSize, bold) <= room) return text;
  const chars = [...text];
  const cut = (n: number): string => chars.slice(0, n).join('').trimEnd() + ELLIPSIS;
  let keep = chars.length;
  while (keep > 0 && textWidth(cut(keep), fontSize, bold) > room) keep -= 1;
  return cut(keep);
}

/**
 * Text for pdfmake, which has no right-to-left support: Latin text as is;
 * text with Arabic (or Hebrew) words in visual word order, so each run
 * reads right to left, as separate word and space pieces so the spaces
 * stay between the words (see bidi.ts).
 */
export function pdfText(text: string): Content {
  return hasRtl(text) ? visualPieces(text).map((piece) => ({ text: piece })) : text;
}

/** A table cell holding a name: shrunk to the column's size, cut only below the floor. */
function nameCell(text: string, width: number, fontSize: number, base: number, extra: { bold?: boolean; fill?: string } = {}): TableCell {
  const fitted = fitText(text, width, fontSize, extra.bold === true);
  return { text: fitted ? pdfText(fitted) : ' ', ...(fontSize !== base ? { fontSize } : {}), ...extra };
}

/** The rail's share of the page: wider when contacts flow into more sub-columns. */
function railShare(model: ExportModel): number {
  const columns = contactColumns(model);
  return columns === 1 ? 0.2 : columns === 2 ? 0.25 : 0.3;
}

/** The content width of a body-table cell taking `share` of the page (pdfmake's % columns less padding and rules). */
function bodyCellWidth(share: number): number {
  return share * CONTENT_WIDTH - (2 * DEFAULT_PADDING + 1.5 * DEFAULT_RULE);
}

/** The width each Slot column's text gets in the month table. */
function slotColumnWidth(model: ExportModel): number {
  const columns = 2 + model.slotNames.length;
  const offsets = columns * 2 * GRID_PADDING + (columns + 1) * GRID_RULE;
  return (bodyCellWidth(1 - railShare(model)) - offsets - 2 * DATE_COLUMN_WIDTH) / model.slotNames.length;
}

/** The month table: Date / Day (holiday name after the day) / one column per Slot. */
function monthTable(model: ExportModel, fontSize: number): Content {
  // Column widths from the Droid metrics at 6 pt: "31-May-26" is 29.4 pt,
  // "Wednesday" 32.9 pt at 5 pt. Every name stays on one line or the 31-day
  // table cannot hold one page: each Slot column's names share one size,
  // shrunk from the table's size until the longest fits its column.
  const widths: (number | string)[] = [DATE_COLUMN_WIDTH, DATE_COLUMN_WIDTH, ...model.slotNames.map(() => '*')];
  const slotWidth = slotColumnWidth(model);
  const sizes = model.slotNames.map((_, slot) => columnFontSize(model.rows.map((row) => row.cells[slot] ?? ''), slotWidth, fontSize));
  return {
    // pdfmake reads `layout` on the table content node, not inside `table`.
    layout: GRID_LAYOUT,
    table: {
      widths,
      headerRows: 1,
      body: [
        [
          { text: 'Date', bold: true, fill: HEADER_FILL },
          { text: 'Day', bold: true, fill: HEADER_FILL },
          ...model.slotNames.map((name) =>
            nameCell(name, slotWidth, columnFontSize([name], slotWidth, fontSize, true), fontSize, { bold: true, fill: HEADER_FILL }),
          ),
        ],
        ...model.rows.map((row) => {
          const fill = row.holiday ? HOLIDAY_FILL : row.weekend ? WEEKEND_FILL : undefined;
          // The holiday name takes its own line: an inline "Wednesday — Eid
          // Al Adha" wraps to three lines and blows the one-page budget.
          const dayCell: Content = row.holiday
            ? { stack: [{ text: row.day, fontSize: fontSize - 1 }, { text: pdfText(row.holiday), fontSize: fontSize - 1, italics: true }] }
            : { text: row.day, fontSize: fontSize - 1 };
          return [
            { text: row.dateLabel, fill },
            { ...dayCell, fill },
            ...row.cells.map((name, slot) => nameCell(name, slotWidth, sizes[slot]!, fontSize, { fill })),
          ];
        }),
      ],
    },
    fontSize,
    // The Droid faces carry tall Arabic vertical metrics (hhea 1.91 em);
    // 0.8 keeps the 31-day table within the one-page budget.
    lineHeight: 0.8,
    margin: [0, 0, 0, 0],
  };
}

/** Multi-holder branch: full names at readable size, uniform date rows and normal pagination. */
function teamMonthTable(model: ExportModel): Content {
  const fontSize = 9;
  const widths = [60, 64, ...model.slotNames.map(() => '*')];
  const width = (CONTENT_WIDTH - 124 - (model.slotNames.length + 2) * (2 * GRID_PADDING + GRID_RULE)) / model.slotNames.length;
  function linesOf(name: string): string[] {
    const lines: string[] = [];
    let line = '';
    for (const word of name.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, fontSize) > width - FIT_SLACK) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }
  const stacks = model.rows.map(row => row.cells.map((cell, index) => {
    const names = row.cellNames?.[index] ?? (cell ? [cell] : []);
    return names.flatMap((name, n) => {
      const lines = linesOf(name);
      if (n < names.length - 1 && lines.length) lines[lines.length - 1] += ' / ';
      return lines;
    });
  }));
  // Every date row uses the same height, including single-holder neighbours.
  // Centred Date/Day anchors let the name-grid PDF reader attribute every line to its date.
  const maxLines = Math.max(2, ...stacks.flatMap(row => row.map(lines => lines.length)));
  const lineHeight = fontSize * 1.91;
  const centre = (lines: string[]) => ({ stack: (lines.length ? lines : [' ']).map(line => ({ text: pdfText(line) })), margin: [0, Math.max(0, maxLines - Math.max(1, lines.length)) * lineHeight / 2, 0, 0] as [number, number, number, number] });
  return {
    layout: GRID_LAYOUT, fontSize, lineHeight: 1,
    table: {
      widths, headerRows: 1, dontBreakRows: true,
      heights: [lineHeight, ...model.rows.map(() => maxLines * lineHeight)],
      body: [
        [{ text: 'Date', bold: true, fill: HEADER_FILL }, { text: 'Day', bold: true, fill: HEADER_FILL }, ...model.slotNames.map(name => ({ text: pdfText(name), bold: true, fill: HEADER_FILL }))],
        ...model.rows.map((row, i) => {
          const fill = row.holiday ? HOLIDAY_FILL : row.weekend ? WEEKEND_FILL : undefined;
          return [
            { ...centre([row.dateLabel]), fill },
            { ...centre(row.holiday ? [row.day, row.holiday] : [row.day]), fill },
            ...stacks[i]!.map(lines => ({ ...centre(lines), fill })),
          ];
        }),
      ],
    },
  };
}

/** The width a contact name gets in the rail (its sub-column, less the grid's padding and rules). */
function contactNameWidth(model: ExportModel): number {
  const columns = contactColumns(model);
  const rail = bodyCellWidth(railShare(model));
  const subColumn = columns === 1 ? rail : rail / columns - (2 * DEFAULT_PADDING + 1.5 * DEFAULT_RULE);
  return subColumn - 2 * GRID_PADDING - 2 * GRID_RULE;
}

/** One contact table per Grade, in Grade order: heading row, then names. */
function contactTables(model: ExportModel, fontSize: number): Content[] {
  const width = contactNameWidth(model);
  return model.contacts.flatMap((group) => {
    const size = columnFontSize(group.people.map((person) => person.name), width, fontSize);
    const headingSize = columnFontSize([group.heading], width, fontSize, true);
    return [
    {
      layout: GRID_LAYOUT,
      table: {
        widths: ['*'],
        body: [
          [nameCell(group.heading, width, headingSize, fontSize, { bold: true, fill: HEADER_FILL })],
          ...group.people.map((person) => [nameCell(person.name, width, size, fontSize)]),
        ],
      },
      fontSize,
      lineHeight: 1,
      margin: [0, 0, 0, 4],
    } as Content,
    ];
  });
}

/**
 * The contact rail. A large department's contacts cannot stand in one
 * column (the real department's seventy doctors are taller than the
 * page), so the Grade tables flow into two or three balanced
 * sub-columns — each Grade stays whole, and every column ends up about
 * equally tall, the way the department's own sheet packs them.
 */
function contactColumns(model: ExportModel): number {
  const rowCount = model.contacts.reduce((sum, group) => sum + group.people.length + 1, 0);
  return rowCount <= 30 ? 1 : rowCount <= 68 ? 2 : 3;
}

function contactRail(model: ExportModel, fontSize: number): Content {
  const tables = contactTables(model, fontSize);
  const columns = contactColumns(model);
  if (columns === 1) return { stack: tables };
  const heights = model.contacts.map((group) => group.people.length + 1);
  // Best contiguous partition of the Grade tables into `columns` columns
  // (Grade order kept top-down in each column): try every set of cut
  // points and take the one whose tallest column is shortest.
  let bestCuts: number[] = [];
  let bestHeight = Infinity;
  const choose = (start: number, cuts: number[]): void => {
    if (cuts.length === columns - 1) {
      const bounds = [...cuts, tables.length];
      let tallest = 0;
      let previous = 0;
      for (const bound of bounds) {
        tallest = Math.max(tallest, heights.slice(previous, bound).reduce((sum, height) => sum + height, 0));
        previous = bound;
      }
      if (tallest < bestHeight) {
        bestHeight = tallest;
        bestCuts = cuts;
      }
      return;
    }
    for (let cut = start + 1; cut <= tables.length - (columns - cuts.length - 1); cut++) {
      choose(cut, [...cuts, cut]);
    }
  };
  choose(0, []);
  const bounds = [...bestCuts, tables.length];
  const columnsTables: Content[][] = [];
  let previous = 0;
  for (const bound of bounds) {
    columnsTables.push(tables.slice(previous, bound));
    previous = bound;
  }
  return {
    table: {
      widths: Array.from({ length: columns }, () => `${100 / columns}%`),
      body: [columnsTables.map((stack) => ({ stack }))],
    },
    margin: [0, 0, 0, 0],
  };
}

/** The Units distribution, full width: the Unit label, then one column per Grade. */
function unitsTable(model: ExportModel, fontSize: number): Content {
  const unitWidth = 70;
  const columns = model.units.header.length;
  const offsets = columns * 2 * GRID_PADDING + (columns + 1) * GRID_RULE;
  const gradeWidth = (CONTENT_WIDTH - offsets - unitWidth) / Math.max(1, columns - 1);
  const widthOf = (col: number): number => (col === 0 ? unitWidth : gradeWidth);
  const sizes = model.units.header.map((_, col) => columnFontSize(model.units.rows.map((row) => row[col] ?? ''), widthOf(col), fontSize));
  return {
    layout: GRID_LAYOUT,
    table: {
      widths: [unitWidth, ...model.units.header.slice(1).map(() => '*')],
      headerRows: 1,
      body: [
        model.units.header.map((heading, col) =>
          nameCell(heading, widthOf(col), columnFontSize([heading], widthOf(col), fontSize, true), fontSize, { bold: true, fill: HEADER_FILL }),
        ),
        ...model.units.rows.map((row) => row.map((cell, col) => nameCell(cell, widthOf(col), sizes[col]!, fontSize))),
      ],
    },
    fontSize,
    lineHeight: 0.9,
    margin: [0, 4, 0, 0],
  };
}

/** Bold name over title, one block per signature, side by side at the bottom. */
function signatureRow(model: ExportModel): Content {
  const blocks = model.signatures.map((signature) => [
    { text: pdfText(signature.name), bold: true },
    { text: pdfText(signature.title) },
  ]);
  return {
    layout: GRID_LAYOUT,
    table: {
      widths: model.signatures.map(() => '*'),
      body: [blocks.map((block) => ({ stack: block }))],
    },
    fontSize: BODY_FONT_SIZE,
    lineHeight: 0.9,
    margin: [0, 4, 0, 0],
  };
}

/**
 * The body split. With the two-column contact rail the rail takes a
 * quarter of the width — five-Slot months (the real department) keep
 * plenty; eight-Slot months still fit their longest names on one line
 * within the remaining 75%.
 */
function contactRailWidths(model: ExportModel): string[] {
  const share = railShare(model);
  return [`${Math.round((1 - share) * 100)}%`, `${Math.round(share * 100)}%`];
}

/**
 * The pure sheet definition: A4 landscape, one page — revision label and
 * date at the left, the three title lines centred, the month table with
 * the contact rail beside it, the Units distribution full width below
 * (the right rail cannot spare eight Grade columns next to eight Slot
 * columns at the 6 pt minimum), signatures at the bottom, a light DRAFT
 * watermark for an unpublished month, and "Made with Evenrota" in 6 pt at
 * the foot of every page.
 */
export function buildPdfDefinition(model: ExportModel): TDocumentDefinitions {
  const multiHolder = model.rows.some(row => row.cellNames?.some(names => names.length > 1));
  const fontSize = tableFontSize(model.slotNames.length);
  const revisionBlock: Content = model.draft
    ? { text: 'DRAFT', bold: true, fontSize: 10, color: PDF_FILLS.draftLabel }
    : { stack: [{ text: model.revisionLabel ?? '', bold: true }, { text: model.revisionDate ?? '' }] };
  const content: Content[] = [
    {
      // Header: revision left, the three title lines centre, nothing right.
      table: { widths: ['*', 'auto', '*'], body: [[revisionBlock, {
        stack: [
          { text: pdfText(model.organisation), bold: true, fontSize: 9, lineHeight: 0.85 },
          { text: pdfText(model.title), bold: true, fontSize: 12, lineHeight: 0.85 },
          { text: model.monthTitle, bold: true, fontSize: 9, lineHeight: 0.85 },
          ...(model.slotLegend ? [{ text: pdfText(model.slotLegend.join(' · ')), fontSize: 7, lineHeight: 0.85 }] : []),
        ],
        alignment: 'center',
      }, { text: ' ' }]] },
      margin: [0, 0, 0, 4],
    },
    {
      // Body: the month table left, the per-Grade contact tables right.
      // A large department's rail takes a wider share (contacts flow into
      // two sub-columns) while the month table keeps its width.
      table: {
        widths: contactRailWidths(model),
        body: [[
          monthTable(model, fontSize),
          contactRail(model, fontSize),
        ]],
      },
      margin: [0, 0, 0, 0],
    },
  ];
  if (model.rows.some(row => row.cellNames?.some(names => names.length > 1))) {
    content.splice(1, 1, teamMonthTable(model));
    for (const group of model.contacts) {
      content.push({ text: pdfText(group.heading), bold: true, fontSize: 9, margin: [0, 10, 0, 4] });
      content.push({ ul: group.people.map(person => ({ text: pdfText(person.name), fontSize: 9 })) });
    }
  }
  // The Units distribution sits below the month table, still on the one page.
  if (model.units.rows.length > 0) content.push(unitsTable(model, fontSize));
  // No signatures, no signature table: an empty table would render as a
  // stray rule at the foot of the page (206i).
  if (model.signatures.length > 0) content.push(signatureRow(model));
  return {
    defaultStyle: { font: FONT_FAMILY, fontSize, lineHeight: 1 },
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [12, 14, 12, 14],
    ...(model.draft && !multiHolder ? { watermark: { text: 'DRAFT', color: PDF_FILLS.watermark, opacity: 0.25, bold: true, font: FONT_FAMILY } } : {}),
    content,
    // The product name in small print only (plan 202): the department's own
    // heading stays the hero. pdfmake has no logical alignment, so 'right' is
    // the end edge of this left-to-right sheet. It must fit the 14 pt bottom
    // margin with the Droid font's tall line, or pdfmake silently drops it
    // (a 4 pt top margin did; pdf-layout.test.ts reads it back on every page).
    footer: { text: `Made with ${PRODUCT_NAME}`, fontSize: 6, color: PDF_FILLS.draftLabel, alignment: 'right', margin: [12, 2, 12, 0] },
    info: { creator: PRODUCT_NAME, producer: PRODUCT_NAME },
  };
}

/** Renders and downloads the PDF. pdfmake and the fonts load only here. */
export async function exportPdf(model: ExportModel): Promise<void> {
  const pdfMake = await loadPdfMake();
  await pdfMake.createPdf(buildPdfDefinition(model)).download(modelFileName(model, 'pdf'));
}
