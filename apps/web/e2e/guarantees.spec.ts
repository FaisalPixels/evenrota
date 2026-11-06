import { expect, type BrowserContext, type Page, test } from '@playwright/test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRotaXlsx } from './fixtures/make-rota-xlsx';
import { seedSample, waitForSaved } from './helpers/seed';
import type { AppState } from '../src/state/types';

/**
 * Plan 015, Step 2: the cross-cutting guarantees (spec §1–§2, §7).
 *
 * - No network beyond the app's own built assets, recorded across load,
 *   generate, import and export — from the page, the context (workers
 *   included) and WebSockets — and no service worker ever registers.
 * - Offline generation on first use once the app has loaded online (the
 *   engine is pre-warmed at start), after one online generation, and a failed
 *   engine load retried without a reload.
 * - The persisted model and backups carry no patient-data concepts — checked
 *   over the stored document's keys AND every stored string value (notes
 *   included), plus localStorage and sessionStorage; never by grepping page
 *   text. The backup also restores.
 * - Hygiene: the ?debugBackup=1 publish-dialog diagnostic is gone, and an
 *   imported rota creates no phantom Doctors.
 *
 * Real names stay plan 017's business (`npm run check:privacy`); nothing here
 * re-implements that scanner.
 */

/** The app's origin, from the configured baseURL, so the suite runs on any port. */
function appOrigin(): string {
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL) throw new Error('the Playwright config must set use.baseURL');
  return new URL(baseURL).origin;
}

/** Every file the build produced (`dist/`), as URL paths: the only same-origin files the app may fetch. */
async function builtAssetPaths(): Promise<Set<string>> {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const paths = new Set<string>();
  async function walk(dir: string, prefix: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
      else paths.add(`/${prefix}${entry.name}`);
    }
  }
  await walk(dist, '');
  return paths;
}

/** The app's own routes: a same-origin page load must be one of these (the server answers each with index.html). */
const APP_ROUTE = /^\/(setup|settings|settings\/diagnostics|(inputs|rota|fairness|compare)\/\d{4}-\d{2})?$/;

interface SeenRequest {
  url: string;
  type: string;
}

/**
 * Requests outside the app: anything not same-origin (blob: and data: aside),
 * a same-origin file the build did not produce, or a page load that is not
 * one of the app's routes.
 */
function outsideAssets(requests: SeenRequest[], built: Set<string>): string[] {
  const origin = appOrigin();
  return requests
    .filter(({ url, type }) => {
      if (url.startsWith('blob:') || url.startsWith('data:')) return false;
      if (!url.startsWith(`${origin}/`)) return true;
      const pathname = decodeURIComponent(new URL(url).pathname);
      if (type === 'document') return !APP_ROUTE.test(pathname);
      return !built.has(pathname);
    })
    .map(({ url }) => url);
}

/** Records every request the page and its context (workers included) make, every WebSocket and every service worker. */
function recordNetwork(page: Page, context: BrowserContext) {
  const requests: SeenRequest[] = [];
  const seen = new Set<string>();
  const record = (url: string, type: string) => {
    const key = `${type} ${url}`;
    if (seen.has(key)) return;
    seen.add(key);
    requests.push({ url, type });
  };
  page.on('request', (request) => record(request.url(), request.resourceType()));
  context.on('request', (request) => record(request.url(), request.resourceType()));
  const sockets: string[] = [];
  page.on('websocket', (socket) => sockets.push(socket.url()));
  const serviceWorkers: string[] = [];
  context.on('serviceworker', (worker) => serviceWorkers.push(worker.url()));
  return { requests, sockets, serviceWorkers };
}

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

async function waitGenerated(page: Page): Promise<void> {
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots', { timeout: 15_000 });
}

/** Key names of the stored document, every level, arrays included. */
function collectKeys(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, into);
  } else if (value instanceof Date) {
    // ISO strings arrive parsed; nothing to walk.
  } else if (value !== null && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      into.push(key);
      collectKeys(nested, into);
    }
  }
  return into;
}

