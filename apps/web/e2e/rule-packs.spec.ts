import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * Plan 222b, Step 2: the Rule-packs journey on invented data. A fresh
 * department shows the packs panel with no provenance; previewing England
 * shows the diff and cancelling writes nothing; Apply persists settings and
 * provenance with the disclaimer; editing one rule shows the modified line;
 * a downloaded backup restores the provenance intact.
 */
test('rule packs: preview, apply, modified marker, backup round-trip', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Name').fill('Pack Journey Surgery');
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup$/);
  await waitForSaved(page);

  await page.getByRole('navigation', { name: 'Set-up steps' }).getByRole('button', { name: 'Rules' }).click();
  await expect(page.getByRole('heading', { name: 'Rule packs' })).toBeVisible();
  await expect(page.getByText('England TCS', { exact: true })).toBeVisible();
  await expect(page.getByText(/Not legal advice or certification/)).toHaveCount(0);

  // Preview: the diff shows, cancelling writes nothing.
  // PACKS order is EU, England, ACGME general, EM overlay, so England previews second.
  const englandPreview = page.getByRole('button', { name: 'Preview' }).nth(1);
  const before = await page.getByLabel('Maximum hours in the window').inputValue();
  await englandPreview.click();
  await expect(page.getByRole('dialog').getByText('72 h in any rolling 168 h')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Not applied by the pack')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Maximum hours in the window')).toHaveValue(before);
  await expect(page.getByText(/Not legal advice or certification/)).toHaveCount(0);

  // Apply: settings + provenance persisted, disclaimer rendered.
  await englandPreview.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Apply pack' }).click();
  await waitForSaved(page);
  await expect(page.getByText(/Settings based on England TCS v1/).first()).toBeVisible();
  await expect(page.getByLabel('Maximum hours in the window')).toHaveValue('72');

  // Editing one rule shows the modified line.
  await page.getByLabel('Minimum rest (hours)').fill('12');
  await waitForSaved(page);
  await expect(page.getByText('Modified after the pack was applied.')).toBeVisible();

  // Backup round-trip keeps the provenance.
  await page.goto('/settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  const path = await download.path();
  expect(path).toBeTruthy();

  await page.goto('/');
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByLabel('Department name').fill('Pack Journey Surgery');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await waitForSaved(page);

  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles(path!);
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await waitForSaved(page);

  await page.goto('/setup?step=rules');
  await expect(page.getByText(/Settings based on England TCS v1/).first()).toBeVisible();
  await expect(page.getByText('Modified after the pack was applied.')).toBeVisible();
});

/** Gate n for the pack surface: panel + open preview, light and dark, RTL, 0 violations, no overflow. */
test('rule-pack panel and preview report 0 axe violations (light/dark/RTL)', async ({ page }) => {
  test.setTimeout(180_000);
  await seedSample(page);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/setup?step=rules&dir=rtl');
    await expect(page.getByRole('heading', { level: 4, name: 'Rule packs' })).toBeVisible();
    await page.getByRole('button', { name: 'Preview' }).nth(1).click();
    await expect(page.getByRole('dialog').getByText('72 h in any rolling 168 h')).toBeVisible();
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
    );
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations, violations.map((v) => `${v.id} (${v.nodes.length} targets)`).join('\n')).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `preview overflows horizontally by ${overflow}px in ${colorScheme}`).toBeLessThanOrEqual(1);
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  }
});
