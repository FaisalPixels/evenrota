import { describe, expect, it } from 'vitest';
import type { Call } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import { buildExportModel } from './model';
import { buildPdfDefinition, loadPdfMake } from './pdf';

/** Renders the month through the real pdfmake + vendored-font path. */
async function renderPdf(record: DepartmentRecord): Promise<Uint8Array> {
  const pdfMake = await loadPdfMake();
  const buffer = await pdfMake.createPdf(buildPdfDefinition(buildExportModel(record, '2026-05'))).getBuffer();
  return new Uint8Array(buffer as unknown as ArrayBuffer);
}

/** The rendered pages and text items, read back with PDF.js as a reader would. */
async function readBack(bytes: Uint8Array): Promise<{ pages: number; strings: string[] }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(0), useSystemFonts: false }).promise;
  const strings: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    for (const item of content.items) if ('str' in item && item.str.trim()) strings.push(item.str);
  }
  return { pages: doc.numPages, strings };
}

const LONG_NAMES = ['Maximilian Wolfgang Featherstone', 'Cornelius Vandermeer Thorne', 'Desmond Hallowell Brack'];

/** 31 days × `slotCount` Slots, every cell one of three invented three-part names. */
function longNameMonth(slotCount: number): DepartmentRecord {
  const record = newDepartmentRecord('Long Names', 'saudi-scfhs');
  record.exportLayout = { organisation: 'TEST HEALTH NETWORK', title: 'GENERAL SURGERY ROTA', signatures: [{ name: 'Signer', title: 'Chairman' }], includePhonesInHtml: false };
  const slots = Array.from({ length: slotCount }, (_, i) => ({ id: `s${i}`, name: `Slot ${i + 1}`, gradeIds: [], hours: { weekday: { start: '16:00', hours: 15 } } }));
  record.department.slots.push(...slots);
  LONG_NAMES.forEach((name, i) => record.department.doctors.push({ id: `d${i}`, name, gradeId: record.department.grades[0]!.id }));
  const calls: Call[] = [];
  for (let day = 1; day <= 31; day++) {
    slots.forEach((slot, i) => calls.push({ date: `2026-05-${String(day).padStart(2, '0')}` as Call['date'], slotId: slot.id, doctorId: `d${(day + i) % 3}` }));
  }
  record.months['2026-05'] = { month: '2026-05', draft: calls, pinned: [], revisions: [{ number: 1, publishedAt: '2026-05-04T12:00:00', calls, changes: [] }] };
  return record;
}

describe('PDF layout with long names', () => {
  // Each name appears once in the contact rail; the month table holds the
  // rest (31 days × the Slots, the three names in turn).
  const count = (strings: string[], match: (text: string) => boolean): number => strings.filter(match).length;

  it('keeps 31 days × 8 Slots of three-part names on one landscape page', async () => {
    const { pages, strings } = await readBack(await renderPdf(longNameMonth(8)));
    expect(pages).toBe(1);
    // Shrunk to fit their column on one line, never wrapped: the two that fit
    // at the floor size stay whole; the longest, which does not, is cut.
    expect(count(strings, (text) => text === 'Cornelius Vandermeer Thorne')).toBeGreaterThan(70);
    expect(count(strings, (text) => text === 'Desmond Hallowell Brack')).toBeGreaterThan(70);
    expect(count(strings, (text) => text.startsWith('Maximilian Wolfgang Feath') && text.endsWith('\u2026'))).toBeGreaterThan(70);
  });

  it('keeps 31 days × 5 Slots of three-part names on one page, every name whole', async () => {
    const { pages, strings } = await readBack(await renderPdf(longNameMonth(5)));
    expect(pages).toBe(1);
    for (const name of LONG_NAMES) expect(count(strings, (text) => text === name)).toBeGreaterThan(50);
    expect(strings.some((text) => text.includes('\u2026'))).toBe(false);
  });

  it('keeps 31 days × 10 Slots of three-part names on one page', async () => {
    const { pages } = await readBack(await renderPdf(longNameMonth(10)));
    expect(pages).toBe(1);
  });
});

describe('PDF Arabic names', () => {
  it('prints a two-word Arabic name with its words in reading order', async () => {
    const record = longNameMonth(2);
    record.department.doctors[0]!.name = 'محمد علي';
    record.department.doctors[1]!.name = 'سامي';
    const { strings } = await readBack(await renderPdf(record));
    // PDF.js reads right-to-left runs back in logical order: the words must
    // come out as written, not swapped.
    const arabic = [...new Set(strings.filter((text) => /[\u0600-\u06FF]/.test(text)).map((text) => text.replace(/\s+/g, '')))];
    expect(arabic).toContain('سامي');
    expect(arabic).toContain('محمدعلي');
    expect(arabic).not.toContain('عليمحمد');
  });
});
