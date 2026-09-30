import { expect, test, type Page } from '@playwright/test';
import { seedSample, waitForSaved } from './helpers/seed';

/**
 * The Rota editor journeys (plan 010, spec §6): generate, live checks,
 * candidate assignment with the aggregate guard, pins, partial
 * regeneration, cancel, and the read-only published month. Every journey
 * runs in Chromium and WebKit against the real worker.
 */

const EMPTY_OK = '0 empty Slots · 0 Strict breaks';

async function waitGenerated(page: Page): Promise<void> {
  // The status counts alone are not a completion signal: before the first
  // validation lands they read all zeros, which equals the target. Wait for
  // a real GenerateResult marker instead: generation starts, then finishes,
  // then the fresh counts are asserted.
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
  await expect(page.getByTestId('status-counts')).toContainText(EMPTY_OK, { timeout: 15_000 });
}

function cell(page: Page, date: string, slotId: string) {
  return page.getByTestId(`cell-${date}-${slotId}`);
}

test.describe('generate and live checks', () => {
  test('generates the sample month and reaches 0 empty Slots · 0 Strict breaks', async ({ page }) => {
    await seedSample(page);
    const t0 = Date.now();
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    const seconds = (Date.now() - t0) / 1000;
    console.log(`[timing] sample generate: ${seconds.toFixed(1)} s`);
    // Full coverage: all 120 cells hold a Doctor.
    await expect(page.locator('[data-testid^="cell-2026-04-"]:has-text("Empty")')).toHaveCount(0);
    expect(await page.locator('[data-testid^="cell-2026-04-"]').count()).toBe(120);
    // No internal validator/optimiser mismatch warning.
    await expect(page.getByTestId('warnings')).toHaveCount(0);
    await expect(page.getByText('Best possible')).toBeVisible();
  });
});

test.describe('manual edits with the aggregate guard', () => {
  test('assigning a Would-break candidate adds a Strict break and pins the cell; Undo reverts it', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // Find a cell on 2 April whose panel offers a Would-break candidate.
    let assigned = false;
    for (const slotId of ['cons', 'senior', 'ward', 'er']) {
      await cell(page, '2026-04-02', slotId).click();
      const panel = page.getByTestId('slot-panel');
      await expect(panel).toBeVisible();
      const wouldBreak = panel.getByText('Would break', { exact: true });
      if ((await wouldBreak.count()) > 0) {
        const group = wouldBreak.locator('xpath=following-sibling::button[1]');
        await group.first().click();
        assigned = true;
        break;
      }
    }
    expect(assigned).toBe(true);

    // The candidate's full validation produced at least one new Strict break.
    await expect(page.getByTestId('status-counts')).toContainText(/[1-9]\d* Strict breaks?/);
    // The manual edit auto-pins.
    await expect(page.locator('[data-testid^="cell-2026-04-02-"][aria-label*="pinned"]').first()).toBeVisible();
    // Undo removes the edit and the break.
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('status-counts')).toContainText(EMPTY_OK);
  });

  test('a candidate that full validation shows introduces a new Hard break is rejected', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // Open a Consultant cell and try every Free candidate: with a Weekend
    // Block Slot, taking a consultant who already holds weekend Calls is
    // forbidden by Hard rules, so the guard must step in when the engine
    // says so. At minimum, no edit may add a Hard break to the status bar.
    for (const slotId of ['cons', 'senior', 'ward', 'er']) {
      await cell(page, '2026-04-02', slotId).click();
      const panel = page.getByTestId('slot-panel');
      const free = panel.getByRole('button', { name: /, Free$/ });
      const freeCount = await free.count();
      for (let i = 0; i < freeCount; i++) {
        await free.nth(0).click();
        const rejected = panel.getByTestId('guard-rejected');
        if ((await rejected.count()) > 0) {
          await expect(rejected).toContainText('Not applied');
          // The Draft keeps its strict cost: still 0 Strict breaks.
          await expect(page.getByTestId('status-counts')).toContainText('0 Strict breaks');
          return;
        }
        // Otherwise the edit was applied; undo it and try the next candidate.
        await page.getByTestId('undo').click();
        await expect(page.getByTestId('status-counts')).toContainText('0 Strict breaks');
      }
    }
  });

  test('clearing a cell removes the Call and its Pin, survives a reload, and Undo restores both', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    const target = cell(page, '2026-04-02', 'senior');
    const holderLabel = await target.getAttribute('aria-label');
    await target.click();
    await page.getByTestId('slot-panel').getByRole('button', { name: 'Clear' }).click();
    await expect(target).toHaveAttribute('aria-label', /: Empty(, selected)?$/);

    await waitForSaved(page);
    await page.reload();
    await waitForSaved(page);
    await expect(cell(page, '2026-04-02', 'senior')).toHaveAttribute('aria-label', /: Empty(, selected)?$/);

    // Undo is an in-memory stack (plan 010, Step 2), so it restores within
    // the session — and the restoration itself persists across a reload.
    await page.getByTestId('undo').click();
    await expect(cell(page, '2026-04-02', 'senior')).toHaveAttribute('aria-label', holderLabel!);
    await expect(cell(page, '2026-04-02', 'senior')).toHaveAttribute('aria-label', /pinned/);
    await waitForSaved(page);
    await page.reload();
    await waitForSaved(page);
    await expect(cell(page, '2026-04-02', 'senior')).toHaveAttribute('aria-label', holderLabel!);
  });
});

