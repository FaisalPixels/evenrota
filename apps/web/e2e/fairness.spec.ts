import { expect, test, type Page } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * The Fairness page (plan 013, spec §9) against the real engine worker, in
 * Chromium and WebKit: a generated sample month sits inside its per-Grade
 * fair bands, the Calls cells carry bands and distance colours, and the
 * month/Training Year tabs navigate on real worker results.
 */

async function waitGenerated(page: Page): Promise<void> {
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
}

test.describe('fairness view', () => {
  test('a generated month sits inside its fair bands, and both tabs navigate with real worker results', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await waitForSaved(page);

    await page.goto('/fairness/2026-04');
    const juniorCard = page.getByTestId('fairness-grade-junior');
    await expect(juniorCard).toBeVisible();

    const calls = page.locator('[data-testid^="fairness-calls-"]');
    await expect(calls).toHaveCount(16); // 4 consultants + 4 seniors + 8 juniors
    // Every Calls cell shows a fair band, e.g. "8 (7–8)".
    await expect(page.locator('[data-testid^="fairness-calls-"]:not(:has-text("("))')).toHaveCount(0);
    // All eight Juniors individually…
    const juniors = juniorCard.locator('[data-testid^="fairness-calls-"]');
    await expect(juniors).toHaveCount(8);
    for (let i = 0; i < 8; i++) {
      await expect(juniors.nth(i)).toContainText(/\d+ \(\d+–\d+\)/);
    }
    // …and no cell is two or more outside its band: a generated sample month
    // is fair by construction.
    await expect(page.locator('[data-testid^="fairness-calls-"].text-hard')).toHaveCount(0);

    // The Training Year tab validates its months through the same worker.
    await page.getByRole('tab', { name: 'Training Year' }).click();
    const yearTable = page.getByTestId('fairness-year-table');
    await expect(yearTable).toBeVisible();
    // The sample's Training Year starts in October: seven months up to April,
    // so Doctor + 7 months + 3 YTD columns.
    await expect(yearTable.getByRole('columnheader')).toHaveCount(11);
    // No earlier month has Calls; April does.
    await expect(yearTable.getByTestId('fairness-year-j1-2025-10')).toHaveText('—');
    const j1April = yearTable.getByTestId('fairness-year-j1-2026-04');
    await expect(j1April).not.toHaveText('—');
    // With no earlier months, the YTD column equals April's count.
    await expect(yearTable.getByTestId('fairness-year-ytd-calls-j1')).toHaveText((await j1April.textContent())!);

    // Back to the month tab, still showing the worker's rows.
    await page.getByRole('tab', { name: 'This month' }).click();
    await expect(page.getByTestId('fairness-grade-junior')).toBeVisible();
    await expect(calls).toHaveCount(16);
  });

  test('month navigation reaches months without Calls and shows the empty state', async ({ page }) => {
    await seedSample(page);

    await page.goto('/fairness/2026-04');
    await expect(page.getByTestId('fairness-empty')).toBeVisible();
    await expect(page.getByTestId('fairness-using')).toHaveText('Using: Draft');

    await page.getByLabel('Next month').click();
    await expect(page).toHaveURL(/\/fairness\/2026-05$/);
    await expect(page.getByTestId('fairness-empty')).toBeVisible();

    await page.getByLabel('Previous month').click();
    await expect(page).toHaveURL(/\/fairness\/2026-04$/);
    await expect(page.getByTestId('fairness-empty')).toBeVisible();
  });
});
