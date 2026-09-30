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
  const parsed = parseRotaGrid(sheets[0]!.grid);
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
    expect(text).toContain('Exported from Rota. Changes made here are not seen by the app');
    expect(text).toContain('Units distribution');
    // Signatures in recognised name-over-title form.
    expect(text).toContain('Dr. A. B. Sample');
    expect(text).toContain('Chairman');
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
    // The import matches the existing Doctors and Slots. The one exception
    // is the parser's own vocabulary: a singular "Specialist" contact
    // heading passes looksLikeName (only the plural is a header word), so
    // the exported Grade heading arrives as a person and becomes a doctor
    // with no Calls. Import code is out of this plan's scope — recorded as
    // a known parser wart, not worked around here.
    const newDoctors = reimported.department.doctors.filter((doctor) => !record.department.doctors.some((old) => old.id === doctor.id));
    expect(newDoctors.map((doctor) => doctor.name)).toEqual(['Specialist']);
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

  it('carries the heading and signatures back into the export layout', async () => {
    const record = department();
    const model = buildExportModel(record, '2026-05');
    const buffer = await (await buildWorkbook(model)).xlsx.writeBuffer();
    const reimported = await roundTrip(record, buffer as ArrayBuffer);
    expect(reimported.exportLayout.organisation).toBe('TEST HEALTH NETWORK');
    expect(reimported.exportLayout.title).toBe('GENERAL SURGERY ROTA');
    // readSignatures strips the Dr. prefix — the importer's canonical form.
    expect(reimported.exportLayout.signatures).toEqual([{ name: 'A. B. Sample', title: 'Chairman' }]);
  });
});
