# Plan 206d: an empty-Slot contrast fix, and stale documents refreshed

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206d-docs-contrast`, from `phase-2` (8b6e522), in the worktree `.claude/worktrees/plan-206d` (dependencies are installed; the private mapping is in place). **Do not push.**
>
> **Where you run:** on this Mac, light checks only: typecheck, `npm test`, `lint:rtl`, the web build, `tokens:check` and `check:privacy`. You may run the Playwright specs you change, in Chromium only. Full e2e and axe are "planner-cloud".
>
> **Scope:** `apps/web/src/components/OnCallToday.tsx` (and a test), possibly `design/tokens.json` with regenerated outputs, an e2e spec for "today", `docs/phase1-checklist.md`, `plans/README.md`, `plans/EXECUTOR-PROMPT-P23.md` (gate d only) and `plans/DECISIONS.md`. Don't touch anything else: other builders are changing `apps/web/src/features/**`, `state/**`, `import/**` and the engine.

## Steps

1. **The empty-Slot badge fails contrast in dark mode** (`OnCallToday.tsx` ~62–70).
   - With no Call, the badge is `IDENTITY.avatar.text` on `var(--color-hard)`. In dark mode `hard` is `#f07a70`, and with white text that measures 2.72:1, below WCAG AA's 4.5:1.
   - axe never saw it, because no e2e rota covers "today".
   - **Fix:**
     - The empty badge uses the existing "hard" pair used elsewhere for text on a hard background, if one exists in `tokens.json`.
     - Otherwise, add one token pair (`on-hard`, light and dark) chosen to reach at least 4.5:1, run `npm run tokens`, and commit the JSON and generated files together.
     - Prove the ratio with a unit test, in the style of `identityContrast.test.ts`.
   - **Close axe's blind spot:** add an e2e test that fixes the clock to a date inside the seeded rota (Playwright `page.clock`), with one Slot left empty. It runs axe on Home in light and dark, in Chromium only locally.
2. **Refresh `docs/phase1-checklist.md`:**
   - G3 → accepted (DECISIONS §19).
   - G4 → fixed, 20/20 (DECISIONS §21, `plans/reports/FINAL-2.md` §7).
   - The phases row: phase 2 done; phase 3 in progress (link `plans/README.md`).
   - Replace the reference to the non-existent `features/publish/CoverDialog` with where Find cover lives (`features/rota/SlotPanel.tsx`, `useRotaMonth.ts`).
3. **`plans/README.md`:** row 206 → "IN PROGRESS (steps 2–4 being finished)". Leave the rows the other builders own (206y, 206e, 206i) to them.
4. **Gate d's budget:** plan 206w's ±2 kB rule was accepted as broken (DECISIONS §45), and no limit replaced it. Add to `EXECUTOR-PROMPT-P23.md` gate d: "Main chunk growth over 5 kB gzip, or any new chunk over 50 kB gzip, is a STOP to the planner; record raw and gzip sizes". Record the size today as the baseline.
5. Append DECISIONS §50, recording steps 1 and 4. Write `plans/reports/206d.md` in the P23 format.

## Done when

- The contrast test failed before the fix and passes after.
- The new e2e passes in Chromium.
- `tokens:check` and the light checks pass.
- The documents match DECISIONS.
