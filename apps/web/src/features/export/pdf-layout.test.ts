import { execFileSync } from 'node:child_process';
import { looksLikeDateCell, parseRotaGrid } from '../../import/rota/parse';
import { itemsToGrid } from '../../import/rota/pdfGrid';
import { t } from '../../i18n';
import { describe, expect, it } from 'vitest';
import type { Call } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import { buildExportModel } from './model';
import { buildPdfDefinition, loadPdfMake } from './pdf';
import { department } from './test-fixtures';

/** Renders the month through the real pdfmake + vendored-font path. */
async function renderPdf(record: DepartmentRecord): Promise<Uint8Array> {
  const pdfMake = await loadPdfMake();
  const buffer = await pdfMake.createPdf(buildPdfDefinition(buildExportModel(record, '2026-05'))).getBuffer();
  return new Uint8Array(buffer as unknown as ArrayBuffer);
}

/** The rendered pages and text items, read back with PDF.js as a reader would. */
async function readBack(bytes: Uint8Array): Promise<{ pages: number; strings: string[]; byPage: string[][]; info: Record<string, unknown> }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(0), useSystemFonts: false }).promise;
  const strings: string[] = [];
  const byPage: string[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    const page: string[] = [];
    for (const item of content.items) if ('str' in item && item.str.trim()) page.push(item.str);
    byPage.push(page);
    strings.push(...page);
  }
  const { info } = await doc.getMetadata();
  return { pages: doc.numPages, strings, byPage, info: info as Record<string, unknown> };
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

/** "Made with Evenrota" in small print (plan 202), read back from the rendered file. */
describe('PDF small print', () => {
  /** Twenty one-consultant Units make the Units table run onto a second page. */
  function twoPageMonth(): DepartmentRecord {
    const record = department((r) => {
      for (let i = 0; i < 20; i++) {
        r.department.units.push({ id: `u${i}`, name: `Unit ${i + 1}` });
        r.department.doctors.push({ id: `c${i}`, name: `Dr. Invented ${i + 1}`, gradeId: r.department.grades[0]!.id, unitId: `u${i}` });
      }
    });
    return record;
  }

  it('prints the footer on every page of a two-page export, and sets the creator', async () => {
    const { pages, byPage, info } = await readBack(await renderPdf(twoPageMonth()));
    expect(pages).toBe(2);
    for (const page of byPage) expect(page.filter((text) => text === 'Made with Evenrota')).toHaveLength(1);
    expect(info['Creator']).toBe('Evenrota');
    expect(info['Producer']).toBe('Evenrota');
  });

  it('renders an Arabic heading with both digit families, and the footer, in the vendored font (gate b)', async () => {
    const record = department((r) => {
      r.exportLayout.organisation = '\u0634\u0628\u0643\u0629 \u0661\u0662\u0663';
      r.exportLayout.title = '\u062c\u062f\u0648\u0644 \u06f2\u06f0\u06f2\u06f6';
    });
    const { pages, strings } = await readBack(await renderPdf(record));
    expect(pages).toBe(1);
    // Both digit families reach the page (their order within an Arabic run
    // is bidi.ts's business, unchanged here and verified by the Arabic plan).
    const joined = strings.join(' ');
    for (const digit of ['\u0661', '\u0662', '\u0663', '\u06f2', '\u06f0', '\u06f6']) expect(joined).toContain(digit);
    expect(joined).toContain('\u0634\u0628\u0643\u0629');
    expect(joined).toContain('\u062c\u062f\u0648\u0644');
    expect(strings).toContain('Made with Evenrota');
  });
});

