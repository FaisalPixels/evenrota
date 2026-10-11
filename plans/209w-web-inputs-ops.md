# Plan 209w: monthly-inputs edits as shared pure operations (web)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/209w-inputs-ops`, from `phase-2` **after 206y has merged**. **This is a refactor: user-visible behaviour must not change.** **Do not push.**
>
> **Where you run (owner, 2026-10-11):** light checks only: `npm run typecheck`, `npm test`, `npm run lint:rtl -w @rota/web`, `npm run build -w @rota/web`, `npm run tokens:check` and `npm run check:privacy`. You may run the inputs Playwright specs in Chromium only (`npx playwright test <spec> --project=chromium` in `apps/web`). The full e2e run in Chromium and WebKit, and axe, are "planner-cloud".
>
> **Drift check:**
> ```
> grep -q "updateRecord" apps/web/src/features/inputs/LeaveTab.tsx && grep -q "newlyUnfillableSlots" apps/web/src/features/inputs/DayOffRequests.tsx && grep -q "export function addSaudiHolidays" apps/web/src/features/inputs/holidays.ts && grep -q "export function shiftMonth" apps/web/src/features/inputs/months.ts && test ! -f apps/web/src/features/inputs/ops.ts && echo OK
> ```
> Then read `plans/reports/206y.md` and the merged `DayOffRequests.tsx`, `LeaveTab.tsx` and `HolidaysTab.tsx`. 206y's steps 14, 16 and 17 are the baseline you must preserve.

## Why

