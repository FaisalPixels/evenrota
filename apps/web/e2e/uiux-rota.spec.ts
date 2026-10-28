import { expect, test } from '@playwright/test';
import { seedSample } from './helpers/seed';

test.use({ hasTouch: true });

/** Calm first-run and phone presentation of the Rota (UI/UX pass 2). */
test('an ungenerated month explains the next step without an alarming validation summary', async ({ page }) => {
  await seedSample(page);
  await expect(page.getByTestId('first-draft')).toBeVisible();
  await expect(page.getByTestId('rota-status')).toHaveCount(0);
  await expect(page.getByTestId('status-counts')).toHaveCount(0);
  await expect(page.getByTestId('generate')).toBeVisible();
  const shareFollowsGrid = await page.getByTestId('rota-grid').evaluate((grid) => {
    const share = document.querySelector('[data-testid="share"]');
    return share !== null && (grid.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
  expect(shareFollowsGrid).toBe(true);
});

test('Rota header links meet the 44 px touch target', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSample(page);
  const main = page.getByRole('main');
  for (const name of ['Monthly Inputs', 'Fairness']) {
    const link = main.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  for (const target of [page.getByTestId('generate'), page.getByTestId('cell-2026-04-01-cons')]) {
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});
