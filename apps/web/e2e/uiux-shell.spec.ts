import { expect, test } from '@playwright/test';

/** Phone ergonomics for the single responsive app frame (UI/UX pass 2, finding 1). */
test.describe('compact phone shell', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`keeps the header compact and clears the nav hint at the end (${dir})`, async ({ page }) => {
      await page.goto(`/?dir=${dir}`);
      const header = page.getByRole('banner');
      await expect(header).toBeVisible();
      const box = await header.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeLessThan(150);

      const nav = page.getByRole('navigation', { name: 'Main' });
      await expect(page.getByTestId('mobile-nav-hint')).toBeVisible();
      await nav.evaluate((el) => {
        el.scrollLeft = document.documentElement.dir === 'rtl' ? -el.scrollWidth : el.scrollWidth;
      });
      await expect(page.getByTestId('mobile-nav-hint')).toHaveCount(0);
    });
  }
});
