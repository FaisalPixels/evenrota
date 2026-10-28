import { expect, test } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

/** Fairness has one frame per Grade, not a table frame nested in a card (finding 5). */
test('Fairness Grade tables use the surrounding card frame', async ({ page }) => {
  await seedSample(page);
  await page.getByTestId('generate').click();
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots', { timeout: 15_000 });
  await waitForSaved(page);
  await page.goto('/fairness/2026-04');
  await expect(page.getByTestId('fairness-loading')).toHaveCount(0);
  const table = page.getByTestId('fairness-table-consultant');
  await expect(table).toBeVisible();
  await expect(table.locator('..')).toHaveCSS('border-top-width', '0px');
  await expect(page.getByTestId('fairness-grade-consultant')).toHaveCSS('border-top-width', '1px');
});
