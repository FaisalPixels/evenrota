import { expect, test, type Page } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * Comparing a published month with the engine (plan 014, spec §8), against
 * the real worker in Chromium and WebKit: generate and publish through the
 * plan 011 UI, compare on /compare/2026-04, and put the engine's version in
 * as a new Draft through its confirmation gate. The comparison itself must
 * never mutate storage; the confirmed replacement survives a reload with the
 * month's Revisions intact.
 */

async function waitGenerated(page: Page): Promise<void> {
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots · 0 Strict breaks', { timeout: 15_000 });
}

test.describe('compare with the engine', () => {
  test('the Rota page links to Compare only for published months, and the comparison runs in both columns', async ({ page }) => {
    await seedSample(page);

    // Nothing published yet: no link, and the Compare page is closed.
    await expect(page.getByTestId('compare-link')).toHaveCount(0);
    await page.goto('/compare/2026-04');
    await expect(page.getByTestId('compare-not-eligible')).toBeVisible();
    await page.goto('/compare/2026-05');
    await expect(page.getByTestId('compare-not-eligible')).toBeVisible();

    // Generate and publish through the plan 011 UI; every publish downloads
    // its backup, which this journey does not need.
    await page.goto('/rota/2026-04');
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('publish').click();
    await expect(page.getByTestId('publish-dialog')).toBeVisible();
    await page.getByTestId('publish-confirm').click();
    await downloadPromise;
    await waitForSaved(page);

    // The published month now links to its comparison.
    await expect(page.getByTestId('compare-link')).toBeVisible();
    await page.getByTestId('compare-link').click();
    await expect(page).toHaveURL(/\/compare\/2026-04$/);

    // The caveat is always shown, and the real side is the official Calls.
    await expect(page.getByTestId('compare-caveat')).toContainText('Comparison is only as good as the OR Days and clinics entered in Setup.');
    await expect(page.getByTestId('compare-using')).toHaveText('Real side: Published');
    await expect(page.getByTestId('compare-table')).toBeVisible();
    await expect(page.getByTestId('compare-real-empty')).toHaveText('0');

    // Run the engine for this month: no Pins, the identical monthInput.
    await page.getByTestId('compare-run').click();
    await expect(page.getByTestId('compare-engine-meta')).toBeVisible({ timeout: 120_000 });
    // The generated month covers every Slot, so the Engine column shows 0 empty Slots.
    await expect(page.getByTestId('compare-engine-empty')).toHaveText('0');
    await expect(page.getByTestId('compare-differences')).toBeVisible();
    await expect(page.getByTestId('compare-differences-summary')).toContainText(/cells are the same; \d+ differ/);
  });

  test('a confirmed "Use as Draft" survives a reload with Revisions intact', async ({ page }) => {
    test.slow();
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('publish').click();
    await page.getByTestId('publish-confirm').click();
    await downloadPromise;
    await waitForSaved(page);

    await page.goto('/compare/2026-04');
    await expect(page.getByTestId('compare-table')).toBeVisible();
    await page.getByTestId('compare-run').click();
    await expect(page.getByTestId('compare-engine-meta')).toBeVisible({ timeout: 120_000 });

    // The confirmation gate names exactly what is and is not replaced.
    await page.getByTestId('compare-use-draft').click();
    const dialog = page.getByTestId('compare-use-draft-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('This replaces the working copy. The Published Rota and its Revisions stay as they are.');
    await page.getByTestId('compare-use-draft-confirm').click();
    await expect(dialog).not.toBeVisible();
    await waitForSaved(page);

    await page.reload();
    await waitForSaved(page);

    // The month is still published — its Revisions survived the replacement —
    // and its working copy is now the engine's version (unpublished changes).
    await page.goto('/rota/2026-04');
    await expect(page.getByTestId('published-badge')).toBeVisible();
    await expect(page.getByTestId('unpublished-banner')).toBeVisible();
    await expect(page.getByTestId('compare-link')).toBeVisible();

    // And the comparison is still open for the month.
    await page.goto('/compare/2026-04');
    await expect(page.getByTestId('compare-table')).toBeVisible();
    await expect(page.getByTestId('compare-using')).toHaveText('Real side: Published');
  });
});
