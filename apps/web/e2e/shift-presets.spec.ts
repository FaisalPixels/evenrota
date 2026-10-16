import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { seedSample, waitForSaved } from './helpers/seed';
import { SCHEMA_VERSION } from '../src/state/types';

for (const [preset, slots] of [['emergency-3x8h', ['Morning', 'Evening', 'Night']], ['medicine-2x12h', ['Day', 'Night']]] as const) {
  test(`${preset}: create, edit, generate, publish and reload`, async ({ page }) => {
    await seedSample(page);
    await page.goto('/');
    await page.getByLabel('Name', { exact: true }).fill('Shift department');
    await page.getByRole('combobox', { name: 'Preset', exact: true }).selectOption(preset);
    await expect(page.getByLabel('Preset')).toContainText('editable starting point, not a compliance standard');
    await page.getByRole('button', { name: 'Create department' }).click();
    await expect(page.getByText(/An editable starting point, not a compliance standard or certification/)).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    for (let i = 0; i < 12; i++) {
      await page.getByRole('button', { name: 'Add doctor', exact: true }).click();
      await page.getByLabel('Name', { exact: true }).fill(`Doctor ${String.fromCharCode(65 + i)}`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('cell', { name: `Doctor ${String.fromCharCode(65 + i)}`, exact: true })).toBeVisible();
    }
    await waitForSaved(page);
    await page.goto('/setup?step=slots');
    for (const name of slots) await expect(page.getByRole('cell', { name, exact: true })).toBeVisible();
    const row = page.getByRole('row').filter({ has: page.getByText('Night', { exact: true }) });
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill('ليل ٣ ۴');
    await page.getByLabel('Override Call Gap', { exact: true }).check();
    await page.getByLabel('Call Gap for this Slot', { exact: true }).fill('٢');
    await page.getByLabel('Override maximum consecutive nights').check();
    await page.getByLabel('Maximum consecutive nights in this Slot').fill('۲');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByText('· gap 2', { exact: true })).toBeVisible();
    await page.getByRole('row').filter({ has: page.getByText('ليل ٣ ۴', { exact: true }) }).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Call Gap for this Slot')).toHaveValue('2');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    await expect(page.getByLabel('Call Gap for this Slot')).toBeVisible();
    expect(await page.getByLabel('Call Gap for this Slot').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })).toBe(true);
    expect(await page.getByRole('group', { name: 'Runs on' }).getByRole('checkbox').evaluateAll(elements => elements.every(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }))).toBe(true);
    if (test.info().project.name === 'chromium') {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
        expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.documentElement.dir = 'ltr'; });
    // Clear to inheritance before generation: prove only preset rule values are used.
    await page.getByLabel('Override Call Gap', { exact: true }).uncheck();
    await page.getByLabel('Override maximum consecutive nights').uncheck();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(page);
    await page.goto('/setup?step=opening');
    await page.getByLabel('First month to schedule').fill('2026-04');
    await page.getByRole('button', { name: 'Skip for now', exact: true }).click();
    await page.getByRole('button', { name: 'Finish setup', exact: true }).click();
    await waitForSaved(page);
    await page.goto('/rota/2026-04');
    await page.getByTestId('generate').click();
    await expect(page.getByTestId('generate')).toBeEnabled({ timeout: 90_000 });
    await page.getByTestId('publish').click();
    await expect(page.getByTestId('publish-counts')).toHaveText('0 empty Slots · 0 Strict break(s)');
    const download = page.waitForEvent('download');
    await page.getByTestId('publish-confirm').click();
    const payload = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
    const record = payload.state.departments.find((r: { presetId: string }) => r.presetId === preset);
    expect(payload.schemaVersion).toBe(SCHEMA_VERSION);
    expect(record.months['2026-04'].revisions[0].calls).toHaveLength(slots.length * 30);
    expect(record.department.slots.every((s: object) => !('callGapMinDays' in s) && !('maxConsecutiveNights' in s))).toBe(true);
    await waitForSaved(page); await page.reload();
    await expect(page.getByTestId('published-badge')).toContainText('Published');
    await expect(page.getByTestId('make-changes')).toBeVisible();
  });
}
