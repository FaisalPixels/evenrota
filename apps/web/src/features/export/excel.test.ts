import type { Call, MonthKey } from '@rota/engine';
import { monthOf } from '@rota/engine';
import { describe, expect, it } from 'vitest';
import { readTableFile } from '../../import/table';
import { nameKey } from '../../import/names';
import { fixSlotName } from '../import-rota/ImportRotaWizard';
import { mostWeekendsSingle } from '../import-rota/prefill';
import { collectPeople, type Person } from '../../import/rota/identity';
import { applyRotaImport, thirdMonthEnd, type ImportPlan, type ImportSlotChoice, type SlotHours } from '../../import/rota/apply';
import { parseRotaGrid, type GradeHint, type ParsedRota } from '../../import/rota/parse';
import type { DepartmentRecord } from '../../state/types';
import { latestCalls } from '../../state/selectors';
import { newDepartmentRecord } from '../../state/factory';
import { buildExportModel } from './model';
import { buildWorkbook, contactHeading, sheetName } from './excel';
import { department } from './test-fixtures';

const DEFAULT_HOURS: SlotHours = {
  weekday: { start: '16:00', hours: 15 },
  weekend: { start: '07:00', hours: 24 },
  holiday: { start: '07:00', hours: 24 },
};

/** The wizard's Grade prefill: the parsed hint meets the department's Grade names. */
function gradeForHint(hint: GradeHint, record: DepartmentRecord): string | undefined {
  const grades = record.department.grades;
  const matches = (name: string): boolean => {
    const lower = name.toLowerCase();
    if (hint === 'assistant') return /assi|specialist/.test(lower);
    if (hint === 'consultant') return /consult/.test(lower) && !/assi/.test(lower);
    if (hint === 'senior') return /senior/.test(lower);
    return /jun|jon/.test(lower);
  };
  return grades.find((grade) => matches(grade.name))?.id;
}