DECISIONS §44: the Apple app edits departments with the web's own rules, in the web's own language, through the core. Plan 209 (Apple monthly inputs) needs the inputs edits as pure operations. Today they are inline in `LeaveTab.tsx`, `DayOffRequests.tsx`, `PreferencesTab.tsx`, `HolidaysTab.tsx` and `DeadlinesPanel.tsx`. This is the 206w pattern applied to the inputs. The planner approved splitting it out of 209 (209's R1) on 2026-10-11.

## Steps

1. **Characterisation first.** Before moving any rule, write a test that drives today's component, or calls today's code path, and snapshots the resulting record JSON for each edit below. Include 206y's behaviours:
   - approve re-reads the request and aborts if stale;
   - the row's actions are disabled while checking;
   - the entitlement field refuses bad text;
   - a Holiday edit goes by index.

   After the move, each test must give byte-identical JSON. Keep the before and after evidence for the report.
2. **`apps/web/src/features/inputs/ops.ts`:** one exported pure function per rule. Each takes `(record: DepartmentRecord, input, deps: { newId(): string; now(): string; today(): string })` and returns a new record. Never mutate. Keep today's object shapes, key order and omitted fields. These names are a contract: plan 209's drift check asserts them.

   | Area | Operations |
   |---|---|
   | Leave | `overlappingLeaves`, `upsertLeave` (refuses on `rangeErrors`, as `LeaveTab`'s save does), `removeLeave`, `emptyLeaveDraft`, `applyLeaveFrom` (`to` follows a `from` that passes it), `previewLeaveBalances`, `balancesRows`, `entitlementsFields`, `setLeaveEntitlement` (refuses empty, unreadable or negative text and returns the refusal; the record does not move) |
   | Requests | `monthRequests` (the month filter and the date-then-`createdAt` sort), `addDayOffRequest` (id from `newId`, `createdAt` from `now`; the note is trimmed, and an empty note is omitted), `setRequestStatus`, `removeDayOffRequest`, `buildDayOffValidateInputs` (the two `calls: []` inputs from `monthInput`), `dayOffUnfillable` |
   | Preferences | `upsertPreference` (the kind decides the shape), `removePreference`, `preferenceRows` (structured: doctor, kind, date or weekday, weight, invalid flag) |
   | Holidays | `addHoliday`, `editHolidayAt`, `removeHolidayAt` (by index, maintaining the `${name}\|${from}` estimate keys exactly as today), `holidayRows` (sorted by `from`, each with its index and estimated flag). `addSaudiHolidays` stays in `holidays.ts`. |
   | Deadlines | `setDeadline` (clearing removes the field and never stores `''`; the month record is created on first save, as `withMonthRecord` does), `setRequestCap` (empty text → `null`; a valid integer in ASCII or either Arabic digit family saves, and `0` stays `0`; refused text leaves the record untouched), `deadlineCountdown` → `{ days, variant: 'hard' \| 'strict' \| 'muted' }` (`DeadlineCountdown.tsx`) |

   **`dayOffUnfillable(record, month, request, validate)`** takes the validator as a parameter. It builds both inputs, awaits `validate` on each, and returns `newlyUnfillableSlots(before, after, request.date)`. The web passes `getEngine().validate`; the Apple core and Node pass `validateRota`. This is the only async operation.

   **Two edge cases found in the 206y spot-check, fixed here with tests that fail first:**
   - The cap is checked only before the asynchronous unfillable check. The final approval update must re-check `canApprove` against the record it is writing, so a second approval made meanwhile cannot take a doctor over the cap. Abort with the cap message.
   - `editHolidayAt` falls back to `(name, from)` when the index no longer holds the original. If the edited row was deleted and an identical twin remains, the twin is edited. The fallback must not apply when the row was deleted: compare the list length and the rows before the index, or drop the fallback and treat a moved index as deleted. Pick the simpler one and test both cases.

   `requests.ts`, `holidays.ts`, `leaveBalance.ts`, `months.ts` and `monthRecord.ts` stay where they are; `ops.ts` imports them.
3. **The components call the operations.** Pass `deps = { newId: () => crypto.randomUUID(), now: () => new Date().toISOString(), today: todayISO }`. A component keeps only its local UI state: drafts, touched flags, the "checking" set and dialogs. The labels (`typeLabel`, `kindLabel`, `monthTitle`) stay in the components. The operations return structured data and never words, except Holiday names, which are data.
4. **Tests:**
   - one unit test per operation, with a deterministic `newId`, `now` and `today`;
   - **gate a:** removal and zero for every remove and clear: Leave, request, preference, Holiday (one estimated, with its key gone), both deadlines, the cap to `null`, an entitlement to `0`, and the cap `0` that stays `0`;
   - **gate b:** Arabic doctor and Holiday names; both Arabic digit families through `setRequestCap` and `setLeaveEntitlement`;
   - **gate c:** `deadlineCountdown`, `addDayOffRequest`'s `createdAt` and `monthRequests` under `TZ=America/New_York` and `TZ=Asia/Riyadh`, with `today` on the deadline day and on the day after;
   - `dayOffUnfillable` with a fake validator: one newly unfillable Slot, and `[]` when another doctor still covers;
   - every existing inputs unit, component and e2e test passes **unchanged**.
5. **Record:**
   - Add the 209w row to `plans/README.md`.
   - Append a DECISIONS entry at the next free number: the inputs operations, the injected validator, and `now` joining `deps`.
   - Write `plans/reports/209w.md`, recording the main chunk size, raw and gzip.

## Done criteria

- No inputs edit rule remains inline in a component.
- Every characterisation snapshot is byte-identical before and after.
- All existing tests pass unchanged, plus the new ones.
- Gate d holds: main chunk growth is at most 5 kB gzip, with no new warnings (DECISIONS §48).
- **Mutation:**
  - Make `setRequestCap` save `0` for empty text: its unit test and the existing `DeadlinesPanel` test both fail.
  - Make `editHolidayAt` resolve by `(name, from)`: 206y's duplicate-holiday test fails.

  Restore both after checking.

## Gates

- **a, b, c:** as above.
- **d:** as above.
- **e:** not applicable; there is no import or export surface, and all the data is user-entered.
- **f:** `check:privacy`, then `-- --ref plan/209w-inputs-ops`.
- **m–n:** planner-cloud.

## STOP conditions

- A characterisation snapshot cannot be made byte-identical.
- An existing test would need changing to pass.
- 206y is not merged, or its merged behaviour differs from its plan in a way the table above cannot express.
