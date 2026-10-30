import { expect, test } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

test('Opening Balance rejects malformed text months without persisting them', async ({ page }) => {
  await seedSample(page);
  await page.goto('/setup?step=opening');
  const month = page.getByLabel('First month to schedule');
  await expect(month).toHaveValue('2026-04');
  // Exercise browsers without a native month picker in either project.
  await month.evaluate((input: HTMLInputElement) => { input.type = 'text'; });
  await month.fill('2026-102026-11');
  await expect(month).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Enter a valid month in YYYY-MM format.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish setup' })).toBeDisabled();
  await page.reload();
  await expect(month).toHaveValue('2026-04');

  await month.evaluate((input: HTMLInputElement) => { input.type = 'text'; });
  await month.fill('2026-0');
  await expect(month).toHaveAttribute('aria-invalid', 'true');
  await month.fill('2026-11');
  await expect(month).not.toHaveAttribute('aria-invalid', 'true');
  await waitForSaved(page);
  await page.reload();
  await expect(month).toHaveValue('2026-11');
  await month.fill('');
  await waitForSaved(page);
  await page.reload();
  await expect(month).toHaveValue('');
});