function nextMonth(month: MonthKey): MonthKey {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * The round trip's middle leg: the reviewed plan the wizard would build
 * from the parsed grid — Slots from the unique headers, people with their
 * Grades (unknown-hint spellings merged into their hinted twins, the
 * merge the review stage offers), Units with Attachments to the third
 * month's end, and the month explicitly replacing any existing record.
 */
function planFromParsed(record: DepartmentRecord, parsed: ParsedRota, fileName: string): ImportPlan {
  const rota = { ...parsed, month: parsed.month! };
  const choices: ImportSlotChoice[] = rota.slotColumns
    .filter((slot) => !slot.empty)
    .map((slot) => ({
      include: true,
      name: fixSlotName(slot.header),
      gradeHint: slot.gradeHint,
      gradeId: gradeForHint(slot.gradeHint, record),
      hours: DEFAULT_HOURS,
      ...(slot.gradeHint === 'junior' && rota.slotColumns.filter((s) => s.gradeHint === 'junior').length >= 2 ? { balanceGroup: 'junior' } : {}),
      weekendBlock: slot.gradeHint === 'consultant' && mostWeekendsSingle(rota.rows, rota.slotColumns.indexOf(slot), record.department.weekendDays),
    }));
  const collected = collectPeople([rota]);
  const people = collected.map((person: Person) => {
    if (person.hint !== 'unknown') return { ...person, gradeId: gradeForHint(person.hint, record) };
    const hinted = collected.find((other) => other.hint !== 'unknown' && nameKey(other.name) === nameKey(person.name));
    return hinted ? { ...person, mergedIntoKey: hinted.key } : { ...person };
  });
  const lastDate = rota.rows.map((row) => row.date).sort().at(-1)!;
  const end = thirdMonthEnd(monthOf(lastDate));
  const units = rota.units.map((unit) => {
    const consultant = unit.consultant ? people.find((p) => nameKey(p.name) === nameKey(unit.consultant!) && p.hint === 'consultant') : undefined;
    const attachments = [...unit.seniors, ...unit.juniors].flatMap((residentName) => {
      const resident = people.find((p) => nameKey(p.name) === nameKey(residentName) && (p.hint === 'junior' || p.hint === 'senior'));
      return resident && consultant ? [{ residentKey: resident.key, consultantKey: consultant.key, end }] : [];
    });
    return { name: unit.unit, attachments };
  });
  return {
    slots: choices,
    people,
    units,
    months: [
      {
        month: rota.month,
        fileName,
        revisionLabel: rota.header.revisionLabel,
        revisionDate: rota.header.revisionDate,
        replaceExisting: true, // re-importing an existing month is explicit (plan 017 F4)
        rows: rota.rows.filter((row) => monthOf(row.date) === rota.month),
        slotChoices: rota.slotColumns.flatMap((slot, position) => {
          const choice = choices.find((c) => c.name.toLowerCase() === fixSlotName(slot.header).toLowerCase());
          return choice ? [{ col: position, slot: choice }] : [];
        }),
      },
    ],
    firstMonth: nextMonth(rota.month),
    heading: rota.header.organisation && rota.header.title ? { organisation: rota.header.organisation, title: rota.header.title } : undefined,
    signatures: rota.signatures.length > 0 ? rota.signatures : undefined,
  };
}

/** export → download buffer → readTableFile → parseRotaGrid → applyRotaImport. */
async function roundTrip(record: DepartmentRecord, buffer: ArrayBuffer, fileName = 'rota.xlsx'): Promise<DepartmentRecord> {
  const file = new File([buffer], fileName);
  const sheets = await readTableFile(file);
  expect(sheets).toHaveLength(1);
  // The Grades ride along, as the wizard passes them (206i).
  const parsed = parseRotaGrid(sheets[0]!.grid, undefined, record.department.grades);
  expect(parsed.warnings).toEqual([]);
  return applyRotaImport(record, planFromParsed(record, parsed, fileName));
}

function callsKey(calls: Call[]): string[] {
  return calls.map((call) => `${call.date}|${call.slotId}|${call.doctorId}`).sort();
}

/** Injects duplicate merge ranges into the workbook's sheet XML (plan 017 F1). */
async function withDuplicateMerges(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const path = 'xl/worksheets/sheet1.xml';
  let xml = await zip.file(path)!.async('string');
  const existing = xml.match(/<mergeCell ref="([^"]+)"\/>/)![1]!;
  xml = xml.replace('<mergeCells', `<mergeCells`);
  xml = xml.replace(/(<mergeCells count=")(\d+)(")/, (_match, head, count, tail) => `${head}${Number(count) + 2}${tail}`);
  xml = xml.replace(`<mergeCell ref="${existing}"/>`, `<mergeCell ref="${existing}"/><mergeCell ref="${existing}"/><mergeCell ref="${existing}"/>`);
  zip.file(path, xml);
  return zip.generateAsync({ type: 'arraybuffer' });
}

describe('buildWorkbook', () => {
  it('names the sheet after the month and writes the revision into A1', async () => {
    const model = buildExportModel(department(), '2026-05');
    expect(sheetName(model)).toBe('May 2026');
    const workbook = await buildWorkbook(model);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.getCell('A1').value).toBe('1st revise 04/05/2026');
    expect(sheet.getCell('A2').value).toBe('TEST HEALTH NETWORK');
    expect(sheet.getCell('A4').value).toBe('MAY 2026');
    expect(sheet.getCell('A5').value).toBe('Date');
    expect(sheet.getCell('C5').value).toBe('Consultant');
    expect(sheet.getCell('D5').value).toBe('Junior Ward');
  });

  it('writes real date cells formatted d-mmm-yy, not strings', async () => {
    const workbook = await buildWorkbook(buildExportModel(department(), '2026-05'));
    const buffer = await workbook.xlsx.writeBuffer();
    const { default: ExcelJS } = await import('exceljs');
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buffer as ArrayBuffer);
    const cell = reloaded.worksheets[0]!.getCell('A6'); // first day row
    expect(cell.value).toBeInstanceOf(Date);
    expect(cell.numFmt).toBe('d-mmm-yy');
    const date = cell.value as Date;
    expect([date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()]).toEqual([2026, 4, 1]);
  });

  it('keeps MOBILE columns empty and warns that edits are export-only', async () => {
    const workbook = await buildWorkbook(buildExportModel(department(), '2026-05'));
    const sheet = workbook.worksheets[0]!;
    const text = sheet.getSheetValues().flat().map((value) => String(value ?? '')).join('\n');
    expect(text).not.toContain('0500000001');
    expect(text).toContain('Exported from Evenrota. Changes made here are not seen by the app; edit the Rota in Evenrota and export again.');
    expect(text).toContain('Units distribution');
    // Signatures in recognised name-over-title form.
    expect(text).toContain('Dr. A. B. Sample');
    expect(text).toContain('Chairman');
  });

  it('names Evenrota as the workbook creator (plan 202)', async () => {
    const workbook = await buildWorkbook(buildExportModel(department(), '2026-05'));
    expect(workbook.creator).toBe('Evenrota');
  });

  it('maps Grade headings onto the importer section vocabulary', () => {
    expect(contactHeading('Assistant Consultant')).toBe('Specialist');
    expect(contactHeading('Consultant')).toBe('Consultant');
    expect(contactHeading('Senior Resident')).toBe('Senior Resident');
    expect(contactHeading('Junior Resident')).toBe('Junior Resident');
    expect(contactHeading('Attending')).toBe('Attending');
  });
});

