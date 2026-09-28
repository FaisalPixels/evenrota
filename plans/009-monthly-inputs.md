# Plan 009: Before generating, a Scheduler records Leave (with SCFHS balances), Day-off Requests, Preferences, Holidays, the Request Deadline and the Due Date

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `test -f apps/web/src/state/selectors.ts && test -f apps/web/src/engine/client.ts && grep -q "requestCapPerMonth" apps/web/src/state/types.ts && echo OK`

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (approving requests blindly can make a Slot impossible to fill)
- **Depends on**: plans/006-opening-balance.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is finished (`@rota/engine`, reached only through `getEngine()` in `apps/web/src/engine/client.ts`). Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md`.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `useAppStore.getState().updateRecord(id, r => newRecord)`, with no mutation.
- `monthInput(record, month)` in `apps/web/src/state/selectors.ts` builds the engine's input.

## Why this matters

These are the facts the engine must respect each month. The spec (§4) says:

- "**Leave** … Hard: never broken."
- "**Leave Balances** apply to residents only. Going over the balance shows a warning and never blocks."
- "**Day-off Requests** count only once the Scheduler approves them. There is a cap of 2 per doctor per month by default, and a **Request Deadline**."
- "**Preferences** are Soft wishes: wanting a date, avoiding a date, or avoiding a weekday."
- "**Holidays** are named periods… The Saudi preset fills in Founding Day (22 Feb), National Day (23 Sep), and estimated Eid al-Fitr and Eid al-Adha dates from the Umm al-Qura calendar. The Scheduler adjusts the Eid dates when they are announced."
- "A **Due Date** banner counts down to publishing."

Also, from the product owner, on approving requests: the app "warns when approving one would leave a Slot unfillable".

## Current state

- **Stored fields** (`apps/web/src/state/types.ts`, plan 002):
  - `DepartmentRecord`:
    - `leaves: LeaveRecord[]`, where `LeaveRecord` is engine `Leave` (`{ doctorId, from, to, type? }`) plus `id`.
    - `dayOffRequests: DayOffRequestRecord[]`, each `{ id, doctorId, date, status: 'pending' | 'approved' | 'declined', note?, createdAt }`.
    - `requestCapPerMonth: number`.
    - `preferences: PreferenceRecord[]`, each engine `Preference` plus `id`.
    - `department.holidays: Holiday[]`, each `{ name, from, to }`.
    - `estimatedHolidays: Record<string, true>`, keyed `${name}|${from}`.
  - `MonthRecord`: `requestDeadline?: ISODate` and `dueDate?: ISODate`.
- **Engine `Preference`**:
  ```ts
  | { doctorId; kind: 'want-date'; date; weight? } | { doctorId; kind: 'avoid-date'; date; weight? } | { doctorId; kind: 'avoid-weekday'; weekday; weight? }
  ```
- **Leave entitlements** come from the engine Preset. `saudiScfhsPreset().leaveEntitlements`:
  ```ts
  [ { type: 'annual', days: 28, source: '…: 4 weeks' },
    { type: 'eid', days: 0, source: '…: one of the two Eids, length set by the hospital' },
    { type: 'conference', days: 7, source: '…' },
    { type: 'emergency', days: 4, source: '…' } ]
  ```
  `days: 0` means "set by the hospital: do not warn". Per the SCFHS trainee FAQ, **weekends count toward leave days**, so count calendar days. Balances run per **Training Year**, which starts on the 1st of `dept.trainingYearStartMonth`. Only resident Grades (`isResident`) have balances. The Generic Preset has no entitlements, so show no balance panel.
- **Umm al-Qura dates.** Browsers and Node ship this calendar in `Intl`. Checked on 2026-09-28 with `new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric' })` and `formatToParts`:

  | Year | 1 Shawwal (Eid al-Fitr) | 9 Dhu al-Hijjah (Arafah) |
  |---|---|---|
  | 2025 | 2025-03-30 | 2025-06-05 |
  | 2026 | 2026-03-20 | 2026-05-26 |
  | 2027 | 2027-03-09 | 2027-05-15 |

  Estimate Eid al-Fitr as 1–3 Shawwal and Eid al-Adha as 9–12 Dhu al-Hijjah (Arafah plus three days of Eid). **Holiday names must stay identical every year** (`Eid al-Fitr`, `Eid al-Adha`, `Founding Day`, `National Day`), because the engine's holiday equity compares Holidays by name across years.
