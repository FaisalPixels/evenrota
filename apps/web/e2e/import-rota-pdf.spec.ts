import { expect, test } from '@playwright/test';
import { makeRotaPdf } from './fixtures/make-rota-pdf';

/**
 * Plan 008: a text PDF imports through the same wizard review as Excel, and
 * the PDF.js worker and standard-font assets load from the app origin only —
 * no CDN, no runtime network (§2). Runs in Chromium and WebKit.
 */
test('a text PDF imports through review with app-local PDF.js assets only', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await page.goto('/');
  await page.getByLabel('Name').fill('PDF Import Surgery');
  await page.getByLabel('Preset').selectOption({ label: 'Saudi Arabia (SCFHS)' });
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup/);

  await page.getByRole('button', { name: 'Start from an existing rota' }).click();
  await page.getByLabel('Choose one or more .xlsx or .pdf rota files').setInputFiles({
    name: 'june-2026.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await makeRotaPdf()),
  });

  // The parsed month is offered with its kept rows before anything saves.
  await expect(page.getByText('2026-06:')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  // Slots stage: five used columns included, the empty PHC columns excluded.
  await expect(page.getByText('Check the Call Hours', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  // Doctors stage: accept defaults.
  await page.getByRole('button', { name: 'Continue' }).click();

  // Units stage: the Attachment default end is the last day of the third
  // month after June.
  await page.getByLabel(/Attachment end for/).first().waitFor({ state: 'visible' });
  await expect(page.getByLabel(/Attachment end for/).first()).toHaveValue('2026-09-30');
  await page.getByRole('button', { name: 'Continue' }).click();

  // Summary: the two parsed signature pairs are offered for exports, and
  // June stores as history before the first scheduled month.
  await expect(page.getByText('Use these 2 signatures on exports')).toBeVisible();
  await expect(page.getByLabel('Start scheduling in')).toHaveValue('2026-07');
  await expect(page.getByText('2026-06: history (counts for Call Gap and fairness).')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByText('The import was applied.')).toBeVisible();

  // Every request stayed on the app origin (blob/data allowed, no CDN, no
  // service), and the lazy PDF.js assets really were fetched from it.
  // The app origin comes from the configured baseURL, so the suite runs on any port.
  const appOrigin = new URL(test.info().project.use.baseURL ?? page.url()).origin;
  const external = requests.filter((url) => /^https?:/i.test(url) && new URL(url).origin !== appOrigin);
  expect(external).toEqual([]);
  expect(requests.some((url) => url.includes('pdf.worker'))).toBe(true);
  expect(requests.some((url) => url.includes('/pdf-fonts/FoxitSans'))).toBe(true);
});
