import { expect, test } from '@playwright/test';
import { seedSample } from './helpers/seed';

/** Setup hierarchy and coarse-pointer targets (UI/UX pass 2, finding 3). */
test.use({ hasTouch: true });

test('Setup has a clear page heading and 44 px step targets on touch screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSample(page);
  await page.goto('/setup?step=department');
  await expect(page.getByRole('heading', { level: 2, name: 'Setup', exact: true })).toBeVisible();
  const firstStep = page.getByRole('navigation', { name: 'Set-up steps' }).getByRole('button').first();
  await expect(firstStep).toBeVisible();
  const box = await firstStep.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(43.99);

  const checkboxLabel = page.locator('main label:has(> input[type="checkbox"])').first();
  const labelBox = await checkboxLabel.boundingBox();
  expect(labelBox).not.toBeNull();
  expect(labelBox!.height).toBeGreaterThanOrEqual(43.99);

  await page.goto('/setup?step=rules');
  await expect(page.getByRole('heading', { level: 3, name: 'Rules', exact: true })).toBeVisible();
  for (const target of [page.getByLabel('OR Day — Strength'), page.locator('main input[type="number"]').first(), page.getByRole('link', { name: /^Source:/ }).first()]) {
    const controlBox = await target.boundingBox();
    expect(controlBox).not.toBeNull();
    expect(controlBox!.height).toBeGreaterThanOrEqual(43.99);
  }
});
