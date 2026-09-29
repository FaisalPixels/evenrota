// Pin the zone before anything runs: west of UTC, a local-time read of a
// UTC-midnight date lands on the previous day. See the finding on Excel
// dates shifting (plan 005b).
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { readTableFile } from './table';

afterAll(() => {
  // Don't leak the pinned zone into other test files in this worker.
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

async function workbookWithDate(serial: Date): Promise<File> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  sheet.getCell('A1').value = serial;
  return new File([await workbook.xlsx.writeBuffer()], 'dates.xlsx');
}

describe('readTableFile dates in a zone west of UTC', () => {
  it('reads 1 Apr 2026 as 2026-04-01, not the day before', async () => {
    const sheets = await readTableFile(await workbookWithDate(new Date(Date.UTC(2026, 3, 1))));
    expect(sheets[0]!.grid[0]).toEqual(['2026-04-01']);
  });
});

describe('readTableFile dates in a zone east of UTC', () => {
  it('reads a late-UTC 1 Apr 2026 as 2026-04-01, not the day after', async () => {
    // 22:00 UTC is already 2 Apr in Riyadh, so local getters would shift east.
    process.env.TZ = 'Asia/Riyadh';
    const sheets = await readTableFile(await workbookWithDate(new Date(Date.UTC(2026, 3, 1, 22))));
    expect(sheets[0]!.grid[0]).toEqual(['2026-04-01']);
  });
});
