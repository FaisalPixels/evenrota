import { expect, test } from '@playwright/test';

test('the engine self-test runs inside a real browser Web Worker', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto('/settings/diagnostics');
  await page.getByRole('button', { name: 'Run engine self-test' }).click();

  const result = page.getByTestId('selftest-result');
  await expect(result).toContainText('Calls: 120', { timeout: 90_000 });
  await expect(result).toContainText('Empty Slots: 0');

  expect(consoleErrors).toEqual([]);
});

test('light and dark colour tokens stay separate (regression: a nested @theme in the dark media query previously made dark win everywhere)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  // The canvas tokens from src/index.css: light #f6f5f1, dark #0b1012.
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 245, 241)');

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(11, 16, 18)');
});
