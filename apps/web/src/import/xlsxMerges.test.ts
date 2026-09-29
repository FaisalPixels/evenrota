import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { readTableFile } from './table';
import { repairXlsxMerges } from './xlsxMerges';

/** A two-sheet workbook: a rota sheet with merged Date/Day headers and a plain sheet. */
async function buildWorkbook(): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Rota');
  sheet.getCell('A1').value = 'Date';
  sheet.mergeCells('A1:A2');
  sheet.getCell('B1').value = 'Consultant';
  sheet.mergeCells('B1:B2');
  sheet.getCell('A3').value = 'Dr Test';
  sheet.getCell('B3').value = '0500000001';
  const notes = workbook.addWorksheet('Notes');
  notes.getCell('A1').value = 'hello';
  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

function file(data: ArrayBuffer, name = 'rota.xlsx'): File {
  return new File([data], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Rewrites the rota sheet's whole mergeCells block with the given refs. */
async function withMergeCells(data: ArrayBuffer, refs: string[]): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(data);
  const path = 'xl/worksheets/sheet1.xml';
  const xml = (await zip.file(path)!.async('string')).replace(
    /<mergeCells[\s\S]*?<\/mergeCells>/,
    `<mergeCells count="${refs.length}">${refs.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`,
  );
  zip.file(path, xml);
  return zip.generateAsync({ type: 'arraybuffer' });
}

async function duplicateMerge(data: ArrayBuffer, ref: string): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(data);
  const path = 'xl/worksheets/sheet1.xml';
  const xml = await zip.file(path)!.async('string');
  const entry = `<mergeCell ref="${ref}"/>`;
  if (!xml.includes(entry)) throw new Error(`test workbook has no ${entry}`);
  zip.file(path, xml.replace(entry, `${entry}${entry}`));
  return zip.generateAsync({ type: 'arraybuffer' });
}

describe('repairXlsxMerges + readTableFile', () => {
  it('reads a workbook whose sheet repeats a merge range, with master-only text and other sheets intact', async () => {
    const corrupted = await duplicateMerge(await buildWorkbook(), 'A1:A2');
    const sheets = await readTableFile(file(corrupted));
    expect(sheets.map((s) => s.sheetName)).toEqual(['Rota', 'Notes']);
    expect(sheets[0]!.grid).toEqual([
      ['Date', 'Consultant'],
      ['', ''],
      ['Dr Test', '0500000001'],
    ]);
    expect(sheets[1]!.grid).toEqual([['hello']]);
  });

  it('keeps both cells of a non-identical overlap and keeps a disjoint merge merged', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Rota');
    sheet.getCell('A1').value = 'X';
    sheet.getCell('B2').value = 'Y';
    sheet.getCell('C3').value = 'Z';
    sheet.getCell('D1').value = 'D';
    const data = await withMergeCells((await workbook.xlsx.writeBuffer()) as ArrayBuffer, ['A1:B2', 'B2:C3', 'D1:D2']);
    const sheets = await readTableFile(file(data));
    const grid = sheets[0]!.grid;
    // The overlapping pair is dropped, so every cell keeps its own value.
    expect(grid[0]![0]).toBe('X');
    expect(grid[1]![1]).toBe('Y');
    expect(grid[2]![2]).toBe('Z');
    // The disjoint merge survives: only the master keeps the text.
    expect(grid[0]![3]).toBe('D');
    expect(grid[1]![3]).toBe('');
  });

  it('returns the original buffer when nothing needs repair', async () => {
    const data = await buildWorkbook();
    expect(await repairXlsxMerges(data)).toBe(data);
  });

  it('rejects invalid ZIP input', async () => {
    const bad = new File([new Uint8Array([1, 2, 3, 4])], 'bad.xlsx');
    await expect(readTableFile(bad)).rejects.toThrow();
  });
});
