import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { readPastedText, readTableFile } from './table';

describe('readPastedText', () => {
  it('parses tab-separated pastes', async () => {
    await expect(readPastedText('Name\tGrade\nDr. Test One\tConsultant')).resolves.toEqual([
      ['Name', 'Grade'],
      ['Dr. Test One', 'Consultant'],
    ]);
  });

  it('parses comma-separated pastes', async () => {
    await expect(readPastedText('Name,Grade\nTest Two,Junior Resident')).resolves.toEqual([
      ['Name', 'Grade'],
      ['Test Two', 'Junior Resident'],
    ]);
  });

  it('keeps blank rows so row positions survive', async () => {
    await expect(readPastedText('Name\n\nTest')).resolves.toEqual([['Name'], [''], ['Test']]);
  });
});

describe('readTableFile', () => {
  it('reads an .xlsx sheet, keeping only the master value of a merged cell', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Doctors');
    sheet.addRow(['Unit', 'Name']);
    sheet.addRow(['Unit 1', 'Test One']);
    sheet.mergeCells('A4:B4');
    sheet.getCell('A4').value = 'CONSULTANT';
    const file = new File([await workbook.xlsx.writeBuffer()], 'doctors.xlsx');

    const sheets = await readTableFile(file);

    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.sheetName).toBe('Doctors');
    expect(sheets[0]!.grid).toEqual([
      ['Unit', 'Name'],
      ['Unit 1', 'Test One'],
      ['', ''],
      ['CONSULTANT', ''],
    ]);
  });

  it('rejects the old .xls format with a save-as hint', async () => {
    await expect(readTableFile(new File(['old'], 'rota.xls'))).rejects.toThrow(/\.xls format/);
  });
});
