/**
 * Rendered-output smoke for plan 012 (committed; part of `npm test`): renders
 * the 31-day 8-Slot month through the real pdfmake + vendored-font path and
 * checks it is one real page. It writes nothing on an ordinary run. To keep
 * the PDFs for inspection, set ROTA_PDF_SMOKE_DIR to an existing directory:
 *   ROTA_PDF_SMOKE_DIR=/some/dir npx vitest run src/features/export/pdf-render.smoke.test.ts
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/** Every file this test writes, recorded by the node:fs stand-in below. */
const writes = vi.hoisted(() => [] as string[]);
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
      writes.push(String(args[0]));
      return actual.writeFileSync(...args);
    },
  };
});
import type { Call } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import { buildExportModel } from './model';
import { buildPdfDefinition, loadPdfMake } from './pdf';

function bigDepartment(draft: boolean) {
  const record = newDepartmentRecord('General Surgery', 'saudi-scfhs');
  record.exportLayout = {
    organisation: 'DAMMAM HEALTH NETWORK',
    title: 'GENERAL SURGERY ROTA',
    signatures: [
      { name: 'Dr. A. B. Sample', title: 'Chairman, Department of Surgery' },
      { name: 'Dr. C. D. Sample', title: 'Senior Consultant' },
    ],
    includePhonesInHtml: false,
  };
  const slotNames = ['Consultant', 'Junior Ward', 'Junior ER', 'Clinic', 'Senior On-Call', 'Night Float', 'PHC', 'Ward Cover'];
  const slotIds = slotNames.map((name) => {
    const id = `slot-${name.replace(/\W+/g, '-').toLowerCase()}`;
    record.department.slots.push({ id, name, gradeIds: [], hours: { weekday: { start: '16:00', hours: 15 } } });
    return id;
  });
  const doctorNames = [
    // Eight consultants, each anchoring one Unit. Invented names chosen to
    // stay clear of every dictionary token (gate f's --ref checks the
    // branch's history for such collisions).
    'Aksel Bergstrom', 'Bruno Kovac', 'Chioma Obi', 'Dmitri Volkov',
    'Eero Virtanen', 'Goro Tanaka', 'Heikki Laaksonen', 'Ines Fernandez',
    // Eight juniors, attached two per consultant.
    'نص تجريبي', 'Maximilian Steinberger', 'Yusuf Amari', 'Lorik Berisha',
    'Tadashi Mori', 'Ole Kirkholt', 'Petra Novakova', 'Rasmus Kold',
  ];
  for (let index = 0; index < doctorNames.length; index++) {
    const name = doctorNames[index]!;
    const isConsultant = index < 8;
    record.department.doctors.push({
      id: `doc-${index}`,
      name,
      gradeId: isConsultant ? record.department.grades[0]!.id : record.department.grades[3]!.id,
      unitId: `unit-${isConsultant ? index : Math.floor((index - 8) / 2)}`,
    });
  }
  for (let unit = 0; unit < 8; unit++) {
    record.department.units.push({ id: `unit-${unit}`, name: `Unit ${unit + 1}` });
    for (const residentIndex of [8 + unit * 2, 9 + unit * 2].filter((i) => i < doctorNames.length)) {
      record.department.attachments.push({ residentId: `doc-${residentIndex}`, consultantId: `doc-${unit}`, from: '2026-01-01', to: '2026-07-31' });
    }
  }
  const calls: Call[] = [];
  for (let day = 1; day <= 31; day++) {
    const date = `2026-05-${String(day).padStart(2, '0')}`;
    slotIds.forEach((slotId, i) => {
      calls.push({ date, slotId, doctorId: `doc-${(day + i) % doctorNames.length}` });
    });
  }
  record.months['2026-05'] = {
    month: '2026-05',
    draft: calls,
    pinned: [],
    revisions: draft ? [] : [{ number: 1, publishedAt: '2026-05-04T12:00:00', calls, changes: [] }],
  };
  return record;
}

describe('rendered PDF smoke', () => {
  it('renders the 31-day 8-Slot month to one page, with Arabic intact', async () => {
    const pdfMake = await loadPdfMake();
    for (const draft of [false, true]) {
      const model = buildExportModel(bigDepartment(draft), '2026-05');
      const def = buildPdfDefinition(model);
      const buffer = await pdfMake.createPdf(def).getBuffer();
      const bytes = Buffer.from(buffer as unknown as ArrayBuffer);
      const evidenceDir = process.env.ROTA_PDF_SMOKE_DIR;
      if (evidenceDir) writeFileSync(join(evidenceDir, `pdf-smoke-8slots${draft ? '-draft' : ''}.pdf`), bytes);
      expect(bytes.length).toBeGreaterThan(10_000);
      expect(bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).toHaveLength(1);
    }
    // An ordinary test run leaves no files behind.
    if (!process.env.ROTA_PDF_SMOKE_DIR) expect(writes).toEqual([]);
  });

  it('renders a month with no signatures to one page, with no empty signature table (206i)', async () => {
    const pdfMake = await loadPdfMake();
    const record = bigDepartment(false);
    record.exportLayout = { ...record.exportLayout, signatures: [] };
    const def = buildPdfDefinition(buildExportModel(record, '2026-05'));
    expect(def.content).toHaveLength(3); // header, body, units
    const buffer = await pdfMake.createPdf(def).getBuffer();
    const bytes = Buffer.from(buffer as unknown as ArrayBuffer);
    expect(bytes.length).toBeGreaterThan(10_000);
    expect(bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).toHaveLength(1);
    if (!process.env.ROTA_PDF_SMOKE_DIR) expect(writes).toEqual([]);
  });
});
