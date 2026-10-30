import { expect, type Page } from '@playwright/test';

/**
 * The seed every E2E test starts from: a fresh browser context, then the
 * "Try a sample department" button on Home. It gives one fully set-up
 * department (4 consultants, 4 seniors, 8 juniors; Slots "Consultant",
 * "Senior", "Junior Ward", "Junior ER"; Doctors C1–C4, S1–S4, J1–J8) and
 * opens its Rota for April 2026.
 */
export async function seedSample(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try a sample department' }).click();
  await expect(page).toHaveURL(/\/rota\/2026-04$/);
  // The URL changes before the lazy editor mounts and creates its MonthRecord.
  await expect(page.getByTestId('generate')).toBeVisible();
  await waitForSaved(page);
}

/** Waits until the header says every change is in IndexedDB. Call it before reloading or `page.goto`. */
export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
}
