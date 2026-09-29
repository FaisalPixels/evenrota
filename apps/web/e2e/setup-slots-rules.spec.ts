import { expect, test, type Page } from '@playwright/test';
import { waitForSaved } from './helpers/seed';

/**
 * Plan 004: the Slots, Call Hours, Academic Day and Rules steps. Creates a
 * Saudi department, builds the junior Slots from a template, retypes their
 * weekday Call Hours, raises the Call Gap, and checks it all survives a
 * reload.
 */
async function createSaudiDepartment(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill('Slots E2E Surgery');
  await page.getByLabel('Preset').selectOption({ label: 'Saudi Arabia (SCFHS)' });
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup/);
}

test('Slots, Call Hours and rules set up through the wizard and persist', async ({ page }) => {
  await createSaudiDepartment(page);

  // The Saudi Preset ships the Academic Day Post-call rule as Soft (a
  // recorded product decision), so the Strict callout is hidden at first.
  const nav = page.getByRole('navigation', { name: 'Set-up steps' });
  await nav.getByRole('button', { name: 'Rules' }).click();
  await expect(page).toHaveURL(/step=rules/);
  await expect(page.getByText(/Whoever covers the night before the Academic Day/)).toHaveCount(0);
  await nav.getByRole('button', { name: 'Slots and Call Hours' }).click();
  await expect(page).toHaveURL(/step=slots/);

  // Start from the balanced junior template: two Slots in one balance group.
  await page.getByText('Start from a template', { exact: true }).click();
  await page.getByRole('button', { name: 'Junior Ward + Junior ER (balanced)' }).click();
  await expect(page.getByRole('cell', { name: /Junior Ward/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /Junior ER/ })).toBeVisible();

  // Edit Junior Ward's weekday Call Hours away from the template: 17:00 for
  // 14 h. Scoped to the dialog: the Academic Day card on this step has its
  // own Start field.
  await page.getByRole('row', { name: /Junior Ward/ }).getByRole('button', { name: 'Edit' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Weekday — Start').fill('17:00');
  await form.getByLabel('Weekday — Hours').fill('14');
  await form.getByRole('button', { name: 'Save' }).click();
  // Save closes the dialog, and only Junior Ward's row changes.
  await expect(form).toBeHidden();
  await expect(page.getByRole('row', { name: /Junior Ward/ }).getByRole('cell', { name: /17:00–07:00 next day \(14 h\)/ })).toBeVisible();

  // Junior ER keeps the template hours, so the two rows now differ.
  await page.getByRole('row', { name: /Junior ER/ }).getByRole('button', { name: 'Edit' }).click();
  await expect(form.getByLabel('Weekday — Start')).toHaveValue('16:00');
  await expect(form.getByLabel('Weekday — Hours')).toHaveValue('15');
  await form.getByRole('button', { name: 'Cancel' }).click();

  // Raise the Call Gap to 4 days; the Unconfirmed badge marks the Saudi
  // continuous-duty source on the same screen.
  await nav.getByRole('button', { name: 'Rules' }).click();
  await page.getByLabel('Minimum days between Calls').fill('4');
  await expect(page.locator('#rule-maxContinuousHours').getByText('Unconfirmed', { exact: true })).toBeVisible();
  await waitForSaved(page);

  // Everything survives a reload: Ward keeps the edited 17:00/14 h, ER the
  // template 16:00/15 h — one cell each proves persistence and ordering.
  await page.reload();
  await nav.getByRole('button', { name: 'Slots and Call Hours' }).click();
  await expect(page.getByRole('row', { name: /Junior Ward/ }).getByRole('cell', { name: /17:00–07:00 next day \(14 h\)/ })).toHaveCount(1);
  await expect(page.getByRole('row', { name: /Junior ER/ }).getByRole('cell', { name: /16:00–07:00 next day \(15 h\)/ })).toHaveCount(1);
  await nav.getByRole('button', { name: 'Rules' }).click();
  await expect(page.getByLabel('Minimum days between Calls')).toHaveValue('4');
});
