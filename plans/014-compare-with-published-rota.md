# Plan 014: For any published or imported month, a Scheduler can compare the real Rota with the engine's side by side

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat PLANNED_AT..HEAD -- packages/engine/bench/compare-dmc.mts packages/engine/test/fixtures/dmc-gs.ts` (expect no changes), then `test -f apps/web/src/features/fairness/bands.ts && test -f apps/web/src/features/import-rota/ImportRotaWizard.tsx && echo OK`

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW
- **Depends on**: plans/013-fairness-view.md, plans/008-import-existing-rota-pdf.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is reached only through `getEngine()`. Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md`.

**Conventions:**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `updateRecord`.
- Selectors are `monthInput` and `latestCalls` from `apps/web/src/state/selectors.ts`.

## Why this matters

The spec (§8) is headed "How we will know it works". It says: "Import the DMC General Surgery April–June 2026 rotas… generate those months, and compare them side by side with the real rotas. Compare OR and Post-call breaks, Call Gaps, Calls per doctor, weekend Calls and the Ward/ER split."

This is also a strong sales moment for any new department: "import last month and see what the engine would have done". Today the comparison exists only as a developer script, `packages/engine/bench/compare-dmc.mts`. This plan makes it a screen.

## Current state

- **The developer script** `packages/engine/bench/compare-dmc.mts` has the `summary` metrics to port. Excerpt, abridged:
  ```ts
  function summary(label: string, r: ValidationResult, calls: Call[]) {
    const byRule: Record<string, number> = {};
    for (const b of r.breaks) if (b.strength !== 'soft') byRule[`${b.strength}:${b.ruleId}`] = (byRule[`${b.strength}:${b.ruleId}`] ?? 0) + 1;
    const spread = (grade: string, key: 'total' | 'weekend') => {
      const rows = r.fairness.filter((f) => f.gradeId === grade && f.availableDays > 0);
      const n = rows.map((f) => f[key]);
      return n.length ? `${Math.min(...n)}–${Math.max(...n)}` : '-';
    };
    const juniors = r.fairness.filter((f) => f.gradeId === 'junior' && f.total > 0);
    const wardEr = Math.max(0, ...juniors.map((f) => Math.abs((f.bySlot['junior-ward'] ?? 0) - (f.bySlot['junior-er'] ?? 0))));
    // shortest gap: per doctor, sorted Call dates, minimum difference in days
    return { label, empty: r.empty.length, strictCost: r.strictCost, /* spreads, wardEr, shortest gap */ ...byRule };
  }
  ```
  **Generalise it.** Use each Grade in the department, not hard-coded ids. For each balance group (`slot.balanceGroup`), the Ward/ER-style gap is the maximum, over Doctors, of the difference between their highest and lowest count across the group's Slots.
