/**
 * Plan 230b E2E: the directory import. An invented .xlsx built with
 * ExcelJS in the test is uploaded, its detected pairs reviewed, rows
 * edited and confirmed — and the department's doctors are asserted
 * untouched before and after (the never-staff guarantee). Nothing here
 * uses a real file or a real hospital's numbers.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { seedSample, waitForSaved } from './helpers/seed';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
}

async function axe(page: Page): Promise<void> {
  await settle(page);
  expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([]);
}

/** A printed-list shaped workbook: two side-by-side pairs, one marker row, one duplicate. */
async function directoryXlsx(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Directory');
  sheet.addRow(['Department', 'Ext', 'Department', 'Ext']);
  sheet.addRow(['Kitchen', '0123', 'Lab', '0456']);
  sheet.addRow(['Radiology', '-', 'Maintenance', '1111']);
  sheet.addRow(['Kitchen', '0123', 'Stores', '2222']);
  // ExcelJS declares its own Buffer type; Playwright's setInputFiles wants Node's.
  return (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
}

/** The stored document, read straight from the app's IndexedDB. */
async function storedState(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('keyval-store');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const request = db.transaction('keyval', 'readonly').objectStore('keyval').get('rota:state');
    const value = await new Promise<any>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return value;
  });
}

async function doctorsSnapshot(page: Page) {
  const state = await storedState(page);
  return state.departments.map((record: any) => record.department.doctors);
}

async function addHospital(page: Page): Promise<void> {
  await page.goto('/extensions');
  await page.getByRole('button', { name: 'Add hospital', exact: true }).first().click();
  await page.getByLabel('Hospital name').fill('Ward A Hospital');
  await page.getByRole('button', { name: 'Save hospital' }).click();
  await expect(page.getByText('No entries yet. Add the first one by hand.')).toBeVisible();
  await waitForSaved(page);
}

test('an uploaded directory imports as unverified suggestions and never as staff', async ({ page }) => {
  await seedSample(page);
  const doctorsBefore = await doctorsSnapshot(page);

  await addHospital(page);
  await page.getByRole('button', { name: 'Import a list' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Choose a .xlsx, .csv or .txt file').setInputFiles({
    name: 'invented-directory.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await directoryXlsx(),
  });
  await expect(dialog.getByText('Loaded invented-directory.xlsx.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Continue' }).click();

  // Both side-by-side pairs are detected before anything is saved.
  await expect(dialog.getByLabel('Pair 1: Service column')).toHaveValue('0');
  await expect(dialog.getByLabel('Pair 2: Service column')).toHaveValue('2');
  await dialog.getByRole('button', { name: 'Continue' }).click();

  // The review lists services — never "doctors" — with its problems.
  await expect(dialog.getByText('4 services will be added as unverified suggestions.')).toBeVisible();
  await expect(dialog.getByText('1 marker or blank cell was skipped.')).toBeVisible();
  await expect(dialog.getByText('Same service and number as row 1')).toBeVisible();
  await expect(dialog.getByText('Radiology')).toHaveCount(0); // the marker row never arrives

  // Review edits: untick Lab and fix the Stores number by hand.
  await dialog.getByLabel('Import Lab').uncheck();
  await dialog.getByLabel('Number for row 5').fill('0222');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByText('3 entries added as unverified suggestions.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Everything landed as an unverified suggestion with exact digits, and
  // the edited number is the one that was saved.
  const rows = page.getByRole('row', { name: /Kitchen|Lab|Maintenance|Stores|Radiology/ });
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole('row', { name: /Maintenance/ }).getByText('1111')).toBeVisible();
  await expect(page.getByRole('row', { name: /Stores/ }).getByText('0222')).toBeVisible();
  await expect(page.getByRole('row', { name: /Kitchen/ }).getByText('Unverified suggestion')).toBeVisible();

  // The never-staff assertion: the department's doctors are byte-for-byte
  // what they were before the import, and they survive the reload.
  expect(await doctorsSnapshot(page)).toEqual(doctorsBefore);
  await waitForSaved(page);
  await page.reload();
  expect(await doctorsSnapshot(page)).toEqual(doctorsBefore);
  await expect(page.getByRole('row', { name: /Kitchen/ }).getByText('0123')).toBeVisible();

  // Re-importing the same file is a reviewed diff: everything kept is
  // already there. Two rows come back: Lab (unticked last time) and Stores —
  // the file's 2222 is NOT the stored 0222, and a missing leading zero is
  // never inferred, so Stores stays a ticked change for the user.
  await page.getByRole('button', { name: 'Import a list' }).click();
  const again = page.getByRole('dialog');
  await again.getByLabel('Choose a .xlsx, .csv or .txt file').setInputFiles({
    name: 'invented-directory.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await directoryXlsx(),
  });
  await again.getByRole('button', { name: 'Continue' }).click();
  await again.getByRole('button', { name: 'Continue' }).click();
  await expect(again.getByText('2 services will be added as unverified suggestions.')).toBeVisible();
  await expect(again.getByText('Already in the directory')).toHaveCount(3);
  await expect(again.getByText(/The existing entry has 0222/)).toBeVisible();
  await expect(again.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();
  await again.getByRole('button', { name: 'Back' }).click();
  await again.getByRole('button', { name: 'Back' }).click();
  await again.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('entry-row')).toHaveCount(3);
});

