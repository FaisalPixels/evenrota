import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { sampleDepartmentRecord } from '../src/state/factory';
import { genericPreset } from '@rota/engine';
import { SCHEMA_VERSION } from '../src/state/types';
import { seedSample, waitForSaved } from './helpers/seed';

for (const timezoneId of ['Asia/Riyadh', 'America/New_York']) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`cycle form, refusal, generate and publish in ${colorScheme} RTL`, async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await seedSample(page);
        const r = sampleDepartmentRecord({ newId: () => 'cycles-browser' });
        r.department.name = 'Invented hospitalists';
        r.department.rules = genericPreset().rules;
        r.department.slots = [{ id: 'day', name: 'نهار ٣ ۴', gradeIds: ['consultant'], hours: { weekday: { start: '08:00', hours: 12 } } }];
        r.department.doctors = [{ id: 'a', name: 'Doctor A', gradeId: 'consultant' }, { id: 'b', name: 'دكتور ب', gradeId: 'consultant' }];
        r.department.academicDay = undefined;
        r.history = []; r.months = {};
        // The department makes the explicit choice to switch off unrelated caps.
        for (const [id, value] of Object.entries(r.department.rules)) {
          if (!['cover', 'onePerDay', 'availability', 'cycleBlock', 'cycleRest', 'cycleRhythm', 'fairness'].includes(id)) value.strength = 'off';
        }
        await page.goto('/settings');
        await page.getByLabel('Backup file').setInputFiles({ name: 'invented-cycles.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'rota', schemaVersion: SCHEMA_VERSION, exportedAt: '2026-04-01T00:00:00Z', state: { schemaVersion: SCHEMA_VERSION, departments: [r], activeDepartmentId: r.department.id, lastBackupAt: null } })) });
        await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
        await waitForSaved(page);
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto('/setup?step=slots&dir=rtl');
        const edit = () => page.getByRole('row', { name: /نهار ٣ ۴/ }).getByRole('button', { name: 'Edit', exact: true }).click();
        await edit();
        const form = page.getByRole('dialog');
        await form.getByLabel('Repeating cycle', { exact: true }).check();
        await form.getByLabel('Anchor date').fill('2026-03-29');
        await form.getByLabel('On days', { exact: true }).fill('4');
        await form.getByLabel('Off days', { exact: true }).fill('3');
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(form.getByRole('alert')).toContainText('cannot tile one Slot');
        await form.getByLabel('On days', { exact: true }).fill('٧');
        await form.getByLabel('Off days', { exact: true }).fill('۷');
        await form.getByLabel('Total fairness unit').selectOption('blocks');
        for (const [n, doctor, line] of [[1, 'a', '١'], [2, 'b', '۲']] as const) {
          await form.getByRole('button', { name: 'Add Start line', exact: true }).click();
          await form.getByLabel(`Doctor for Start line ${n}`, { exact: true }).selectOption(doctor);
          await form.getByLabel(`Start line ${n}`, { exact: true }).fill(line);
        }
        await expect(form.getByRole('table')).toContainText('2026-03-29 – 2026-04-04');
        await form.getByLabel('Night Float', { exact: true }).check();
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(form.getByRole('alert')).toContainText('Choose either Night Float');
        await form.getByLabel('Night Float', { exact: true }).uncheck();
        await form.getByLabel('Anchor date').scrollIntoViewIfNeeded();
        expect((await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
        await page.screenshot({ path: `/tmp/219b-cycle-${colorScheme}-${timezoneId.replace('/', '-')}-${test.info().project.name}.png` });
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        await waitForSaved(page);
        await edit();
        await expect(form.getByLabel('On days', { exact: true })).toHaveValue('7');
        await expect(form.getByLabel('Start line 2', { exact: true })).toHaveValue('2');
        await form.getByRole('button', { name: 'Cancel', exact: true }).click();
        await page.goto('/rota/2026-04');
        await page.getByTestId('generate').click();
        await expect(page.getByTestId('publish')).toBeEnabled();
        await expect(page.getByTestId('cell-2026-04-01-day')).toContainText('Doctor A');
        await expect(page.getByTestId('cell-2026-04-05-day')).toContainText('دكتور ب');
        await page.getByTestId('publish').click();
        await page.getByTestId('publish-confirm').click();
        await waitForSaved(page);
        await page.goto('/setup?step=slots&dir=rtl');
        await edit();
        await form.getByLabel('Repeating cycle', { exact: true }).uncheck();
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        await waitForSaved(page);
        await page.goto('/rota/2026-04');
        await expect(page.getByTestId('cell-2026-04-01-day')).toContainText('Doctor A');
        await page.reload();
        await expect(page.getByTestId('cell-2026-04-05-day')).toContainText('دكتور ب');
      });
    }
  });
}
