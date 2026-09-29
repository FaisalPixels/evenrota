// Pin the zone before anything runs: west of UTC, a local-time read of a
// UTC-midnight date lands on the previous day. See the finding on Excel
// dates shifting (plan 005b).
process.env.TZ = 'America/New_York';

import { afterAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { readTableFile } from './table';

const originalTZ = process.env.TZ;
afterAll(() => {
  // Don't leak the pinned zone into other test files in this worker.
  process.env.TZ = originalTZ;
});

describe('readTableFile dates in a zone west of UTC', () => {
  it('reads 1 Apr 2026 as 2026-04-01, not the day before', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Sheet1');
    sheet.getCell('A1').value = new Date(Date.UTC(2026, 3, 1));
    const file = new File([await workbook.xlsx.writeBuffer()], 'dates.xlsx');

    const sheets = await readTableFile(file);

    expect(sheets[0]!.grid[0]).toEqual(['2026-04-01']);
  });
});

describe('readTableFile dates in a zone east of UTC', () => {
  it('reads 1 Apr 2026 as 2026-04-01, not the day after', async () => {
    process.env.TZ = 'Asia/Riyadh';
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Sheet1');
    sheet.getCell('A1').value = new Date(Date.UTC(2026, 3, 1));
    const file = new File([await workbook.xlsx.writeBuffer()], 'dates.xlsx');

    const sheets = await readTableFile(file);

    expect(sheets[0]!.grid[0]).toEqual(['2026-04-01']);
  });
});
