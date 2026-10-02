# Plan 206w: setup and doctor-import edits as shared pure operations (web)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206w-setup-ops`, from `phase-2` after 205w has merged. It runs in the cloud. **This is a refactor: user-visible behaviour must not change.**
>
> **Drift check:**
> ```
> grep -q "STEP_IDS" apps/web/src/features/setup/SetupWizard.tsx && grep -q "crypto.randomUUID" apps/web/src/features/import-doctors/ImportDoctorsDialog.tsx && test -f apps/web/src/features/setup/departmentWithoutDoctor.ts && test ! -f apps/web/src/features/setup/ops.ts && echo OK
> ```

## Why

DECISIONS §44. The Apple app (ADR 0002, option A) must edit departments with the **same rules, in the same language**, as the web. Today most setup rules live inline in React components. Extracting them into pure operations lets the web and the Apple core call one implementation, so the departments both apps write are identical: values, omitted fields and key order.

## Current state (verified 2026-10-02, from the planner's survey)

**Inline rules to extract:**

| Component | Lines | Rule |
|---|---|---|
| `DepartmentStep.tsx` | 58–67 | Re-apply preset: resets grades, rules, weekendDays and academicDay |
| `DepartmentStep.tsx` | — | grade add, rename, `isResident` and remove-when-unused; `newGradeId`; unit label |
| `PeopleStep.tsx` | 46–53 | unit remove, clearing that unit on doctors |
| `PeopleStep.tsx` | 55–62 | doctor upsert; delete through `departmentWithoutDoctor` |
| `ResidentsStep.tsx` | 38–46 | resident upsert, replacing attachments |
| `DoctorForm.tsx` | 166–216 | `save`: trims fields, sets `undefined` for empty ones, sessions and exception only when non-empty, `trainingLevel` for residents only, attachments |
| `SlotsStep.tsx` | 130–140 | slot reorder, add from template (`templateSlots`), upsert, remove (strips `excludedSlotIds`) |
| `SlotForm.tsx` | 126–178 | `save`: validation and assembly |
| `AcademicDayForm.tsx` | 72–100 | toggles |
| `RulesStep.tsx` | 163, 186 | `setRule`; per-grade and per-level maps (an empty map becomes `undefined`); reset to preset |
| `OpeningBalanceStep.tsx` | 36–91, 259 | `firstMonth` auto-set; `setCell` (un-skips); `setTotal` (drops all-zero rows); `toggleHoliday` (year = first month's year − 1); skip; `setupComplete` |
| `ImportDoctorsDialog.tsx` | 80–101 | `confirm`: rows with `include && gradeId`, new units by name, doctor key order `id, name, gradeId, unitId, phone`, plus `trainingLevel` when the grade is a resident grade |
| `pages/HomePage.tsx` | 34–44 | private `sampleDepartmentRecord()` |

## Steps

1. **`apps/web/src/features/setup/ops.ts`:** one exported pure function per rule above. Each takes `(record: DepartmentRecord, input, deps: { newId(): string; today(): string })` and returns a new `DepartmentRecord`. Never mutate. Keep the exact object shapes and **key order** that the components produce today, including fields left as `undefined` so `JSON.stringify` omits them.

   **Before moving each rule**, write a characterisation test that drives today's component (or calls today's code path) and snapshots the resulting record JSON. After the move, the same test must give byte-identical JSON. This is the refactor's safety net, and its evidence goes in the report.
2. **`apps/web/src/features/import-doctors/apply.ts`:** `applyDoctorImport(record, rows, deps)`, extracted from `confirm()`.
3. **Move `sampleDepartmentRecord(deps)` into `state/factory.ts`**, and have HomePage call it.
4. **Components call the operations**, passing `deps = { newId: () => crypto.randomUUID(), today: <the existing local-date helper> }`. No behaviour change.
5. **`SetupChecks`' `readable()`** (id-to-name regex, `SetupChecks.tsx:12-18`): export it as a pure function in `ops.ts` or a sibling module, so Apple shows the same messages.
6. **Tests:**
   - one unit test per operation, with a deterministic `newId` and `today`;
   - **gate a:** removal and zero for every remove, clear and untick operation (unit, grade, slot, doctor, attachment, rule map, opening-balance cell, totals);
   - **gate b:** Arabic names and digits through the doctor and import operations;
   - **gate c:** time zones for `today`-dependent operations (`currentAttachment`, `firstMonth`, holiday year) under New York and Riyadh;
   - every existing setup and import-doctors unit, component and e2e test passes **unchanged**.

## Done criteria

- No setup rule remains inline in a component; each component only collects input and calls an operation.
- The characterisation snapshots are byte-identical before and after for every operation.
- All existing tests pass unchanged, plus the new ones.
- Bundle: the main chunk changes by at most ±2 kB; explain any change.
- **Mutation:** break one operation, for example the slot-removal `excludedSlotIds` strip. Its unit test and the existing component test both fail. Restore it.

## Gates

- **a, b, c:** as above.
- **d:** the build has no new warnings.
- **e:** planner-local. The real import (April–June) followed by setup checks still says "No problems found"; generate July as before.
- **f:** planner-local.

## STOP conditions

- A characterisation snapshot cannot be made byte-identical after extraction.
- An existing test would need changing to pass.
