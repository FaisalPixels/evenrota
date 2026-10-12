import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import ExcelJS from 'exceljs';
import { sampleDepartmentRecord, emptyMonth } from '../src/state/factory';
import { SCHEMA_VERSION } from '../src/state/types';
import { seedSample, waitForSaved } from './helpers/seed';

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const date = '2026-04-01';
const cell = (page: Page) => page.getByTestId(`cell-${date}-cons`);
function staffingBackup(published = false) {
  const r = sampleDepartmentRecord({ newId: () => 'staffing-browser' });
  r.department.slots = [{ ...r.department.slots[0]!, count: { weekday: 3 }, weekendBlock: false, hours: { weekday: { start: '07:00', hours: 8 } } }];
  r.department.doctors = r.department.doctors.filter(d => d.gradeId === 'consultant');
  r.department.doctors[1]!.name = 'د. اختبار ٣ ۴';
  r.department.academicDay = undefined;
  const calls = [
    { date, slotId: 'cons', doctorId: 'c1' }, { date, slotId: 'cons', doctorId: 'c2' },
    { date: '2026-04-03', slotId: 'cons', doctorId: 'c3' }, { date: '2026-04-03', slotId: 'cons', doctorId: 'c4' },
  ];
  r.months['2026-04'] = { ...emptyMonth('2026-04'), draft: calls, pinned: [calls[0]!], revisions: published ? [{ number: 0, publishedAt: '2026-03-30T12:00:00Z', calls, changes: [] }] : [] };
  return { app: 'rota', schemaVersion: SCHEMA_VERSION, exportedAt: '2026-04-01T12:00:00Z', state: { schemaVersion: SCHEMA_VERSION, departments: [r], activeDepartmentId: r.department.id, lastBackupAt: null } };
}
async function restore(page: Page, published = false) {
  await seedSample(page);
  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles({ name: 'invented-staffing.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(staffingBackup(published))) });
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await waitForSaved(page);
  await page.goto('/rota/2026-04');
  await expect(cell(page)).toContainText('د. اختبار ٣ ۴');
  await expect(page.getByText('Checking rules…')).toHaveCount(0);
}
async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  expect((await new AxeBuilder({ page }).withTags(tags).analyze()).violations).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`staffing controls, lists and restore in ${colorScheme} RTL`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.clock.setFixedTime(new Date('2026-04-01T12:00:00Z'));
    await restore(page);
    await page.goto('/setup?step=slots&dir=rtl');
    await page.getByRole('row', { name: /Consultant/ }).getByRole('button', { name: 'Edit', exact: true }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Weekday doctors').fill('٢');
    await form.getByLabel('Different staffing at weekends').check();
    await form.getByLabel('Weekend doctors').fill('۳');
    await form.getByLabel('Different staffing on Holidays').check();
    await form.getByLabel('Holiday doctors').fill('1');
    await axe(page);
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('row', { name: /Consultant/ }).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(form.getByLabel('Weekday doctors')).toHaveValue('2');
    await expect(form.getByLabel('Weekend doctors')).toHaveValue('3');
    await form.getByLabel('Different staffing at weekends').uncheck();
    await form.getByLabel('Different staffing on Holidays').uncheck();
    await form.getByLabel('Weekday doctors').fill('3');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(page);
    await page.goto('/setup?step=opening&dir=rtl');
    const add = page.getByRole('combobox', { name: /^Add doctor — Consultant — Sun 2026-03-29$/ });
    await add.selectOption('c1');
    await add.selectOption('c2');
    const replace = page.getByRole('combobox', { name: /^Replace د\. اختبار ٣ ۴ — Consultant — Sun 2026-03-29$/ });
    await replace.selectOption('c3');
    await expect(page.getByRole('combobox', { name: /^Replace C1 — Consultant — Sun 2026-03-29$/ })).toHaveValue('c1');
    await page.getByRole('combobox', { name: /^Replace C3 — Consultant — Sun 2026-03-29$/ }).selectOption('');
    await add.selectOption('c2');
    await axe(page);
    await waitForSaved(page);
    await page.goto('/rota/2026-04?dir=rtl');
    await cell(page).click();
    const panel = page.getByTestId('slot-panel');
    await expect(cell(page)).toContainText('2 of 3 doctors');
    await panel.getByRole('button', { name: 'Unpin C1', exact: true }).click();
    await panel.getByRole('button', { name: 'Pin C1', exact: true }).click();
    await panel.getByRole('button', { name: 'Remove د. اختبار ٣ ۴', exact: true }).click();
    await expect(cell(page)).not.toContainText('د. اختبار ٣ ۴');
    await expect(cell(page)).toContainText('C1');
    await page.getByTestId('undo').click();
    await expect(cell(page)).toContainText('د. اختبار ٣ ۴');
    await panel.getByRole('button', { name: 'Replace د. اختبار ٣ ۴', exact: true }).click();
    await expect(panel.getByText('Checking rules…')).toHaveCount(0);
    await panel.getByRole('button', { name: /^C3, (Free|Would break)(:|$)/ }).click();
    await expect(cell(page)).toContainText('C3');
    await expect(cell(page)).toContainText('C1');
    await page.getByTestId('undo').click();
    await panel.getByRole('button', { name: 'Add doctor', exact: true }).click();
    await expect(panel.getByText('Checking rules…')).toHaveCount(0);
    await panel.getByRole('button', { name: /^C3, (Free|Would break)(:|$)/ }).click();
    await expect(cell(page)).toContainText('C3');
    await expect(cell(page)).toContainText('د. اختبار ٣ ۴');
    await expect(panel.getByRole('button', { name: 'Add doctor', exact: true })).toBeDisabled();
    await axe(page);
    await waitForSaved(page);
    await page.reload();
    await expect(cell(page)).toContainText('C3');
    await page.goto('/');
    await expect(page.getByTestId('on-call-today')).toContainText('د. اختبار ٣ ۴');
    await expect(page.getByTestId('on-call-today')).toContainText('C3');
    await axe(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/rota/2026-04?dir=rtl');
    await cell(page).click();
    await axe(page);
    await page.screenshot({ path: `/tmp/215b-staffing-${colorScheme}-${test.info().project.name}.png`, fullPage: true });
  });
}

test('a published two-Call swap retains teammates through Undo, reload and discard', async ({ page }) => {
  await restore(page, true);
  await page.getByTestId('make-changes').click();
  await cell(page).click();
  const panel = page.getByTestId('slot-panel');
  await panel.getByRole('button', { name: 'Swap with… C1', exact: true }).click();
  await page.getByTestId('swap-option-2026-04-03-cons-c3').click();
  await expect(page.getByTestId('swap-confirm')).toBeEnabled();
  await page.getByTestId('swap-confirm').click();
  await expect(cell(page)).toContainText('C3');
  await expect(cell(page)).toContainText('د. اختبار ٣ ۴');
  const later = page.getByTestId('cell-2026-04-03-cons');
  await expect(later).toContainText('C1');
  await expect(later).toContainText('C4');
  await page.getByTestId('undo').click();
  await expect(cell(page)).toContainText('C1');
  await panel.getByRole('button', { name: 'Swap with… C1', exact: true }).click();
  await page.getByTestId('swap-option-2026-04-03-cons-c3').click();
  await page.getByTestId('swap-confirm').click();
  await waitForSaved(page);
  await page.reload();
  await expect(cell(page)).toContainText('C3');
  await page.getByTestId('publish-next').click();
  // Both changed doctors are represented as individual scalar transitions.
  await expect(page.getByTestId('publish-changes')).toContainText('C1');
  await expect(page.getByTestId('publish-changes')).toContainText('C3');
  await axe(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByTestId('discard').click();
  await page.getByTestId('discard-confirm').click();
  await expect(cell(page)).toContainText('C1');
  await expect(cell(page)).not.toContainText('C3');
  await cell(page).click();
  await expect(panel.getByRole('button', { name: 'Swap with… C1', exact: true })).toHaveCount(0);
});


for (const colorScheme of ['light', 'dark'] as const) {
  test(`reviewed list import and imported Opening Balance in ${colorScheme} RTL`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await seedSample(page);
    await page.goto('/?dir=rtl');
    await page.getByLabel('Name', { exact: true }).fill('Invented list import');
    await page.getByRole('button', { name: 'Create department', exact: true }).click();
    await page.getByRole('button', { name: 'Start from an existing rota' }).click();
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('May').addRows([['Date', 'Day', 'Consultant'], ['31-May-26', 'Sun', 'Invented Alpha / د. تجربة اسم']]);
    await page.getByLabel('Choose one or more .xlsx or .pdf rota files').setInputFiles({ name: 'invented-list.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Names in Consultant').selectOption('list');
    await page.getByLabel('Consultant: Weekday doctors').fill('٢');
    await axe(page);
    await page.getByLabel('Grade for Consultant', { exact: true }).selectOption({ label: 'Attending' });
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Invented Alpha');
    await expect(page.getByRole('dialog')).toContainText('د. تجربة اسم');
    await page.getByLabel('Grade for Invented Alpha', { exact: true }).selectOption({ label: 'Attending' });
    await page.getByLabel('Grade for د. تجربة اسم', { exact: true }).selectOption({ label: 'Attending' });
    await axe(page);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await axe(page);
    await page.getByRole('button', { name: 'Confirm import', exact: true }).click();
    await expect(page.getByText('The import was applied.')).toBeVisible();
    await page.getByRole('button', { name: 'Check the Slots' }).click();
    await waitForSaved(page);
    await page.goto('/setup?step=opening&dir=rtl');
    const row = page.getByRole('row', { name: /Sun 2026-05-31/ });
    await expect(row).toContainText('Invented Alpha');
    await expect(row).toContainText('د. تجربة اسم');
    await axe(page);
    await page.screenshot({ path: `/tmp/215b-import-${colorScheme}-${test.info().project.name}.png`, fullPage: true });
  });
}
