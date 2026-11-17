import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * The blind spot in the committed axe baseline (plan 201), closed in plan
 * 206d: no seeded rota covered "today". Every a11y run seeds the sample
 * department and opens its month without generating, so Home's "On call
 * today" card always showed the "No rota covers today" notice and axe never
 * saw the badge list — where the empty-Slot badge drew white text on the
 * former hard colour (2.72:1 in dark mode).
 *
 * Here the clock is fixed to a date inside the seeded rota (Playwright's
 * setFixedTime keeps the app's timers running, so autosave still works), the
 * sample month is generated, and one Slot on that date is cleared, so the
 * card renders filled identity badges and one empty-Slot badge.
 *
 * axe alone cannot guard the empty badge: its color-contrast rule runs with
 * `ignoreUnicode: true`, and the badge's only content is "?", which axe
 * treats as a non-text symbol and reports as unreviewable rather than a
 * violation. So the spec also reads the badge's computed colours in each
 * scheme and asserts the WCAG ratio itself. axe still scans the whole card
 * (it does judge the filled initials badges, whose text is alphanumeric).
 *
 * Chromium only, like the committed baseline: axe evaluates the DOM and
 * computed styles, which do not depend on the browser engine.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** A mid-month date inside the seeded rota (April 2026). */
const TODAY = '2026-04-15';

/** Relative luminance of an rgb(…) colour, per CSS Color 4. */
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fg: number[], bg: number[]): number {
  const [x, y] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (x! + 0.05) / (y! + 0.05);
}

const parseRgb = (css: string): number[] =>
  (css.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);

/** Entrance animations fade content in; axe must see the settled colours. */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
}

/** Seeds, fixes "today", generates the month, and leaves one Slot empty on that date. */
async function openHomeWithTodayRota(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date(`${TODAY}T10:00:00`));
  await seedSample(page);
  await page.getByTestId('generate').click();
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots', { timeout: 15_000 });

  // Leave one Slot empty on today, so the card draws the empty-Slot badge.
  await page.getByTestId(`cell-${TODAY}-senior`).click();
  await page.getByTestId('slot-panel').getByRole('button', { name: 'Clear' }).click();
  await waitForSaved(page);

  await page.goto('/');
  await expect(page.getByTestId('on-call-today')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'On call today' })).toBeVisible();
  await expect(page.getByText('Empty')).toHaveCount(1);
  await settle(page);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`on call today (${colorScheme})`, () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'axe results do not depend on the browser engine');

    test(`Home's "On call today" card reports 0 axe violations in ${colorScheme} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openHomeWithTodayRota(page);

      // The empty-Slot badge: axe skips its "?" (ignoreUnicode), so the
      // rendered pair is checked here against WCAG AA (plan 206d). The
      // per-scheme ratios are pinned, so a missing on-hard token or an
      // incorrect appearance fails this too.
      const emptyItem = page
        .locator('[data-testid="on-call-today"] li')
        .filter({ hasText: 'Empty' });
      await expect(emptyItem).toHaveCount(1);
      const badgeColors = await emptyItem
        .locator('span[aria-hidden="true"]')
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return { fg: s.color, bg: s.backgroundColor, text: el.textContent };
        });
      expect(badgeColors.text).toBe('?');
      const ratio = Number(contrastRatio(parseRgb(badgeColors.fg), parseRgb(badgeColors.bg)).toFixed(2));
      expect(ratio).toBe(colorScheme === 'dark' ? 10.85 : 8.02);
      expect(ratio).toBeGreaterThanOrEqual(4.5);

      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map((v) => `${v.id} (${v.nodes.length} targets)`)).toEqual([]);
    });
  });
}