describe('Excel round trip', () => {
  it('re-imports the exported sheet to the identical Calls', async () => {
    const record = department();
    const model = buildExportModel(record, '2026-05');
    const buffer = await (await buildWorkbook(model)).xlsx.writeBuffer();
    const reimported = await roundTrip(record, buffer as ArrayBuffer);

    expect(latestCalls(reimported.months['2026-05']!)).toEqual(latestCalls(record.months['2026-05']!));
    expect(callsKey(latestCalls(reimported.months['2026-05']!))).toEqual(callsKey(latestCalls(record.months['2026-05']!)));
    // The import matches the existing Doctors and Slots: the exported Grade
    // headings ("Specialist" included) are section labels, never people.
    const newDoctors = reimported.department.doctors.filter((doctor) => !record.department.doctors.some((old) => old.id === doctor.id));
    expect(newDoctors.map((doctor) => doctor.name)).toEqual([]);
    expect(reimported.department.slots).toHaveLength(record.department.slots.length);
    // The publication state is not expected to survive: the re-import is a
    // new imported Revision by design — only the Calls are compared.
    expect(reimported.months['2026-05']!.revisions[0]!.importedFrom).toBe('rota.xlsx');
  });

  it('survives a duplicate-merge corruption via the F1 repair', async () => {
    const record = department();
    const model = buildExportModel(record, '2026-05');
    const buffer = await (await buildWorkbook(model)).xlsx.writeBuffer();
    const corrupted = await withDuplicateMerges(buffer as ArrayBuffer);
    const reimported = await roundTrip(record, corrupted, 'rota-dup-merge.xlsx');
    expect(callsKey(latestCalls(reimported.months['2026-05']!))).toEqual(callsKey(latestCalls(record.months['2026-05']!)));
  });

  it("round-trips the generic Preset's own Unit label and Grade names (206i)", async () => {
    // A department whose Unit label is "Team" and whose consultant Grade is
    // "Attending": the old reader looked only for "Unit(s)" and "Consultant",
    // so our own export re-imported with no Units and no Attachments.
    const record = newDepartmentRecord('Generic Round Trip', 'generic');
    record.unitLabel = 'Team';
    record.exportLayout = { organisation: 'TEST HEALTH NETWORK', title: 'GENERAL SURGERY ROTA', signatures: [], includePhonesInHtml: false };
    record.department.units.push({ id: 't1', name: 'Team A' }, { id: 't2', name: 'Team B' });
    const roster: [string, string, string, string?][] = [
      ['oakes', 'Dr. Oakes', 'attending', 't1'],
      ['rios', 'Dr. Rios', 'attending', 't2'],
      ['perez', 'Dr. Perez', 'senior', 't1'],
      ['quinn', 'Dr. Quinn', 'junior', 't1'],
      ['vale', 'Dr. Vale', 'junior', 't2'],
    ];
    for (const [id, name, gradeId, unitId] of roster) record.department.doctors.push({ id, name, gradeId, ...(unitId ? { unitId } : {}) });
    record.department.attachments.push(
      { residentId: 'perez', consultantId: 'oakes', from: '2026-01-01', to: '2026-12-31' },
      { residentId: 'quinn', consultantId: 'oakes', from: '2026-01-01', to: '2026-12-31' },
      { residentId: 'vale', consultantId: 'rios', from: '2026-01-01', to: '2026-12-31' },
    );
    const slotSpec: [string, string, string[]][] = [
      ['sc', 'Consultant', ['oakes', 'rios']],
      ['ss', 'Senior', ['perez']],
      ['sj1', 'Junior 1', ['quinn', 'vale']],
    ];
    for (const [id, name] of slotSpec) record.department.slots.push({ id, name, gradeIds: [], hours: { weekday: { start: '16:00', hours: 15 } } });
    const calls: Call[] = [];
    for (let day = 1; day <= 30; day++) {
      const date = `2026-04-${String(day).padStart(2, '0')}` as Call['date'];
      for (const [slotId, , pool] of slotSpec) calls.push({ date, slotId, doctorId: pool[day % pool.length]! });
    }
    record.months['2026-04'] = { month: '2026-04', draft: calls, pinned: [], revisions: [{ number: 1, publishedAt: '2026-04-04T12:00:00', calls, changes: [] }] };

    const model = buildExportModel(record, '2026-04');
    const buffer = await (await buildWorkbook(model)).xlsx.writeBuffer();
    const sheets = await readTableFile(new File([buffer as ArrayBuffer], 'generic.xlsx'));
    const parsed = parseRotaGrid(sheets[0]!.grid, undefined, record.department.grades);

    // The Units table survives under the department's own words, and the
    // DMC-style vocabulary keeps working beside it (the saudi tests above).
    expect(parsed.warnings).toEqual([]);
    expect(parsed.units.map((u) => [u.unit, u.consultant, u.seniors, u.juniors])).toEqual([
      ['Team A', 'Oakes', ['Dr. Perez'], ['Dr. Quinn']],
      ['Team B', 'Rios', [], ['Dr. Vale']],
    ]);

    // Re-imported into a fresh generic department, the Attachments rebuild.
    const fresh = newDepartmentRecord('Fresh Generic', 'generic');
    const plan = planFromParsed(fresh, parsed, 'generic.xlsx');
    // The generic Preset's Grade names never matched the parsed hints; the
    // Scheduler picks them in review, as here.
    plan.people = plan.people.map((p) => ({ ...p, gradeId: p.gradeId ?? (p.hint === 'consultant' ? 'attending' : p.hint) }));
    const applied = applyRotaImport(fresh, plan);
    const nameOf = (r: DepartmentRecord) => (id: string) => r.department.doctors.find((doctor) => doctor.id === id)?.name;
    const pairs = (r: DepartmentRecord) => r.department.attachments.map((a) => `${nameOf(r)(a.residentId)} → ${nameOf(r)(a.consultantId)}`).sort();
    expect(pairs(applied)).toEqual(pairs(record));
    expect(applied.department.units.map((unit) => unit.name)).toEqual(['Team A', 'Team B']);
  });

  it('carries the heading and signatures back into the export layout', async () => {
    const record = department();
    const model = buildExportModel(record, '2026-05');
    const buffer = await (await buildWorkbook(model)).xlsx.writeBuffer();
    const reimported = await roundTrip(record, buffer as ArrayBuffer);
    expect(reimported.exportLayout.organisation).toBe('TEST HEALTH NETWORK');
    expect(reimported.exportLayout.title).toBe('GENERAL SURGERY ROTA');
    // The signature comes back exactly as stored, "Dr." included.
    expect(reimported.exportLayout.signatures).toEqual([{ name: 'Dr. A. B. Sample', title: 'Chairman' }]);
  });

  it('round-trips a rich department losslessly: Calls, Slots, contacts, signatures and heading', async () => {
    // Invented department: five Slots with two junior Slots told apart only
    // by a digit, every Grade in the contact list, two Units with
    // Attachments, Arabic names, blank cells, and one signature in the
    // importer's own form (no "Dr.") beside one typed with it.
    const record = newDepartmentRecord('Round Trip Surgery', 'saudi-scfhs');
    record.exportLayout = {
      organisation: 'TEST HEALTH NETWORK',
      title: 'GENERAL SURGERY ROTA',
      signatures: [
        { name: 'A. B. Sample', title: 'Chairman' },
        { name: 'Dr. C. D. Sample', title: 'Executive Director, Medical Affairs' },
      ],
      includePhonesInHtml: false,
    };
    record.department.units.push({ id: 'u1', name: 'Unit 1' }, { id: 'u2', name: 'Unit 2' });
    const people: [string, string, string, string?][] = [
      ['c1', 'Cons Alpha', 'consultant', 'u1'],
      ['c2', 'محمد علي', 'consultant', 'u2'],
      ['a1', 'Ass Beta', 'assistant-consultant', 'u1'],
      ['a2', 'Ass Kappa', 'assistant-consultant'],
      ['s1', 'Sen Gamma', 'senior', 'u1'],
      ['s2', 'Sen Delta', 'senior', 'u2'],
      ['j1', 'Jun Epsilon', 'junior', 'u1'],
      ['j2', 'جمانة سالم', 'junior', 'u2'],
      ['j3', 'Jun Zeta', 'junior', 'u2'],
    ];
    for (const [id, name, gradeId, unitId] of people) record.department.doctors.push({ id, name, gradeId, ...(unitId ? { unitId } : {}), phone: '0500000042' });
    record.department.attachments.push(
      { residentId: 's1', consultantId: 'c1', from: '2026-01-01', to: '2026-12-31' },
      { residentId: 'j1', consultantId: 'c1', from: '2026-01-01', to: '2026-12-31' },
      { residentId: 's2', consultantId: 'c2', from: '2026-01-01', to: '2026-12-31' },
      { residentId: 'j2', consultantId: 'c2', from: '2026-01-01', to: '2026-12-31' },
      { residentId: 'j3', consultantId: 'c2', from: '2026-01-01', to: '2026-12-31' },
    );
    const slotSpec: [string, string, string[]][] = [
      ['sc', 'Consultant', ['c1', 'c2']],
      ['sa', 'Assistant Consultant', ['a1', 'a2']],
      ['ss', 'Senior', ['s1', 's2']],
      ['sj1', 'Junior 1', ['j1', 'j2', 'j3']],
      ['sj2', 'Junior 2', ['j2', 'j3', 'j1']],
    ];
    for (const [id, name] of slotSpec) record.department.slots.push({ id, name, gradeIds: [], hours: { weekday: { start: '16:00', hours: 15 } } });
    const calls: Call[] = [];
    for (let day = 1; day <= 31; day++) {
      const date = `2026-05-${String(day).padStart(2, '0')}` as Call['date'];
      for (const [slotId, , pool] of slotSpec) {
        if ((slotId === 'sa' && day % 7 === 0) || (slotId === 'sj2' && day % 5 === 0)) continue; // blank cells
        calls.push({ date, slotId, doctorId: pool[day % pool.length]! });
      }
    }
    record.months['2026-05'] = { month: '2026-05', draft: calls, pinned: [], revisions: [{ number: 1, publishedAt: '2026-05-04T12:00:00', calls, changes: [] }] };

    const model = buildExportModel(record, '2026-05');
    const buffer = await (await buildWorkbook(model)).xlsx.writeBuffer();
    const sheets = await readTableFile(new File([buffer as ArrayBuffer], 'round-trip.xlsx'));
    const parsed = parseRotaGrid(sheets[0]!.grid, undefined, record.department.grades);

    // Re-parsed: the same Slots, Calls (blank cells included), contacts with
    // their sections, signatures exactly as stored, and the heading.
    expect(parsed.warnings).toEqual([]);
    expect(parsed.slotColumns.map((slot) => slot.header)).toEqual(slotSpec.map(([, name]) => name));
    expect(parsed.rows.map((row) => row.date)).toEqual(model.rows.map((row) => row.date));
    expect(parsed.rows.map((row) => row.names.map((name) => name ?? ''))).toEqual(model.rows.map((row) => row.cells));
    const section: Record<string, GradeHint> = { consultant: 'consultant', 'assistant-consultant': 'assistant', senior: 'senior', junior: 'junior' };
    const expectedContacts = record.department.grades.flatMap((grade) =>
      record.department.doctors
        .filter((doctor) => doctor.gradeId === grade.id)
        .map((doctor) => doctor.name)
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ name, section: section[grade.id] })),
    );
    expect(parsed.contacts.map((contact) => ({ name: contact.name, section: contact.section }))).toEqual(expectedContacts);
    expect(parsed.signatures).toEqual(record.exportLayout.signatures);
    expect(parsed.header).toEqual({ organisation: 'TEST HEALTH NETWORK', title: 'GENERAL SURGERY ROTA', revisionLabel: '1st revise', revisionDate: '2026-05-04' });
    expect(parsed.units.map((unit) => [unit.unit, unit.consultant, unit.seniors, unit.juniors])).toEqual([
      ['Unit 1', 'Cons Alpha', ['Sen Gamma'], ['Jun Epsilon']],
      ['Unit 2', 'محمد علي', ['Sen Delta'], ['Jun Zeta', 'جمانة سالم']],
    ]);

    // Imported into an empty department, it rebuilds the same department:
    // no pseudo-doctor, no merged Slot, the same Calls and Attachments.
    const fresh = newDepartmentRecord('Fresh', 'saudi-scfhs');
    const applied = applyRotaImport(fresh, planFromParsed(fresh, parsed, 'round-trip.xlsx'));
    const nameOf = (r: DepartmentRecord) => (id: string) => r.department.doctors.find((doctor) => doctor.id === id)?.name;
    const slotOf = (r: DepartmentRecord) => (id: string) => r.department.slots.find((slot) => slot.id === id)?.name;
    const callNames = (r: DepartmentRecord) => latestCalls(r.months['2026-05']!).map((call) => `${call.date}|${slotOf(r)(call.slotId)}|${nameOf(r)(call.doctorId)}`).sort();
    expect(callNames(applied)).toEqual(callNames(record));
    expect(applied.department.slots.map((slot) => slot.name)).toEqual(record.department.slots.map((slot) => slot.name));
    const roster = (r: DepartmentRecord) => r.department.doctors.map((doctor) => `${doctor.name}|${doctor.gradeId}`).sort();
    expect(roster(applied)).toEqual(roster(record));
    const pairs = (r: DepartmentRecord) => r.department.attachments.map((a) => `${nameOf(r)(a.residentId)} → ${nameOf(r)(a.consultantId)}`).sort();
    expect(pairs(applied)).toEqual(pairs(record));
    expect(applied.exportLayout.organisation).toBe(record.exportLayout.organisation);
    expect(applied.exportLayout.title).toBe(record.exportLayout.title);
    expect(applied.exportLayout.signatures).toEqual(record.exportLayout.signatures);
  });
});

