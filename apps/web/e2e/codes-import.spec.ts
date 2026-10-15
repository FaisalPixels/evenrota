import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import ExcelJS from 'exceljs';
import { readFile, writeFile } from 'node:fs/promises';
import { sampleDepartmentRecord, emptyMonth } from '../src/state/factory';
import { SCHEMA_VERSION } from '../src/state/types';
import { seedSample, waitForSaved } from './helpers/seed';

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const person = 'اختبار ٣ ۴';

async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  expect((await new AxeBuilder({page}).withTags(tags).analyze()).violations).toEqual([]);
}

async function storedRecord(page: Page) {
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
    return value.departments.find((r: any) => r.department.id === value.activeDepartmentId);
  });
}

async function restoreCodes(page: Page) {
  await seedSample(page);
  const r = sampleDepartmentRecord({newId:()=> 'invented-codes-browser'});
  r.department.slots = [{...r.department.slots[0]!, name:'Day Service', code:'و', weekendBlock:false}];
  r.department.doctors = r.department.doctors.filter(d => d.gradeId === 'consultant').slice(0, 2);
  r.department.doctors[0]!.name = person;
  r.months['2026-04'] = {...emptyMonth('2026-04'), draft:[{date:'2026-04-01', doctorId:'c1',slotId:'cons'}],
    revisions:[{number:0,publishedAt:'2026-04-01T12:00:00Z',calls:[{date:'2026-04-01',doctorId:'c1',slotId:'cons'}],changes:[]}]};
  const backup = {app:'rota',schemaVersion:SCHEMA_VERSION,exportedAt:'2026-04-01T12:00:00Z',state:{schemaVersion:SCHEMA_VERSION,departments:[r],activeDepartmentId:r.department.id,lastBackupAt:null}};
  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles({name:'invented-codes.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await page.getByRole('dialog').getByRole('button',{name:'Restore',exact:true}).click();
  await waitForSaved(page);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`codes export controls and offline search in ${colorScheme} RTL`, async ({page, context}) => {
    await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
    await restoreCodes(page);
    await page.goto('/rota/2026-04?dir=rtl');
    await expect(page.getByText('Checking rules…')).toHaveCount(0);
    const layout = page.getByRole('combobox',{name:'Export layout'});
    await expect(layout).toHaveValue('names');
    await layout.selectOption('codes');
    await axe(page);
    for (const [control, extension] of [['export-pdf','pdf'],['export-excel','xlsx'],['export-html','html']] as const) {
      const pending = page.waitForEvent('download');
      await page.getByTestId(control).click();
      const download = await pending;
      expect(download.suggestedFilename()).toMatch(new RegExp(`-published-codes\\.${extension}$`));
      const bytes = await readFile(await download.path());
      if (extension === 'pdf') {
        expect(bytes.subarray(0,5).toString()).toBe('%PDF-');
        await writeFile(`/tmp/217b-r4-layout-${test.info().project.name}.pdf`, bytes);
      }
      if (extension === 'xlsx') {
        const book = new ExcelJS.Workbook(); await book.xlsx.load(new Uint8Array(bytes).buffer);
        expect(book.worksheets[0]!.getCell('A6').value).toBe('Person');
        expect(book.worksheets[0]!.getCell('B7').value).toBe('و');
      }
      if (extension === 'html') {
        expect(bytes.toString()).not.toMatch(/https?:\/\/|\ssrc=/);
        const file = `/tmp/217b-r4-${colorScheme}-${test.info().project.name}.html`;
        await writeFile(file, bytes);
        const offline = await context.newPage();
        let requests = 0;
        await offline.route(/^https?:\/\//, route => {requests++; void route.abort();});
        await offline.emulateMedia({colorScheme,reducedMotion:'reduce'});
        await offline.goto(`file://${file}?dir=rtl`);
        await expect(offline.locator('html')).toHaveAttribute('dir','rtl');
        await expect(offline.getByRole('heading',{level:1})).toBeVisible();
        await expect(offline.locator('tr[data-person]')).toHaveCount(2);
        await offline.getByRole('searchbox',{name:'Find a person'}).fill(person);
        await expect(offline.locator('tr[data-person]:visible')).toHaveCount(1);
        await offline.getByRole('searchbox',{name:'Find a person'}).fill('absent');
        await expect(offline.locator('tr[data-person]:visible')).toHaveCount(0);
        await offline.getByRole('searchbox',{name:'Find a person'}).fill('');
        await expect(offline.locator('tr[data-person]:visible')).toHaveCount(2);
        await axe(offline);
        await offline.setViewportSize({width:375,height:812});
        await axe(offline);
        expect(await offline.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await offline.screenshot({path:`/tmp/217b-r4-export-${colorScheme}-${test.info().project.name}.png`,fullPage:true});
        await offline.close(); expect(requests).toBe(0);
      }
    }
    await layout.selectOption('names');
    const pending = page.waitForEvent('download'); await page.getByTestId('export-excel').click();
    expect((await pending).suggestedFilename()).not.toContain('-codes');
    await expect(page.getByTestId('share-error')).toHaveCount(0);
  });

  test(`codes mapping, diff, cancellation, Slot and Preferences in ${colorScheme} RTL`, async ({page}) => {
    await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
    await restoreCodes(page);
    await page.goto('/setup?step=slots&dir=rtl');
    const before = await storedRecord(page);
    await page.getByRole('row',{name:/Day Service/}).getByRole('button',{name:'Edit',exact:true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Shift code',{exact:true})).toHaveValue('و');
    await axe(page);
    await dialog.getByLabel('Use a shift code').uncheck();
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await waitForSaved(page);
    expect((await storedRecord(page)).department.slots[0]).not.toHaveProperty('code');
    await page.getByRole('row',{name:/Day Service/}).getByRole('button',{name:'Edit',exact:true}).click();
    await dialog.getByLabel('Use a shift code').check();
    await dialog.getByLabel('Shift code',{exact:true}).fill('و');
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await waitForSaved(page);
    await page.getByRole('link',{name:'Setup',exact:true}).click();
    await page.getByRole('button',{name:'Start from an existing rota'}).click();
    const book = new ExcelJS.Workbook();
    book.addWorksheet('April').addRows([['Person','2026-04-01','2026-04-02'],[person,'و','SL'],['C2','','و'],['Legend'],['و','Day Service']]);
    await page.getByLabel('Choose one or more .xlsx or .pdf rota files').setInputFiles({name:'invented-grid.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
    const mode = page.getByLabel('Read invented-grid.xlsx as');
    await expect(mode).toHaveValue('names');
    await expect(dialog.getByRole('button',{name:'Continue',exact:true})).toBeDisabled();
    await mode.selectOption('codes');
    await dialog.getByRole('button',{name:'Continue',exact:true}).click();
    await expect(page.getByLabel('An empty cell means')).toHaveValue('unknown');
    await expect(page.getByLabel('Meaning of "SL"')).toHaveValue('unknown');
    await expect(dialog.getByRole('button',{name:'Continue',exact:true})).toBeDisabled();
    await page.getByLabel('An empty cell means').selectOption('off');
    await page.getByLabel('Meaning of "SL"').selectOption('leave-other');
    await page.getByLabel('Leave type for "SL"').fill('Study');
    await page.getByLabel(`Grade for ${person}`,{exact:true}).selectOption('consultant');
    await page.getByLabel('Grade for C2',{exact:true}).selectOption('consultant');
    await axe(page);
    await dialog.getByRole('button',{name:'Continue',exact:true}).click();
    await expect(dialog).toContainText('1 Call(s) added, 0 removed, 1 unchanged');
    await expect(dialog.getByRole('button',{name:'Confirm import',exact:true})).toBeDisabled();
    await axe(page);
    await page.screenshot({path:`/tmp/217b-r4-diff-${colorScheme}-${test.info().project.name}.png`,fullPage:true});
    await dialog.getByRole('button',{name:'Back',exact:true}).click();
    await dialog.getByRole('button',{name:'Back',exact:true}).click();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    expect((await storedRecord(page)).months).toEqual(before.months);
    await page.goto('/inputs/2026-04?dir=rtl');
    await page.getByRole('tab',{name:'Preferences',exact:true}).click();
    await page.getByRole('button',{name:'Add preference',exact:true}).click();
    await page.getByRole('combobox',{name:'Kind',exact:true}).selectOption('want-slot');
    await page.getByRole('combobox',{name:'Slot',exact:true}).selectOption('cons');
    await axe(page);
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await waitForSaved(page);
    await page.reload();
    await page.getByRole('tab',{name:'Preferences',exact:true}).click();
    const row = page.getByRole('row',{name:/Want a Slot this month/});
    await expect(row).toContainText('Day Service');
    await row.getByRole('button',{name:'Edit',exact:true}).click();
    await page.getByRole('combobox',{name:'Kind',exact:true}).selectOption('avoid-slot');
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await page.getByRole('row',{name:/Avoid a Slot this month/}).getByRole('button',{name:'Delete',exact:true}).click();
    await waitForSaved(page);
    expect((await storedRecord(page)).preferences).toEqual([]);
    await axe(page);
  });
}
