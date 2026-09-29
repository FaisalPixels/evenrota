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
  await page.getByLabel('Choose one or more .xlsx or .pdf rota files').setInputFiles({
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

  // Units stage: the Attachment default end is the last day of the THIRD
  // month after the latest import (April → 31 July 2026).
  await expect(page.getByText('Continue').locator('..')).toBeVisible();
  await page.getByLabel(/Attachment end for/).first().waitFor({ state: 'visible' });
  const endInputs = page.getByLabel(/Attachment end for/);
  await expect(endInputs.first()).toHaveValue('2026-07-31');
  await page.getByRole('button', { name: 'Continue' }).click();

  // Summary: first month defaults to May 2026; confirm.
  await expect(page.getByLabel('Start scheduling in')).toHaveValue('2026-05');
  // April is shown as imported, stored as history before the first month.
  await expect(page.getByText('2026-04: history (counts for Call Gap and fairness).')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByText('The import was applied.')).toBeVisible();
  // The Confirm button must not survive: a second click applies twice.
  await expect(page.getByRole('button', { name: 'Confirm import' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Check the Slots' }).click();
  await expect(page).toHaveURL(/step=slots/);

  // Five used Slots are in the store, in header order. The review pre-fills
  // names typo-fixed with acronym casing kept ("Jonior ER" → "Junior ER"),
  // and the unused PHC columns are absent.
  const slotsTable = page.getByRole('table');
  await expect(slotsTable.getByRole('row')).toHaveCount(6); // header + 5 slots
  const expectedSlots = ['Consultant', 'Assistant Consultant', 'Senior', 'Junior Ward', 'Junior ER'];
  for (const [index, name] of expectedSlots.entries()) {
    const cell = slotsTable.getByRole('row').nth(index + 1).getByRole('cell').first();
    await expect(cell).toContainText(name);
    // exact: true, so "Assistant Consultant" cannot stand in for "Consultant".
    await expect(cell.getByText(name, { exact: true })).toBeVisible();
  }
  await expect(slotsTable.getByText('PHC')).toHaveCount(0);

  // The Opening Balance step shows April's last three days (28–30) read-only
  // from the imported month record — with the RIGHT doctor in each Slot:
  // 30 Apr has Dahban (Consultant), Adel (Assistant), Hatal (Senior),
  // Fawwaz (Ward) and Zumar (ER) in the fixture.
  await page.getByRole('navigation', { name: 'Set-up steps' }).getByRole('button', { name: 'Opening Balance' }).click();
  await expect(page).toHaveURL(/step=opening/);
  await expect(page.getByText('From the 2026-04 rota')).toBeVisible();
  // The whole row in order pins which doctor sat in which Slot on 30 April.
  await expect(page.getByRole('row', { name: /Thu 2026-04-30/ }).getByRole('cell')).toHaveText([
    'Thu 2026-04-30',
    'Dahban',
    'Adel',
    'Hatal',
    'Fawwaz',
    'Zumar',
  ]);
});
