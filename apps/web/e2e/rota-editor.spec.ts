import { expect, test, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { seedSample, waitForSaved } from './helpers/seed';
import { bestPossibleLabel } from './helpers/solve';
import { expectSeedSevenOptimalGeneration, generationSeedHistory, GENERATION_E2E_SEED, installDeterministicGenerationSeed, persistedLastGeneration } from './helpers/generation';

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
  test('generates the sample month and reaches 0 empty Slots · 0 Strict breaks', async ({ page, browser }, testInfo) => {
    await installDeterministicGenerationSeed(page);
    await seedSample(page);
    const workerSolveMs: number[] = [];
    page.on('console', (msg) => {
      const match = msg.text().match(/^\[engine-timing\] generate solveMs=(\d+)$/);
      if (match) workerSolveMs.push(Number(match[1]));
    });
    const t0 = Date.now();
    await page.getByTestId('generate').click();
    await waitGenerated(page);
    const seconds = (Date.now() - t0) / 1000;
    await waitForSaved(page);
    const lastGeneration = await persistedLastGeneration(page, '2026-04');
    const seedHistory = await generationSeedHistory(page);
    const evidencePath = testInfo.outputPath('sample-month-generation-evidence.json');
    await writeFile(evidencePath, JSON.stringify({
        seed: GENERATION_E2E_SEED,
        project: testInfo.project.name,
        browserVersion: browser.version(),
        generationWallMs: Math.round(seconds * 1000),
        workerSolveMs,
        seedHistory,
        lastGeneration,
      }, null, 2), { flag: 'wx' });
    await testInfo.attach('sample-month-generation-evidence', {
      contentType: 'application/json',
      path: evidencePath,
    });
    expect(seedHistory).toEqual([GENERATION_E2E_SEED]);
    expectSeedSevenOptimalGeneration(lastGeneration);
    console.log(`[timing] sample generate: ${seconds.toFixed(1)} s`);
    // Full coverage: all 120 cells hold a Doctor.
    await expect(page.locator('[data-testid^="cell-2026-04-"]:has-text("Empty")')).toHaveCount(0);
    expect(await page.locator('[data-testid^="cell-2026-04-"]').count()).toBe(120);
    // No internal validator/optimiser mismatch warning.
    await expect(page.getByTestId('warnings')).toHaveCount(0);
    await expect(page.getByText(bestPossibleLabel())).toBeVisible();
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
      // The candidate list loads asynchronously; read it only once it has.
      await expect(page.getByTestId('slot-panel').getByText('Checking rules…')).toHaveCount(0, { timeout: 20_000 });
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

  test('the guard runs over the real worker: applying a Free candidate never adds a Hard break', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    // Click the first Free candidate offered on 2–4 April. Per-cell notes
    // cannot see aggregate rules, so the panel first validates the proposed
    // Calls with the full validator; whatever it decides, the result may
    // never contain a new Hard break. Which cells offer a Free candidate
    // depends on the random seed of the generate, so scan a few dates.
    for (const date of ['2026-04-02', '2026-04-03', '2026-04-04']) {
      for (const slotId of ['cons', 'senior', 'ward', 'er']) {
        await cell(page, date, slotId).click();
        const panel = page.getByTestId('slot-panel');
        await expect(panel).toBeVisible();
        await expect(page.getByTestId('slot-panel').getByText('Checking rules…')).toHaveCount(0, { timeout: 20_000 });
        const free = panel.getByRole('button', { name: /, Free$/ });
        if ((await free.count()) === 0) continue;
        // Activate from the keyboard: the panel re-renders while the guard
        // validates, which trips Playwright's stability wait on plain clicks.
        // A refetch can also replace the button between focus and Enter, so
        // retry until an outcome is visible.
        const outcome = panel
          .getByTestId('guard-rejected')
          .or(page.locator(`[data-testid^="cell-${date}-"][aria-label*="pinned"]`))
          .first();
        let settled = false;
        for (let attempt = 0; attempt < 8 && !settled; attempt++) {
          await free.first().focus();
          const focusedFree = await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? '').endsWith(', Free'));
          if (!focusedFree) continue;
          await page.keyboard.press('Enter');
          try {
            await expect(outcome).toBeVisible({ timeout: 8_000 });
            settled = true;
          } catch {
            // the focus raced a refetch; focus again
          }
        }
        expect(settled).toBe(true);
        if ((await panel.getByTestId('guard-rejected').count()) > 0) {
          await expect(panel.getByTestId('guard-rejected')).toContainText('Not applied');
        }
        await expect(page.getByTestId('status-counts')).toContainText('0 Hard (from pinned Calls)');
        // Only an applied edit needs undoing; a rejection changed nothing.
        if ((await panel.getByTestId('guard-rejected').count()) === 0) {
          await page.getByTestId('undo').click();
        }
        await expect(page.getByTestId('status-counts')).toContainText(EMPTY_OK);
        return;
      }
    }
    throw new Error('no Free candidate offered on 2–4 April');
  });

  test('clearing a cell removes the Call and its Pin, survives a reload, and Undo restores both', async ({ page }) => {
    await seedSample(page);
    await page.getByTestId('generate').click();
    await waitGenerated(page);

    const target = cell(page, '2026-04-02', 'senior');
    const holderLabel = (await target.getAttribute('aria-label'))!;
    const holderPattern = new RegExp(`^${holderLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(, selected)?$`);
    await target.click();
    await page.getByTestId('slot-panel').getByRole('button', { name: 'Clear' }).click();
    await expect(target).toHaveAttribute('aria-label', /: Empty(, selected)?$/);

    // Undo is an in-memory stack (plan 010, Step 2): it restores the Call and
    // its Pin within the session, and that restoration persists.
    await page.getByTestId('undo').click();
    await expect(target).toHaveAttribute('aria-label', holderPattern);
    await waitForSaved(page);
    await page.reload();
    await waitForSaved(page);
    await expect(cell(page, '2026-04-02', 'senior')).toHaveAttribute('aria-label', holderPattern);

    // Clearing again and reloading proves the removal itself persists (gate a).
    await cell(page, '2026-04-02', 'senior').click();
    await page.getByTestId('slot-panel').getByRole('button', { name: 'Clear' }).click();
    await expect(cell(page, '2026-04-02', 'senior')).toHaveAttribute('aria-label', /: Empty(, selected)?$/);
    await waitForSaved(page);
    await page.reload();
    await waitForSaved(page);
    await expect(cell(page, '2026-04-02', 'senior')).toHaveAttribute('aria-label', /: Empty(, selected)?$/);
  });
});

