import { expect, test } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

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