it('round-trips paginated teams and wrapped full names through real pdf.js, review and application', async () => {
  const { readRotaPdf } = await import('../../import/rota/pdf');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { collectPeople } = await import('../../import/rota/identity');
  const { applyRotaImport } = await import('../../import/rota/apply');
  const { monthDates } = await import('@rota/engine');
  const r = newDepartmentRecord('Staffing PDF', 'generic');
  r.exportLayout.title = 'STAFFING ROTA';
  r.department.slots = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, name: `Junior ${i + 1}`, gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 8 } }, ...(i === 0 ? { count: { weekday: 3 } } : {}) }));
  const names = ['Alexandra Meridian Featherstone', 'Benedict Rowan Vandermeer', 'Cornelius Ocean Hallowell', 'Desmond Arthur Testperson', 'Eleanor Meadow Testperson', 'Felix River Testperson', 'Grace Valley Testperson', 'Helen Aspen Testperson', 'Iris Grove Testperson', 'James Cedar Testperson'];
  r.department.doctors = names.map((name, i) => ({ id: `d${i}`, name, gradeId: 'junior' }));
  const calls: Call[] = monthDates('2026-05').flatMap((date, day) => r.department.slots.flatMap((slot, i) => (i === 0 ? day % 2 ? ['d0'] : ['d0', 'd1', 'd2'] : [`d${i + 2}`]).map(doctorId => ({ date, slotId: slot.id, doctorId }))));
  r.months['2026-05'] = { month: '2026-05', draft: calls, pinned: [], revisions: [] };
  const bytes = await renderPdf(r);
  const read = await readBack(bytes);
  expect(read.pages).toBeGreaterThan(1);
  expect(read.strings.join(' ')).not.toContain('…');
  const file = { arrayBuffer: async () => bytes.slice().buffer } as File;
  const rotas = await readRotaPdf(file, pdfjs as unknown as import('../../import/rota/pdf').PdfjsModule, r.department.grades);
  expect(rotas).toHaveLength(1);
  const rota = { ...rotas[0]!, nameModes: r.department.slots.map(() => 'list' as const) };
  expect(rota.rows).toHaveLength(31);
  const people = collectPeople([rota]);
  expect(people.filter(p => p.appearances > 0).map(p => p.name).sort()).toEqual(names.slice().sort());
  const slots = r.department.slots.map((slot, i) => ({ include: true, name: slot.name, gradeId: 'junior', gradeHint: rota.slotColumns[i]!.gradeHint, hours: slot.hours, count: slot.count, nameMode: 'list' as const }));
  const warnings: string[] = [];
  const result = applyRotaImport(r, { slots, people: people.map(p => ({ ...p, gradeId: 'junior' })), units: [], firstMonth: '2026-06', months: [{ month: '2026-05', fileName: 'team.pdf', rows: rota.rows, replaceExisting: true, slotChoices: slots.map((slot, col) => ({ col, slot })) }] }, warnings);
  expect(warnings).toEqual([]);
  const keys = (values: Call[]) => values.map(c => `${c.date}|${c.slotId}|${c.doctorId}`).sort();
  expect(keys(result.months['2026-05']!.draft)).toEqual(keys(calls));
});

// The pre-215b parser is read from the immutable BASE, never a mutable golden.
it('deep-compares count-one export → pdf.js → parse against BASE behaviour', async () => {
  const source = execFileSync('git', ['show', '9ea8548fb57070d69c8d3964f8a0e15cc1963047:apps/web/src/import/rota/pdfGrid.ts'], { encoding: 'utf8' });
  const code = execFileSync(process.execPath, ['--input-type=module', '-e', "import { readFileSync } from 'node:fs'; import { transformSync } from 'esbuild'; process.stdout.write(transformSync(readFileSync(0, 'utf8'), { loader: 'ts', format: 'cjs' }).code)"], { input: source, encoding: 'utf8' });
  const baseline = { exports: {} as { itemsToGrid: typeof itemsToGrid } };
  new Function('require', 'module', 'exports', code)(() => ({ looksLikeDateCell }), baseline, baseline.exports);
  const { readPdfText, readRotaPdf } = await import('../../import/rota/pdf');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  for (const record of [department(), longNameMonth(5), longNameMonth(8)]) {
    const bytes = await renderPdf(record);
    const lib = pdfjs as unknown as import('../../import/rota/pdf').PdfjsModule;
    const { pages } = await readPdfText(bytes.slice().buffer as ArrayBuffer, lib);
    expect(pages).toHaveLength(1);
    const page = pages[0]!;
    const old = baseline.exports.itemsToGrid(page.items, page.width);
    const current = itemsToGrid(page.items, page.width);
    // layout may carry additional geometry; every reconstructed input stays exact.
    expect({ ...current, layout: undefined }).toEqual({ ...old, layout: undefined });
    const parsed = parseRotaGrid(old.grid, { top: old.top, bottom: old.bottom }, record.department.grades);
    const expected = { ...parsed, warnings: [...parsed.warnings, ...(old.unplaced ? [old.unplaced === 1 ? t('importRota.warning.pageUnplacedOne', { page: 1 }) : t('importRota.warning.pageUnplaced', { page: 1, n: old.unplaced })] : [])], pages: [1] };
    expect(await readRotaPdf({ arrayBuffer: async () => bytes.slice().buffer } as File, lib, record.department.grades)).toEqual([expected]);
  }
});