test('removing all Calls from a cell is confirmed and undoable', async ({ page }) => {
  await seedSample(page);
  await page.getByTestId('generate').click();
  await waitGenerated(page);
  const target = cell(page, '2026-04-02', 'senior');
  await target.click();
  const panel = page.getByTestId('slot-panel');
  await panel.getByTestId('remove-slot-calls').click();
  await expect(page.getByTestId('remove-slot-calls-confirmation')).toBeVisible();
  await page.getByTestId('confirmation').click();
  await expect(target).toHaveAttribute('aria-label', /: Empty(, selected)?$/);
  await page.getByTestId('undo').click();
  await expect(target).not.toHaveAttribute('aria-label', /: Empty(, selected)?$/);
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

    // WebKit (Safari) skips buttons on plain Tab; Option+Tab reaches them.
    const webkit = test.info().project.name === 'webkit';
    const TAB = webkit ? 'Alt+Tab' : 'Tab';
    const SHIFT_TAB = webkit ? 'Alt+Shift+Tab' : 'Shift+Tab';

    async function focusedText(): Promise<string> {
      return page.evaluate(() => `${document.activeElement?.getAttribute('aria-label') ?? ''} ${document.activeElement?.textContent ?? ''}`.trim());
    }

    /** Walks with (Shift+)Tab until the focused control matches; focus wraps, so every control is reachable. */
    async function focusByLabel(label: string, maxSteps: number, direction: 'forward' | 'backward'): Promise<void> {
      for (let i = 0; i < maxSteps; i++) {
        if ((await focusedText()) === label) return;
        await page.keyboard.press(direction === 'forward' ? TAB : SHIFT_TAB);
      }
      throw new Error(`focus never reached ${label}`);
    }

    // Reach a cell: programmatic focus is where a keyboard user lands; from
    // here on only the keyboard is used.
    await cell(page, '2026-04-02', 'ward').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('slot-panel')).toBeVisible();
    await expect(page.getByTestId('slot-panel').getByText('Checking rules…')).toHaveCount(0, { timeout: 20_000 });

    // Walk backwards into the panel (the panel sits at the document's end)
    // and activate the first Free or Would-break candidate reached.
    let activated = false;
    for (let i = 0; i < 60 && !activated; i++) {
      if ((await focusedText()).includes('Free') || (await focusedText()).includes('Would break')) {
        await page.keyboard.press('Enter');
        activated = true;
      } else {
        await page.keyboard.press(SHIFT_TAB);
      }
    }
    expect(activated).toBe(true);
    await expect(page.getByTestId('slot-panel')).toBeVisible();
    // The aggregate guard may legitimately reject the candidate (a new Hard
    // break); undo then, so the cell holds its original, unpinned holder.
    if ((await page.getByTestId('guard-rejected').count()) > 0) {
      await focusByLabel('Undo', 40, 'forward');
      await page.keyboard.press('Enter');
    }
    // The cell now has a holder: pin, unpin, then clear — all keyboard.
    await focusByLabel('Pin', 40, 'backward');
    await page.keyboard.press('Enter');
    await focusByLabel('Unpin', 40, 'backward');
    await page.keyboard.press('Enter');
    await focusByLabel('Pin', 40, 'backward');
    await page.keyboard.press('Enter');
    // Clear sits just after Pin in the panel, so walk forward.
    await focusByLabel('Clear', 20, 'forward');
    await page.keyboard.press('Enter');
    await expect(cell(page, '2026-04-02', 'ward')).toHaveAttribute('aria-label', /: Empty(, selected)?$/);

    // Undo from the toolbar: forward from the panel's end, wrap to the top.
    await focusByLabel('Undo', 40, 'forward');
    await page.keyboard.press('Enter');
    await expect(cell(page, '2026-04-02', 'ward')).not.toHaveAttribute('aria-label', /: Empty(, selected)?$/);

    // Open partial generation, then dismiss it with Escape: a native dialog
    // returns focus to the button that opened it. Regenerate sits right
    // before Undo in the toolbar, so walk backward.
    await focusByLabel('Regenerate from…', 10, 'backward');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const refocused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    expect(refocused).toBe('regenerate');

    // Start another version and cancel it from the keyboard.
    await focusByLabel('Another version', 10, 'forward');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('generating-indicator')).toBeVisible();
    await focusByLabel('Cancel', 10, 'forward');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('generating-indicator')).toHaveCount(0);
    // Focus recovers: the next Tab reaches a live control.
    await page.keyboard.press(TAB);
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
  test('a 43-doctor month generates fully in about 3 s, and Cancel recovers', async ({ page }, testInfo) => {
    test.slow();
    await installDeterministicGenerationSeed(page);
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
      // Runs on every navigation; only seed the first time so a later
      // page.reload() loads the app's own saved state, not a reset fixture.
      if (window.sessionStorage.getItem('rota-fixture-seeded') === '1') return;
      window.sessionStorage.setItem('rota-fixture-seeded', '1');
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

    // Phase capture: the worker logs its solve time per generate; this test
    // records cold (first generate of the fresh context), warm (second
    // generate in the same session — same worker, wasm already compiled),
    // and after-reload (a fresh worker: the worker does not survive a
    // reload, so its wasm recompiles) wall times.
    const solves: number[] = [];
    page.on('console', (msg) => {
      const m = msg.text().match(/^\[engine-timing\] generate solveMs=(\d+)$/);
      if (m) solves.push(Number(m[1]));
    });

    const wall = async (): Promise<number> => {
      const t0 = Date.now();
      await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 120_000 });
      await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
      await expect(page.getByTestId('status-counts')).toContainText(EMPTY_OK, { timeout: 15_000 });
      return (Date.now() - t0) / 1000;
    };

    // Cold: first generate of this fresh context.
    await page.getByTestId('generate').click();
    const cold = await wall();
    await waitForSaved(page);
    const coldGeneration = await persistedLastGeneration(page, '2026-04');
    const coldSeedHistory = await generationSeedHistory(page);
    const firstGenerationEvidencePath = testInfo.outputPath('real-size-first-generation.json');
    await writeFile(firstGenerationEvidencePath, JSON.stringify({
        seed: GENERATION_E2E_SEED,
        project: testInfo.project.name,
        generationWallMs: Math.round(cold * 1000),
        workerSolveMs: solves[0] ?? null,
        seedHistory: coldSeedHistory,
        lastGeneration: coldGeneration,
      }, null, 2), { flag: 'wx' });
    await testInfo.attach('real-size-first-generation', {
      contentType: 'application/json',
      path: firstGenerationEvidencePath,
    });
    expect(coldSeedHistory).toEqual([GENERATION_E2E_SEED]);
    expectSeedSevenOptimalGeneration(coldGeneration);

    // Full April coverage: 150 cells, none empty.
    expect(await page.locator('[data-testid^="cell-2026-04-"]').count()).toBe(150);
    await expect(page.locator('[data-testid^="cell-2026-04-"]:has-text("Empty")')).toHaveCount(0);

    // Validator/optimiser strictCost equality: the engine reports an
    // internal-mismatch warning when they differ.
    await expect(page.getByTestId('warnings')).toHaveCount(0);
    await expect(page.getByText(bestPossibleLabel())).toBeVisible();

    // Warm: second generate in the same session (no reload).
    await page.getByTestId('another-version').click();
    const warm = await wall();
    await waitForSaved(page);
    const warmGeneration = await persistedLastGeneration(page, '2026-04');
    const warmSeedHistory = await generationSeedHistory(page);
    expect(warmSeedHistory).toEqual([GENERATION_E2E_SEED, 1025555898]);
    expect(warmGeneration?.seed).toBe(warmSeedHistory[1]);
    expect(warmGeneration?.seed).not.toBe(coldGeneration?.seed);

    // Cancel a follow-up run, then succeed afterwards.
    await page.getByTestId('another-version').click();
    await expect(page.getByTestId('generating-indicator')).toBeVisible();
    await page.getByTestId('cancel-generate').click();
    await expect(page.getByTestId('generating-indicator')).toHaveCount(0);
    await expect(page.getByTestId('generate-error')).toHaveCount(0);
    await page.getByTestId('generate').click(); // draft is not empty → native dialog confirms
    await page.getByRole('button', { name: 'Replace the Draft' }).click();
    const recovery = await wall();
    await waitForSaved(page);
    const recoveryGeneration = await persistedLastGeneration(page, '2026-04');

    // After a reload the department comes back from IndexedDB, but the
    // worker starts fresh (its wasm recompiles).
    await page.reload();
    await waitForSaved(page);
    await page.getByTestId('generate').click();
    await page.getByRole('button', { name: 'Replace the Draft' }).click();
    const afterReload = await wall();
    await waitForSaved(page);
    const afterReloadGeneration = await persistedLastGeneration(page, '2026-04');
    const finalSeedHistory = await generationSeedHistory(page);

    const solveFor = (i: number): number | null => solves[i] ?? null;
    const phases = {
      doctors: department.doctors.length,
      slots: department.slots.length,
      calls: 150,
      coverage: 'full',
      cancelRecovery: true,
      coldWallS: Number(cold.toFixed(2)),
      coldSolveMs: solveFor(0),
      warmWallS: Number(warm.toFixed(2)),
      warmSolveMs: solveFor(1),
      recoveryWallS: Number(recovery.toFixed(2)),
      recoverySolveMs: solveFor(2),
      afterReloadWallS: Number(afterReload.toFixed(2)),
      afterReloadSolveMs: solveFor(3),
      allSolvesMs: solves,
      seedHistory: finalSeedHistory,
      generations: {
        cold: coldGeneration,
        warm: warmGeneration,
        recovery: recoveryGeneration,
        afterReload: afterReloadGeneration,
      },
      note: 'worker/wasm does not persist across reload; afterReload uses a fresh worker',
    };
    console.log(`[timing] real-size phases: cold ${cold.toFixed(1)} s (solve ${solveFor(0)} ms), warm ${warm.toFixed(1)} s (solve ${solveFor(1)} ms), after-reload ${afterReload.toFixed(1)} s (solve ${solveFor(3)} ms)`);
    const timingPath = testInfo.outputPath('real-size-timing.json');
    await writeFile(timingPath, JSON.stringify(phases, null, 2), { flag: 'wx' });
    await testInfo.attach('real-size-timing', {
      contentType: 'application/json',
      path: timingPath,
    });
  });
});