- **"Would this leave a Slot unfillable?"** Ask the engine: `getEngine().validate({ ...monthInput(record, month) with the extra approved request, calls: [] })`. The result's `empty[]` lists every running Slot-date. Each `empty.candidates[]` entry has `status: 'blocked' | 'busy' | 'would-break' | 'free'`. For the request's date, **if some Slot's candidates are all `blocked`** (or there are none), approving it makes that Slot unfillable. The validator is fast (milliseconds), and `validate` needs no solver.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/inputs/**`: new.
- `apps/web/src/pages/InputsPage.tsx`
- `apps/web/src/components/DueDateBanner.tsx`: new, shared with the Rota page (plan 010).
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/inputs.spec.ts`

**Out of scope**: the Rota editor (plan 010); engine code; state types (if a field is missing, STOP).

## Git workflow

Branch `advisor/009-monthly-inputs` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Pure helpers (test first)

`features/inputs/holidays.ts`:
- `hijriParts(date: ISODate): { year: number; month: number; day: number }`. Use `Intl` `formatToParts` with `timeZone: 'UTC'` on `new Date(date + 'T00:00:00Z')`.
- `findHijri(gregorianYear, hMonth, hDay): ISODate | undefined`. It scans that Gregorian year.
- `saudiHolidays(year: number): { holiday: Holiday; estimated: boolean }[]`:
  - Founding Day: `${year}-02-22`, one day, `estimated: false`.
  - National Day: `${year}-09-23`, one day, `estimated: false`.
  - Eid al-Fitr: 1–3 Shawwal, `estimated: true`.
  - Eid al-Adha: 9–12 Dhu al-Hijjah, `estimated: true`.

`features/inputs/leaveBalance.ts`:
- `trainingYearBounds(dept, date): { from; to }`
- `leaveDays(leave, from, to): number`: calendar days of the Leave inside [from, to], inclusive.
- `leaveBalances(record, doctorId, date): { type; entitled; used; remaining; source; over: boolean }[]`. Only for resident Grades and for types with `days > 0`.

`features/inputs/requests.ts`:
- `approvedCount(record, doctorId, month): number`
- `canApprove(record, request): { ok: boolean; reason?: 'cap' }`: false when `approvedCount + 1 > record.requestCapPerMonth`.
- `deadlinePassed(monthRecord, today): boolean`

**Verify**: covered by Step 5's tests.

### Step 2: The Inputs page

`InputsPage` (`/inputs/:month`) has a month header with previous and next links, and `Tabs`:

**Leave**
- A table of Leave overlapping the month: Doctor, type, from, to, days. Add, edit and delete.
- Types: `annual`, `eid`, `conference`, `emergency`, `sick`, `maternity`, `other`.
- In the form, for a resident, show `leaveBalances` for the Training Year of `from`, e.g. "Annual: 21 of 28 days used". **If saving would go over, show a strict-coloured warning with the source text, but allow saving** (warn, don't block).
- A "Balances" sub-view lists every resident's balances for the current Training Year.

**Day-off Requests**
- A table for the month: Doctor, date, note, status, and actions (Approve, Decline, Reset to pending, Delete).
- Adding a request after `requestDeadline` shows "The Request Deadline ({date}) has passed" and requires a confirm tick.
- **Approve** runs, in order:
  1. `canApprove`. At the cap, block with the message "{name} already has {n} approved requests this month (limit {cap}). You can change the limit under Deadlines on this page."
  2. The unfillable check via `getEngine().validate`, run **twice**: once without this request approved and once with it. Warn only about Slots on the request's date that are all-`blocked` **with** the request but **not without** it, because Slots that were already unfillable are not this approval's fault. For each new one, show a `Dialog`: "Approving this leaves {Slot} on {date} with nobody who can cover it: {summary of candidates' reasons}", with the buttons "Approve anyway" and "Cancel".
- Show the Request Deadline editor at the top (`MonthRecord.requestDeadline`), with a countdown `Badge`.

**Preferences**
- A table and form: Doctor; kind (want to be on call on a date, avoid a date, avoid a weekday); date or weekday; strength (Light, Normal, Strong → `weight` 1, 2, 3).
- The explanation: "Soft wishes, weighed against fairness. An approved Day-off Request is the way to guarantee a day off."

**Holidays** (department-wide, not per month; label the tab accordingly)
- A list of named periods: name, from, to, and a badge "Estimated" when `estimatedHolidays[name|from]`. Add, edit and delete.
- For the Saudi Preset only: a button "Add Saudi holidays for {year}", with a year select (this year and next).
  - It adds `saudiHolidays(year)`, skipping any whose name and year already exist, and marks the estimated ones.
  - Editing an estimated Holiday's dates clears its "Estimated" flag.
- Explain: "Holiday names must match across years. Whoever worked 'Eid al-Fitr' last year is preferred off it this year."

**Deadlines** (a small panel on the page)
- Request Deadline and Due Date for this month (`MonthRecord`). Create the `MonthRecord` with `emptyMonth(month)` from `apps/web/src/state/factory.ts` if it is missing.
- The "Request cap per doctor per month" number (`record.requestCapPerMonth`).

**Verify**: in the dev server, add Leave, a Day-off Request (approve it), a Preference and the Saudi holidays for 2026. After a reload everything is there, and Eid al-Adha 2026 shows 26–29 May as Estimated.

### Step 3: The Due Date banner

`components/DueDateBanner.tsx` takes the month and `MonthRecord`.
- When a `dueDate` is set and the month is not yet published (no revisions), show "Rota due in {n} days ({date})". Use the strict colour when 3 days or fewer remain, and "Overdue by {n} days" in the hard colour.
- Otherwise it renders nothing.

Put it on the Inputs page now. Plan 010 adds it to the Rota page.

### Step 4: Link to generation

Add a primary button at the bottom of the Inputs page: "Go to the Rota for {month}" → `/rota/:month`.

### Step 5: Tests

- `holidays.test.ts`:
  - `saudiHolidays(2026)` has Eid al-Fitr `2026-03-20`–`2026-03-22` and Eid al-Adha `2026-05-26`–`2026-05-29`.
  - `saudiHolidays(2025)` Eid al-Adha starts `2025-06-05`.
  - `saudiHolidays(2027)` Eid al-Fitr starts `2027-03-09`.
  - The names are the same in every year.
- `leaveBalance.test.ts`:
  - 10 days annual inside the year → used 10, remaining 18.
  - Leave crossing the Training Year start counts only the inside part.
  - A consultant gets no balances.
  - `eid` (days 0) is never `over`.
- `requests.test.ts`: the cap blocks the 3rd approval with cap 2, and a declined request doesn't count.
- `DayOffRequests.test.tsx`: with a fake engine (`setEngineForTests`) whose `validate` returns an `empty` entry with all-`blocked` candidates for the date, approving shows the warning `Dialog`. "Approve anyway" sets `approved`.
- `DueDateBanner.test.tsx`: shows 5 days, 2 days (strict), overdue (hard), and nothing when published.
- E2E `apps/web/e2e/inputs.spec.ts`: `seedSample(page)` from `apps/web/e2e/helpers/seed.ts` (plan 002), add the Saudi holidays for 2026, and expect "Eid al-Adha" with 26 May–29 May and an Estimated badge.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

As in Step 5. The date maths (Hijri conversion, Training Year boundaries) is unit-tested with the fixed dates above.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] Leave over the balance can still be saved. This is covered by a test named `warns but saves leave over the balance`.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- `Intl` in the test environment does not support `islamic-umalqura`, i.e. the dates differ from the table. Report the Node version and output. Do not hard-code Eid dates.
- `ValidationResult.empty[].candidates` is missing or shaped differently from the description (the engine API may have changed).
- A stored field named here does not exist in `apps/web/src/state/types.ts`.

## Maintenance notes

- The "unfillable" check uses Hard rules only (`blocked`). It deliberately ignores Strict rules, which only make a Slot costlier, never impossible.
- When the online version arrives, Day-off Requests will come from Doctors themselves. `DayOffRequestRecord.createdAt` is already there for first-come ordering.
- Estimated Eid dates must be confirmed by the Scheduler each year. The badge is the reminder; don't hide it.
