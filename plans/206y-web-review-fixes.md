# Plan 206y: web fixes from the 2026-10-11 code review

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206y-web-review-fixes`, from `phase-2` (8b6e522), in the worktree `.claude/worktrees/plan-206y` (dependencies are installed; the private mapping is in place). **Do not push.**
>
> **Where you run (owner, 2026-10-11):** run on this Mac, but only the light checks: `npm run typecheck`, `npm test`, `npm run lint:rtl -w @rota/web`, `npm run build -w @rota/web`, `npm run tokens:check` and `npm run check:privacy`. You may run single Playwright specs you changed or added, in Chromium only (`npx playwright test <spec> --project=chromium` inside `apps/web`). The full e2e run in Chromium and WebKit, plus axe (gate n), is the planner's: mark them "planner-cloud".
>
> **Drift check:**
> ```
> grep -q "Math.max(0, Number(raw))" apps/web/src/features/setup/ops.ts && grep -q "getEngine().cancel()" apps/web/src/features/rota/generationJobs.ts && grep -q "kindOverrides" apps/web/src/features/rota/useRotaMonth.ts && echo OK
> ```

## Why

A read-only review of every web file on 2026-10-11 found these defects; the planner confirmed each one in the code. Each fix needs a test that **fails before the fix** (keep the evidence in the report). Behaviour not named here must not change.

**Apple parity:** `ops.ts` and `apply.ts` are also called by the Apple core (DECISIONS §44). Plan 206's setup goldens (`apple/scripts/make-setup-goldens.mts`, on branch `plan/206-apple-setup-1`, not yet on `phase-2`) will be regenerated when 206 picks this up. Keep every changed operation pure and deterministic, with ids from `deps.newId` and dates from `deps.today`.

## Steps (one commit each, or one per group)

### A. Setup operations and persistence (`features/setup/ops.ts`, `import-doctors/*`, `state/*`)

1. **`setOpeningTotal` stores `NaN`** (`ops.ts` ~610). `Math.max(0, Number("abc"))` is `NaN`. Store `0` for any non-finite value. Also make `migrate()` (`state/persistence.ts`) repair `openingTotals`: non-finite or negative values become 0, and a row of all zeros is dropped, as the operation already does.
2. **Duplicate doctors within one import file** (`import-doctors/model.ts` `buildRows`). Only existing doctors are checked today, so a list naming the same person twice saves two doctors. Track each row's `nameKey` as rows are built. A later row matching an earlier row is unticked (`include: false`) and gets a new problem, `importDoctors.problem.duplicateInFile`, worded "Same name as row N in this file". Add the i18n key. Test: the same name twice, and Arabic and English spellings that share a `nameKey`.
3. **"Saving…" never clears after a failed save** (`state/store.ts`, `saveFailed`). Set `pendingSave: false` together with `saveError`. Extend `store.test.ts`.
4. **Removing a Slot leaves dangling calls** (`removeSlot`, ~355).
   - Strip that Slot's calls from every month's **`draft` and `pinned`**.
   - **Never rewrite published `revisions` or `history`**: they are the record.
   - Then prove, with tests, that every reader tolerates a call whose `slotId` no longer exists, and fix any that don't. The readers are the engine input (`monthInput` and the history), the grid, the three exports, fairness, compare and Revisions history. Such calls are ignored for generation and fairness, and shown as "Removed Slot" in read-only history views (new i18n key).
   - Report what each reader did before the fix.
5. **A doctor saved as non-resident keeps `trainingLevel`** (`ops.ts` ~219). The non-resident branch sets `trainingLevel: undefined`, and the key must then be absent from the JSON. Test through `JSON.stringify`.
6. **`slotFromForm` accepts any start time** (~426). Accept only `HH:MM` (00–23, 00–59) for start (and end, if present). Otherwise return the operation's existing error shape with a new i18n message.
7. **`addUnit` repeats a number after a deletion** (~110). Use the lowest "Unit N" whose `unitNameKey` is not taken.
8. **`patchAcademicDay` with the Academic Day off** (~460) fabricates a partial object. Make it a no-op that returns the same record.
9. **Clearing "First month" snaps to the current month** (`OpeningBalanceStep.tsx` ~46). Only a fresh record gets the default. A cleared field stays cleared until the user picks a month. Then check that nothing downstream assumes a value: the set-up checks must list it as missing.
10. **Accessibility:** `ui/Dialog.tsx` gets `aria-labelledby` pointing at its heading. The import review tables get `scope="col"` on their header cells.

### B. Rota editor, publish and inputs (`features/rota`, `features/publish`, `features/inputs`)

11. **Cancel in one month kills another month's Generate** (`generationJobs.ts` `cancelGenerate` calls `getEngine().cancel()`, which stops every pending request).
    - The engine runs one solve at a time, so allow **one generation job at a time across all months**.
    - While any job runs, Generate, "Another version" and partial regeneration in *other* months are disabled. A short note names the month being generated, as a link to it.
    - Cancel then only ever cancels that one job.
    - Test: start April, go to May, and assert May cannot start. Cancel April and assert May can.
12. **A result is applied after the month's inputs changed** (`generationJobs.ts` ~117, `job.base`).
    - Add a stable fingerprint of the month's engine input (the `monthInput` result without the Draft and Pins, as canonical JSON) to `job.base`.
    - On a mismatch, discard the result with a new notice: "The month's inputs changed while generating, so the result was not applied. Generate again."
    - Test: add Leave during a slow solve, using the existing fake or slow engine in the unit tests.
13. **Swap and Cover labels are lost on reload** (`useRotaMonth.ts` ~99, `kindOverrides` is a `useRef`).
    - Persist them on `MonthRecord` as optional `pendingKinds?: Record<string, 'swap' | 'cover'>`, keyed `${date}|${slotId}`.
    - `publish()` and "Discard changes" clear them.
    - `migrate()` keeps the field only when it is a valid object, and omits it when empty, so a record without changes serialises exactly as today.
    - It is an optional field, so there is **no schema version bump**: an older reader simply drops it. Say so in the report.
    - Test: a Swap, a reload, then publish, and the Revision's change is a Swap.
14. **Approving a Day-off Request uses a stale snapshot** (`inputs/DayOffRequests.tsx` ~90–112).
    - Inside the confirm and update, re-read the request from the store.
    - If it was deleted or its status or dates changed, abort with a short notice.
    - While a check is running, disable Delete, Decline and Reset for that request too.
15. **The candidate list shows "Checking rules…" forever after a worker error** (`rota/SlotPanel.tsx` ~140, ~228). Show an error state with a Retry button (i18n keys) in both places.
16. **The Leave entitlement field silently drops bad input** (`inputs/LeaveTab.tsx` ~294). Show an inline error, in the same pattern as the Leave date fields.
17. **Holiday edit by `(name, from)`** (`inputs/HolidaysTab.tsx` ~38). Two holidays with the same name and date edit the first one. Resolve by list index. Holidays have no id, and adding ids is out of scope.

### C. Record

18. Append DECISIONS §47 with:
    - (i) the Slot-removal policy (step 4);
    - (ii) one generation job at a time (step 11);
    - (iii) `pendingKinds` (step 13);
    - (iv) **deferred:** template Slot names come from `t()` inside `ops.ts`. They are data, and must become locale-free constants before the Arabic plan (DECISIONS §26). This is not changed now.
    - (v) **deferred:** restoring a backup can be refused by a two-tab race (`SettingsPage.tsx` ~115). The window is narrow; this is not changed now.
19. Update the 206y row in `plans/README.md` to DONE once your gates pass. Write `plans/reports/206y.md` in the P23 format.

## Done when

- Every step has a test that failed before its fix and passes after.
- Typecheck, unit tests, `lint:rtl`, the build (no new warnings; record the main chunk), `tokens:check` and `check:privacy` all pass.
- Your changed or added e2e specs pass in Chromium.
- Gates a–c are shown with evidence. For (b), the new import duplicate check covers Arabic names and both Arabic digit families.
