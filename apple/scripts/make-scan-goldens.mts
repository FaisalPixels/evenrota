// Plan 208: invented measured boxes. No images or OCR bytes in the app core.
import { readFileSync, writeFileSync } from 'node:fs';
import { rotasFromPages, type PdfPage } from '../../apps/web/src/import/rota/pdf';
import type { TextItem } from '../../apps/web/src/import/rota/pdfGrid';
import { runImport } from '../core/import';
import { runSetup } from '../core/setup';
import { emptyState } from '../../apps/web/src/state/factory';
import assert from 'node:assert/strict';
const H = 6.6;

function item(text: string, x: number, y: number, width: number, height = H): TextItem {
  return { text, x, y, width, height };
}

const CONSULTANTS = ['Adnan', 'Bilal', 'Caron', 'Dalia', 'Ehsan', 'Fajer'];
const ASSISTANTS = ['Ghalib', 'Huda', 'Iqbal', 'Jaleela', 'Kamla', 'Luwai'];
const SENIORS = ['Marwan', 'Nadera', 'Qusai', 'Pedar', 'Rakan', 'Saham'];
const WARD = ['Tariq', 'Waleed', 'Yasir', 'Zahra', 'Basel', 'Dania'];
const ER = ['Amani', 'Fahed', 'Haifa', 'Musab', 'Nabil', 'Riyad'];

function juneItems(): TextItem[] {
  const items: TextItem[] = [
    item('1st revise', 11.5, 16.3, 28.4),
    item('DAMMAM TEST NETWORK', 335.3, 16.6, 121.3, 8.4),
    item('04/06/2026', 11.5, 24.5, 33.3),
    item('GENERAL SURGERY ROTA', 344, 27.1, 111.1, 8.4),
    item('JUNE 2026', 376.4, 37.7, 39.4, 8.4),
    // The three-line header: contact headers and "Assitant" above the
    // Date/Day line, the second "Consultant" and the section labels below.
    item('NAME', 477.1, 56.9, 19),
    item('MOBILE', 521.5, 56.9, 24.9),
    item('NAME', 571.6, 56.9, 19),
    item('MOBILE', 616.1, 56.9, 24.9),
    item('NAME', 666.2, 56.9, 19),
    item('MOBILE', 710.6, 56.9, 24.9),
    item('Assitant', 171.5, 58.8, 23.5),
    // Excel merge artifacts: whitespace with huge widths must not fuse cells.
    item('', 32.4, 62.9, 0),
    item(' ', 46.4, 62.9, 37.3),
    item(' ', 95.4, 62.9, 178.1),
    item('Date', 32.4, 62.9, 14),
    item('Day', 83.6, 62.9, 11.8),
    item('Consultant', 121, 62.9, 31.7),
    item('Senior', 227.8, 62.9, 19.1),
    item('Jonior ward', 273.5, 62.9, 34),
    item('Jonior ER', 323.3, 62.9, 29),
    item('PHC', 378.1, 62.9, 14),
    item('PHC Resident', 411.4, 62.9, 42),
    item('Consultant', 168.3, 67, 31.7),
    item('CONSULTANT', 487.9, 69.4, 44.9),
    item('SPECIALISTS', 630.8, 69.4, 42.6),
  ];
  for (let day = 1; day <= 30; day++) {
    const y = 84.6 + (day - 1) * 13;
    const names = day === 30 ? 4.2 : 0.1; // the real file's last day sits low
    items.push(
      item(`${day}-Jun-26`, 24, y, 31.5),
      item('Friday', 76.6, y, 26.6),
      item(CONSULTANTS[day % CONSULTANTS.length]!, 127.7, y + names, 18.3),
      item(ASSISTANTS[day % ASSISTANTS.length]!, 177.3, y + names, 13.7),
      item(SENIORS[day % SENIORS.length]!, 224.8, y + names, 25.1),
      item(WARD[day % WARD.length]!, 281.8, y + names, 17.6),
      item(ER[day % ER.length]!, 330.1, y + names, 15.5),
    );
    if ([1, 3, 8, 19, 22].includes(day)) {
      items.push(
        item('Dr. Testar', 473.5, y + 0.1, 26.2),
        item('0500000001', 517.5, y + 0.1, 33.4),
        item('Dr. Testee', 562.1, y + 0.1, 38),
        item('0500000002', 612.1, y + 0.1, 33.4),
      );
    }
  }
  // Side tables below the last day: the Units distribution break, the Units
  // header (same pitch as the date rows), three unit rows — one with a
  // single-item slash cell, one with a wrapped junior cell continuing on the
  // next line.
  const unitsHeaderY = 487.6;
  items.push(
    item('Team', 577.5, 463, 20),
    item('Units distribution', 577.5, 474.8, 54.6),
    item('Units', 479.1, unitsHeaderY, 14.9),
    item('Attending', 518.1, unitsHeaderY, 31.7),
    item('A.Consultant', 562.3, unitsHeaderY, 37.9),
    item('Senior', 618.9, unitsHeaderY, 19.1),
    item('Junior', 690.5, unitsHeaderY, 18),
    item('Ward A', 478, 500.6, 17.1),
    item('Rakan', 522, 500.6, 18.9),
    item('Saham', 565.4, 500.6, 31.5),
    item('Basel', 619.1, 500.6, 18.9),
    item('Dania / Fajer', 675.5, 500.6, 48),
    item('Ward B', 478, 513.6, 17.1),
    item('Nadera', 522, 513.6, 18.9),
    item('Marwan', 565.4, 513.6, 31.5),
    item('Qusai', 619.1, 513.6, 18.9),
    item('F. Test /', 670.9, 513.6, 56.8),
    item('Jawad', 687.6, 521.6, 23.9), // the continuation, 8 pt below, centred like its column
    item('PHC W', 478, 528.6, 17.1),
    item('Pedar', 522, 528.6, 18.9),
    item('Huda', 565.4, 528.6, 31.5),
    item('Ehsan', 619.1, 528.6, 18.9),
    item('Jaleela', 691, 528.6, 15.5),
    // Signature pairs trail after a blank gap: two names at 560, their
    // titles at 569 — left pair and right pair share the y lines.
    item('Dr. Alpha Beta', 11.5, 560, 58.6, 7.2),
    item('Dr. Gamma', 723.1, 560, 57.4, 7.2),
    item('Head of Surgery', 11.5, 569, 84.3, 7.2),
    item('Executive Director', 638.7, 569, 141.7, 7.2),
  );
  return items;
}


