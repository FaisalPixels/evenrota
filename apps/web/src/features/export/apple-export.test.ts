import { describe, expect, it } from 'vitest';
import { emptyMonth, emptyState, newDepartmentRecord } from '../../state/factory';
import { buildExportModel, buildHtmlExportModel } from './model';
import { buildHtmlPage } from './html';
import { runRotaExport, type RotaExportRequest } from '../../../../../apple/core/export';
import { CORE_KINDS, SOLVE_KINDS } from '../../../../../apple/core/protocol';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const MONTH = '2026-04';
const NOW = '2026-04-03T12:00:00.000Z';
const PHONE = '+000000000001';

function fixture(published = false): RotaExportRequest {
  const record = newDepartmentRecord('Invented Export Department', 'generic');
  record.department.id = 'export-department';
  record.department.doctors = [
    { id: 'a', name: 'Test Doctor A', gradeId: record.department.grades[0]!.id, phone: PHONE },
    { id: 'b', name: 'Test Doctor B', gradeId: record.department.grades[0]!.id },
  ];
  record.department.slots = [{
    id: 'slot', name: 'Test Slot', gradeIds: [record.department.grades[0]!.id],
    hours: { weekday: { start: '08:00', hours: 8 } },
  }];
  record.months[MONTH] = {
    ...emptyMonth(MONTH),
    draft: [{ date: `${MONTH}-01`, doctorId: 'b', slotId: 'slot' }],
    revisions: published ? [{
      number: 0, publishedAt: NOW, changes: [],
      calls: [{ date: `${MONTH}-01`, doctorId: 'a', slotId: 'slot' }],
    }] : [],
  };
  return {
    state: { ...emptyState(), departments: [record], activeDepartmentId: record.department.id },
    departmentId: record.department.id, month: MONTH, now: NOW,
    format: 'html', layout: 'names', includePhones: false,
  };
}

describe('Apple export bridge', () => {
  it('registers a read-only, non-solver operation', () => {
    expect(CORE_KINDS).toContain('rotaExport');
    expect(SOLVE_KINDS).not.toContain('rotaExport');
  });

  it.each([false, true])('uses the shared %s publication boundary without mutating the state', async published => {
    const request = fixture(published);
    const before = JSON.stringify(request.state);
    const reply = await runRotaExport(request);
    const record = request.state.departments[0]!;
    expect(reply.idsUsed).toBe(0);
    expect(reply.value.draft).toBe(!published);
    const html = Buffer.from(reply.value.base64, 'base64').toString('utf8');
    expect(html).toBe(buildHtmlPage(buildHtmlExportModel(record, MONTH, { includePhones: false }), new Date(NOW)));
    const calls = buildExportModel(record, MONTH).rows[0]!.cells;
    expect(calls).toEqual([published ? 'Test Doctor A' : 'Test Doctor B']);
    expect(html).not.toContain(PHONE);
    expect(JSON.stringify(request.state)).toBe(before);
  });

  it('includes phones only for an explicit names-layout HTML opt-in', async () => {
    const request = fixture(true);
    request.state.departments[0]!.exportLayout.includePhonesInHtml = true;
    const without = await runRotaExport(request);
    expect(Buffer.from(without.value.base64, 'base64').toString('utf8')).not.toContain(PHONE);
    const withPhones = await runRotaExport({ ...request, includePhones: true });
    expect(Buffer.from(withPhones.value.base64, 'base64').toString('utf8')).toContain(PHONE);
    const codes = await runRotaExport({ ...request, includePhones: true, layout: 'codes' });
    expect(Buffer.from(codes.value.base64, 'base64').toString('utf8')).not.toContain(PHONE);
  });

  it.each(['names', 'codes'] as const)('creates real phone-free PDF and Excel bytes for %s', async layout => {
    const request = { ...fixture(true), layout, includePhones: true };
    const excel = await runRotaExport({ ...request, format: 'xlsx' });
    expect(excel.value.name).toMatch(/\.xlsx$/);
    expect(excel.value.contentType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const excelBytes = Uint8Array.from(Buffer.from(excel.value.base64, 'base64'));
    await workbook.xlsx.load(excelBytes.buffer);
    const cells: string[] = [];
    workbook.eachSheet(sheet => sheet.eachRow(row => row.eachCell(cell => cells.push(cell.text))));
    expect(cells.join(' ')).toContain('Test Doctor A');
    expect(cells.join(' ')).not.toContain(PHONE);

    const pdf = await runRotaExport({ ...request, format: 'pdf' });
    expect(pdf.value.name).toMatch(/\.pdf$/);
    expect(pdf.value.contentType).toBe('application/pdf');
    const data = new Uint8Array(Buffer.from(pdf.value.base64, 'base64'));
    expect(new TextDecoder().decode(data.slice(0, 5))).toBe('%PDF-');
    const loadingTask = getDocument({ data, useSystemFonts: false });
    const document = await loadingTask.promise;
    try {
      const text: string[] = [];
      for (let page = 1; page <= document.numPages; page++) {
        const content = await (await document.getPage(page)).getTextContent();
        for (const item of content.items) if ('str' in item) text.push(item.str);
      }
      expect(text.join(' ')).toContain('Test Doctor A');
      expect(text.join(' ')).not.toContain(PHONE);
    } finally {
      await loadingTask.destroy();
    }
  });

  it('rejects invalid routes and options rather than exporting another Department', async () => {
    const request = fixture();
    for (const changed of [
      { departmentId: 'missing' }, { month: '2026-13' }, { month: 'bad' },
      { format: 'other' }, { layout: 'other' }, { now: 'bad' }, { includePhones: 'yes' },
    ]) {
      await expect(runRotaExport({ ...request, ...changed })).rejects.toThrow();
    }
  });
});
