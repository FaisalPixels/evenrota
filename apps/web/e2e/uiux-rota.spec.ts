import { expect, test } from '@playwright/test';
import { seedSample } from './helpers/seed';

/** Calm first-run and phone presentation of the Rota (UI/UX pass 2). */
test('an ungenerated month explains the next step without an alarming validation summary', async ({ page }) => {
  await seedSample(page);
  await expect(page.getByTestId('first-draft')).toBeVisible();
  await expect(page.getByTestId('rota-status')).toHaveCount(0);
  await expect(page.getByTestId('status-counts')).toHaveCount(0);
  await expect(page.getByTestId('generate')).toBeVisible();
});
