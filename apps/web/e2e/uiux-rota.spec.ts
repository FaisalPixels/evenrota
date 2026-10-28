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

test('a keyboard user skips the grid to reach Share', async ({ page }) => {
  await seedSample(page);
  const skip = page.getByTestId('skip-to-share');
  await skip.focus();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('share')).toBeFocused();
});

test('a published empty month keeps its validation summary', async ({ page }) => {
  await seedSample(page);
  await expect(page.getByTestId('first-draft')).toBeVisible();
  await page.getByTestId('publish').click();
  const download = page.waitForEvent('download');
  await page.getByTestId('publish-confirm').click();
  await download;
  await expect(page.getByTestId('published-badge')).toBeVisible();
  await expect(page.getByTestId('first-draft')).toHaveCount(0);
  await expect(page.getByTestId('rota-status')).toBeVisible();
  await expect(page.getByTestId('status-counts')).toBeVisible();
});
