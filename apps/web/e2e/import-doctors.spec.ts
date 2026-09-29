import { expect, test, type Page } from '@playwright/test';
import { waitForSaved } from './helpers/seed';

/**
 * Plan 005: doctors arrive by paste or file. This journey pastes two
 * resident rows (tab-separated, with a header), confirms them on the review
 * table, and checks both residents survive a reload with their Training
 * Level.
 */
async function createDepartment(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill('Import E2E Surgery');
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup/);
}

test('pasted doctors are reviewed, confirmed and persist', async ({ page }) => {
  await createDepartment(page);

  const nav = page.getByRole('navigation', { name: 'Set-up steps' });
  await nav.getByRole('button', { name: 'Residents' }).click();
  await expect(page).toHaveURL(/step=residents/);

  await page.getByRole('button', { name: 'Import doctors' }).click();
  await page
    .getByLabel('Paste from a spreadsheet')
    .fill(
      'Name\tGrade\tLevel\tMobile\tUnit\n' +
        'Test Resident A\tJunior Resident\tR2\t0500000001\tUnit 1\n' +
        'Test Resident B\tJunior Resident\tR2\t0500000002\tUnit 1',
    );
  await page.getByRole('button', { name: 'Continue' }).click();

  // The column mapping is pre-filled from the header; carry on to review.
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('2 doctors will be added, 1 new Units.')).toBeVisible();

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('2 doctors added.')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await expect(page.getByRole('row', { name: /Test Resident A/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Test Resident B/ })).toBeVisible();

  await waitForSaved(page);
  await page.reload();
  await nav.getByRole('button', { name: 'Residents' }).click();
  await expect(page.getByRole('row', { name: /Test Resident A/ }).getByText('R2')).toBeVisible();
  await expect(page.getByRole('row', { name: /Test Resident B/ }).getByText('R2')).toBeVisible();
});
