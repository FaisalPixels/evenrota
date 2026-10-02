import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { seedSample } from './helpers/seed';

/**
 * The committed accessibility baseline (plan 201): axe-core with the WCAG 2.0
 * and 2.1 A and AA rules over the 13 screens of plan 019, in light and in
 * dark. Every screen must report 0 violations.
 *
 * Chromium only: axe evaluates the DOM and computed styles, which do not
 * depend on the browser engine, and one engine keeps the suite fast.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** The wizard's own step ids, in order (`STEP_IDS` in SetupWizard.tsx), and a pattern for each step's heading. */
const SETUP_STEPS: { step: string; title: string }[] = [
  { step: 'department', title: 'Department and Preset' },
  { step: 'people', title: '.+ and consultants' },
  { step: 'residents', title: 'Residents' },
  { step: 'slots', title: 'Slots and Call Hours' },
  { step: 'rules', title: 'Rules' },
  { step: 'opening', title: 'Opening Balance' },
];

type Screen = { name: string; open: (page: Page) => Promise<void> };

/** Opens a URL and waits for the page's own heading (never the app frame's). */
async function openPage(page: Page, url: string, level: 2 | 3, title: string | RegExp): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole('main').getByRole('heading', { level, name: title })).toBeVisible();
}

/** The monthly screens show the month as their heading, and must have finished loading. */
async function openMonth(page: Page, url: string, loadingTestIds: string[]): Promise<void> {
  await openPage(page, url, 2, 'April 2026');
  for (const id of loadingTestIds) await expect(page.getByTestId(id)).toHaveCount(0);
}

const SCREENS: Screen[] = [
  { name: 'Home', open: (page) => openPage(page, '/', 2, 'Home') },
  {
    name: 'Rota',
    open: async (page) => {
      await openMonth(page, '/rota/2026-04', ['generating-indicator']);
      await expect(page.getByTestId('rota-grid')).toBeVisible();
      await expect(page.getByTestId('status-counts')).toBeVisible();
      await expect(page.getByText('Checking rules…')).toHaveCount(0);
    },
  },
  ...SETUP_STEPS.map(({ step, title }) => ({
    name: `Setup: ${step}`,
    open: (page: Page) => openPage(page, `/setup?step=${step}`, 3, new RegExp(`^${title}$`)),
  })),
  { name: 'Inputs', open: (page) => openMonth(page, '/inputs/2026-04', ['inputs-loading']) },
  { name: 'Fairness', open: (page) => openMonth(page, '/fairness/2026-04', ['fairness-loading']) },
  { name: 'Compare', open: (page) => openMonth(page, '/compare/2026-04', ['compare-real-loading']) },
  { name: 'Settings', open: (page) => openPage(page, '/settings', 2, 'Settings') },
  { name: 'Not found', open: (page) => openPage(page, '/no-such-page', 2, 'There is no page here') },
];

/** Entrance animations fade content in; axe must see the settled colours. */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`accessibility (${colorScheme})`, () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'axe results do not depend on the browser engine');

    test(`13 screens report 0 axe violations in ${colorScheme} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await seedSample(page);

      const found: string[] = [];
      for (const screen of SCREENS) {
        await screen.open(page);
        await settle(page);
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        for (const v of violations) found.push(`${screen.name}: ${v.id} (${v.nodes.length} targets)`);
      }
      expect(found, found.join('\n')).toEqual([]);
    });
  });
}
