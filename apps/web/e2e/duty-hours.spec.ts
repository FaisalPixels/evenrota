import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { seedSample, waitForSaved } from './helpers/seed';
import { bestPossibleStatus } from './helpers/solve';
import { expectSeedSevenOptimalGeneration, generationSeedHistory, GENERATION_E2E_SEED, installDeterministicGenerationSeed } from './helpers/generation';
import { SCHEMA_VERSION } from '../src/state/types';

const tags = ['wcag2a','wcag2aa','wcag21a','wcag21aa'];
async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  expect((await new AxeBuilder({page}).withTags(tags).analyze()).violations).toEqual([]);
}
async function savedDocument(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve,reject) => { const r = indexedDB.open('keyval-store'); r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error); });
    const state = await new Promise<any>((resolve,reject) => {const r = db.transaction('keyval').objectStore('keyval').get('rota:state'); r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);});
    db.close(); return state;
  });
}

for (const timezoneId of ['Asia/Riyadh','America/New_York']) {
  test.describe(timezoneId, () => {
    test.use({timezoneId});
    test('configured sessions and 0.6 FTE generate real hours, then remove cleanly', async ({page, browser}, testInfo) => {
      await installDeterministicGenerationSeed(page);
      await page.emulateMedia({reducedMotion:'reduce'});
      await seedSample(page);
      await page.goto('/setup?step=department&dir=rtl');
      const fields = ['OR Day hours','OPD morning hours','OPD afternoon hours','Academic Day hours'];
      for (const [i,label] of fields.entries()) await page.getByLabel(label,{exact:true}).fill(['٨','۴٫۵','3.5','6'][i]!);
      await page.getByLabel('Academic Day hours',{exact:true}).blur();
      await waitForSaved(page);
      await axe(page);
      await page.goto('/setup?step=residents&dir=rtl');
      await page.getByRole('row',{name:/^J1 /}).getByRole('button',{name:'Edit',exact:true}).click();
      const fte = page.getByLabel('Contracted fraction (FTE)',{exact:true});
      await fte.fill('0');
      await page.getByRole('button',{name:'Save',exact:true}).click();
      await expect(fte).toHaveAttribute('aria-invalid','true');
      await fte.fill('٠٫٦');
      await axe(page);
      await page.getByRole('button',{name:'Save',exact:true}).click();
      await waitForSaved(page);
      const before = await savedDocument(page);
      const record = before.departments.find((r:any)=>r.department.id===before.activeDepartmentId);
      expect(before.schemaVersion).toBe(SCHEMA_VERSION);
      expect(record.department.doctors.find((d:any)=>d.id==='j1').contractedFraction).toBe(0.6);
      expect(record.department.sessionHours).toEqual({orDay:8,opdAm:4.5,opdPm:3.5,academicDay:6});
      await page.goto('/rota/2026-04');
      const workerSolveMs: number[] = [];
      page.on('console', (msg) => {
        const match = msg.text().match(/^\[engine-timing\] generate solveMs=(\d+)$/);
        if (match) workerSolveMs.push(Number(match[1]));
      });
      const generationStartedAt = Date.now();
      await page.getByTestId('generate').click();
      await expect(page.getByTestId('generating-indicator')).toBeVisible();
      await expect(page.getByTestId('generating-indicator')).toHaveCount(0,{timeout:120_000});
      await waitForSaved(page);
      const generationWallMs = Date.now() - generationStartedAt;
      const afterGeneration = await savedDocument(page);
      const generatedMonth = afterGeneration.departments
        .find((r:any) => r.department.id === record.department.id)?.months['2026-04'] ?? null;
      const lastGeneration = generatedMonth?.lastGeneration ?? null;
      const seedHistory = await generationSeedHistory(page);
      const evidencePath = testInfo.outputPath('duty-hours-generation-evidence.json');
      await writeFile(evidencePath, JSON.stringify({
          timezoneId,
          project: testInfo.project.name,
          browserVersion: browser.version(),
          nodeVersion: process.version,
          platform: process.platform,
          architecture: process.arch,
          ciCommit: process.env.GITHUB_SHA ?? null,
          workerIndex: testInfo.workerIndex,
          retry: testInfo.retry,
          statusText: await page.getByTestId('rota-status').textContent(),
          generationWallMs,
          workerSolveMs,
          seedHistory,
          lastGeneration,
          beforeGeneration: record,
          generatedMonth,
          sha256: {
            beforeGeneration: createHash('sha256').update(JSON.stringify(record)).digest('hex'),
            generatedMonth: createHash('sha256').update(JSON.stringify(generatedMonth)).digest('hex'),
          },
        }, null, 2), { flag: 'wx' });
      await testInfo.attach('duty-hours-generation-evidence', {
        contentType: 'application/json',
        path: evidencePath,
      });
      expect(seedHistory).toEqual([GENERATION_E2E_SEED]);
      expectSeedSevenOptimalGeneration(lastGeneration);
      await expect(page.getByTestId('rota-status')).toContainText(bestPossibleStatus());
      await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots · 0 Strict breaks · 0 Soft · 0 Hard');
      await expect(page.getByText('Internal check failed',{exact:false})).toHaveCount(0);
      await waitForSaved(page);
      await page.goto('/fairness/2026-04?dir=rtl');
      const hours = page.getByTestId('fairness-hours-j1');
      await expect(hours).toContainText(/\d+\.\d \(\d+\.\d\)/);
      expect(Number((await hours.textContent())!.split(' ')[0])).toBeGreaterThan(0);
      const monthHours = (await hours.textContent())!.split(' ')[0]!;
      for (const colorScheme of ['light','dark'] as const) {
        await page.emulateMedia({colorScheme});
        await axe(page);
      }
      await page.getByRole('tab',{name:'Training Year',exact:true}).click();
      await expect(page.getByTestId('fairness-year-ytd-hours-j1')).toHaveText(monthHours);
      const generated = await savedDocument(page);
      const generatedMonths = generated.departments.find((r:any)=>r.department.id===generated.activeDepartmentId).months;
      await page.goto('/setup?step=residents');
      await page.getByRole('row',{name:/^J1 /}).getByRole('button',{name:'Edit',exact:true}).click();
      await page.getByLabel('Contracted fraction (FTE)',{exact:true}).fill('1');
      await page.getByRole('button',{name:'Save',exact:true}).click();
      await waitForSaved(page);
      await page.goto('/setup?step=department');
      for (const label of fields) await page.getByLabel(label,{exact:true}).fill('');
      await page.getByLabel('Academic Day hours',{exact:true}).blur();
      await waitForSaved(page);
      const cleared = await savedDocument(page);
      const current = cleared.departments.find((r:any)=>r.department.id===cleared.activeDepartmentId);
      expect(current.department).not.toHaveProperty('sessionHours');
      expect(current.department.doctors.find((d:any)=>d.id==='j1')).not.toHaveProperty('contractedFraction');
      expect(current.months).toEqual(generatedMonths);
      expect(current.months['2026-04'].draft.length).toBeGreaterThan(0);
    });
    test('phone import review refuses unsafe FTE, corrects Arabic digits, preserves absent FTE',async ({page})=>{
      await seedSample(page);
      await page.setViewportSize({width:390,height:844});
      await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
      await page.goto('/setup?step=residents&dir=rtl');
      await page.getByRole('button',{name:'Import doctors',exact:true}).click();
      await page.getByLabel('Paste from a spreadsheet',{exact:true}).fill('Name\tGrade\tFTE\nسارة الاختبار\tJunior Resident\t0\nTest Full\tJunior Resident\t');
      await page.getByRole('button',{name:'Continue',exact:true}).click();
      await expect(page.getByText('First row is a header',{exact:true})).toBeVisible();
      await page.getByRole('button',{name:'Continue',exact:true}).click();
      await expect(page.getByRole('button',{name:'Import',exact:true})).toBeDisabled();
      await expect(page.getByRole('alert')).toContainText('Correct the FTE');
      const fte=page.getByLabel('FTE of سارة الاختبار',{exact:true});
      await expect(fte).toHaveAttribute('aria-invalid','true');
      await axe(page);
      await fte.fill('۰.۶');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await axe(page);
      await page.getByRole('button',{name:'Import',exact:true}).click();
      await expect(page.getByText('2 doctors added.',{exact:true})).toBeVisible();
      await page.getByRole('button',{name:'Close',exact:true}).click();
      await waitForSaved(page);
      const state=await savedDocument(page);
      const doctors=state.departments.find((r:any)=>r.department.id===state.activeDepartmentId).department.doctors;
      expect(doctors.find((d:any)=>d.name==='سارة الاختبار').contractedFraction).toBe(0.6);
      expect(doctors.find((d:any)=>d.name==='Test Full')).not.toHaveProperty('contractedFraction');
    });
  });
}
