import { expect, type Page, test } from '@playwright/test';
import { addDays, generate } from '@rota/engine';
import { monthInput } from '../src/state/selectors';
import type { AppState } from '../src/state/types';
import { seedSample, waitForSaved } from './helpers/seed';

/** Reads the persisted app document straight out of the browser's IndexedDB. */
async function readStoredState(page: Page): Promise<AppState> {
  return page.evaluate(async () => {
    const open = indexedDB.open('keyval-store');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = db.transaction('keyval', 'readonly');
    const req = tx.objectStore('keyval').get('rota:state');
    const value = await new Promise<unknown>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value as AppState;
  });
}

function sampleRecord(state: AppState): AppState['departments'][number] {
  const record = state.departments.find((r) => r.department.name === 'Sample department');
  if (!record) throw new Error('Sample department not persisted');
  return record;
}

test.describe('Inputs: Holidays', () => {
  test('adds the Saudi holidays for 2026 and shows Eid al-Adha 26–29 May as estimated', async ({ page }) => {
    // The Saudi-holiday helper belongs to the Saudi Preset, so this journey creates one.
    await page.goto('/');
    await page.getByLabel('Name').fill('Saudi Inputs Department');
    await page.getByLabel('Preset').selectOption({ label: 'Saudi Arabia (SCFHS)' });
    await page.getByRole('button', { name: 'Create department' }).click();
    await waitForSaved(page);

    await page.goto('/inputs/2026-04');
    await page.getByRole('tab', { name: 'Holidays' }).click();

    await page.getByRole('button', { name: 'Add Saudi holidays for 2026' }).click();
    const adha = page.getByRole('row', { name: /Eid al-Adha/ });
    await expect(adha).toContainText('26 May');
    await expect(adha).toContainText('29 May');
    await expect(adha.getByTestId('estimated-Eid al-Adha')).toHaveText('Estimated');

    // Adding the same year again adds nothing (same-name/same-year duplicates are skipped).
    await page.getByRole('button', { name: 'Add Saudi holidays for 2026' }).click();
    await expect(page.getByRole('row', { name: /Eid al-Adha/ })).toHaveCount(1);

    await waitForSaved(page);
    await page.reload();
    await page.getByRole('tab', { name: 'Holidays' }).click();
    await expect(page.getByRole('row', { name: /Eid al-Adha/ })).toContainText('29 May');
    await expect(page.getByTestId('estimated-Eid al-Adha')).toBeVisible();
  });
});

test.describe('Inputs: Leave and the engine', () => {
  test('a saved Leave persists, and a generated month respects it (Hard)', async ({ page }) => {
    await seedSample(page);
    await page.goto('/inputs/2026-04');
    await page.getByRole('tab', { name: 'Leave' }).click();

    await page.getByRole('button', { name: 'Add Leave' }).click();
    await page.getByRole('combobox', { name: 'Doctor' }).selectOption({ label: 'J1' });
    await page.getByLabel('From', { exact: true }).fill('2026-04-01');
    await page.getByLabel('To', { exact: true }).fill('2026-04-03');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('row', { name: /J1/ })).toContainText('1 Apr');
    await waitForSaved(page);

    await page.reload();
    await page.getByRole('tab', { name: 'Leave' }).click();
    await expect(page.getByRole('row', { name: /J1/ })).toContainText('3 Apr');

    // The persisted input drives the real engine: J1 is never scheduled on leave.
    const state = await readStoredState(page);
    const record = sampleRecord(state);
    const result = await generate(monthInput(record, '2026-04'));
    const onLeave = result.calls.filter((c) => c.doctorId === 'j1' && c.date >= '2026-04-01' && c.date <= '2026-04-03');
    expect(onLeave).toEqual([]);
    expect(result.calls.some((c) => c.doctorId === 'j1')).toBe(true);
    expect(result.empty).toHaveLength(0);
  });
});

test.describe('Inputs: Arabic digits', () => {
  test('the request cap accepts Arabic-Indic digits and saves the number', async ({ page }) => {
    await seedSample(page);
    await page.goto('/inputs/2026-04');
    await page.getByRole('tab', { name: 'Deadlines' }).click();

    const cap = page.getByTestId('request-cap');
    await cap.fill('٢');
    await expect(cap).toHaveValue('٢');
    await cap.blur();
    await waitForSaved(page);

    await page.reload();
    await page.getByRole('tab', { name: 'Deadlines' }).click();
    await expect(page.getByTestId('request-cap')).toHaveValue('2');

    // Eastern Arabic-Indic zero saves a real zero.
    await page.getByTestId('request-cap').fill('۰');
    await page.getByTestId('request-cap').blur();
    await waitForSaved(page);
    await page.reload();
    await page.getByRole('tab', { name: 'Deadlines' }).click();
    await expect(page.getByTestId('request-cap')).toHaveValue('0');
  });
});

// The countdown reads the browser's own calendar date, so each zone gets its own context.
function countdownJourney(zone: string) {
  return async ({ page }: { page: Page }) => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
    await seedSample(page);
    await page.goto('/inputs/2026-04');
    await page.getByRole('tab', { name: 'Deadlines' }).click();

    await page.getByLabel('Request Deadline').fill(today);
    await expect(page.getByTestId(`deadline-countdown-${today}`)).toHaveText('today');

    await page.getByLabel('Request Deadline').fill(addDays(today, 1));
    await expect(page.getByTestId(`deadline-countdown-${addDays(today, 1)}`)).toHaveText('in 1 days');
  };
}

test.describe('Inputs: deadline countdown in Asia/Riyadh', () => {
  test.use({ timezoneId: 'Asia/Riyadh' });
  test('counts calendar days on ISO strings', countdownJourney('Asia/Riyadh'));
});

test.describe('Inputs: deadline countdown in America/New_York', () => {
  test.use({ timezoneId: 'America/New_York' });
  test('counts calendar days on ISO strings', countdownJourney('America/New_York'));
});
