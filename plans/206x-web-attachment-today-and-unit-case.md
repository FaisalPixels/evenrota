# Plan 206x: two small web fixes flagged by plan 206w

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206x-web-fixes`, from `phase-2` after 206w has merged. It runs in the cloud. These **are** behaviour changes (bug fixes), each with a test that fails first.
>
> **Drift check:**
> ```
> test -f apps/web/src/features/setup/ops.ts && test -f apps/web/src/features/import-doctors/apply.ts && grep -q "toISOString().slice(0, 10)" apps/web/src/features/setup/ResidentsStep.tsx && echo OK
> ```

## Why

Plan 206w kept two existing defects unchanged on purpose: it was a pure refactor (`plans/reports/206w.md`, NOTES). Both must be fixed before the Apple app copies the shared operations (plan 206), so that the two apps agree on correct behaviour.

1. **The "current" Attachment uses a UTC date.** `ResidentsStep` passes `new Date().toISOString().slice(0, 10)` as today. That is the UTC date, not the local one. In Riyadh, between 00:00 and 03:00 on the first day of a new Attachment, the residents table still shows the previous one. Every other today-dependent rule already uses the local date (`webOpDeps.today()`). This breaks gate c (time zones).
2. **Doctor import creates two Units for names that differ only in case or spacing.** "Unit New" and "unit new" become two Units, and the doctors from both rows point at the second, leaving an empty Unit behind.

   Existing Units are already matched case-insensitively (`buildRows`); new names must be too.

## Steps

1. **Today:**
   - `ResidentsStep` (and any other caller found by searching for `toISOString().slice(0, 10)` in `apps/web/src/features`) passes `webOpDeps.today()`.
   - **Test (fails first):** under `TZ=Asia/Riyadh`, with the clock at 2026-05-01 01:30 local (2026-04-30 22:30 UTC), the May Attachment is current. A matching New York case covers late evening.
2. **Units:**
   - In `applyDoctorImport`, group unmatched Unit names by the existing `nameKey` from `import/names.ts`. Create **one** Unit per key, named with the first spelling seen in row order. Every row with that key points at it.
   - **Tests (fail first):** "Unit New", "unit new" and "  UNIT  new " make one Unit; all three doctors point at it; and an Arabic name with differing Arabic digit forms groups correctly under `nameKey`'s existing rules.
   - **Update the pinned test** in `apply.test.ts` (206w pinned the old behaviour on purpose): replace it, do not duplicate it.

## Done criteria

- Both fixes have tests that fail first.
- `npm test`, e2e (Chromium), typecheck, `lint:rtl`, build, `tokens:check` and `icons:check` all pass.
- The characterisation snapshots from 206w are unchanged except where a fix requires a change, and every such change is listed.

## Gates

- **a:** importing zero new Units still works.
- **b:** Arabic Unit names group correctly.
- **c:** the Riyadh and New York cases above.
- **d:** the build has no new warnings.
- **e, f:** planner-local.

## Amendment (2026-10-02, DECISIONS §46)

**Step 2 is replaced.** Use `unitNameKey(name) = asciiDigits(name).trim().replace(/\s+/g, ' ').toLowerCase()`, exported from `import-doctors/apply.ts` or a shared names module, **not** `nameKey`:
- new Units group by it, named with the first spelling seen;
- `buildRows`' existing-Unit matching uses it too.

Tests are as listed in §46. The rota-import Unit matching is unchanged.
