/**
 * Plan 220b's journey: a department with a home backup Slot and a home
 * factor below 1 — editable through the Slot form, generated, shown in the
 * grid with its plain-text legend, recorded with call-back hours in the
 * panel, and carried by the Excel export. Invented data only.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import ExcelJS from 'exceljs';
import { sampleDepartmentRecord, emptyMonth } from '../src/state/factory';
import { SCHEMA_VERSION } from '../src/state/types';
import { seedSample, waitForSaved } from './helpers/seed';

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** A home backup surgeon linked to the consultant Night Slot, a factor of 0.5, one recorded call-back. */
function callTypesBackup() {
  const r = sampleDepartmentRecord({ newId: () => 'calltypes-browser' });
  const night = r.department.slots.find(s => s.id === 'cons')!;
  night.name = 'Night';
  r.department.slots = [
    night,
    { id: 'backup', name: 'Backup Surgeon', gradeIds: ['senior'], hours: { weekday: { start: '07:00', hours: 24 } }, presence: 'home', tier: 'backup', primarySlotId: 'cons' },
  ];
  r.department.doctors = r.department.doctors.filter(d => d.gradeId === 'consultant' || d.gradeId === 'senior');
  r.department.rules.minRest = { ...r.department.rules.minRest, homeFactor: 0.5 };
  r.department.academicDay = undefined;
  const calls = [
    { date: '2026-04-01', slotId: 'cons', doctorId: 'c1' },
    { date: '2026-04-01', slotId: 'backup', doctorId: 's1', callBackHours: 3.5 },
  ];
  r.months['2026-04'] = { ...emptyMonth('2026-04'), draft: calls, pinned: [], revisions: [] };
  return { app: 'rota', schemaVersion: SCHEMA_VERSION, exportedAt: '2026-04-01T12:00:00Z', state: { schemaVersion: SCHEMA_VERSION, departments: [r], activeDepartmentId: r.department.id, lastBackupAt: null } };
}

async function restore(page: Page): Promise<void> {
  await seedSample(page);
  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles({ name: 'invented-call-types.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(callTypesBackup())) });
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await waitForSaved(page);
}

async function axe(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  expect((await new AxeBuilder({ page }).withTags(tags).analyze()).violations).toEqual([]);
}

test.describe('call types', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`home backup identity, legend, call-back and export in ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.clock.setFixedTime(new Date('2026-04-01T12:00:00Z'));
      await restore(page);

      // The Slot form edits the identity through the shared core operation.
      await page.goto('/setup?step=slots');
      await page.getByRole('row', { name: /Backup Surgeon/ }).getByRole('button', { name: 'Edit', exact: true }).click();
      const form = page.getByRole('dialog');
      await expect(form.getByLabel('Presence')).toHaveValue('home');
      await expect(form.getByLabel('Call tier')).toHaveValue('backup');
      await expect(form.getByLabel('Primary Slot')).toHaveValue('cons');
      await axe(page);
      await form.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByRole('row', { name: /Backup Surgeon/ })).toContainText('home · backup for Night');

      // The grid: suffixed header, plain-text legend, the panel's call-back field.
      await page.goto('/rota/2026-04?dir=rtl');
      await expect(page.getByRole('columnheader', { name: 'Backup Surgeon · home, backup for Night' })).toBeVisible();
      await expect(page.getByTestId('rota-grid-legend')).toContainText('Backup Surgeon: home, backup for Night');
      await expect(page.getByTestId('rota-grid-legend')).toContainText('HC home call, PC post-call, NF night float');
      await axe(page);
      await page.getByTestId('cell-2026-04-01-backup').click();
      await expect(page.getByTestId('slot-identity')).toHaveText('home · backup for Night');
      const field = page.getByLabel('Call-back hours, S1');
      await expect(field).toHaveValue('3.5');

      // Generate still covers both Slots, and the export carries the legend.
      // The fixed clock is paused first: the generate indicator's timers
      // never fire under a frozen clock.
      await page.clock.pauseAt(new Date('2026-04-01T12:00:00Z'));
      await page.getByTestId('generate').click();
      // The month already carries the restored Calls, so Generate confirms first.
      await page.getByRole('dialog').getByRole('button', { name: 'Replace the Draft' }).click();
      await page.clock.resume();
      await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 90_000 });
      await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots', { timeout: 15_000 });

      const download = page.waitForEvent('download');
      await page.getByTestId('export-excel').click();
      const file = await download;
      const bytes = (await import('fs')).readFileSync(await file.path());
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      const sheet = workbook.worksheets[0]!;
      expect(String(sheet.getCell('A5').value)).toContain('Backup Surgeon: home, backup for Night');
      expect(String(sheet.getCell('C6').value)).toBe('Night');
      expect(String(sheet.getCell('D6').value)).toBe('Backup Surgeon · home, backup for Night');
      expect(String(sheet.getCell('A6').value)).toBe('Date');
    });
  }
});