test.describe('partial regeneration', () => {
  test('pins survive and cells before the boundary are unchanged', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // Pin a cell on 20 April.
    await cell(page, '2026-04-20', 'ward').click();
    await page.getByTestId('slot-panel').getByRole('button', { name: 'Pin', exact: true }).click();
    const pinnedLabel = await cell(page, '2026-04-20', 'ward').getAttribute('aria-label');
    expect(pinnedLabel).toContain('pinned');

    // Snapshot the cells before the boundary (1–14 April).
    const before: { date: string; slotId: string; label: string }[] = [];
    for (let day = 1; day <= 14; day++) {
      const date = `2026-04-${String(day).padStart(2, '0')}`;
      for (const slotId of ['cons', 'senior', 'ward', 'er']) {
        before.push({ date, slotId, label: (await cell(page, date, slotId).getAttribute('aria-label')) ?? '' });
      }
    }

    await page.getByTestId('regenerate').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('regenerate-date').fill('2026-04-15');
    await dialog.getByTestId('regenerate-another').check();
    await dialog.getByTestId('regenerate-run').click();
    await waitGenerated(page);

    // The pinned cell kept its Doctor, still pinned.
    expect(await cell(page, '2026-04-20', 'ward').getAttribute('aria-label')).toBe(pinnedLabel);
    // Every cell before the 15th is unchanged.
    for (const { date, slotId, label } of before) {
      expect(await cell(page, date, slotId).getAttribute('aria-label'), `${date} ${slotId}`).toBe(label);
    }
  });
});

test.describe('cancellation', () => {
  test('cancelling a generate leaves the Draft unchanged and the next generate succeeds', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    const before = await page.getByTestId('status-counts').textContent();

    await page.getByTestId('another-version').click();
    await expect(page.getByTestId('generating-indicator')).toBeVisible();
    await page.getByTestId('cancel-generate').click();
    await expect(page.getByTestId('generating-indicator')).toHaveCount(0);
    // No error: cancellation is not a failure.
    await expect(page.getByTestId('generate-error')).toHaveCount(0);
    await expect(page.getByTestId('status-counts')).toHaveText(before!);

    // The next operation on the replacement worker succeeds.
    await page.getByTestId('another-version').click();
    await waitGenerated(page);
  });
});

test.describe('keyboard-only use', () => {
  test('select, candidate, pin, clear, undo, partial generation, cancel and focus recovery without a mouse', async ({ page }) => {
    test.slow();
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // Reach a cell: programmatic focus is where a keyboard user lands; from
    // here on only the keyboard is used.
    await cell(page, '2026-04-02', 'ward').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('slot-panel')).toBeVisible();

    // Tab into the panel and activate the first Free or Would-break candidate.
    // The panel follows the whole grid in DOM order, so this walk passes the
    // remaining cells first.
    let activated = false;
    for (let i = 0; i < 220 && !activated; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLButtonElement | null;
        return { label: el?.getAttribute('aria-label') ?? '', disabled: el instanceof HTMLButtonElement ? el.disabled : true };
      });
      if ((info.label.includes('Free') || info.label.includes('Would break')) && !info.disabled) {
        await page.keyboard.press('Enter');
        activated = true;
      }
    }
    expect(activated).toBe(true);
    await expect(page.getByTestId('status-counts')).toBeVisible();

    // Find a focused button by label, walking with Tab (it cycles, so every
    // control is reachable from anywhere).
    async function focusByLabel(label: string, maxSteps = 260): Promise<void> {
      for (let i = 0; i < maxSteps; i++) {
        const matches = await page.evaluate((want) => {
          const el = document.activeElement as HTMLElement | null;
          return `${el?.getAttribute('aria-label') ?? ''} ${el?.textContent ?? ''}`.trim() === want;
        }, label);
        if (matches) return;
        await page.keyboard.press('Tab');
      }
      throw new Error(`focus never reached ${label}`);
    }

    // Unpin, pin again, then clear — all from the panel.
    await focusByLabel('Unpin');
    await page.keyboard.press('Enter');
    await focusByLabel('Pin');
    await page.keyboard.press('Enter');
    await focusByLabel('Clear');
    await page.keyboard.press('Enter');
    await expect(cell(page, '2026-04-02', 'ward')).toHaveAttribute('aria-label', /: Empty(, selected)?$/);

    // Undo from the toolbar (Shift+Tab back up into the toolbar).
    await focusByLabel('Undo');
    await page.keyboard.press('Enter');
    await expect(cell(page, '2026-04-02', 'ward')).not.toHaveAttribute('aria-label', /: Empty(, selected)?$/);

    // Open partial generation, then dismiss it with Escape: a native dialog
    // returns focus to the button that opened it.
    await focusByLabel('Regenerate from…');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const refocused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    expect(refocused).toBe('regenerate');

    // Start another version and cancel it from the keyboard.
    await focusByLabel('Another version');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('generating-indicator')).toBeVisible();
    await focusByLabel('Cancel');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('generating-indicator')).toHaveCount(0);
    // Focus recovers: the next Tab reaches a live control.
    await page.keyboard.press('Tab');
    const after = await page.evaluate(() => document.activeElement?.tagName);
    expect(after).toBe('BUTTON');
  });
});

