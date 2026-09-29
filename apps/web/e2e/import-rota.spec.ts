import { expect, test } from '@playwright/test';
import { makeRotaXlsx } from './fixtures/make-rota-xlsx';

/**
 * Plan 007: upload the DMC-shaped fixture, accept the wizard's defaults,
 * confirm, and land on the Slots step with April imported as history.
 */
test('an existing Excel rota imports through review into the store', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Name').fill('Rota Import Surgery');
  await page.getByLabel('Preset').selectOption({ label: 'Saudi Arabia (SCFHS)' });
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup/);

  await page.getByRole('button', { name: 'Start from an existing rota' }).click();
  await page.getByLabel('Choose one or more .xlsx rota files').setInputFiles({
    name: 'april-2026.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await makeRotaXlsx(),
  });

  await expect(page.getByText('2026-04:')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  // Slots stage: accept the defaults (five columns with names are included).
  await expect(page.getByText('Check the Call Hours', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  // Doctors stage: accept defaults.
  await page.getByRole('button', { name: 'Continue' }).click();

  // Units stage: accept defaults.
  await page.getByRole('button', { name: 'Continue' }).click();

  // Summary: first month defaults to May 2026; confirm.
  await expect(page.getByLabel('Start scheduling in')).toHaveValue('2026-05');
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByText('The import was applied.')).toBeVisible();
  await page.getByRole('button', { name: 'Check the Slots' }).click();
  await expect(page).toHaveURL(/step=slots/);

  // Five used Slots are in the store, in header order. The review pre-fills
  // names typo-fixed and title-cased ("Jonior ER" → "Junior Er").
  await expect(page.getByRole('row', { name: /^Consultant Consultant/ })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Assistant Consultant' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Junior Er/ })).toBeVisible();

  // The Opening Balance step shows April's last three days (28–30) read-only
  // from the imported month record.
  await page.getByRole('navigation', { name: 'Set-up steps' }).getByRole('button', { name: 'Opening Balance' }).click();
  await expect(page).toHaveURL(/step=opening/);
  await expect(page.getByText('From the 2026-04 rota')).toBeVisible();
});
