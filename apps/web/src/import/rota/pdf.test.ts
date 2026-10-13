// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as legacyPdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ISODate } from '@rota/engine';
import { monthDates } from '@rota/engine';
import { applyRotaImport, type ImportPlan } from './apply';
import { readRotaPdf, readPdfText, rotasFromPages, ScannedPdfError, type PdfjsModule } from './pdf';
import { newDepartmentRecord } from '../../state/factory';
import { makeRotaPdf } from '../../../e2e/fixtures/make-rota-pdf';

/**
 * Node reader tests (plan 008 Step 3): the browser adapter lives only in
 * `pdfjsBrowser.ts`, which Node never loads — these pass the legacy build.
 */
const legacy = legacyPdfjs as unknown as PdfjsModule;

async function rotaFile(): Promise<File> {
  return new File([await makeRotaPdf()], 'june-2026.pdf', { type: 'application/pdf' });
}

describe('readRotaPdf', () => {
  it('parses the generated PDF: offset row, merged header, revision, signatures', async () => {
    const rotas = await readRotaPdf(await rotaFile(), legacy);
    expect(rotas).toHaveLength(1);
    const rota = rotas[0]!;
    expect(rota.month).toBe('2026-06');
    expect(rota.rows.map((row) => row.date)).toEqual(monthDates('2026-06').slice(0, 5) as ISODate[]);
    // The last day's names are drawn 4.2 pt below its date and still land;
    // the unused PHC columns trail as nulls.
    expect(rota.rows[4]!.names).toEqual(['Ehsan', 'Kamla', 'Rakan', 'Basel', 'Nabil', null, null]);
    const assistant = rota.slotColumns.find((slot) => slot.header === 'Assitant Consultant');
    expect(assistant?.gradeHint).toBe('assistant');
    expect(rota.header.revisionLabel).toBe('1st revise');
    expect(rota.header.revisionDate).toBe('2026-06-03');
    expect(rota.signatures).toHaveLength(2);
    expect(rota.contacts).toHaveLength(4);
    expect(rota.units.map((unit) => unit.unit)).toEqual(['Ward A']);
    // Every piece of text on the page found its place.
    expect(rota.warnings).toEqual([]);
    expect(rota.pages).toEqual([1]);
  });

  it('carries the parsed signatures and heading through the wizard\u2019s Confirm path', async () => {
    const rota = (await readRotaPdf(await rotaFile(), legacy))[0]!;
    // What the wizard's summary builds from the review choices (ImportRota
    // Wizard lines: heading from the parsed top lines, signatures flat-mapped
    // from every file when the box is ticked).
    const plan: ImportPlan = {
      slots: rota.slotColumns
        .filter((slot) => !slot.empty)
        .map((slot, position) => ({
          col: position,
          include: true,
          name: slot.header,
          gradeHint: slot.gradeHint,
          hours: { weekday: { start: '16:00', hours: 15 } },
        })),
      people: [],
      units: [],
      months: [
        {
          month: rota.month!,
          fileName: 'june-2026.pdf',
          revisionLabel: rota.header.revisionLabel,
          revisionDate: rota.header.revisionDate,
          rows: rota.rows,
          slotChoices: [],
        },
      ],
      firstMonth: '2026-07',
      heading: { organisation: rota.header.organisation!, title: rota.header.title! },
      signatures: rota.signatures,
    };
    const applied = applyRotaImport(newDepartmentRecord('PDF Apply Test', 'saudi-scfhs'), plan);
    expect(applied.exportLayout?.signatures).toEqual([
      { name: 'Alpha Beta', title: 'Head of Surgery' },
      { name: 'Gamma', title: 'Executive Director' },
    ]);
    expect(applied.exportLayout?.organisation).toBe('DAMMAM TEST NETWORK');
    expect(applied.exportLayout?.title).toBe('GENERAL SURGERY ROTA');
  });

  it('rejects a textless PDF with the scan message instead of an empty import', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([842, 595]);
    page.drawRectangle({ x: 10, y: 10, width: 800, height: 500, color: rgb(0.9, 0.9, 0.9) });
    const file = new File([new Uint8Array(await doc.save())], 'scan.pdf', { type: 'application/pdf' });
    await expect(readRotaPdf(file, legacy)).rejects.toBeInstanceOf(ScannedPdfError);
  });
});

/**
 * A month table split over two A4-landscape pages (made-up names). Page 2
 * repeats the header row or not; `months` puts a different month on each
 * page; `cover` adds a text page with no table before them; `stray` adds a
 * note far below page 2's rows that belongs to no row.
 */