test.describe('guarantees: no network beyond the app', () => {
  test("load, generate, import and export request only the app's own assets", async ({ page, context }) => {
    test.setTimeout(300_000);
    const built = await builtAssetPaths();
    expect(built.has('/index.html')).toBe(true);
    const { requests, sockets, serviceWorkers } = recordNetwork(page, context);

    // Load + generate.
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // Export: the three downloads of a generated Draft.
    const pdf = page.waitForEvent('download');
    await page.getByTestId('export-pdf').click();
    expect((await pdf).suggestedFilename()).toMatch(/-2026-04-draft\.pdf$/);
    const excel = page.waitForEvent('download');
    await page.getByTestId('export-excel').click();
    await excel;
    const html = page.waitForEvent('download');
    await page.getByTestId('export-html').click();
    const htmlText = await fs.readFile(await (await html).path(), 'utf8');
    expect(htmlText).toContain('Works offline.');

    // Import: the plan 007 wizard on a fresh department.
    await page.goto('/');
    await page.getByLabel('Name').fill('Guarantee Import Surgery');
    await page.getByLabel('Preset').selectOption({ label: 'Saudi Arabia (SCFHS)' });
    await page.getByRole('button', { name: 'Create department' }).click();
    await page.getByRole('button', { name: 'Start from an existing rota' }).click();
    await page.getByLabel('Choose one or more .xlsx or .pdf rota files').setInputFiles({
      name: 'april-2026.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await makeRotaXlsx(),
    });
    await expect(page.getByText('2026-04: 30 days, 150 Calls')).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click(); // Slots
    await page.getByRole('button', { name: 'Continue' }).click(); // Doctors
    await page.getByRole('button', { name: 'Continue' }).click(); // Units
    await page.getByLabel(/Attachment end for/).first().waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Confirm import' }).click();
    await expect(page.getByText('The import was applied.')).toBeVisible();

    const outside = outsideAssets(requests, built);
    expect(outside, "requests beyond the app's own assets").toEqual([]);
    // The engine's worker and WebAssembly were among them, and came from the build.
    expect(requests.some(({ url }) => /\/assets\/engine\.worker-[^/]+\.js$/.test(url))).toBe(true);
    expect(requests.some(({ url }) => /\/assets\/highs-[^/]+\.wasm$/.test(url))).toBe(true);
    expect(sockets, 'WebSockets opened').toEqual([]);
    expect(serviceWorkers, 'service workers started').toEqual([]);
    expect(context.serviceWorkers()).toEqual([]);
    expect(await page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations?.())?.length ?? 0)).toBe(0);
  });

  test('the request filter rejects other origins, unbuilt same-origin files and unknown page loads', async () => {
    const origin = appOrigin();
    const built = new Set(['/index.html', '/assets/app.js']);
    expect(
      outsideAssets(
        [
          { url: `${origin}/assets/app.js`, type: 'script' },
          { url: `${origin}/rota/2026-04`, type: 'document' },
          { url: 'blob:whatever', type: 'other' },
          { url: `${origin}/api/telemetry`, type: 'fetch' },
          { url: `${origin}/collect`, type: 'document' },
          { url: 'https://cdn.example.invalid/lib.js', type: 'script' },
        ],
        built,
      ),
    ).toEqual([`${origin}/api/telemetry`, `${origin}/collect`, 'https://cdn.example.invalid/lib.js']);
  });
});

