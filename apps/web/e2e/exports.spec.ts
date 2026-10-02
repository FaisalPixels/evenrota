import { expect, test, type Download, type Page } from '@playwright/test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * The three exports (plan 012, spec §7). The downloads are real files:
 * the PDF parses as a one-page document, the workbook opens as a real
 * zip with true date cells, and the HTML page is opened ITSELF with the
 * network blocked and still works. Journeys run in Chromium and WebKit.
 */

async function readDownload(download: Download): Promise<Buffer> {
  return fs.readFile(await download.path());
}

async function waitGenerated(page: Page): Promise<void> {
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots · 0 Strict breaks', { timeout: 15_000 });
}

async function publish(page: Page): Promise<void> {
  await page.getByTestId('publish').click();
  const dialog = page.getByTestId('publish-dialog');
  await expect(dialog).toBeVisible();
  const backup = page.waitForEvent('download');
  await page.getByTestId('publish-confirm').click();
  await backup; // the automatic publish backup
  await waitForSaved(page);
}

test.describe('exports', () => {
  test('an unpublished month shares visibly as a Draft, a published one under its revision label', async ({ page }) => {
    await seedSample(page);
    // Before publishing: the DRAFT note is on the Share section.
    await expect(page.getByTestId('share-draft-note')).toBeVisible();

    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await publish(page);
    await expect(page.getByTestId('share-draft-note')).toHaveCount(0);

    const pdf = page.waitForEvent('download');
    await page.getByTestId('export-pdf').click();
    expect((await pdf).suggestedFilename()).toMatch(/-2026-04-published\.pdf$/);
  });

  test('the PDF download is a real one-page document', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await publish(page);

    const download = page.waitForEvent('download');
    await page.getByTestId('export-pdf').click();
    const bytes = await readDownload(await download);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const raw = bytes.toString('latin1');
    expect(raw.trimEnd().endsWith('%%EOF')).toBe(true);
    const pages = raw.match(/\/Type\s*\/Page[^s]/g) ?? [];
    expect(pages).toHaveLength(1);
  });

  test('the Excel download opens as a real workbook with true date cells and empty MOBILE values', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await publish(page);

    const download = page.waitForEvent('download');
    await page.getByTestId('export-excel').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/-2026-04-published\.xlsx$/);
    const bytes = await readDownload(file);
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK'); // a real zip

    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.name).toBe('April 2026');
    expect(String(sheet.getCell('A1').value)).toMatch(/^Published \d{2}\/\d{2}\/\d{4}$/);
    expect(sheet.getCell('A5').value).toBe('Date');
    const firstDate = sheet.getCell('A6').value;
    expect(firstDate).toBeInstanceOf(Date);
    expect(sheet.getCell('A6').numFmt).toBe('d-mmm-yy');
    // The whole month, one row per day.
    let dayRows = 0;
    for (let row = 6; row <= 40; row++) {
      if (sheet.getCell(row, 1).value instanceof Date) dayRows += 1;
    }
    expect(dayRows).toBe(30);
    // The NAME/MOBILE contact pairs carry empty MOBILE values.
    let sawPair = false;
    sheet.eachRow((row) => {
      const values = Array.isArray(row.values) ? row.values.map((value) => String(value ?? '')) : [];
      const nameCol = values.findIndex((value) => value === 'NAME');
      if (nameCol !== -1 && values[nameCol + 1] === 'MOBILE') {
        sawPair = true;
      }
    });
    expect(sawPair).toBe(true);
    const flat = JSON.stringify(sheet.getSheetValues());
    expect(flat).not.toMatch(/05000\d{6}/); // phone-free export
    expect(flat).toContain('Exported from Evenrota. Changes made here are not seen by the app; edit the Rota in Evenrota and export again.');
  });

  test('the downloaded page file works offline with the network blocked', async ({ page, context }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await publish(page);

    const download = page.waitForEvent('download');
    await page.getByTestId('export-html').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/-2026-04-published\.html$/);
    const html = await readDownload(file);
    const text = html.toString('utf8');
    expect(text).toContain('<html lang="en" dir="ltr">');
    expect(text).toContain('Works offline.');
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/\ssrc=/i);

    // Open the downloaded file itself with the network blocked. WebKit
    // cannot navigate file:// while context-level offline, so the network
    // is cut with an aborting route instead: every http(s) request fails.
    let networkRequests = 0;
    await context.route(/^https?:\/\//, (route) => {
      networkRequests += 1;
      void route.abort();
    });
    const target = path.join(os.tmpdir(), `rota-export-${Date.now()}.html`);
    await fs.writeFile(target, html);
    const offline = await context.newPage();
    await offline.goto(`file://${target}`);
    await expect(offline.locator('h1')).toBeVisible();
    await expect(offline.locator('tr[data-names]')).toHaveCount(30);
    // The Find-my-Calls search filters the table without any network.
    await offline.fill('#find', 'zzz-no-such-doctor');
    await expect(offline.locator('tr[data-names]:visible')).toHaveCount(0);
    await offline.fill('#find', '');
    await expect(offline.locator('tr[data-names]:visible')).toHaveCount(30);
    await offline.close();
    expect(networkRequests).toBe(0); // the page never even tries the network
  });

  test('the export layout in Settings persists removal, reorder, clearing and the phone toggle', async ({ page }) => {
    await seedSample(page);
    await waitForSaved(page);
    await page.goto('/settings');
    await expect(page.getByTestId('export-layout')).toBeVisible();

    // The toggle starts off (schema v2 default) and ticking persists.
    await page.getByTestId('export-phones').getByRole('checkbox').check();
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('export-phones').getByRole('checkbox')).toBeChecked();
    // …and unticking persists too (gate a: the off state is real state).
    await page.getByTestId('export-phones').getByRole('checkbox').uncheck();
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('export-phones').getByRole('checkbox')).not.toBeChecked();

    // Two signatures, then reorder and remove; each step survives a reload.
    await page.getByTestId('signature-add').click();
    await page.getByTestId('signature-name-0').fill('Dr. A. B. Sample');
    await page.getByTestId('signature-title-0').fill('Chairman');
    await page.getByTestId('signature-add').click();
    await page.getByTestId('signature-name-1').fill('Dr. C. D. Sample');
    await page.getByTestId('signature-title-1').fill('Senior Consultant');
    await waitForSaved(page);

    await page.getByTestId('signature-down-0').click();
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('signature-name-0')).toHaveValue('Dr. C. D. Sample');
    await expect(page.getByTestId('signature-name-1')).toHaveValue('Dr. A. B. Sample');

    await page.getByTestId('signature-remove-0').click();
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('signature-name-0')).toHaveValue('Dr. A. B. Sample');
    await expect(page.getByTestId('signature-1')).toHaveCount(0);

    // Clearing a field persists as empty, not as a forgotten edit.
    await page.getByTestId('export-organisation').fill('');
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('export-organisation')).toHaveValue('');
  });
});
