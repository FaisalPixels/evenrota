# Plan 206i: rota import and export fixes from the 2026-10-11 review

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206i-import-export-fixes`, from `phase-2` (8b6e522), in the worktree `.claude/worktrees/plan-206i` (dependencies are installed; the private mapping is in place). **Do not push.**
>
> **Where you run (owner, 2026-10-11):** on this Mac, light checks only: `npm run typecheck`, `npm test`, `npm run lint:rtl -w @rota/web`, `npm run build -w @rota/web`, `npm run tokens:check` and `npm run check:privacy`. You may run the Playwright specs you change, in Chromium only (`npx playwright test <spec> --project=chromium` in `apps/web`). The full e2e run and axe are "planner-cloud".
>
> **Gate e (real files)** is planner-local. List the exact commands and the expected counts under "REAL-FILE STEPS FOR THE PLANNER". Never open `~/Downloads` yourself.
>
> **Scope:** `apps/web/src/import/rota/**`, `apps/web/src/features/import-rota/**`, `apps/web/src/features/export/**`, their tests, i18n keys, `plans/`. Another builder (206y) is changing `import-doctors/*`, `setup/*`, `state/*`, `rota/*`, `publish/*` and `inputs/*` at the same time, so don't touch those.
>
> **Drift check:**
> ```
> grep -q "const value = (row\[slot.col\] ?? '').trim();" apps/web/src/import/rota/parse.ts && grep -q "/^consultant\$/i" apps/web/src/import/rota/parse.ts && echo OK
> ```

## Why

A read-only review on 2026-10-11 found these defects; the planner confirmed findings 1 and 2 in the code. The rule from plans 007 and 017 still holds: **nothing is saved before the Scheduler confirms**, and nothing is silently dropped. Anything the reader cannot use is counted in a warning the Scheduler sees. Every fix needs a test that **fails before the fix**. Test data is invented.

## Steps

1. **Marker tokens in Slot cells become Doctors** (`parse.ts` ~447). Cells under a Slot column are read with only `trim()`.
   - Add one shared `isMarkerCell(raw)` in `import/names.ts`. After `cleanName` and `asciiDigits`, it is true for:
     - empty, or only punctuation or dashes: `-`, `–`, `—`, `/`, `?`, `.`, `x`, `X`;
     - one of `off`, `n/a`, `na`, `nil`, `none`, `tbd`, `tba`, `vacant`, `empty`, `leave`, `holiday`, `standby` (case-insensitive);
     - fewer than 2 letters (`\p{L}`).
   - Such cells are read as empty.
   - A warning counts them and lists up to 5 distinct tokens: "12 cells held markers such as "OFF", "-" and were read as empty".
   - Cells that pass `isMarkerCell` but fail `looksLikeName` get the "Check" badge on the person in review.
   - Arabic: "لا يوجد" and "-" are markers. Arabic names are not. Test both Arabic digit families too.
2. **Our own Excel export loses the Units table on re-import** (`export/excel.ts` ~125 and `model.ts` ~128 against `parse.ts` ~250–289). Today the parser finds the Units header only with the exact words "Unit(s)" and "Consultant", and columns only with `assi|specialist`, `senior` or `jun|jon`. A department with `unitLabel: 'Team'` or a Grade named "Attending" re-imports with no Units and no Attachments, and no warning.
   - (a) **Parser:** when a row holds the label "Units distribution" in any column, treat the next non-blank row as the Units header, whatever its words. Map its columns to Grades at apply time by `nameKey` against the department's Grade names, falling back to today's regex vocabulary. Also scan the whole row for the contact reader's stop label (~211), not only `row.slice(firstCol)`.
   - (b) **Warn** when a sheet has a "Units distribution" label but no header could be read: "A Units table was found but its columns could not be matched; Units and Attachments were not imported".
   - (c) **Round-trip test:** export, then re-import, for the generic preset with `unitLabel: 'Team'` and a Grade named "Attending". Units and Attachments must survive, and the DMC-style vocabulary must still work.
3. **Unreadable date cells drop rows silently** (`parse.ts` ~443). Count non-empty date-column cells that `parseDateCell` cannot read (e.g. `25/6/26`, `June 25`). Warn with the count and up to 3 examples, as `pdfGrid.ts` does with `unplaced`. Do not guess new formats.
4. **The minority month of a two-month sheet is lost** (`parse.ts` ~476, `apply.ts` ~219).
   - If the dropped rows are all in **one other month** with at least 7 dated rows, split them into a second parsed month, which goes through the existing per-month review and the duplicate-month check.
   - Otherwise keep today's warning, but name the months and counts.
   - If `ParsedRota`'s shape makes this a large change, STOP this step with a note and do the warning part only.
5. **The same person under different grade hints is never suggested for merging** (`identity.ts` ~61). Suggest a merge when the `nameKey` is equal across *different* hints, e.g. a Consultant column and a "Specialist" contact. Suggestions only, never automatic.
6. **A Slot with no Grade can be confirmed** (`ImportRotaWizard.tsx` ~533, ~802). Block Confirm until every Slot has a Grade, like the people gate, with the same style of message.
7. **Phones of linked Doctors are silently dropped** (`apply.ts` ~131).
   - If the existing Doctor has no phone, fill it in.
   - If it differs, keep the existing phone and add a warning naming the Doctor.
   - Make the `attachmentUnknown` and `attachmentOverlap` warnings (~195, ~203) name the resident and consultant, as `callUnmatched` does.
8. **The Units table stops at its first blank row** (`parse.ts` ~289). Tolerate one blank row inside the table, and read **every** senior and junior column, not just the first. Test both.
9. **The PDF export with zero signatures** (`pdf.ts` ~345): when there are none, omit the signature table, and add a smoke test.
10. **Record:**
    - Append DECISIONS §49 with the marker list (step 1), the Units header rule (step 2) and the two-month split (step 4).
    - Note there, for the owner, that fairness `balanceGaps` reports 1-vs-0 across a two-Slot group as even (`bands.ts:91`, "more than 0.5 from the mean"). Do not change it; plan 013 is the reference.
    - Add the 206i row to `plans/README.md`. Write `plans/reports/206i.md`, including "REAL-FILE STEPS FOR THE PLANNER": the Excel and PDF real-file imports with the expected counts of doctors, Slots, Calls, Units, markers and warnings.

## Done when

- Every step has a test that failed before its fix.
- The light checks pass, and the changed import and export e2e specs pass in Chromium.
- The bundle shows no new warnings; record the main chunk size.
- Gates a–c are shown with evidence: (b) covers Arabic markers and names; (c) covers date cells under both time zones.
