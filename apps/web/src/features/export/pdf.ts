/**
 * The PDF export (plan 012): the department's own landscape sheet as a
 * one-page A4 document. `buildPdfDefinition` is pure and testable; only
 * `exportPdf` loads pdfmake and the vendored Droid Naskh+Serif faces —
 * lazily, from local bytes, never from a CDN, and with pdfmake's own
 * default-font payload left out of the bundle entirely.
 */
import type { Content, TCreatedPdf, TDocumentDefinitions } from 'pdfmake/interfaces';
import { modelFileName, type ExportModel } from './model';

/** The sheet's colours: weekend shading and a holiday tint. */
const WEEKEND_FILL = '#eceff3';
const HOLIDAY_FILL = '#fdf3e3';
const HEADER_FILL = '#d9dee5';
const GRID_LINE = '#9aa2ad';
/** Beyond six Slots the text drops to the 6 pt minimum, or nothing fits. */
export const MIN_FONT_SIZE = 6;
export const BODY_FONT_SIZE = 7;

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

/** The month table: Date / Day (holiday name after the day) / one column per Slot. */
function monthTable(model: ExportModel, fontSize: number): Content {
  // Column widths from the Droid metrics at 6 pt: "31-May-26" is 29.4 pt,
  // "Wednesday" 32.9 pt at 5 pt, and the widest realistic name must stay on
  // one line or the 31-day table cannot hold one page.
  const widths: (number | string)[] = [36, 36, ...model.slotNames.map(() => '*')];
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
          ...model.slotNames.map((name) => ({ text: name, bold: true, fill: HEADER_FILL })),
        ],
        ...model.rows.map((row) => {
          const fill = row.holiday ? HOLIDAY_FILL : row.weekend ? WEEKEND_FILL : undefined;
          // The holiday name takes its own line: an inline "Wednesday — Eid
          // Al Adha" wraps to three lines and blows the one-page budget.
          const dayCell: Content = row.holiday
            ? { stack: [{ text: row.day, fontSize: fontSize - 1 }, { text: row.holiday, fontSize: fontSize - 1, italics: true }] }
            : { text: row.day, fontSize: fontSize - 1 };
          return [
            { text: row.dateLabel, fill },
            { ...dayCell, fill },
            ...row.cells.map((name) => ({ text: name || ' ', fill })),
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

/** One contact table per Grade, in Grade order: heading row, then names. */
function contactTables(model: ExportModel, fontSize: number): Content[] {
  return model.contacts.flatMap((group) => [
    {
      layout: GRID_LAYOUT,
      table: {
        widths: ['*'],
        body: [
          [{ text: group.heading, bold: true, fill: HEADER_FILL }],
          ...group.people.map((person) => [{ text: person.name }]),
        ],
      },
      fontSize,
      lineHeight: 1,
      margin: [0, 0, 0, 4],
    } as Content,
  ]);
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
  return {
    layout: GRID_LAYOUT,
    table: {
      widths: [70, ...model.units.header.slice(1).map(() => '*')],
      headerRows: 1,
      body: [
        model.units.header.map((heading) => ({ text: heading, bold: true, fill: HEADER_FILL })),
        ...model.units.rows.map((row) => row.map((cell) => ({ text: cell || ' ' }))),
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
    { text: signature.name, bold: true },
    { text: signature.title },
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
  const columns = contactColumns(model);
  return columns === 1 ? ['80%', '20%'] : columns === 2 ? ['75%', '25%'] : ['70%', '30%'];
}

/**
 * The pure sheet definition: A4 landscape, one page — revision label and
 * date at the left, the three title lines centred, the month table with
 * the contact rail beside it, the Units distribution full width below
 * (the right rail cannot spare eight Grade columns next to eight Slot
 * columns at the 6 pt minimum), signatures at the bottom, and a light
 * DRAFT watermark for an unpublished month.
 */
export function buildPdfDefinition(model: ExportModel): TDocumentDefinitions {
  const fontSize = tableFontSize(model.slotNames.length);
  const revisionBlock: Content = model.draft
    ? { text: 'DRAFT', bold: true, fontSize: 10, color: '#8a8a8a' }
    : { stack: [{ text: model.revisionLabel ?? '', bold: true }, { text: model.revisionDate ?? '' }] };
  const content: Content[] = [
    {
      // Header: revision left, the three title lines centre, nothing right.
      table: { widths: ['*', 'auto', '*'], body: [[revisionBlock, {
        stack: [
          { text: model.organisation, bold: true, fontSize: 9, lineHeight: 0.85 },
          { text: model.title, bold: true, fontSize: 12, lineHeight: 0.85 },
          { text: model.monthTitle, bold: true, fontSize: 9, lineHeight: 0.85 },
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
  // The Units distribution sits below the month table, still on the one page.
  if (model.units.rows.length > 0) content.push(unitsTable(model, fontSize));
  content.push(signatureRow(model));
  return {
    defaultStyle: { font: FONT_FAMILY, fontSize, lineHeight: 1 },
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [12, 14, 12, 14],
    ...(model.draft ? { watermark: { text: 'DRAFT', color: '#c8c8c8', opacity: 0.25, bold: true, font: FONT_FAMILY } } : {}),
    content,
  };
}

/** Renders and downloads the PDF. pdfmake and the fonts load only here. */
export async function exportPdf(model: ExportModel): Promise<void> {
  const pdfMake = await loadPdfMake();
  await pdfMake.createPdf(buildPdfDefinition(model)).download(modelFileName(model, 'pdf'));
}