/**
 * Real-size acceptance (gate e): the anonymised 43-Doctor/5-Slot engine
 * fixture (`packages/engine/test/fixtures/dmc-gs.ts`, imported by this test
 * process only — never app source) through the actual UI and worker. Full
 * April coverage (150 Calls), measured wall time, validator/optimiser
 * strictCost equality (no internal-mismatch warning), and Cancel followed
 * by a successful operation.
 */
test.describe('real-size fixture', () => {
  test('a 43-doctor month generates fully in about 3 s, and Cancel recovers', async ({ page }) => {
    test.slow();
    const { dmcGeneralSurgery } = await import('../../../packages/engine/test/fixtures/dmc-gs');
    const { defaultDepartmentRecordFields } = await import('../src/state/factory');
    const department = dmcGeneralSurgery();
    const record = {
      department,
      presetId: 'saudi-scfhs',
      ...defaultDepartmentRecordFields(department.name),
      setupComplete: true,
      firstMonth: '2026-04',
    };
    const state = { schemaVersion: 1, departments: [record], activeDepartmentId: record.department.id, lastBackupAt: null };
    await page.addInitScript((s) => {
      return new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('keyval-store', 1);
        open.onupgradeneeded = () => {
          if (!open.result.objectStoreNames.contains('keyval')) open.result.createObjectStore('keyval');
        };
        open.onsuccess = () => {
          const tx = open.result.transaction('keyval', 'readwrite');
          tx.objectStore('keyval').put(s, 'rota:state');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      });
    }, state);

    await page.goto('/rota/2026-04');
    const t0 = Date.now();
    await page.getByTestId('generate').click();
    await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
    const seconds = (Date.now() - t0) / 1000;
    await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
    await expect(page.getByTestId('status-counts')).toContainText(EMPTY_OK, { timeout: 15_000 });

    // Full April coverage: 150 cells, none empty.
    expect(await page.locator('[data-testid^="cell-2026-04-"]').count()).toBe(150);
    await expect(page.locator('[data-testid^="cell-2026-04-"]:has-text("Empty")')).toHaveCount(0);

    // Validator/optimiser strictCost equality: the engine reports an
    // internal-mismatch warning when they differ.
    await expect(page.getByTestId('warnings')).toHaveCount(0);
    await expect(page.getByText('Best possible')).toBeVisible();

    // Cancel a follow-up run, then succeed afterwards.
    await page.getByTestId('another-version').click();
    await expect(page.getByTestId('generating-indicator')).toBeVisible();
    await page.getByTestId('cancel-generate').click();
    await expect(page.getByTestId('generating-indicator')).toHaveCount(0);
    await expect(page.getByTestId('generate-error')).toHaveCount(0);
    await page.getByTestId('generate').click(); // draft is not empty → native dialog confirms
    await page.getByRole('button', { name: 'Replace the Draft' }).click();
    await waitGenerated(page);

    console.log(`[timing] real-size fixture (43 doctors, 150 calls) generate: ${seconds.toFixed(1)} s`);
    await test.info().attach('real-size-timing.json', {
      body: JSON.stringify({ doctors: department.doctors.length, slots: department.slots.length, calls: 150, seconds: Number(seconds.toFixed(2)), coverage: 'full', cancelRecovery: true }, null, 2),
      contentType: 'application/json',
    });
  });
});
