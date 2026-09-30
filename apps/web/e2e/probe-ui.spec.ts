import { test } from '@playwright/test';

test('console probe', async ({ page }) => {
  page.on('console', (m) => console.log('CONSOLE', m.type(), m.text().slice(0, 300)));
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 500)));
  await page.goto('/');
  await page.getByRole('button', { name: 'Try a sample department' }).click();
  await page.goto('/inputs/2026-04');
  await page.getByRole('tab', { name: 'Holidays' }).click();
  await page.waitForTimeout(2000);
  console.log('HOLIDAY BUTTONS:', await page.getByRole('button', { name: /Add Saudi holidays/ }).count());
});