test('a doctors-shaped file is refused with zero pairs, and Arabic headers import in RTL', async ({ page }) => {
  await seedSample(page);
  const doctorsBefore = await doctorsSnapshot(page);

  await addHospital(page);
  await page.getByRole('button', { name: 'Import a list' }).click();
  const dialog = page.getByRole('dialog');

  // A Name/Grade/Mobile paste proposes no pairs and refuses to continue.
  await dialog.getByLabel('Paste from a spreadsheet').fill('Name\tGrade\tMobile\nTest Resident A\tJunior Resident\t0500000001');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('alert')).toContainText('No service/number pairs found.');
  await expect(dialog.getByRole('button', { name: 'Continue' })).toBeDisabled();
  // The columns stage offers Back, not Cancel; back out to the source first.
  await dialog.getByRole('button', { name: 'Back' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // Bilingual headers with Arabic digits import cleanly in RTL.
  await page.goto('/extensions?dir=rtl');
  await page.getByRole('button', { name: 'Import a list' }).click();
  const rtl = page.getByRole('dialog');
  await rtl.getByLabel('Paste from a spreadsheet').fill('القسم\tالتحويلة\nالمطبخ\t٠١٢٣\nالمختبر\t0456');
  await rtl.getByRole('button', { name: 'Continue' }).click();
  await rtl.getByRole('button', { name: 'Continue' }).click();
  await expect(rtl.getByText('2 services will be added as unverified suggestions.')).toBeVisible();
  await expect(rtl.getByText('Number was written in Arabic digits; stored as Western digits.')).toBeVisible();
  await axe(page);
  await rtl.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(rtl.getByText('2 entries added as unverified suggestions.')).toBeVisible();
  await rtl.getByRole('button', { name: 'Close' }).click();

  // Arabic digits folded to exact ASCII digits, rendered in bidi isolation.
  const kitchen = page.getByRole('row', { name: /المطبخ/ });
  await expect(kitchen.getByText('0123')).toBeVisible();
  expect(await doctorsSnapshot(page)).toEqual(doctorsBefore);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`import review axe (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await seedSample(page);
    await addHospital(page);
    await page.getByRole('button', { name: 'Import a list' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Paste from a spreadsheet').fill('Department\tExt\nKitchen\t0123\nLab\t-');
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await axe(page); // the columns stage
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText('1 service will be added as unverified suggestions.')).toBeVisible();
    await axe(page); // the review table
  });
}
