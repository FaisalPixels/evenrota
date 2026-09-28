# Plan 006: Setup ends with an Opening Balance step that cannot be missed and can be skipped explicitly

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `test -f apps/web/src/features/setup/SetupWizard.tsx && test -f apps/web/src/state/selectors.ts && grep -q "openingBalanceSkipped" apps/web/src/state/types.ts && echo OK`

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (wrong history shifts the first month's Call Gap and fairness)
- **Depends on**: plans/004-setup-slots-hours-rules.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is finished (`@rota/engine`). Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md`.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `useDepartmentEditor()` (`apps/web/src/features/setup/useDepartment.ts`), which exposes `update(dept => …)` and `updateRecord(record => …)`, with no mutation.

## Why this matters

A department usually starts partway through a year. The engine checks the Call Gap, Post-call Days and the rest rules against the end of the previous month. With carry-over on, it also balances fairness against Calls earlier in the Training Year.

Without that history, the first generated month can put someone on call the day after their last Call, and it treats a doctor who already did 30 Calls this year as fresh.

The spec (§2) says: "**Opening Balance.** This step always appears. The last days of the previous month's Rota are required for the Call Gap and Post-call checks. Year-to-date totals are optional. A 'Skip for now' button skips the step and warns that the gap checks and fairness start from zero."

The same step also records who worked each Holiday last year, which drives holiday equity.

## Current state

- **Stored fields** (`apps/web/src/state/types.ts`, plan 002) on `DepartmentRecord`:
  ```ts
  firstMonth: MonthKey | null;          // first month this department schedules in the app
  history: Call[];                      // Calls from before the app was used
  openingTotals: OpeningTotals[];       // engine type: { doctorId, total, weekend, holiday }
  openingBalanceSkipped: boolean;
  holidayHistory: HolidayWorked[];      // engine type: { doctorId, holidayName, year }
  setupComplete: boolean;
  ```
- **`monthInput(record, month)`** (`apps/web/src/state/selectors.ts`) already passes `record.history`, `openingTotals` and `holidayHistory` to the engine. This plan only has to fill them.
- **Engine facts:**
  - History matters up to 42 days back (`HISTORY_LOOKBACK_DAYS = 42` in `packages/engine/src/context.ts`). In practice the **last 3 days** of the previous month are what change the next month's first Calls, because the default Call Gap is 3 and rest and Post-call look back 1–2 days.
  - `OpeningTotals.weekend` counts **weekends worked**, not weekend days. A Friday–Saturday Weekend Block is one weekend (`packages/engine/src/fairness.ts`, `weekendsOf`).
  - Fairness carry-over only matters when `dept.rules.fairness.carryOver` is true. Say so on the screen.
- The wizard (plan 003) has a placeholder for `?step=opening`.
- Glossary: **Opening Balance**, "The Calls a department brings in when it starts using the app partway through the year: the last days of the previous month's Rota and, if known, each doctor's totals so far."

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/setup/OpeningBalanceStep.tsx`, `openingBalance.ts`, and their tests (new).
- `apps/web/src/features/setup/SetupWizard.tsx`: wire the step and the "Finish setup" action.
- `apps/web/src/components/OpeningBalanceBanner.tsx` (new), a shared banner that later plans place on the Rota page.
- `apps/web/src/pages/SettingsPage.tsx`: add the "Opening Balance" link only.
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/opening-balance.spec.ts`

**Out of scope**: rota-file import (plan 007 also writes these fields, through the helper created here); engine code; state types.

## Git workflow

Branch `advisor/006-opening-balance` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Pure helpers

`features/setup/openingBalance.ts`:

```ts
/** The previous month of `firstMonth`, and its last `n` dates (ISO), oldest first. */
export function lastDaysBefore(firstMonth: MonthKey, n = 3): ISODate[];
/** Replace history Calls on the given dates with `calls` (other history untouched). */
export function setHistoryForDates(history: Call[], dates: ISODate[], calls: Call[]): Call[];
/**
 * True when setup may be marked complete: explicitly skipped, or at least one Call
 * exists on the required dates. Count Calls from `monthInput(r, r.firstMonth).history`
 * (apps/web/src/state/selectors.ts). That includes both `r.history` and the Calls of
 * earlier months stored as MonthRecords, such as months imported from an existing
 * rota file by plan 007.
 */
export function openingBalanceResolved(r: DepartmentRecord): boolean;
/** Which of the three states to show on the Rota page: 'ok' | 'skipped' | 'missing'. */
export function openingBalanceState(r: DepartmentRecord): 'ok' | 'skipped' | 'missing';
```

Use the engine's date helpers (`addDays`, `monthDates`, `monthOf` from `@rota/engine`).

**Verify**: `npm test -w @rota/web -- openingBalance` → the Step 4 tests pass.

### Step 2: The step screen

`OpeningBalanceStep.tsx` has four parts, in order.

1. **"First month to schedule"**: a month input (`type="month"`) → `record.firstMonth`. **When the step mounts and `firstMonth` is null, save `currentMonth()` (`apps/web/src/lib/month.ts`, plan 001) into the record at once**, so every later part of the step has a month. Explain: "Months before this come from here or from an imported rota."
2. **"End of the previous month (required)"**: a grid with the 3 dates from `lastDaysBefore(firstMonth)` as rows and the department's Slots as columns, in Slot order.
   - Each cell is a Doctor select, limited to Doctors whose Grade is in that Slot's `gradeIds`, with a blank option.
   - Changes write through `setHistoryForDates`.
   - **If the previous month already exists** as a MonthRecord (e.g. imported from a rota file by plan 007), show its Calls on those dates **read-only**, with the note "From the {month} rota", instead of the selects.
   - Show the weekday next to each date.
   - Explain why: "The first days of the new month are checked against these Calls (Call Gap, Post-call, rest)."
3. **"Totals so far this Training Year (optional)"**: a table with one row per Doctor who can fill any Slot. Columns are Calls, weekends worked and Holiday Calls; numbers are ≥ 0 or blank. Write `openingTotals`, and keep only rows with any value.
   - Header note: "The Training Year started on {date}. Only used when 'Count Calls from earlier in the Training Year' is on in Rules." Show the current carry-over state as a `Badge`.
4. **"Holidays worked last year (optional)"**: for each distinct Holiday name in `dept.holidays` (or free text if none), a multi-select of Doctors who worked it last year → `holidayHistory` with `year = firstMonth year − 1`. Explain: "Whoever worked a Holiday last year is preferred off it this year."

**Footer buttons:**
- **"Skip for now"** sets `openingBalanceSkipped: true` and shows the warning `t('opening.skippedWarning')`: "The Call Gap and fairness will start from zero in {firstMonth}. You can fill this in later from Settings."
- **"Finish setup"** is enabled only when `openingBalanceResolved(record)`. It sets `setupComplete: true` and navigates to `/inputs/<firstMonth>`.
- Filling any required cell clears `openingBalanceSkipped`.

Make this step reachable later from `/settings`, via a link to `/setup?step=opening`.

**Verify**: in the dev server, the setup wizard's last step shows three dates of the previous month. Choosing a Doctor in one cell enables "Finish setup". "Skip for now" also enables it, and the warning appears.

### Step 3: The banner for the Rota page

`components/OpeningBalanceBanner.tsx`:
- Takes the active record and the month shown.
- Renders the skipped-warning banner when `openingBalanceState(record) !== 'ok'` **and** the month is `record.firstMonth`.
- Otherwise it renders nothing.
- It has a link to `/setup?step=opening`.

Plan 010 places it on the Rota page. Export it now, and add a component test.

### Step 4: Tests

- `openingBalance.test.ts`:
  - `lastDaysBefore('2026-05')` → `['2026-04-28', '2026-04-29', '2026-04-30']`.
  - `lastDaysBefore('2026-03')` → `['2026-02-26', '2026-02-27', '2026-02-28']`.
  - `setHistoryForDates` replaces only those dates.
  - `openingBalanceResolved` is false for a fresh record, true after one Call on a required date, and true after skipping.
  - It is also true when the previous month exists only as a MonthRecord whose Draft has a Call on a required date (the imported-rota case).
- `OpeningBalanceStep.test.tsx`:
  - Cell Doctor options are limited by the Slot's Grades.
  - "Skip for now" sets the flag.
  - Totals rows with all blanks are not saved.
- `OpeningBalanceBanner.test.tsx`: it shows for a skipped record in `firstMonth` and hides in the next month.
- E2E `apps/web/e2e/opening-balance.spec.ts`:
  1. `seedSample(page)` from `apps/web/e2e/helpers/seed.ts` (plan 002), then open `/setup?step=opening`.
  2. Fill one previous-month cell.
  3. Finish.
  4. The app lands on `/inputs/<firstMonth>` and the record is `setupComplete`.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

The files in Step 4. The date maths is tested at month boundaries, including February in a non-leap year.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] Setup cannot reach `setupComplete: true` without either an Opening Balance Call or an explicit skip. This is covered by a test named `cannot finish without resolving the Opening Balance`.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- The plan 002 fields (`firstMonth`, `history`, `openingTotals`, `openingBalanceSkipped`, `holidayHistory`) are missing from `DepartmentRecord`.
- `monthInput()` in `selectors.ts` does not pass `record.history` to the engine. That is a plan 002 defect; report it rather than fixing it here.

## Maintenance notes

- Plan 007 (rota import) stores imported months as `MonthRecord`s, **never** in `record.history`. `openingBalanceResolved` already counts them through `monthInput`. `record.history` is only for Calls typed into this step.
- If the default Call Gap grows beyond 3, or long Night Float rest windows are used, `lastDaysBefore(firstMonth, n)` should use `n = max(3, callGap.minDays, max restDaysAfter + 1)`. The helper takes `n` for that reason.