it('round-trips every team Call through generated Excel, real table reading and explicit list/count review', async () => {
  const source = department();
  const slot = source.department.slots[0]!;
  slot.count = { weekday: 3 };
  source.department.doctors.push({ id: 'team-extra', name: 'د. ريم الاختبار ٣ ۴', gradeId: slot.gradeIds[0] ?? 'consultant' });
  const team: Call[] = ['team-extra', source.department.doctors[0]!.id, source.department.doctors[1]!.id].map(doctorId => ({ date: '2026-05-01', slotId: slot.id, doctorId }));
  source.months['2026-05']!.draft = team;
  source.months['2026-05']!.revisions = [];
  const workbook = await buildWorkbook(buildExportModel(source, '2026-05'));
  expect(workbook.worksheets[0]!.getCell(6, 3).alignment.wrapText).toBe(true);
  const buffer = await workbook.xlsx.writeBuffer();
  const sheets = await readTableFile(new File([buffer as ArrayBuffer], 'team.xlsx'));
  const parsed = parseRotaGrid(sheets[0]!.grid, undefined, source.department.grades, source.department.slots.map(() => 'list'));
  const plan = planFromParsed(source, parsed, 'team.xlsx');
  for (const choice of plan.slots) { choice.nameMode = 'list'; choice.count = source.department.slots.find(s => s.name === choice.name)?.count; }
  // Re-import the rota, keeping already established Unit/Attachment configuration.
  plan.units = [];
  const warnings: string[] = [];
  const result = applyRotaImport(source, plan, warnings);
  expect(warnings).toEqual([]);
  expect(callsKey(latestCalls(result.months['2026-05']))).toEqual(callsKey(team));
  expect(collectPeople([parsed]).some(p => p.name.includes(' / ') || p.name.includes('\n'))).toBe(false);
});
