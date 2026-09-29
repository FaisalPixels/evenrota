// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument, rgb } from 'pdf-lib';
import * as legacyPdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ISODate } from '@rota/engine';
import { monthDates } from '@rota/engine';
import { applyRotaImport, type ImportPlan } from './apply';
import { readRotaPdf, ScannedPdfError, type PdfjsModule } from './pdf';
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