async function splitTablePdf(opts: { repeatHeader: boolean; months?: [string, string]; cover?: boolean; stray?: boolean; repeatDays?: boolean }): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const cols = [40, 90, 140, 200];
  type Page = ReturnType<typeof doc.addPage>;
  const draw = (page: Page, value: string, centre: number, y: number) =>
    page.drawText(value, { x: centre - font.widthOfTextAtSize(value, 8) / 2, y: 595 - y, size: 8, font, color: rgb(0, 0, 0) });
  const header = (page: Page) => ['Date', 'Day', 'Consultant', 'Senior'].forEach((word, i) => draw(page, word, cols[i]!, 60));
  if (opts.cover) draw(doc.addPage([842, 595]), 'Covering note for the April rota of the test department', 300, 100);
  const first = doc.addPage([842, 595]);
  draw(first, 'TEST SURGERY ROTA', 400, 30);
  header(first);
  const second = doc.addPage([842, 595]);
  if (opts.repeatHeader) header(second);
  const [monthA, monthB] = opts.months ?? ['Apr', 'Apr'];
  for (let day = 1; day <= 30; day++) {
    const page = day <= 15 ? first : second;
    const y = 80 + ((day - 1) % 15) * 14;
    const label = opts.repeatDays && day > 15 ? day - 15 : day;
    draw(page, `${label}-${day <= 15 ? monthA : monthB}-26`, cols[0]!, y);
    draw(page, 'Wednesday', cols[1]!, y);
    draw(page, day % 2 ? 'Aaaa' : 'Bbbb', cols[2]!, y);
    draw(page, 'Cccc', cols[3]!, y);
  }
  if (opts.stray) draw(second, 'Swaps go through the duty office', cols[2]!, 520);
  return new File([new Uint8Array(await doc.save())], 'april.pdf', { type: 'application/pdf' });
}

describe('readRotaPdf across pages', () => {
  it('continues a table onto a page without a header: all 30 days, one rota, no warning', async () => {
    const rotas = await readRotaPdf(await splitTablePdf({ repeatHeader: false }), legacy);
    expect(rotas).toHaveLength(1);
    expect(rotas[0]!.month).toBe('2026-04');
    expect(rotas[0]!.rows.map((row) => row.date)).toEqual(monthDates('2026-04'));
    expect(rotas[0]!.rows[29]!.names).toEqual(['Bbbb', 'Cccc']);
    expect(rotas[0]!.pages).toEqual([1, 2]);
    expect(rotas[0]!.warnings).toEqual([]);
  });

  it('merges a page that repeats the header into the same month', async () => {
    const rotas = await readRotaPdf(await splitTablePdf({ repeatHeader: true }), legacy);
    expect(rotas).toHaveLength(1);
    expect(rotas[0]!.rows).toHaveLength(30);
    expect(rotas[0]!.slotColumns.map((slot) => slot.header)).toEqual(['Consultant', 'Senior']);
    expect(rotas[0]!.header.title).toBe('TEST SURGERY ROTA');
  });

  it('keeps two months on two pages as two rotas', async () => {
    const rotas = await readRotaPdf(await splitTablePdf({ repeatHeader: true, months: ['Apr', 'May'] }), legacy);
    expect(rotas.map((rota) => `${rota.month}:${rota.rows.length}:${rota.pages.join('+')}`)).toEqual(['2026-04:15:1', '2026-05:15:2']);
  });

  it('reads a repeated date once, with a warning naming the page', async () => {
    const rotas = await readRotaPdf(await splitTablePdf({ repeatHeader: true, repeatDays: true }), legacy);
    expect(rotas).toHaveLength(1);
    expect(rotas[0]!.rows).toHaveLength(15);
    expect(rotas[0]!.warnings).toEqual(['Page 2: 15 dated rows repeat dates already read and were not imported again.']);
  });

  it('warns about a page whose text could not be placed', async () => {
    const withCover = await readRotaPdf(await splitTablePdf({ repeatHeader: false, cover: true }), legacy);
    expect(withCover[0]!.rows).toHaveLength(30);
    expect(withCover[0]!.warnings).toEqual(['Page 1 has no rota table and does not continue one; its text was not imported.']);

    const withStray = await readRotaPdf(await splitTablePdf({ repeatHeader: false, stray: true }), legacy);
    expect(withStray[0]!.rows).toHaveLength(30);
    expect(withStray[0]!.warnings).toEqual(['Page 2: 1 text item could not be placed in the table and was not imported.']);
  });
});

// Plan 208: call the pure page seam directly, independently of file reading.
describe('rotasFromPages', () => {
  it('continues a headerless second page on the first page layout', async () => {
    const { pages } = await readPdfText(await (await splitTablePdf({ repeatHeader: false })).arrayBuffer(), legacy);
    const rotas = rotasFromPages(pages);
    expect(rotas).toHaveLength(1);
    expect(rotas[0]!.rows.map(row => row.date)).toEqual(monthDates('2026-04'));
    expect(rotas[0]!.pages).toEqual([1, 2]);
    expect(rotas[0]!.warnings).toEqual([]);
  });
  it('merges same-month segments and keeps repeated-date warnings', async () => {
    const { pages } = await readPdfText(await (await splitTablePdf({ repeatHeader: true, repeatDays: true })).arrayBuffer(), legacy);
    const rotas = rotasFromPages(pages);
    expect(rotas).toHaveLength(1);
    expect(rotas[0]!.rows).toHaveLength(15);
    expect(rotas[0]!.warnings).toEqual(['Page 2: 15 dated rows repeat dates already read and were not imported again.']);
  });
  it('carries orphan notes before the first table to that rota', async () => {
    const { pages } = await readPdfText(await (await splitTablePdf({ repeatHeader: false, cover: true })).arrayBuffer(), legacy);
    const rotas = rotasFromPages(pages);
    expect(rotas[0]!.rows).toHaveLength(30);
    expect(rotas[0]!.pages).toEqual([2, 3]);
    expect(rotas[0]!.warnings).toEqual(['Page 1 has no rota table and does not continue one; its text was not imported.']);
  });
});