test.describe('guarantees: offline', () => {
  test('offline generation on first use, once the app has loaded online (pre-warmed engine, gap G2)', async ({ page, context }) => {
    test.setTimeout(180_000);
    await seedSample(page);
    // The app pre-warms the engine soon after it starts: the worker spawns and
    // the solver's WebAssembly loads while the network is still there.
    await expect(page.locator('html')).toHaveAttribute('data-engine', 'ready', { timeout: 60_000 });
    await context.setOffline(true);
    // First use: nothing has been generated in this page yet.
    await page.getByTestId('generate').click();
    await waitGenerated(page);
  });

  test('a failed engine load is retried by the next Generate, with no reload', async ({ page, context }) => {
    test.setTimeout(180_000);
    // The solver's WebAssembly cannot load at first (as when the network drops).
    await context.route(/\.wasm(\?|$)/, (route) => route.abort());
    await seedSample(page);
    await expect(page.locator('html')).toHaveAttribute('data-engine', 'error', { timeout: 60_000 });
    await page.getByTestId('generate').click();
    await expect(page.getByTestId('generate-error')).toBeVisible({ timeout: 60_000 });
    // The network is back: the same page, the same worker, and Generate now works.
    await context.unroute(/\.wasm(\?|$)/);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
  });

  test('generation works offline after one online generation (warmed)', async ({ page, context }) => {
    test.setTimeout(180_000);
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await context.setOffline(true);
    await page.getByTestId('generate').click();
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Replace the Draft' });
    if ((await confirm.count()) > 0) await confirm.click();
    await waitGenerated(page);
  });

  test('the downloaded page file works offline', async ({ page, context }) => {
    test.setTimeout(180_000);
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    const download = page.waitForEvent('download');
    await page.getByTestId('export-html').click();
    const file = await download;
    const htmlPath = await file.path();
    const html = await fs.readFile(htmlPath, 'utf8');
    expect(html).toContain('Works offline.');

    // WebKit cannot navigate file:// while the context is offline, so every
    // http(s) request is aborted instead — the network is simply gone. The
    // download's own path has no extension, so the page is copied to a real
    // .html file first (as exports.spec does).
    let networkRequests = 0;
    await context.route(/^https?:\/\//, (route) => {
      networkRequests += 1;
      void route.abort();
    });
    const target = path.join(os.tmpdir(), `rota-guarantee-${Date.now()}.html`);
    await fs.writeFile(target, html);
    await page.goto(`file://${target}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The month page really is the month we exported, and it still works.
    await expect(page.locator('body')).toContainText('APRIL 2026');
    await expect(page.locator('tr[data-names]')).toHaveCount(30);
    await expect(page.getByText('Works offline.')).toBeVisible();
    expect(networkRequests).toBe(0);
  });
});

/** Every string value in a document, at every level. */
function collectStrings(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') into.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, into);
  else if (value !== null && typeof value === 'object') for (const nested of Object.values(value)) collectStrings(nested, into);
  return into;
}

/** Patient-data concepts, as a field name or anywhere in a stored value. */
const PATIENT_CONCEPT = /patient|diagnos|\bmrn\b|medical.?record|prescri|allerg|encounter|admission|clinical.?note|\bbed\s?\d|\bward\s?round/i;

function hasPatientConcept(value: string): boolean {
  // crypto.randomUUID() IDs can start with "bed7"; scan all surrounding text.
  const withoutIds = value.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, '');
  return PATIENT_CONCEPT.test(withoutIds);
}

/** Both Web Storage areas, keys and values. */
async function readWebStorage(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [localStorage, sessionStorage].flatMap((store) => Object.keys(store).flatMap((key) => [key, store.getItem(key) ?? ''])),
  );
}

test.describe('guarantees: local data and no patient fields', () => {
  test('patient concept scan distinguishes UUIDs from bed references without skipping surrounding text', () => {
    const id = 'bed799f9-78c9-4722-a2ca-7c97a1bb3415';
    expect(PATIENT_CONCEPT.test(id), 'reproduce the former UUID false positive').toBe(true);
    for (const value of [id, id.toUpperCase(), JSON.stringify({ id, note: 'Family wedding' })]) {
      expect(hasPatientConcept(value), value).toBe(false);
    }
    for (const concept of ['bed7', 'Bed 12', 'bed12A', 'patientName', 'MRN 004512', 'clinical note']) {
      for (const value of [concept, `${id} ${concept}`, JSON.stringify({ id, note: concept })]) {
        expect(hasPatientConcept(value), value).toBe(true);
      }
    }
    expect(hasPatientConcept('bed799f9-not-a-uuid')).toBe(true);
  });

  test('storage persists, reloads and restores, and nothing stored is a patient-data concept', async ({ page }) => {
    test.setTimeout(180_000);
    await seedSample(page);
    // A free-text note is where patient data could slip in: store one, so the value scan covers notes.
    await page.goto('/inputs/2026-04');
    await page.getByRole('tab', { name: 'Day-off Requests' }).click();
    await page.getByRole('button', { name: 'Add request' }).click();
    await page.getByLabel('Date').fill('2026-04-21');
    await page.getByLabel('Note').fill('Family wedding');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Family wedding')).toBeVisible();
    await waitForSaved(page);
    await page.reload();
    await page.goto('/');
    await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toBeVisible();

    // A manual backup is the whole document; its field names are the model.
    await page.goto('/settings');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
    const backupPath = await download.path();
    const backup = JSON.parse(await fs.readFile(backupPath, 'utf8')) as Record<string, unknown>;
    expect(backup['app']).toBe('rota');
    const state = backup['state'] as AppState;
    expect(state.departments.length).toBeGreaterThan(0);

    // Field-aware check: the persisted model's keys (department/doctor/rota
    // fields) must not carry patient-data concepts. The legitimate
    // Diagnostics page is a route, not a stored field, so it cannot trip this.
    const keys = collectKeys(backup);
    expect(keys).toContain('departments');
    expect(keys).toContain('doctors');
    expect(keys).toContain('months');
    expect(keys).toContain('note');
    const offenders = [...new Set(keys.filter(hasPatientConcept))];
    expect(offenders, 'patient-data concepts in the stored model').toEqual([]);

    // Value-aware check: every stored string — names, notes, sources — in the
    // backup and in IndexedDB itself, and everything in Web Storage.
    const stored = await readStoredState(page);
    const values = [...collectStrings(backup), ...collectStrings(stored)];
    expect(values).toContain('Family wedding');
    const valueOffenders = [...new Set(values.filter(hasPatientConcept))];
    expect(valueOffenders, 'patient-data concepts in stored values').toEqual([]);
    const webStorage = await readWebStorage(page);
    expect(webStorage.filter(hasPatientConcept), 'patient-data concepts in Web Storage').toEqual([]);
    expect(hasPatientConcept('MRN 004512'), 'the concept check itself').toBe(true);

    // Gate c: date-only fields persist as ISO calendar strings, never instants.
    const sample = state.departments.find((r) => r.department.name === 'Sample department');
    if (!sample) throw new Error('Sample department missing from backup');
    expect(Object.keys(sample.months)).toContain('2026-04');
    for (const monthKey of Object.keys(sample.months)) expect(monthKey).toMatch(/^\d{4}-\d{2}$/);
    for (const leave of sample.leaves) {
      expect(leave.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(leave.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    // Restore: delete the department, restore the backup, and it is all back.
    await page.goto('/');
    await page.getByRole('button', { name: 'Delete' }).first().click();
    await page.getByLabel('Department name').fill('Sample department');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toHaveCount(0);
    await waitForSaved(page);
    await page.goto('/settings');
    await page.getByLabel('Backup file').setInputFiles(backupPath);
    await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
    await waitForSaved(page);
    await page.reload();
    await page.goto('/');
    await expect(page.getByRole('main').getByText('Sample department', { exact: true })).toBeVisible();
    const restored = (await readStoredState(page)).departments.find((r) => r.department.name === 'Sample department');
    expect(restored?.dayOffRequests.map((r) => r.note)).toContain('Family wedding');
    expect(restored?.department.doctors).toEqual(sample.department.doctors);
    expect(Object.keys(restored?.months ?? {})).toEqual(Object.keys(sample.months));
  });
});

test.describe('guarantees: hygiene', () => {
  test('the publish dialog has no ?debugBackup diagnostic', async ({ page }) => {
    test.setTimeout(180_000);
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await page.goto(`/rota/2026-04?debugBackup=1`);
    await page.getByTestId('publish').click();
    const dialog = page.getByTestId('publish-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('publish-debug')).toHaveCount(0);
    await expect(dialog.getByText('A backup file will be downloaded automatically.')).toHaveText(
      'A backup file will be downloaded automatically.',
    );
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('an imported rota creates no phantom Doctors', async ({ page }) => {
    test.setTimeout(300_000);
    await page.goto('/');
    await page.getByLabel('Name').fill('Phantom Check Surgery');
    await page.getByLabel('Preset').selectOption({ label: 'Saudi Arabia (SCFHS)' });
    await page.getByRole('button', { name: 'Create department' }).click();
    await page.getByRole('button', { name: 'Start from an existing rota' }).click();
    await page.getByLabel('Choose one or more .xlsx or .pdf rota files').setInputFiles({
      name: 'april-2026.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await makeRotaXlsx(),
    });
    await expect(page.getByText('2026-04: 30 days, 150 Calls')).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();

    // The Doctors stage is the review surface: whatever it lists is what may
    // be created, each with its reviewed Grade — nothing else.
    const nameInputs = page.getByLabel(/Name of /);
    await expect(nameInputs.first()).toBeVisible();
    const people: { name: string; grade: string }[] = [];
    const rows = page.getByRole('table').last().getByRole('row');
    const rowCount = await rows.count();
    for (let i = 1; i < rowCount; i++) {
      const row = rows.nth(i);
      const name = (await row.getByLabel(/Name of /).inputValue()).trim();
      const grade = await row.locator('select').first().locator('option:checked').textContent();
      people.push({ name, grade: (grade ?? '').trim() });
    }
    expect(people.length).toBeGreaterThan(0);
    expect(people.every((person) => person.grade.length > 0)).toBe(true);

    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel(/Attachment end for/).first().waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Confirm import' }).click();
    await expect(page.getByText('The import was applied.')).toBeVisible();
    await waitForSaved(page);

    // The store holds exactly the reviewed people with exactly their Grades.
    const state = await readStoredState(page);
    const record = state.departments.find((r) => r.department.name === 'Phantom Check Surgery');
    if (!record) throw new Error('Phantom Check Surgery not persisted');
    const gradeName = new Map(record.department.grades.map((grade) => [grade.id, grade.name]));
    const stored = record.department.doctors.map((doctor) => ({ name: doctor.name, grade: gradeName.get(doctor.gradeId) ?? '<missing>' }));
    const sort = (list: { name: string; grade: string }[]) => [...list].sort((a, b) => a.name.localeCompare(b.name) || a.grade.localeCompare(b.name));
    expect(sort(stored)).toEqual(sort(people));
    // Every grade is a real department Grade: no invented consultant-grade entries.
    for (const doctor of record.department.doctors) {
      expect(gradeName.has(doctor.gradeId)).toBe(true);
    }
  });
});

test.describe('guarantees: right-to-left smoke', () => {
  test('every route renders with ?dir=rtl and without horizontal overflow', async ({ page }) => {
    test.setTimeout(180_000);
    await seedSample(page);
    for (const route of ['/', '/setup', '/inputs/2026-04', '/rota/2026-04', '/fairness/2026-04', '/compare/2026-04', '/extensions', '/settings']) {
      await page.goto(`${route}?dir=rtl`);
      const headerNav = page.locator('header nav');
      await expect(headerNav).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
      // No horizontal page overflow anywhere.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${route} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(1);
      // In RTL the header's navigation starts in the right half of the page
      // (viewport.width / 2 = 640 on the default 1280-wide context).
      const navBox = await headerNav.boundingBox();
      expect(navBox, `${route} header navigation has no box`).toBeTruthy();
      expect(navBox!.x, `${route} navigation is not on the right half`).toBeGreaterThan(640);
    }
  });
});
