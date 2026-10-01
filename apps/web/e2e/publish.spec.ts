import { expect, test, type Download, type Page } from '@playwright/test';
import * as fs from 'node:fs/promises';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * Publishing, Revisions, Swaps and Find cover (plan 011, spec §6–7). The
 * downloads are real: every publish triggers the automatic backup, the test
 * parses the downloaded file, and asserts the just-published Revision is
 * inside it — never a mocked download-call assertion. Journeys run in
 * Chromium and WebKit against the real worker.
 */

/** One department, one month in this fresh context. */
interface BackupPayload {
  app: string;
  state: {
    departments: {
      department: { id: string; name: string };
      months: Record<string, { month: string; draft: { doctorId: string; date: string; slotId: string }[]; pinned: unknown[]; revisions: { number: number; publishedAt: string; calls: { doctorId: string; date: string; slotId: string }[]; changes: { date: string; slotId: string; from?: string; to?: string; kind: string }[]; note?: string }[] }>;
    }[];
  };
}

async function readDownload(download: Download): Promise<BackupPayload> {
  const text = await fs.readFile(await download.path(), 'utf8');
  return JSON.parse(text) as BackupPayload;
}

function monthOf(payload: BackupPayload) {
  expect(payload.state.departments).toHaveLength(1);
  return payload.state.departments[0]!.months['2026-04']!;
}

function cell(page: Page, date: string, slotId: string) {
  return page.getByTestId(`cell-${date}-${slotId}`);
}

async function waitGenerated(page: Page): Promise<void> {
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots · 0 Strict breaks', { timeout: 15_000 });
}

/** Publishes from the dialog and returns the parsed backup file. */
async function publishAndDownload(page: Page, confirmTestId: string): Promise<BackupPayload> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId(confirmTestId).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^rota-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  return readDownload(download);
}

