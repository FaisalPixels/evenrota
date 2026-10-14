// Use the app core readRotaBoxes kind, including the shared multi-page loop.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import type { PdfRota } from '../../apps/web/src/import/rota/pdf';
import type { DepartmentRecord } from '../../apps/web/src/state/types';
import type { ReviewFile, ReviewPerson, ReviewState, UnitTableName } from '../../apps/web/src/features/import-rota/review';
import type { MergeSuggestion } from '../../apps/web/src/import/rota/identity';
const pages = JSON.parse(readFileSync(process.argv[2]!, 'utf8'));
assert.equal(pages.length, 1, "one invented scan page");
type CoreReply = { ok: boolean; result?: string; error?: string };
let reply: CoreReply | undefined;
const worker = {
  addEventListener: () => {}, // pdf.js worker setup; PDF reading is not invoked here.
  location: { href: pathToFileURL(resolve('apple/.build-out/core/core.js')).href },
  postMessage: (value: typeof reply) => { reply = value; },
  onmessage: undefined as unknown as (event: { data: unknown }) => Promise<void>,
};
Object.assign(globalThis, worker, { self: globalThis });
await import(worker.location.href);
let id = 0;
async function core<T>(kind: string, payload: unknown): Promise<T> {
  reply = undefined;
  await (globalThis as unknown as typeof worker).onmessage({ data: {
    id: ++id, kind, payload: JSON.stringify(payload),
  } });
  const response = reply as CoreReply | undefined;
  assert.ok(response?.ok, response?.error ?? `no core reply for ${kind}`);
  return JSON.parse(response.result!).value as T;
}
const ui = process.argv.includes('--ui');
const record = ui ? await core<DepartmentRecord>('sampleDepartmentRecord', {
  deps: { ids: ['invented-scan-host-department'], today: '2026-05-20' },
}) : undefined;
const before = JSON.stringify(record);
const rotas = await core<PdfRota[]>('readRotaBoxes', { pages, grades: record?.department.grades ?? [] });
assert.equal(rotas.length, 1);
const rota = rotas[0];
if (ui) {
  console.log(`V5 host app-core UI parse: ${JSON.stringify(rota)}`);
  assert.equal(rota.month, '2026-04');
  assert.equal(rota.rows.length, 4);
  assert.equal(rota.slotColumns.length, 3);
  assert.equal(rota.units.length, 1, 'recorded UI page must parse its Unit');
  assert.deepEqual(rota.units.map(unit => ({
    name: unit.unit, consultant: unit.consultant, juniors: unit.juniors,
  })), [{ name: 'Unit 1', consultant: 'Dahban', juniors: ['Fawwaz', 'Talal'] }]);
  for (const name of ['Dahban', 'Hatal', 'Fawwaz', 'Zumar', 'Fawaz', 'Talal']) {
    assert.ok(JSON.stringify(rota).includes(name), `recorded UI page must retain ${name}`);
  }
  assert.ok(record);
  const department = record.department;
  const presetId = record.presetId;
  const consultantGrade = department.grades.find(grade => grade.name === 'Consultant');
  assert.ok(consultantGrade);
  type Helpers = { unmatched: UnitTableName[]; merges: MergeSuggestion[]; people: ReviewPerson[] };
  for (const fileName of ['Photo - IMG_0001', 'evenrota-uitest-scan.pdf (scan)']) {
    const files = await core<{ files: ReviewFile[] }>('rotaFilesInit', {
      sources: [{ kind: 'pdf', fileName, rotas }], department, existingMonths: [],
    });
    assert.equal(files.files.length, 1);
    let review = await core<ReviewState>('reviewInit', { files: files.files, department, presetId });
    // Mirror the unchanged walk's Slot grade, doctor merge and doctor grade
    // before asking the actual core helper for its Units-stage controls.
    review.slotChoices = review.slotChoices.map(slot => slot.header === 'Consultant'
      ? { ...slot, gradeId: consultantGrade.id } : slot);
    let helpers = await core<Helpers>('reviewHelpers', { state: review, department, presetId });
    review.people = helpers.people;
    helpers = await core<Helpers>('reviewHelpers', { state: review, department, presetId });
    assert.ok(helpers.merges.some(merge => merge.merge === 'junior:fawaz' && merge.keep === 'junior:fawwaz'));
    review = { ...review, people: review.people.map(person => ({
      ...person,
      ...(person.key === 'junior:fawaz' ? { mergedIntoKey: 'junior:fawwaz' } : {}),
      ...(person.key === 'consultant:dahban' ? { gradeId: consultantGrade.id } : {}),
    })) };
    helpers = await core<Helpers>('reviewHelpers', { state: review, department, presetId });
    assert.deepEqual(helpers.unmatched, [{ key: 'junior:talal', name: 'Talal', hint: 'junior', units: ['Unit 1'] }]);
    assert.ok(review.people.some(person => person.key === 'junior:fawwaz' && person.mergedIntoKey === undefined));
    assert.equal(review.firstMonth, '2026-05');
    assert.equal(JSON.stringify(record), before, 'recognition and review must not mutate the sample record');
    console.log(`V5 recorded UI review PASS: TZ=${process.env.TZ}, source=${fileName}, month=2026-04, units=1, unmatched=junior:talal, mapping target=junior:fawwaz`);
  }
} else {
  assert.equal(rota.month, '2026-06');
  assert.ok(rota.rows.length >= 28, `expected >=28 dated rows, got ${rota.rows.length}`);
}
assert.ok(rota.slotColumns.length >= 1);
console.log(`host app-core parse: month=${rota.month}, datedRows=${rota.rows.length}, slots=${rota.slotColumns.length}`);