const grades = [{ name: 'Attending', isResident: false }, { name: 'Senior Resident', isResident: true }, { name: 'Junior Resident', isResident: true }];
const page = (items: TextItem[]): PdfPage => ({ items, width: 792, height: 612 });
const simple = (days: string[], header = true, markers = false): PdfPage => page([
  ...(header ? [item('Date', 32, 63, 14), item('Day', 84, 63, 12), item('Consultant', 121, 63, 32)] : []),
  ...days.flatMap((date, i) => [item(date, 24, 85 + i * 13, 32), item('Monday', 77, 85 + i * 13, 27), item(markers ? (i % 2 ? '-' : 'لا يوجد') : 'ليلى', 127, 85 + i * 13, 20)]),
]);
const cases = [
  { name: 'june-geometry', pages: [page(juneItems())] },
  { name: 'continuation', pages: [simple(['1-Jun-26','2-Jun-26']), simple(['2-Jun-26','3-Jun-26'], false)] },
  { name: 'same-month-repeat', pages: [simple(['1-Jun-26','2-Jun-26']), simple(['2-Jun-26','3-Jun-26'])] },
  { name: 'two-month-arabic', pages: [simple(['١-Jun-26','۲-Jun-26', ...Array.from({length: 7}, (_,i) => `${i+3}-Jun-26`), ...Array.from({length: 8}, (_,i) => `${i+1}-Jul-26`)])] },
  { name: 'markers', pages: [simple(['١-Jun-26','۲-Jun-26'], true, true)] },
  { name: 'orphan-and-stray', pages: [page([item('Unplaced invented cover', 50, 20, 100)]), page([...simple(['1-Jun-26']).items, item('stray', 130, 520, 20)])] },
];
const NOW = '2026-05-20T09:30:00.000Z';
let counter = 0;
const setup = async (kind: Parameters<typeof runSetup>[0], payload: object) => {
  const reply = await runSetup(kind, { ...payload, deps: { ids: Array.from({ length: 300 }, (_, i) => `id-${counter+i+1}`), today: '2026-05-20', now: NOW } });
  counter += reply.idsUsed; return reply.value;
};
let state: any = emptyState();
const record = await setup('newDepartmentRecord', { name: 'Scan Golden Dept', presetId: 'generic' });
state = await setup('addDepartment', { state, record });
state = await setup('addGrade', { state, departmentId: state.activeDepartmentId, input: { name: 'Attending' } });
state = await setup('setUnitLabel', { state, departmentId: state.activeDepartmentId, input: { unitLabel: 'Team' } });
const initialState = JSON.stringify(state);
const department = state.departments[0].department;
const results = [];
for (const test of cases) {
  const rotas = rotasFromPages(test.pages, grades);
  const reply = await runImport('readRotaBoxes', { pages: test.pages, grades });
  assert.equal(JSON.stringify(reply.value), JSON.stringify(rotas));
  const files = (await runImport('rotaFilesInit', { sources: [{ kind: 'pdf', fileName: test.name, rotas }], department, existingMonths: [] })).value as any;
  const review = (await runImport('reviewInit', { files: files.files, department, presetId: 'generic' })).value as any;
  const helpers = (await runImport('reviewHelpers', { state: review, department, presetId: 'generic' })).value;
  results.push({ name: test.name, rotas: JSON.stringify(rotas), files, review, helpers });
}
assert.equal(JSON.parse(results[0]!.rotas)[0].rows.length, 30);
assert.equal(JSON.parse(results[0]!.rotas)[0].signatures.length, 2);
assert.equal(JSON.parse(results[0]!.rotas)[0].units.length, 3);
assert.ok(JSON.parse(results[2]!.rotas)[0].warnings.some((s: string) => s.includes('repeat')));
assert.equal(JSON.parse(results[3]!.rotas)[0].extraMonth.month, '2026-07');
assert.deepEqual(results[3]!.review.people.map((p: any) => p.name), ['ليلى']);
assert.equal(results[4]!.review.people.length, 0);
assert.equal(JSON.parse(results[5]!.rotas)[0].warnings.length, 2);
// Grades must materially affect the Units classification. This is the oracle
// for the Swift call-site mutation (omit grades) to fail on the device.
assert.notEqual(JSON.stringify(rotasFromPages(cases[0]!.pages)), results[0]!.rotas);
for (const [name, data] of [['scan-script.json', { initialState, grades, cases }], ['scan-goldens.json', { results }]] as const) {
  const path = `apple/EvenrotaTests/Fixtures/${name}`;
  const text = JSON.stringify(data, null, 1) + '\n';
  if (process.argv.includes('--check')) { assert.equal(readFileSync(path, 'utf8'), text, `${path} stale`); }
  else writeFileSync(path, text);
}
console.log(`scan goldens: ${cases.length} cases, boxes / files / review / helpers`);
