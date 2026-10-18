import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { sampleDepartmentRecord } from '../src/state/factory';
import { genericPreset } from '@rota/engine';
import { SCHEMA_VERSION } from '../src/state/types';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * The 221 fairness measures against the real engine worker, in Chromium and
 * WebKit: a department is configured through the real controls (a Slot's
 * burden class, the fairness weights, the late-finish threshold, the weekend
 * unit and a burden-class weight), the month is generated and published, and
 * the Fairness page's plain-text measure columns and the Compare page's new
 * ranges carry the engine's numbers. Nothing recomputes engine values.
 */

/** One small two-doctor consultant department: day Calls end 20:00, the other Slot is overnight. */
function measureRecord() {
  const r = sampleDepartmentRecord({ newId: () => 'fairness-measures' });
  r.department.name = 'Invented measurers';
  r.department.rules = genericPreset().rules;
  r.department.weekendDays = [5, 6];
  r.department.slots = [
    { id: 'day', name: 'Day duty', gradeIds: ['consultant'], hours: { weekday: { start: '08:00', hours: 12 } }, burdenClass: 'hot' },
    { id: 'night-call', name: 'Night duty', gradeIds: ['consultant'], hours: { weekday: { start: '07:00', hours: 24 } } },
  ];
  r.department.doctors = [
    { id: 'a', name: 'Doctor A', gradeId: 'consultant' },
    { id: 'b', name: 'دكتور ب', gradeId: 'consultant' },
  ];
  r.department.academicDay = undefined;
  r.history = [];
  r.months = {};
  // Only cover, one-per-day, availability and fairness stay on: a fast solve.
  for (const [id, value] of Object.entries(r.department.rules)) {
    if (!['cover', 'onePerDay', 'availability', 'fairness'].includes(id)) value.strength = 'off';
  }
  return r;
}

async function restoreInventedDepartment(page: Page): Promise<void> {
  const r = measureRecord();
  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles({
    name: 'invented-fairness-measures.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      app: 'rota',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2026-04-01T00:00:00Z',
      state: { schemaVersion: SCHEMA_VERSION, departments: [r], activeDepartmentId: r.department.id, lastBackupAt: null },
    })),
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await waitForSaved(page);
}

/** The 221 controls, clicked for real: the Slot tag, the weights, the threshold, the unit and the burden list. */
async function configureMeasures(page: Page): Promise<void> {
  // The Slot form's burden-class field, on the tagged day Slot.
  await page.goto('/setup?step=slots&dir=rtl');
  await page.getByRole('row', { name: /Day duty/ }).getByRole('button', { name: 'Edit', exact: true }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByLabel('Burden class')).toHaveValue('hot');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await waitForSaved(page);

  // The fairness rule's weights, threshold, weekend unit and burden weights.
  await page.goto('/setup?step=rules');
  await page.getByLabel('Night weight').fill('10');
  await page.getByLabel('Late-finish weight').fill('5');
  await page.getByLabel('Late finish after').fill('18:00');
  await page.getByLabel('Weekend fairness unit').selectOption('days');
  const list = page.getByTestId('setup-fairness-burden-weights');
  await list.getByLabel('Burden class').fill('hot');
  await list.getByRole('button', { name: 'Add a burden class' }).click();
  await list.getByLabel('Weight').fill('5');
  await waitForSaved(page);
  // Every configured key is presence, not positivity: 0 keeps the extended rows.
  await expect(list.getByTestId('setup-fairness-burden-hot')).toBeVisible();
}

for (const timezoneId of ['Asia/Riyadh', 'America/New_York']) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`burden class, weights, threshold and unit flow into fairness and compare in ${colorScheme} RTL`, async ({ page }) => {
        test.slow();
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await seedSample(page);
        await restoreInventedDepartment(page);
        await configureMeasures(page);

        // Generate and publish April through the plan 011 UI. This department
        // solves in well under a second, so the indicator can be gone before
        // the wait attaches; the status and counts below are the real gate.
        await page.goto('/rota/2026-04');
        await page.getByTestId('generate').click();
        await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 }).catch(() => {});
        await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
        await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
        await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots · 0 Strict breaks', { timeout: 15_000 });
        const downloadPromise = page.waitForEvent('download');
        await page.getByTestId('publish').click();
        await page.getByTestId('publish-confirm').click();
        await downloadPromise;
        await waitForSaved(page);

        // The Fairness page shows the plain-text measure columns: bands where
        // a weight prices the measure, counts otherwise, exposure as the
        // second plain number, and the class header as typed.
        await page.goto('/fairness/2026-04');
        const card = page.getByTestId('fairness-grade-consultant');
        await expect(card).toBeVisible({ timeout: 30_000 });
        const nights = card.locator('[data-testid^="fairness-night-"]');
        await expect(nights).toHaveCount(2);
        for (let i = 0; i < 2; i++) {
          await expect(nights.nth(i)).toContainText(/\d+ \(\d+–\d+\)/);
          await expect(nights.nth(i)).not.toHaveClass(/text-hard/);
        }
        // Late finishes count (the 08:00+12h day Call ends 20:00), unpriced classes stay plain.
        await expect(card.locator('[data-testid^="fairness-lateFinish-"]').first()).toContainText(/\d/);
        await expect(card.locator('[data-testid^="fairness-burden-"][data-testid$="-hot"]').first()).toContainText(/\d+ \(\d+–\d+\)/);
        // Eligible exposure is a plain second number beside each measure count.
        await expect(card.locator('[data-testid^="fairness-exposure-"]').first()).toContainText(/^\d+$/);
        await expect(page.getByRole('columnheader', { name: 'hot' })).toBeVisible();
        await expect(page.getByTestId('fairness-notes')).toContainText('eligible days');

        // The Compare page shows the per-Grade measure ranges and the class range.
        await page.goto('/compare/2026-04');
        await expect(page.getByTestId('compare-table')).toBeVisible();
        await expect(page.getByTestId('compare-real-nights-consultant')).toHaveText(/^\d+–\d+$/);
        await expect(page.getByTestId('compare-real-lateFinishes-consultant')).toHaveText(/^\d+–\d+$/);
        await page.getByTestId('compare-run').click();
        await expect(page.getByTestId('compare-engine-meta')).toBeVisible({ timeout: 120_000 });
        await expect(page.getByTestId('compare-engine-nights-consultant')).toHaveText(/^\d+–\d+$/);
        await expect(page.getByTestId('compare-real-burden-hot')).toHaveText(/^\d+–\d+$/);
        await expect(page.getByTestId('compare-engine-burden-hot')).toHaveText(/^\d+–\d+$/);

        // The changed screens pass axe in this theme, and RTL clips nothing.
        await page.goto('/fairness/2026-04');
        await expect(card).toBeVisible({ timeout: 30_000 });
        expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
        await page.screenshot({ path: `/tmp/221b-fairness-${colorScheme}-${timezoneId.replace('/', '-')}-${test.info().project.name}.png`, fullPage: true });
      });
    }
  });
}