- **Its output** on the real DMC data, with **placeholder** OR and clinic days: the real rotas show 22–29 OR-Day breaks a month and the engine 0. All months fill with 0 empty Slots. The engine's only Strict breaks are the unavoidable "Post-call on the Academic Day" ones (spec §9).
- **Imported months** (plan 007/008) are stored as a `MonthRecord` whose `revisions[0].importedFrom` is set. Published months have `revisions.length > 0`.
- **The engine test fixture** `packages/engine/test/fixtures/dmc-gs.ts` holds the real DMC department (names only; placeholder sessions) and `realCalls` for 2026-04/05/06. **Do not bundle it into the web app.** It contains real names. The web app's E2E uses made-up data.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/compare/**`: new.
- `apps/web/src/pages/ComparePage.tsx`
- `apps/web/src/pages/RotaPage.tsx`: add a "Compare with the engine" link for published months only.
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/compare.spec.ts`

**Out of scope**: engine code, including the bench script; importing (plans 007 and 008); state types.

## Git workflow

Branch `advisor/014-compare` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Metrics (pure, test first)

`features/compare/metrics.ts`:

```ts
export interface RotaMetrics {
  empty: number; strictCost: number;
  breaksByRule: Record<string, number>;              // key `${strength}:${ruleId}`, Hard and Strict only
  callsRange: Record<gradeId, [number, number]>;     // min–max total Calls among doctors with availableDays > 0
  weekendsRange: Record<gradeId, [number, number]>;
  balanceGap: Record<groupName, number>;
  shortestGapDays: number | null;                    // among Calls that count, same doctor
}
export function rotaMetrics(dept: Department, v: ValidationResult, calls: Call[]): RotaMetrics;
```

For "Calls that count", skip Slots with `nightFloat` unless `countsAsCall === true`, and skip any Slot with `countsAsCall === false`.

### Step 2: The page

`ComparePage` (`/compare/:month`), available only when the month has a Published Rota (imported or published):

1. Validate the real Rota: `getEngine().validate({ ...monthInput(record, month), calls: latestCalls(m) })`.
2. On the "Run the engine for this month" button, run `getEngine().generate(monthInput(record, month))` with **no Pinned Calls**, then validate the result.
3. Show a two-column table (Real | Engine), with one row per metric:
   - empty Slots;
   - Strict cost;
   - each rule's count, using `RULES[ruleId].title` from `@rota/engine` for the label;
   - Calls per month per Grade, as "min–max";
   - weekends worked per Grade;
   - each balance-group gap;
   - the shortest gap.

   Highlight the better value in each row: lower is better, except the ranges, where narrower is better.
4. A second section, "Differences": a compact grid of dates × Slots showing `real → engine` names where they differ, plus the count of equal cells.
5. A **"Use the engine's version as a new Draft"** button, with a confirm `Dialog`: "This replaces the working copy. The Published Rota and its Revisions stay as they are." It sets `monthRecord.draft = generated calls`, which plan 011 then treats as unpublished changes.
6. A note, when the department's consultants have no OR Days or clinics, or when the product owner flagged the values as placeholders: "Comparison is only as good as the OR Days and clinics entered in Setup." Always show it; it is cheap and honest.

### Step 3: Tests

- `metrics.test.ts`, with hand-built `ValidationResult` and Calls:
  - The ranges per Grade.
  - The balance gap for a group of 2 Slots (Ward 5 vs ER 2 → 3).
  - The shortest gap ignores Night Float Slots.
  - Only Hard and Strict breaks are counted.
- `ComparePage.test.tsx`, with a fake engine:
  - Renders both columns and highlights the better value.
  - The "Use as Draft" button writes `draft` and leaves `revisions` untouched.
- E2E `apps/web/e2e/compare.spec.ts`:
  1. `seedSample(page)` (`e2e/helpers/seed.ts`, plan 002), then on `/rota/2026-04` Generate and Publish through plan 011's UI.
  2. Open `/compare/2026-04` and run the engine.
  3. The table shows an "Engine" column with `0` empty Slots.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

### Step 4 (manual, optional, on the product owner's machine only)

If the real DMC files exist in `/Users/Fawwaz/Downloads/`:
1. Import April, May and June (plans 007/008) with "Start scheduling in" set to **April 2026**, so all three are stored as Published Rotas.
2. Open Compare for each month.
3. Report **counts only**: empty Slots (real and engine) and the OR-Day breaks (real and engine) per month.

Expect real 0/0/0 empty Slots, and engine 0 OR-Day breaks once the consultants' OR Days are entered. Do not paste names.

## Test plan

As in Step 3.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rn "dmc-gs" apps/web/src` → no matches (the real-names fixture is not bundled).
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- `latestCalls` or `monthInput` are missing or behave differently. For example, if `monthInput` for a month includes that month's own Calls in `history`, that is a plan 002 defect; report it.
- The generated engine version for a seeded month has empty Slots where the real one has none. That is a signal worth investigating; report it rather than hiding it.

## Maintenance notes

- `metrics.ts` is the reusable answer to "is the engine better than what we did by hand?". Keep it in sync with the engine's rule catalogue: new rules appear automatically through `breaksByRule`.
- The developer script `packages/engine/bench/compare-dmc.mts` remains the engine-level check. This page is the product-level one.
