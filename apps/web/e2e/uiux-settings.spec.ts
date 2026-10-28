import { expect, test } from '@playwright/test';
import { seedSample } from './helpers/seed';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

/** Backup and secondary Settings actions remain easy to tap (finding 9). */
test('Settings controls and action links meet the 44 px touch target', async ({ page }) => {
  await seedSample(page);
  await page.goto('/settings');
  for (const target of [
    page.getByRole('button', { name: 'Download backup' }),
    page.getByRole('button', { name: 'Import a rota' }),
    page.getByRole('link', { name: 'Opening Balance', exact: true }),
    page.getByRole('link', { name: 'Run the engine self-test' }),
    page.locator('main label:has(> input[type="checkbox"])'),
  ]) {
    await expect(target).toBeVisible();
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(43.99);
  }
});
