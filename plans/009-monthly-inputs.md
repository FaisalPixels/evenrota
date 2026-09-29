# Plan 009 — Before generating, a Scheduler records Leave (with SCFHS balances), Day-off Requests, Preferences, Holidays, the Request Deadline and the Due Date

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/009-monthly-inputs` from `phase-1`; the planner verifies and merges. Run every verify
> command before moving on. STOP conditions go to the planner for the product owner.
>
> **Drift check (run first):** `test -f apps/web/src/state/selectors.ts && test -f apps/web/src/engine/client.ts && grep -q "requestCapPerMonth" apps/web/src/state/types.ts && grep -qi "placeholder" apps/web/src/pages/InputsPage.tsx && test -f apps/web/src/components/OpeningBalanceBanner.tsx && echo OK`

## Status

- **Priority:** P1
- **Effort:** L
- **Risk:** MED (approving requests blindly can make a Slot impossible to fill; date maths is
  time-zone sensitive)
- **Depends on:** plan 006 (and 017 merged; per the run order it may run before 008 only if
  017/008 is blocked on an owner decision)
- **Category:** direction
- **Planned at:** commit `1d144ef`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a
local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB.

- Free building blocks only (MIT / Apache-2.0 / BSD / ISC / MPL). No paid services, no AI.
- English, but right-to-left-ready: `t()`, logical CSS, `npm run lint:rtl -w @rota/web`.
- No patient data. Test data invented (`05000000xx`).
- The engine is finished (`@rota/engine`), reached only through `getEngine()` in
  `apps/web/src/engine/client.ts` — worker-only, no direct engine import in app code.
- Use `CONTEXT.md` vocabulary; spec is `docs/spec.md`; UI primitives from `apps/web/src/ui`.
- Data changes go through `updateRecord(id, r => newRecord)` — immutable, never mutate.
- `monthInput(record, month)` in `apps/web/src/state/selectors.ts` builds the engine's input.

## Why this matters

These are the facts the engine must respect each month (spec §4):

- "**Leave** … Hard: never broken."
- "**Leave Balances** apply to residents only. Going over the balance shows a warning and never
  blocks."
- "**Day-off Requests** count only once the Scheduler approves them. There is a cap of 2 per
  doctor per month by default, and a **Request Deadline**."
- "**Preferences** are Soft wishes: wanting a date, avoiding a date, or avoiding a weekday."
- "**Holidays** are named periods… The Saudi preset fills in Founding Day (22 Feb), National Day
  (23 Sep), and estimated Eid al-Fitr and Eid al-Adha dates from the Umm al-Qura calendar. The
  Scheduler adjusts the Eid dates when they are announced."
- "A **Due Date** banner counts down to publishing."
- Owner decision (`plans/DECISIONS.md` §1): real OR Days, OPD Sessions and Call Hours are the
  consumer's data — nothing department-specific is baked into Presets, defaults or fixtures
  here. The Saudi Preset's **holiday names and estimate keys** are the only calendar data this
  plan writes.

## Current state (verified 2026-09-29)

- `apps/web/src/pages/InputsPage.tsx` is a placeholder; this plan replaces it.
- **Stored fields** (`apps/web/src/state/types.ts`, plan 002):
  - `leaves: LeaveRecord[]` — engine `Leave` (`{ doctorId, from, to, type? }`) plus `id`.
  - `dayOffRequests: DayOffRequestRecord[]` — `{ id, doctorId, date, status: 'pending' |
    'approved' | 'declined', note?, createdAt }`.
  - `requestCapPerMonth: number`.
  - `preferences: PreferenceRecord[]` — engine `Preference` plus `id`, where `Preference` is
    `{ doctorId; kind: 'want-date' | 'avoid-date'; date; weight? } | { doctorId; kind:
    'avoid-weekday'; weekday; weight? }`.
  - `department.holidays: Holiday[]` — `{ name, from, to }`; `estimatedHolidays:
    Record<string, true>` keyed `${name}|${from}`.
  - `MonthRecord.requestDeadline?: ISODate` and `dueDate?: ISODate`.
- **Leave entitlements** come from the engine Preset: `saudiScfhsPreset().leaveEntitlements` has
  `annual: 28`, `eid: 0`, `conference: 7`, `emergency: 4`, each with a `source` string.
  `days: 0` means "set by the hospital: do not warn". Weekends count toward leave days (SCFHS
  FAQ): count calendar days. Balances run per **Training Year**, starting on the 1st of
  `dept.trainingYearStartMonth`. Only resident Grades (`isResident`) have balances. The Generic
  Preset has no entitlements, so no balance panel.
- **Umm al-Qura dates.** Browsers and Node ship this calendar in `Intl`. Verified 2026-09-28
  with `new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric',
  year: 'numeric' })` and `formatToParts`:

  | Year | 1 Shawwal (Eid al-Fitr) | 9 Dhu al-Hijjah (Arafah) |
  |---|---|---|
  | 2025 | 2025-03-30 | 2025-06-05 |
  | 2026 | 2026-03-20 | 2026-05-26 |
  | 2027 | 2027-03-09 | 2027-05-15 |

  Estimate Eid al-Fitr as 1–3 Shawwal and Eid al-Adha as 9–12 Dhu al-Hijjah. **Holiday names
  stay identical every year** (`Eid al-Fitr`, `Eid al-Adha`, `Founding Day`, `National Day`);
  the engine's holiday equity compares Holidays by name across years. These rows are the
  acceptance oracles; if the runtime disagrees, **STOP** — do not hard-code dates.
- **"Would this leave a Slot unfillable?"** `getEngine().validate(input)` returns
  `empty: EmptySlot[]`, each `{ date, slotId, message, candidates: CandidateNote[] }` with
  `CandidateNote.status: 'blocked' | 'busy' | 'would-break' | 'free'`. `validate` needs no
  solver and runs in milliseconds. **Compare baseline vs proposed**, see Step 1.

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass (one server, port 4173) |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |
| Build | `npm run build -w @rota/web` | exit 0, no new warnings |
| Privacy | `npm run check:privacy` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/inputs/**`: new (helpers, per-tab components, tests).
- `apps/web/src/pages/InputsPage.tsx`: placeholder replaced.
- `apps/web/src/components/DueDateBanner.tsx`: new, shared with the Rota page (plan 010).
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/inputs.spec.ts`

**Out of scope:** the Rota editor (plan 010); engine code; state types (missing field → STOP);
no new dependencies expected.

## Steps

### Step 1: Pure helpers (test first)

`features/inputs/holidays.ts`:
- `hijriParts(date: ISODate): { year; month; day }` — `Intl` `formatToParts` with
  `timeZone: 'UTC'` on `new Date(date + 'T00:00:00Z')`. Never local getters of a parsed UTC
  instant.
- `findHijri(gregorianYear, hMonth, hDay): ISODate | undefined` — scans that Gregorian year.
- `saudiHolidays(year): { holiday: Holiday; estimated: boolean }[]` — Founding Day
  `${year}-02-22`, National Day `${year}-09-23` (`estimated: false`); Eid al-Fitr 1–3 Shawwal,
  Eid al-Adha 9–12 Dhu al-Hijjah (`estimated: true`).

`features/inputs/leaveBalance.ts`:
- `trainingYearBounds(dept, date): { from; to }`
- `leaveDays(leave, from, to): number` — calendar days of the Leave inside [from, to],
  **inclusive**, clipped to the Training Year.
- `leaveBalances(record, doctorId, date): { type; entitled; used; remaining; source; over }[]` —
  only resident Grades and only Preset entitlement rows with `days > 0`; consultants, the
  Generic Preset and zero-day entitlements contribute no rows and never invent warnings. Keep
  each row's `source` text visible in the UI.

`features/inputs/requests.ts`:
- `approvedCount(record, doctorId, month): number` — approved requests for that Doctor and
  month only; declined or other-month records do not count.
- `canApprove(record, request): { ok; reason?: 'cap' }` — false when
  `approvedCount + 1 > record.requestCapPerMonth`. **Cap 0 means zero requests can be approved.**
- `deadlinePassed(monthRecord, today): boolean` — **strictly after** the deadline; on the
  deadline day it has not passed.

**Unfillable check (pure, testable):** before approving, validate the department twice with
`calls: []` — baseline `monthInput` and the same input with the request approved. Both results
already contain empty Slots, so do **not** test membership in `empty`; compare per **Slot** on
the request's date: warn only for a Slot that had **at least one non-`blocked` candidate in the
baseline** and has **none with the request** (every candidate `blocked`, or no candidates at
all). The requesting Doctor turning `blocked` for a Slot others can still cover is the normal
effect of an approval and must **not** warn. `busy` and `would-break`/Strict are not
all-Hard-blocked results. Export this as a pure helper so tests can drive it without the UI.

**Verify:** Step 5's tests.

### Step 2: The Inputs page

`InputsPage` (`/inputs/:month`): month header with previous/next links, `Tabs`:

**Leave** — table of Leaves overlapping the month (Doctor, type, from, to, days); add, edit,
delete. Types: `annual`, `eid`, `conference`, `emergency`, `sick`, `maternity`, `other`. For a
resident, the form shows `leaveBalances` for the Training Year of `from`. Saving over the
balance shows a strict-coloured warning with the source text **but still saves** (warn, never
block). Leave is always Hard in scheduling — that is the engine's existing behaviour; this page
must not soften or re-implement it. A "Balances" sub-view lists every resident's balances for
the current Training Year.

**Day-off Requests** — table for the month (Doctor, date, note, status, actions: Approve,
Decline, Reset to pending, Delete). Adding after `requestDeadline` shows the passed-deadline
message and requires a confirm tick. **Approve** runs, in order:
1. `canApprove` — at the cap, block with a message naming the Doctor, count and cap; nothing is
   changed.
2. The Step-1 unfillable check. Each newly unfillable Slot on the request's date shows a
   `Dialog`: "Approving this leaves {Slot} on {date} with nobody who can cover it: {candidate
   reasons}", buttons "Approve anyway" / "Cancel". "Approve anyway" persists the approval;
   **Cancel and cap rejection preserve the previous state exactly.**

Request Deadline editor at the top (`MonthRecord.requestDeadline`) with a countdown `Badge`.

**Preferences** — table and form: Doctor; kind (want date / avoid date / avoid weekday); date or
weekday; strength Light/Normal/Strong → `weight` 1/2/3. Preferences stay **Soft**; the
explanation says an approved Day-off Request is the way to guarantee a day off.

**Holidays** (department-wide; label the tab accordingly) — list of named periods (name, from,
to, "Estimated" badge when `estimatedHolidays[name|from]`); add, edit, delete. Names contain **no
year**. Saudi Preset only: "Add Saudi holidays for {year}" (this year and next) — adds
`saudiHolidays(year)`, **skipping any whose name and year already exist**, marks the Eid
estimates only, and maintains the `${name}|${from}` estimate keys on later edits and deletes
(editing an estimated Holiday's dates removes the stale key; deleting removes the key). The
explanation: names must match across years for holiday equity.

**Deadlines panel** — Request Deadline and Due Date for the month (create the `MonthRecord`
with `emptyMonth(month)` from `apps/web/src/state/factory.ts` if missing). Clearing an optional
deadline **removes the value** (absence, not empty string). The request-cap `NumberInput` keeps
an editable local draft — never `value || default`, so a saved 0 stays 0.

**Verify:** in the dev server add Leave, a Day-off Request (approve it), a Preference and the
Saudi holidays for 2026; reload — everything persists; Eid al-Adha 2026 shows 26–29 May as
Estimated.

### Step 3: The Due Date banner

`components/DueDateBanner.tsx` takes `{ month: MonthKey, monthRecord: MonthRecord | undefined }`
(this exact contract; plan 010 mounts it on the Rota page). With a `dueDate` set and the month
not yet published (no revisions): "Rota due in {n} days ({date})", strict colour at ≤ 3
calendar days, "Overdue by {n} days" in the hard colour; otherwise renders nothing. Compute the
difference in **calendar days on ISO strings** (engine calendar arithmetic), never via
millisecond differences of parsed instants.

### Step 4: Link to generation

Primary button at the bottom: "Go to the Rota for {month}" → `/rota/:month`.

### Step 5: Tests

- `holidays.test.ts`: `saudiHolidays(2026)` → Eid al-Fitr `2026-03-20`–`2026-03-22`, Eid
  al-Adha `2026-05-26`–`2026-05-29`; `saudiHolidays(2025)` Eid al-Adha starts `2025-06-05`;
  `saudiHolidays(2027)` Eid al-Fitr starts `2027-03-09`; names identical across years.
- `leaveBalance.test.ts`: 10 annual days inside the year → used 10, remaining 18; leave crossing
  the Training Year start counts only the inside part; a consultant gets no balances; `eid`
  (days 0) is never `over`.
- `requests.test.ts`: cap blocks the 3rd approval with cap 2; declined doesn't count; **cap 0
  blocks the 1st**; deadline day passes the tick-gate but the next day does not; other-month
  approvals don't count.
- Unfillable-check unit test (≥ 2 candidates on the Slot): a baseline-all-blocked Slot is not
  warned; with two free candidates, approving one Doctor's request (blocking that one, leaving
  the other free) does **not** warn; blocking the **last** free candidate does.
- `DayOffRequests.test.tsx` (fake engine via `setEngineForTests`): the warning Dialog appears
  only for newly unfillable Slots; "Approve anyway" sets `approved`; "Cancel" leaves the request
  pending; cap rejection preserves state.
- Removal/persistence UI tests: remove a Leave, a Request, a Preference and an estimated
  Holiday, reload, assert exact absence; edit one record and assert the others unchanged;
  clearing each optional deadline removes the value; zero cap saves and reloads as 0; balance
  overrun saves; estimated-key cleanup after date edits and deletes.
- `DueDateBanner.test.tsx`: 5 days, 2 days (strict), overdue (hard), absent when published or
  unset; deadline-equality and next-day cases; Training Year rollover for balances.
- Time zones (gate c): date-sensitive tests run separately under
  `process.env.TZ = 'America/New_York'` and `'Asia/Riyadh'` (deadline countdown, Training Year
  bounds, Hijri conversion, leave-day counting).
- Arabic digits (gate b): a request/deadline flow accepts dates and numbers written with ٠–٩ and
  ۰–۹ wherever they are parsed; display text is preserved.
- E2E `apps/web/e2e/inputs.spec.ts` (Chromium + WebKit): the actual Inputs forms — add the Saudi
  holidays for 2026, expect "Eid al-Adha" 26 May–29 May with the Estimated badge — and the
  persisted engine Hard Leave behaviour (a generated/scheduled month respects a saved Leave).

**Verify:** `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass in Chromium and WebKit.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run build -w @rota/web` → exit 0, no new warnings (record chunk sizes).
- [ ] `npm run check:privacy` → exit 0.
- [ ] Leave over the balance saves (test `warns but saves leave over the balance`).
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | The removal/persistence UI tests above (reload + exact absence, zero cap, cleared deadlines). |
| b — Arabic | Arabic digits through date/number parsing paths; `t()` text throughout. |
| c — time zones | NY/Riyadh test runs; ISO calendar strings persisted, no UTC instants for date-only fields. |
| d — build | Standard. |
| e — real files | Not applicable — no owner-file surface in this plan; state the justification (all data is user-entered; the Umm al-Qura table is the acceptance oracle). |
| f — privacy | `npm run check:privacy` exit 0. |

## STOP conditions

- `Intl` in the test environment does not support `islamic-umalqura`, or the dates differ from
  the oracle table. Report the Node version and output. Do not hard-code Eid dates.
- `ValidationResult.empty[].candidates` is missing or shaped differently (engine API changed).
- A stored field named here does not exist in `apps/web/src/state/types.ts`.

## Maintenance notes

- The unfillable check uses Hard rules only; Strict rules make a Slot costlier, never impossible.
- When the online version arrives, Day-off Requests will come from Doctors themselves;
  `DayOffRequestRecord.createdAt` is already there for first-come ordering.
- Estimated Eid dates must be confirmed by the Scheduler each year; the badge is the reminder.
