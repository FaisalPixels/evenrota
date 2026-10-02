/**
 * Plan 203 step 1.3: a backup file written by the real web code.
 *
 *   (cd apps/web && npx vite build --outDir ../../spikes/apple/.build-out/web-root --emptyOutDir)
 *   npx tsx spikes/apple/shared/golden-backup.mts
 *
 * Serves the unchanged web build with `vite preview` on port 4174, then, in
 * Chromium: "Try a sample department" (the e2e seedSample path), Generate,
 * Publish, and keeps the automatic publish backup as golden-backup.json.
 * Invented sample data only (Doctors C1–C4, S1–S4, J1–J8).
 */
import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const webRoot = join(here, '..', '.build-out', 'web-root');
const port = 4174;

const server = spawn('npx', ['vite', 'preview', '--outDir', webRoot, '--port', String(port), '--strictPort'], {
  cwd: join(root, 'apps', 'web'),
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise<void>((resolve, reject) => {
  server.stdout!.on('data', (d: Buffer) => (d.toString().includes(String(port)) ? resolve() : undefined));
  server.on('exit', (code) => reject(new Error(`preview exited ${code}`)));
});

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await page.goto(`http://localhost:${port}/`);
  await page.getByRole('button', { name: 'Try a sample department' }).click();
  await expect(page).toHaveURL(/\/rota\/2026-04$/);
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByTestId('generate').click();
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots · 0 Strict breaks', { timeout: 30_000 });
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByTestId('publish').click();
  const download = page.waitForEvent('download');
  await page.getByTestId('publish-confirm').click();
  const file = await download;
  console.log(`downloaded ${file.suggestedFilename()}`);
  copyFileSync(await file.path(), join(here, 'golden-backup.json'));
} finally {
  await browser.close();
  server.kill();
}
