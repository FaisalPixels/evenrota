import { expect, test } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * Plan 006: the Opening Balance step. Filling one previous-month cell is the
 * minimum to finish; the app then lands on the first month's inputs.
 */
test('one Opening Balance cell is enough to finish setup', async ({ page }) => {
  await seedSample(page);

  await page.goto('/setup?step=opening');
  await expect(page).toHaveURL(/step=opening/);

  // 2026-04 is the sample's first month, so the grid shows 29–31 March 2026.
  await expect(page.getByText('End of the previous month (required)')).toBeVisible();
  await page.getByLabel('Consultant — Mon 2026-03-30').selectOption({ label: 'C1' });

  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page).toHaveURL(/\/inputs\/2026-04$/);

  // The record is complete and survives a reload.
  await waitForSaved(page);
  await page.reload();
  await expect(page).toHaveURL(/\/inputs\/2026-04$/);
});

test('Skip for now warns and still lets setup finish', async ({ page }) => {
  await seedSample(page);

  await page.goto('/setup?step=opening');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByText(/start from zero in April 2026/)).toBeVisible();

  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page).toHaveURL(/\/inputs\/2026-04$/);
});