test.describe('publish and revisions', () => {
  test('the first publish downloads a backup containing Revision 0, clears Pins, and survives a reload', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // Pin an existing generated cell; publishing must clear it.
    await cell(page, '2026-04-02', 'ward').click();
    await page.getByTestId('slot-panel').getByRole('button', { name: 'Pin', exact: true }).click();
    await expect(cell(page, '2026-04-02', 'ward')).toHaveAttribute('aria-label', /pinned/);
    await waitForSaved(page);

    await page.getByTestId('publish').click();
    const dialog = page.getByTestId('publish-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('publish-counts')).toHaveText('0 empty Slots · 0 Strict break(s)');
    await expect(dialog.getByText('A backup file will be downloaded automatically.')).toBeVisible();

    const payload = await publishAndDownload(page, 'publish-confirm');
    const month = monthOf(payload);
    expect(month.revisions).toHaveLength(1);
    expect(month.revisions[0]!.number).toBe(0);
    expect(month.revisions[0]!.calls).toHaveLength(120);
    expect(month.revisions[0]!.changes).toEqual([]);
    // Pins are a Draft tool: publication cleared them in the saved state.
    expect(month.pinned).toEqual([]);

    // The published month is read-only until "Make changes".
    await expect(page.getByTestId('published-badge')).toContainText(/^Published · \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    await expect(page.getByTestId('make-changes')).toBeVisible();
    await expect(page.getByTestId('generate')).toHaveCount(0);

    await waitForSaved(page);
    await page.reload();
    await waitForSaved(page);
    await expect(page.getByTestId('published-badge')).toContainText(/^Published · \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    await expect(page.getByTestId('make-changes')).toBeVisible();
  });

  test('Find cover and Swap record a 1st revise with Cover and Swap kinds, and the backup contains it', async ({ page }) => {
    test.slow();
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // First publication.
    await page.getByTestId('publish').click();
    const firstBackup = await publishAndDownload(page, 'publish-confirm');
    expect(monthOf(firstBackup).revisions).toHaveLength(1);
    // The official Calls decide which swaps are net-visible: a pair the
    // generated rota already holds "crossed" would swap back to official and
    // vanish from the diff.
    const official = new Map(monthOf(firstBackup).revisions[0]!.calls.map((c) => [`${c.date}|${c.slotId}`, c.doctorId] as const));

    await page.getByTestId('make-changes').click();
    // The published toolbar offers only partial regeneration, never a whole-month run.
    await expect(page.getByTestId('regenerate')).toBeVisible();
    await expect(page.getByTestId('generate')).toHaveCount(0);
    await expect(page.getByTestId('another-version')).toHaveCount(0);

    // Find cover: assign a Free candidate to one cell.
    let coverCell = '';
    for (const date of ['2026-04-02', '2026-04-03', '2026-04-04']) {
      for (const slotId of ['cons', 'senior', 'ward', 'er']) {
        await cell(page, date, slotId).click();
        const panel = page.getByTestId('slot-panel');
        await expect(panel).toBeVisible();
        await expect(panel.getByText('Find cover')).toBeVisible();
        const holder = (await cell(page, date, slotId).getAttribute('aria-label'))!;
        // The panel refetches candidates after every applied edit, which can
        // detach a button mid-click; use bounded click attempts and move on.
        // Would-break candidates are enabled choices too (a Strict trade).
        const candidate = /, (Free|Would break)$/;
        for (let attempt = 0; attempt < 4 && !coverCell; attempt++) {
          const current = panel.getByRole('button', { name: candidate }).first();
          try {
            await current.click({ timeout: 3_000 });
          } catch {
            continue; // detached by a refetch; re-resolve and retry
          }
          try {
            await expect(cell(page, date, slotId)).not.toHaveAttribute('aria-label', holder, { timeout: 6_000 });
            coverCell = `${date}-${slotId}`;
          } catch {
            // rejected by the guard (no aggregate Hard breaks may be added): next cell
            if ((await panel.getByTestId('guard-rejected').count()) > 0) break;
          }
        }
        if (coverCell) break;
      }
      if (coverCell) break;
    }
    expect(coverCell).toBeTruthy();
    await waitForSaved(page);

    // Swap: exchange two Calls through the dialog; the preview guards Hard breaks.
    let swapped = false;
    outer: for (const date of ['2026-04-10', '2026-04-11', '2026-04-12']) {
      for (const slotId of ['ward', 'er', 'senior']) {
        await cell(page, date, slotId).click();
        const panel = page.getByTestId('slot-panel');
        const swapOpen = panel.getByTestId('swap-open');
        if ((await swapOpen.count()) === 0) continue;
        // The holder's name prefixes each option button; a same-doctor swap
        // (one doctor holding both cells) is a net no-op, so skip those.
        const holderName = ((await cell(page, date, slotId).getAttribute('aria-label')) ?? '').split(': ')[1] ?? '';
        await swapOpen.click();
        const dialog = page.getByTestId('swap-dialog');
        await expect(dialog).toBeVisible();
        // Same-Slot cells hold the same Grade, so a swap can only trade
        // fairness, not violate Grade rules. Try options until the preview
        // yields an enabled confirm (no new Hard break).
        const options = dialog.locator(`[data-testid^="swap-option-"][data-testid$="-${slotId}"]`);
        const firstOfficial = official.get(`${date}|${slotId}`);
        for (let i = 0; i < Math.min(await options.count(), 8); i++) {
          const option = options.nth(i);
          if ((await option.textContent())?.startsWith(holderName)) continue;
          // A pair whose official holders are equal would swap straight back
          // to official on both cells: a net no-op with nothing to record.
          const optionTestId = (await option.getAttribute('data-testid'))!;
          const m = optionTestId.match(/^swap-option-(\d{4}-\d{2}-\d{2})-/);
          if (firstOfficial !== undefined && m && official.get(`${m[1]}|${slotId}`) === firstOfficial) continue;
          await option.click();
          const confirm = dialog.getByTestId('swap-confirm');
          try {
            await expect(confirm).toBeEnabled({ timeout: 8_000 });
          } catch {
            continue; // a new Hard break rejected this pair
          }
          await confirm.click();
          swapped = true;
          break outer;
        }
        await dialog.getByRole('button', { name: 'Cancel' }).click();
      }
    }
    expect(swapped).toBe(true);
    await waitForSaved(page);

    // The banner counts the unpublished changes; publishing lists them with kinds.
    await expect(page.getByTestId('unpublished-banner')).toContainText(/Unpublished changes: [1-9]\d* Call\(s\) changed, affecting/);
    await page.getByTestId('publish-next').click();
    const dialog = page.getByTestId('publish-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading')).toContainText('Publish 1st revise?');
    await expect(dialog.getByTestId('publish-changes')).toContainText('Cover');
    await expect(dialog.getByTestId('publish-changes')).toContainText('Swap');

    const secondBackup = await publishAndDownload(page, 'publish-confirm');
    const month = monthOf(secondBackup);
    expect(month.revisions).toHaveLength(2);
    const revision = month.revisions[1]!;
    expect(revision.number).toBe(1);
    expect(revision.changes.filter((c) => c.kind === 'cover')).toHaveLength(1);
    expect(revision.changes.filter((c) => c.kind === 'swap')).toHaveLength(2);
    // The just-published Revision is in the downloaded backup's official Calls.
    expect(month.draft).toEqual(revision.calls);
    expect(month.pinned).toEqual([]);

    // History lists the revision with its changes; the read-only View shows it.
    await page.getByTestId('history').click();
    const history = page.getByTestId('history-panel');
    await expect(history.getByTestId('history-revision-1')).toContainText('1st revise');
    await expect(history.getByTestId('history-revision-1')).toContainText('Cover');
    await expect(history.getByTestId('history-revision-1')).toContainText('Swap');
    await history.getByTestId('history-view-1').click();
    await expect(page.getByTestId('viewing-banner')).toContainText('Read-only view of 1st revise');
    // The read-only view hides the editing surface.
    await expect(page.getByTestId('slot-panel')).toHaveCount(0);
    await page.getByTestId('viewing-back').click();

    // Reload: the Calls, history and backup state persist.
    await waitForSaved(page);
    await page.reload();
    await waitForSaved(page);
    await page.getByTestId('history').click();
    await expect(page.getByTestId('history-panel').getByTestId('history-revision-1')).toContainText('1st revise');
  });

  test('publishing after a cold boot (reload from IndexedDB) downloads the full payload, not an empty shell', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    await waitForSaved(page);

    // The Safari defect: the click hit a store that was not carrying the
    // data (a fresh boot that failed to hydrate). A reload forces exactly
    // that cold-boot path before publishing.
    await page.reload();
    await waitForSaved(page);
    await expect(page.getByTestId('generate')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('publish').click();
    await expect(page.getByTestId('publish-dialog')).toBeVisible();

    const payload = await publishAndDownload(page, 'publish-confirm');
    const month = monthOf(payload);
    expect(month.revisions).toHaveLength(1);
    expect(month.revisions[0]!.number).toBe(0);
    expect(month.revisions[0]!.calls).toHaveLength(120);
    expect(payload.state.departments[0]!.department.name).toBeTruthy();
  });

  test('"Discard changes" restores the published Calls exactly, confirmed on reload (gate a)', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    await page.getByTestId('publish').click();
    await publishAndDownload(page, 'publish-confirm');

    const target = cell(page, '2026-04-05', 'ward');
    const publishedLabel = (await target.getAttribute('aria-label'))!;

    await page.getByTestId('make-changes').click();
    await target.click();
    await page.getByTestId('slot-panel').getByRole('button', { name: 'Clear' }).click();
    await expect(target).toHaveAttribute('aria-label', /: Empty(, selected)?$/);
    await waitForSaved(page);

    await page.getByTestId('discard').click();
    await expect(page.getByTestId('discard-dialog')).toBeVisible();
    await page.getByTestId('discard-confirm').click();
    await expect(target).toHaveAttribute('aria-label', new RegExp(`^${publishedLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(, selected)?$`));

    // The restoration is persisted, not UI-only.
    await waitForSaved(page);
    await page.reload();
    await waitForSaved(page);
    await expect(cell(page, '2026-04-05', 'ward')).toHaveAttribute('aria-label', new RegExp(`^${publishedLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(, selected)?$`));
    // The month is back to published-clean: no banner, "Make changes" offered again.
    await expect(page.getByTestId('unpublished-banner')).toHaveCount(0);
    await expect(page.getByTestId('make-changes')).toBeVisible();
  });
});
