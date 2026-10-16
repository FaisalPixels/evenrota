/**
 * Plan 230a E2E: the Extensions directory screen runs on persisted state
 * (`AppState.hospitals`, schema 9), so the journey also proves the directory
 * survives a reload — it rides the one document, its autosave and its backups.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { waitForSaved } from './helpers/seed';
import { SCHEMA_VERSION } from '../src/state/types';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Entrance animations fade content in; axe must see the settled colours. */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
}

async function axe(page: Page): Promise<void> {
  await settle(page);
  expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([]);
}

async function addHospital(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Add hospital', exact: true }).first().click();
  await page.getByLabel('Hospital name').fill(name);
  await page.getByRole('button', { name: 'Save hospital' }).click();
  await expect(page.getByText('No entries yet. Add the first one by hand.')).toBeVisible();
}

async function addEntry(page: Page, service: string, number: string, type: string): Promise<void> {
  await page.getByRole('button', { name: 'Add entry' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Service name (English)').fill(service);
  await dialog.getByLabel('Type').selectOption(type);
  await dialog.getByLabel('Number (exact digits)').fill(number);
  await dialog.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByRole('row', { name: new RegExp(service) })).toBeVisible();
}

test.describe('extensions directory journey', () => {
  test('empty state, manual add, search, check and retire', async ({ page }) => {
    await page.goto('/extensions');
    await expect(page.getByRole('main').getByRole('heading', { level: 2, name: 'Extensions' })).toBeVisible();
    await expect(page.getByText('Personal mobiles never belong here.')).toBeVisible();

    await addHospital(page, 'Ward A Hospital');
    await expect(page.getByText('No confirmed switchboard number yet.')).toBeVisible();

    await addEntry(page, 'Kitchen', '0123', 'extension');
    const row = page.getByRole('row', { name: /Kitchen/ });
    // Exact digits: the full 0123 renders, and no link pretends an extension is diallable.
    await expect(row.getByText('0123')).toBeVisible();
    await expect(row.getByRole('link')).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Copy Kitchen' })).toBeVisible();
    await expect(row.getByText('Unverified suggestion')).toBeVisible();

    // A direct line renders a tel: link with the stored digits exactly.
    await addEntry(page, 'Pharmacy line', '+96611234567', 'direct');
    const direct = page.getByRole('row', { name: /Pharmacy line/ });
    await expect(direct.getByRole('link', { name: 'Call Pharmacy line' })).toHaveAttribute('href', 'tel:+96611234567');

    // Marking the switchboard checked confirms it and retires the nudge.
    await addEntry(page, 'Main switchboard', '0', 'switchboard');
    await page.getByRole('row', { name: /Main switchboard/ }).getByRole('button', { name: 'Mark checked' }).click();
    await expect(page.getByText('No confirmed switchboard number yet.')).toHaveCount(0);

    // Search narrows to the match; clearing restores the list.
    await page.getByLabel('Search the directory').fill('kitchen');
    await expect(page.getByRole('row', { name: /Kitchen/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Pharmacy line/ })).toHaveCount(0);
    await page.getByLabel('Search the directory').fill('');
    await expect(page.getByTestId('entry-row')).toHaveCount(3);

    // Retire hides; the history filter brings it back for re-review.
    await page.getByRole('row', { name: /Kitchen/ }).getByRole('button', { name: 'Retire' }).click();
    await expect(page.getByRole('row', { name: /Kitchen/ })).toHaveCount(0);
    await page.getByLabel('Show retired entries').check();
    await page.getByRole('row', { name: /Kitchen/ }).getByRole('button', { name: 'Re-open for re-review' }).click();
    await page.getByLabel('Show retired entries').uncheck();
    await expect(page.getByRole('row', { name: /Kitchen/ })).toBeVisible();

    // Phase 2: the directory is persisted document state — it survives a reload.
    await waitForSaved(page);
    const stored = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open('keyval-store'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const state = await new Promise<unknown>((resolve, reject) => { const r = db.transaction('keyval').objectStore('keyval').get('rota:state'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      db.close();
      return state as { schemaVersion: number; hospitals: { name: string; entries: { service: string; number: string }[] }[] };
    });
    expect(stored.schemaVersion).toBe(SCHEMA_VERSION);
    expect(stored.hospitals).toHaveLength(1);
    expect(stored.hospitals[0]!.name).toBe('Ward A Hospital');
    expect(stored.hospitals[0]!.entries.map((e) => [e.service, e.number])).toContainEqual(['Kitchen', '0123']);
    await page.reload();
    await expect(page.getByRole('row', { name: /Kitchen/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Pharmacy line/ }).getByRole('link', { name: 'Call Pharmacy line' })).toHaveAttribute('href', 'tel:+96611234567');
  });

  test('digits stay isolated in RTL with no horizontal overflow', async ({ page }) => {
    await page.goto('/extensions?dir=rtl');
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await addHospital(page, 'Ward A Hospital');
    await addEntry(page, 'Kitchen', '0123', 'extension');
    // The entry dialog stores Arabic digits exactly; the row keeps ASCII digits in order.
    await page.getByRole('row', { name: /Kitchen/ }).getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Service name (Arabic, optional)').fill('المطبخ');
    await dialog.getByLabel('Number (exact digits)').fill('٠١٢٣');
    await dialog.getByRole('button', { name: 'Save entry' }).click();
    const row = page.getByRole('row', { name: /Kitchen/ });
    await expect(row.getByText('المطبخ')).toBeVisible();
    // Bidi isolation is structural, not visual: the number element isolates
    // its digits whatever the surrounding direction is.
    const isolation = await row.evaluate((el) => {
      const bdi = el.querySelector('bdi');
      return bdi ? { text: bdi.textContent, unicodeBidi: getComputedStyle(bdi).unicodeBidi, tag: bdi.tagName } : null;
    });
    expect(isolation).toEqual({ text: '0123', unicodeBidi: 'isolate', tag: 'BDI' });
    // Arabic search finds the row in RTL too.
    await page.getByLabel('Search the directory').fill('مطبخ');
    await expect(page.getByRole('row', { name: /Kitchen/ })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `extensions overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(1);
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`extensions axe (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto('/extensions');
    await expect(page.getByRole('main').getByRole('heading', { level: 2, name: 'Extensions' })).toBeVisible();
    await axe(page);
    await addHospital(page, 'Ward A Hospital');
    await addEntry(page, 'Kitchen', '0123', 'extension');
    await page.getByRole('button', { name: 'Add entry' }).click();
    await axe(page);
  });
}
