import { expect, test, type Page } from '@playwright/test';
import { waitForSaved } from './helpers/seed';

/**
 * Plan 003: the set-up wizard's people steps. Creates a department, adds a
 * consultant with an OR Day and a clinic, attaches a resident to them, and
 * checks it all survives a reload.
 */
async function createDepartment(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill('Setup Test Surgery');
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup/);
}

test('consultants, residents and Attachments set up through the wizard and persist', async ({ page }) => {
  await createDepartment(page);

  // The wizard lists its six steps.
  const stepList = page.getByRole('navigation', { name: 'Set-up steps' });
  await expect(stepList.getByRole('button')).toHaveCount(6);

  // Next moves to the Units and consultants step.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/step=people/);

  // A consultant with an OR Day and an afternoon clinic.
  await page.getByRole('button', { name: 'Add doctor' }).click();
  await page.getByLabel('Name').fill('Test Consultant');
  await page.getByRole('group', { name: 'OR Days' }).getByRole('checkbox', { name: 'Sunday' }).check();
  await page.getByRole('button', { name: 'Add session' }).click();
  await page.getByLabel('Weekday', { exact: true }).selectOption({ label: 'Monday' });
  await page.getByLabel('Part of day', { exact: true }).selectOption({ label: 'PM' });
  await page.getByRole('button', { name: 'Save' }).click();

  // The table spells the sessions back.
  await expect(page.getByRole('cell', { name: 'Sun' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Mon PM' })).toBeVisible();

  // A resident attached to them for this month.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/step=residents/);
  await page.getByRole('button', { name: 'Add resident' }).click();
  await page.getByLabel('Name').fill('Test Resident');
  await page.getByLabel('Training Level').selectOption({ label: 'R2' });
  await page.getByRole('button', { name: 'Add Attachment' }).click();
  await expect(page.getByText(/OR Days follow Dr Test Consultant: Sun/)).toBeVisible();
  await expect(page.getByText(/Clinics: Mon PM/)).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: /Dr Test Consultant/ })).toBeVisible();

  // Everything survives a reload.
  await waitForSaved(page);
  await page.reload();
  await expect(page.getByRole('cell', { name: /Dr Test Consultant/ })).toBeVisible();

  // Back to the People step: the consultant is still listed too.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/step=people/);
  await expect(page.getByRole('cell', { name: 'Test Consultant' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Mon PM' })).toBeVisible();

  // The engine's set-up checks run on every step.
  await expect(page.getByText('The department has no Slots.')).toBeVisible();
});
