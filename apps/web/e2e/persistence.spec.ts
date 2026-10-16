import { expect, test } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';
import { SCHEMA_VERSION } from '../src/state/types';

test('a new department survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Name').fill('Persistence Test Surgery');
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup$/);
  await waitForSaved(page);

  await page.reload();
  await page.goto('/');
  await expect(page.getByRole('main').getByText('Persistence Test Surgery', { exact: true })).toBeVisible();
});

test('seedSample leaves exactly one active sample department', async ({ page }) => {
  await seedSample(page);
  await page.goto('/');
  await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(1);
  await expect(page.getByLabel('Active department')).toHaveValue(/.+/);
  await expect(page.getByLabel('Active department').locator('option:checked')).toHaveText('Sample department');
});

test('trying the sample twice gives two independent departments', async ({ page }) => {
  await seedSample(page);
  await seedSample(page);
  await page.goto('/');
  await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(2);
  // Deleting one must leave the other.
  await page.getByRole('button', { name: 'Delete' }).first().click();
  await page.getByLabel('Department name').fill('Sample department');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(1);
});

test('a backup can be downloaded and restored', async ({ page }) => {
  await seedSample(page);
  await page.goto('/settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^rota-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  const path = await download.path();

  await page.goto('/');
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByLabel('Department name').fill('Sample department');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(0);
  await waitForSaved(page);

  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles(path);
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await waitForSaved(page);
  await page.goto('/');
  await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(1);
});

test('a tab that falls behind another tab is blocked and asked to reload; the newest tab keeps working', async ({ context, page }) => {
  await seedSample(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByRole('main').getByText('Sample department', { exact: true })).toBeVisible();

  // The first tab saves a change: the second tab's copy is now older than storage.
  await page.goto('/');
  await page.getByLabel('Name').fill('Second Tab Surgery');
  await page.getByRole('button', { name: 'Create department' }).click();
  await waitForSaved(page);

  const banner = other.getByTestId('tab-conflict');
  await expect(banner).toContainText('This Rota was changed in another tab. Reload to see the latest version.');
  await expect(other.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(0);

  // The newest tab keeps working.
  await page.goto('/');
  await page.getByLabel('Name').fill('Third Tab Surgery');
  await page.getByRole('button', { name: 'Create department' }).click();
  await waitForSaved(page);
  await expect(page.getByTestId('tab-conflict')).toHaveCount(0);

  // Reload brings the stale tab up to date.
  await banner.getByRole('button', { name: 'Reload' }).click();
  await expect(other.getByRole('main').getByText('Third Tab Surgery', { exact: true })).toBeVisible();
  await expect(other.getByTestId('tab-conflict')).toHaveCount(0);
});

/**
 * Plan 205w: a backup from a newer schema is refused with the message, and
 * nothing is written. Shaped like plan 205's `backup-v3.json` golden, with an
 * invented Arabic department name in both digit families (gate b).
 */
test('a backup from a newer version is refused and the stored data is unchanged', async ({ page }) => {
  await seedSample(page);
  await page.goto('/settings');
  const state = {
    schemaVersion: SCHEMA_VERSION + 1,
    departments: [{ department: { id: 'a7e0c2d4-0000-4000-8000-000000000205', name: 'قسم التجربة ٢٠٢٦ ۲۰۲۶' }, presetId: 'saudi-scfhs' }],
    activeDepartmentId: 'a7e0c2d4-0000-4000-8000-000000000205',
    lastBackupAt: null,
    newInV4: { anything: true },
  };
  const json = JSON.stringify({ app: 'rota', schemaVersion: SCHEMA_VERSION + 1, exportedAt: '2027-06-01T12:00:00.000Z', state });
  await page.getByLabel('Backup file').setInputFiles({ name: 'rota-backup-2027-06-01-1200.json', mimeType: 'application/json', buffer: Buffer.from(json) });

  await expect(
    page.getByText(
      `Could not restore this file: This backup was made by a newer version of Evenrota (version ${SCHEMA_VERSION + 1}; this app understands up to version ${SCHEMA_VERSION}). Update the app first.`,
    ),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.reload();
  await page.goto('/');
  await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('main').getByText('قسم التجربة ٢٠٢٦ ۲۰۲۶')).toHaveCount(0);
  await expect(page.getByLabel('Active department').locator('option:checked')).toHaveText('Sample department');
});
