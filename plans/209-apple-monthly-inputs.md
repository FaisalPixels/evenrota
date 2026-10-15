# Plan 209: Apple monthly inputs (Leave and balances, Day-off Requests, Preferences, Holidays, deadlines)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/209-apple-monthly-inputs`, from `phase-2` after **206, 206b, 206y and 209w** have merged (read the `plan-206` worktree for the Swift patterns: `SetupCore`, `DepartmentSnapshot`, `SetupScreen`, the goldens machinery; 207's `apple/core/import.ts` if it has landed, for a second core module's shape). Nothing here depends on 207 or 208; either may land before or after. **It runs on the owner's Mac** (§28). One simulator at a time, all shut down at the end.
>
> **Drift check:**
> ```
> test -f apps/web/src/features/inputs/ops.ts && \
> grep -q "export function upsertLeave" apps/web/src/features/inputs/ops.ts && \
> grep -q "export function setRequestCap" apps/web/src/features/inputs/ops.ts && \
> grep -q "export function buildDayOffValidateInputs" apps/web/src/features/inputs/ops.ts && \
> grep -q "export function dayOffUnfillable" apps/web/src/features/inputs/ops.ts && \
> grep -q "export function newlyUnfillableSlots" apps/web/src/features/inputs/requests.ts && \
> grep -q "export function addSaudiHolidays" apps/web/src/features/inputs/holidays.ts && \
> grep -q "export function shiftMonth" apps/web/src/features/inputs/months.ts && \
> test -f apple/core/setup.ts && grep -q "completeSetup" apple/core/setup.ts && \
> test -f apple/scripts/make-setup-goldens.mts && \
> grep -q "if section == .setup" apple/Evenrota/Shell/SectionScreen.swift && \
> ! test -f apple/core/inputs.ts && echo OK
> ```
> Assertions 1–5 are 209w's merged shape (R1's contract below); 6–8 are plan 009's pure helpers, which 209w keeps where they are; 9 is 206b's; 10–11 are 206's, and SectionScreen's line is the state this plan *changes* (step 3); the last is this plan's own precondition, that the inputs kinds are not exposed yet. **206y must also be merged** — its steps 14, 16 and 17 (Day-off approval re-resolves the request and disables the row's actions while checking; the Leave entitlement field shows an inline error; Holiday edits resolve by list index) were still unimplemented when this plan was drafted, so no grep is honest: read `plans/reports/206y.md` and the merged `DayOffRequests.tsx`, `LeaveTab.tsx`, `HolidaysTab.tsx` before starting, because step 3 mirrors those behaviours exactly. If a check fails only because a merged plan spelled a line differently, confirm the *behaviour*, then STOP to the planner with the actual text.

## Why

Brief §3.4 item 7 and ADR 0002's 209 row: the screens are native, and — refining the row's "Engine types" — the web's own monthly-inputs rules run unchanged in the core, as 206 and 207 did for setup and import. Spec §4 fixes the product: Leave is Hard; balances warn residents and never block; Day-off Requests count only when approved, with a cap and a Request Deadline; Preferences are Soft wishes; Holidays are named periods the Saudi Preset can fill from the Umm al-Qura calendar; a Due Date counts down to publishing. Spec §6 item 1: requests close at the Request Deadline.

DECISIONS §44: Swift collects input and shows results; it never builds department JSON. The web's inputs edits are still inline in React components (`LeaveTab.tsx`, `DayOffRequests.tsx`, `PreferencesTab.tsx`, `HolidaysTab.tsx`, `DeadlinesPanel.tsx`), so R1 below puts their extraction into a separate web plan, **209w**, that merges first.

Two rules this plan must not lose, both decided by earlier plans:

- **Hijri/Eid computation stays in TypeScript.** `holidays.ts` reads the Umm al-Qura calendar through `Intl.DateTimeFormat('en-u-ca-islamic-umalqura')`, always on `new Date(date + 'T00:00:00Z')` read in UTC. Foundation does offer `Calendar.Identifier.islamicUmmAlQura`, but using it would be a second implementation, with its own ICU version and its own year-scanning code, of a rule the web already owns — the exact class ADR 0002 exists to eliminate, since even one day's difference silently moves an Eid. Swift never converts a Hijri date. The core's WebKit (JSC + ICU) is not the web's V8, so step 1 proves the calendar agrees with plan 009's oracle table before anything else runs.
- **Date maths is calendar maths on ISO strings** (`diffDays`, `addDays`, `monthDates`, `shiftMonth`), never millisecond differences of parsed instants and never local getters of a parsed UTC instant (`months.ts`'s header). "Today" is the device's local date, injected as `deps.today` exactly as 206's `Deps` carries it — never the worker's own clock.

The feature's history, all of which the Apple screens inherit: plan 009 built it; 018c hardened it (finding 2: invalid dates are listed and never reach the engine; 12: clearing the cap saves `null`, never `0`; 13: editable entitlements; 14: both Eids of one name in one Gregorian year; 15: Holiday edits saved over the wrong row); 206y (in flight) changes the approve flow, the entitlement field and Holiday editing again.

## Recommendations this plan makes (for planner approval)

**Both approved by the planner on 2026-10-11.** 209w is its own plan (`plans/209w-web-inputs-ops.md`) and merges before this one.

- **R1 — a separate web plan, 209w (cloud), runs before this plan.** 209w extracts every inputs edit into pure TypeScript operations: `apps/web/src/features/inputs/ops.ts`, with injectable `deps: { newId, now, today }` (the 206w pattern), characterisation tests written *first* against the merged components (including 206y's steps 14, 16 and 17), then the five components call the ops with behaviour unchanged and the full web suite green. Its deliverable, the contract the drift check asserts:

  | Area | Operations (names as recommended) |
  |---|---|
  | Leave | `overlappingLeaves`, `upsertLeave` (refuses on `rangeErrors`, as `LeaveTab.save` does), `removeLeave`, `emptyLeaveDraft`, `applyLeaveFrom` (the `to`-bumps-when-`from`-passes-it rule, `LeaveTab.tsx:195`), `previewLeaveBalances`, `balancesRows`, `entitlementsFields`, `setLeaveEntitlement` (keeps the current value and reports failure for empty/unreadable/negative text — the outcome 206y's inline error shows) |
  | Requests | `monthRequests` (filter + the date/`createdAt` sort), `addDayOffRequest` (id and `createdAt` from `deps`), `setRequestStatus`, `removeDayOffRequest`, `buildDayOffValidateInputs` (the two `calls: []` inputs from `monthInput`), `dayOffUnfillable` (R2) |
  | Preferences | `upsertPreference` (the kind-dependent record shape), `removePreference`, `preferenceRows` (structured: doctor, kind, date or weekday, weight, invalid flag) |
  | Holidays | `addHoliday`, `editHolidayAt`, `removeHolidayAt` (index-based, 206y step 17), `holidayRows` (sorted by `from`, each with its index and estimated flag), `addSaudiHolidays` (already pure, `holidays.ts:115`) |
  | Deadlines | `setDeadline` (field removed when cleared, never an empty string), `setRequestCap` (empty → `null`; a valid integer, in either Arabic digit family, saves — cap `0` stays `0`), `deadlineCountdown` → `{ days, variant: 'hard' | 'strict' | 'muted' }` (`DeadlineCountdown.tsx:14`) |
  | Months | `shiftMonth` (already pure, `months.ts:27`); `todayISO` is replaced by `deps.today` |

  `requests.ts`, `holidays.ts`, `leaveBalance.ts` and `months.ts` stay as the modules both sides import. **Why a separate plan rather than a first step here** (the 206w→206 precedent, against 207's in-plan step 2): the extraction is 206w-scale — five components, ~20 edit rules, an engine orchestration, view derivations — where 207's step 2 was one module and one matching rule, done in-plan only because no web plan sat between 206i and 207; web plans run as cloud agents with the full web gates (WebKit e2e, axe, `tokens:check`), and Apple plans run on this Mac one simulator at a time (§28), so folding it in serialises work that can overlap; 206y is still changing the same three components, and 209w rebasing on merged 206y is what pins 206y's behaviours as the characterisation baseline this plan mirrors; and `make-inputs-goldens.mts` needs frozen operations to mirror anyway. **Fallback if rejected:** this plan gains a step 0 with 209w's whole scope, run on the Mac, and its gate set becomes a–l plus m–n.
- **R2 — the "would this leave a Slot unfillable?" check is one shared operation with the validator injected.** 209w's `dayOffUnfillable(record, month, request, validate)` builds the two inputs (`buildDayOffValidateInputs`), awaits `validate` on both, and returns `newlyUnfillableSlots(before, after, request.date)`. The web passes `getEngine().validate`; the core kind passes `validateRota` (already a core kind, non-solving, no fresh worker); the Node golden script passes `validateRota`. One definition, three callers — the whole gate (baseline-vs-proposed, whole-Slot-not-candidate, `busy`/`would-break` count as cover) exists in one language, and Swift only renders the dialog. The alternative — Swift orchestrating two `validateRota` calls and a comparison — would rebuild `monthInput`'s construction rules client-side, which §44 forbids.

## Steps

### Step 1: smoke test — Umm al-Qura in the core worker

Nothing else in the plan starts before this passes.

1. `apple/core/inputs.ts` is created with its imports and two kinds only: `hijriParts` (`{ date }` → `{ year, month, day, calendar }`, where `calendar` is the formatter's `resolvedOptions().calendar`) and `saudiHolidays` (`{ year }` → the `DatedHoliday[]`), both the web's own functions (`holidays.ts:24`, `:76`).
2. One XCTest on a simulator asserts, through the core: `hijriParts('2026-03-20')` → `{ year: 1447, month: 10, day: 1 }` with `calendar: 'islamic-umalqura'`; `saudiHolidays(2026)` holds Eid al-Fitr 2026-03-20…03-22 and Eid al-Adha 2026-05-26…05-29, both `estimated`; Founding Day and National Day not estimated — plan 009's oracle table, unchanged.
3. The oracle dates are the availability proof, because `Intl` never throws for a calendar it cannot honour: it silently resolves to another (Gregorian, or an Islamic approximation a day or two off), the parts then disagree with the table, and the test fails. The `calendar` member makes the failure name its cause instead of guessing. A fallback is a STOP, not a tuning opportunity.
4. **STOP** if the worker's `Intl` lacks `islamic-umalqura` or disagrees with the oracle table. Report the iOS version and the observed parts. Do not hard-code dates and do not reach for Foundation's Islamic calendars; the fallback (bundling a small Umm al-Qura conversion table as TypeScript data in the core, shared with the web) is the planner's decision (Planner notes 2).

### Step 2: the core kinds (`apple/core/inputs.ts`)

A second module beside `setup.ts` and 207's `import.ts`, same shape: `{ state, departmentId, input, deps }` in, `{ value, idsUsed }` out. `Deps` gains one member beyond setup's `ids` and `today`: `now`, an ISO timestamp for `createdAt` (207's `revisionDate` precedent, reusing its spelling if that module has merged). Kinds are added to the protocol and Swift's `EngineKind` (`EngineMessages.swift`; extend, never fork):

| Kind | In / out |
|---|---|
| `inputsView` | `{ state, departmentId, month }` + `deps.today` → everything the five tabs read, in one reply (the 206b `openingBalanceView` precedent): overlapping Leaves with doctor names, types and day counts; the Balances rows and Training-Year range; the entitlement fields; the month's requests (doctor name, date, note, status, invalid flag) with `deadlinePassed`; both deadlines with their `{ days, variant }` countdowns; the cap; preference rows; holiday rows (sorted, with index and estimated flag); `isSaudi`, the month's year, `monthStart`/`monthEnd`, and `firstMonth` |
| `upsertLeave`, `removeLeave`, `setLeaveEntitlement` | record ops; `upsertLeave` takes the draft and refuses with `rangeErrors` as the web's save does |
| `previewLeaveBalances` | the draft applied, → `LeaveBalanceRow[]` (the form's live warning) |
| `addDayOffRequest`, `setRequestStatus`, `removeDayOffRequest` | record ops; `addDayOffRequest` takes the draft (note trimmed, empty → omitted) and uses `deps` for id and `createdAt` |
| `canApprove` | `{ state, departmentId, request }` → `{ ok, reason? }` (`requests.ts:23`, verbatim) |
| `dayOffUnfillable` | `{ state, departmentId, month, request }` → `UnfillableSlot[]` (R2; `validateRota` twice inside the worker, no solver) |
| `upsertPreference`, `removePreference` | record ops; the draft's kind decides the record shape |
| `addHoliday`, `editHolidayAt`, `removeHolidayAt`, `addSaudiHolidays` | record ops; index-based (`holidays.ts:135`, `:152`), maintaining the `${name}\|${from}` estimate keys exactly as the web's do |
| `setDeadline`, `setRequestCap` | record ops; clearing removes the field; empty cap text saves `null` (`DeadlinesPanel.tsx:94`) |
| `shiftMonth` | `{ month, delta }` → `MonthKey` (`months.ts:27`) — the month navigation's arithmetic stays in TypeScript |
| `saudiHolidays`, `hijriParts` | step 1's kinds; `hijriParts` is the test's probe — no screen calls it |

`inputsView` is recomputed once per document change, as `SetupScreen` re-reads `setupView`; the screens never derive a date, a balance or a countdown themselves. Words stay out of the core: where the web shows a finished string (`typeLabel`, `kindLabel`, `monthTitle`, the countdown's "in {n} days"), the core returns the structured parts and the String Catalogue formats them — the 206b `callHoursEnd` split. The one exception is data, not words: Holiday *names* ("Eid al-Fitr") come from the core verbatim, because the engine's holiday equity compares them across years and they must be byte-identical to the web's.

### Step 3: the Swift screens

1. **Entry.** `SectionScreen.swift`'s placeholder for `.monthlyInputs` becomes `InputsScreen()`, as 206 did for `.setup`. The section opens on today's month (`deps.today`'s `YYYY-MM`, the web's `currentMonth()`), and keeps its own current-month state through navigation. `SetupScreen`'s "Finish setup" (206b note 6 promised this landing) navigates to Monthly Inputs at `firstMonth`.
2. **`InputsScreen.swift`** (`InputsScreen.tsx` mirrored): the month header — title from the catalogue's month names plus the year, previous/next arrows through `shiftMonth` — then the five tabs (on iPhone a scrolling segmented picker; on iPad the web's tab row), then "Go to the Rota for {month}" — **hidden until plan 210** gives it somewhere to land (planner decision, Planner notes 4).
3. **Leave** (`LeaveTab`): the list/balances sub-view pair; the add/edit form (doctor, type, from, to) with inline `date`/`beforeFrom` errors shown once a field was edited or Save was attempted, and `applyLeaveFrom`'s rule that `to` follows a `from` past it; the live balance preview with the over-entitlement warnings (strict colour, with the entitlement's source text or "set by the department") — a warning, never a block; the Balances sub-view (every resident, the Training Year range in the heading); the Entitlements editor, committing on blur/Return with `setLeaveEntitlement` and 206y's inline error on refused text.
4. **Day-off Requests** (`DayOffRequests`): the Request Deadline editor at the top (shared with the Deadlines tab: a date field, the countdown badge, Clear); the month's requests with status badges; add (doctor, date within the month, note) with the late-add gate — after the deadline, the passed message and a confirmation tick that enables Save; and **Approve** exactly as the web runs it, in order: `canApprove` (at the cap, the message naming doctor, count and cap; nothing changes), then `dayOffUnfillable` (while it runs, every Approve is disabled and — 206y step 14 — that row's Delete, Decline and Reset too), then either the dialog or the save. The dialog lists each newly unfillable Slot with its reasons (or the no-candidates wording), "Approve anyway" / "Cancel". On "Approve anyway" and on a plain save, the request is **re-read from the store** and aborted with a short notice if it was deleted or its status or dates changed (206y). Decline, Reset and Delete as the web has them.
5. **Preferences** (`PreferencesTab`): the explanation (Soft wishes; an approved request is the guarantee), the form with the kind picker swapping date field for weekday picker, strength Light/Normal/Strong → weight 1/2/3, invalid stored dates shown as such.
6. **Holidays** (`HolidaysTab`): department-wide list sorted by start date with the "Estimated" badge; add; edit and delete **by row index** (206y step 17 — the form holds the index; a Holiday deleted while its form was open stays deleted); the Saudi buttons ("for {this year}" and next), Saudi Preset only, through `addSaudiHolidays`, idempotent by name-and-year, both Eids of one name in one Gregorian year included.
7. **Deadlines** (`DeadlinesPanel`): Request Deadline and Due Date editors with countdowns and Clear (the field is removed, `withMonthRecord` creating the month on first save, `monthRecord.ts:10`); the request cap field with a local draft, so typing `0` (in any digit family) saves a real `0` and clearing saves "no cap" — never the reverse (`DeadlinesPanel.tsx:85`).

Every edit autosaves through plan 205's store as the setup screens do; there is no Confirm step, because the web has none (only the imports do). Dates come from `DatePicker` bound through `SetupClock`'s ISO helpers; numbers go through the `NumberText.digits` pattern 206b uses.

### Step 4: parity goldens — `make-inputs-goldens.mts`, not an extension of the setup script

A new `apple/scripts/make-inputs-goldens.mts` in `make-setup-goldens.mts`'s style (counter ids `id-N`, a fixed `TODAY` and a fixed `now`), writing `apple/EvenrotaTests/Fixtures/inputs-{script,goldens}.json`; `InputsParityTests.swift` mirrors it through the core and compares the `AppState` JSON string after every step, byte-identical, ids used matching. New script for 207's reasons: the setup goldens are pinned by 206's tests, and the fixtures differ. The department is prepared through the web's own setup operations in Node, with Slots and doctors enough to make the unfillable check meaningful. Cover, with invented data:

- Leave: add, edit, remove; a Leave crossing the Training Year start (counted on the inside only); an over-entitlement preview; `setLeaveEntitlement` with `''` (refused), `0` (row vanishes), Arabic-Indic `٤` (4) and unreadable text (refused — 206y's outcome); a record seeded with a blank-date Leave (as an old backup holds) listed in every month, never reaching the engine input;
- Requests: add (id and `createdAt` from `deps`), the month filter and the date/`createdAt` sort; cap `0` blocking the first approval, cap 2 blocking the third, declined not counting; `dayOffUnfillable` returning one Slot with reasons when the approval blocks the last free candidate, and `[]` when another doctor still covers — the two validates' results recorded in the golden so the comparison itself is pinned;
- Preferences: all three kinds, weights 1 and 3, edit and remove;
- Holidays: add; edit by index, including the index-deleted-while-open case (no-op); delete removing a stale estimate key while another Eid's survives; `addSaudiHolidays(2033)` — Eid al-Fitr twice in one Gregorian year (3 Jan and 23 Dec, `holidays.ts:48`) — both added, distinct keys; a second add of the same year changing nothing; a Scheduler-corrected Eid date not duplicating the name in that Hijri year;
- Deadlines: set and clear each (field absence proven, `Object.hasOwn` false); the cap: `''` → `null`, `0` → `0`, `٤` → `4`, refused text leaving it untouched; `shiftMonth` across a year boundary;
- each step also records the `inputsView` reply's derived members for the state after it (countdowns, `deadlinePassed`, balances), so the today-dependent derivations are proven, not just the bytes.

### Step 5: tests and gates

- **Unit:** the step 1 oracle; every core kind against the web's own results; the goldens (step 4), `make-setup-goldens.mts --check` still green, untouched.
- **gate a:** remove every removable thing — every Leave, request, preference and Holiday (one estimated, its key gone), both deadlines, the cap to `null`, an entitlement to `0` — then reload from a new store and compare the document exactly; a zero entitlement and a zero cap survive every reload path as themselves.
- **gate b:** Arabic doctor and Holiday names through the forms; both Arabic digit families through the cap and entitlement fields; the seeded blank-date rows still render, badged, never crashing.
- **gate c:** New York and Riyadh, with the clock injected (`SetupClock`, as `SetupParityTests` does): the deadline countdown on the deadline day and the day after; `deadlinePassed`'s strictness; `createdAt` an instant, `today` a local date; and **a Hijri date near midnight** — the parts of `2026-03-19` and `2026-03-20` are asserted under both zones with the clock set either side of local midnight; because the conversion reads the ISO date at UTC midnight (`holidays.ts:25`), the answers cannot move, and the test pins that they do not. Set the simulator's time zone both ways for one run of the step 1 test too.
- **UI:** walk the five tabs end to end on a seeded department — add Leave over the balance (warns, saves), approve a request through the unfillable dialog with "Approve anyway", decline and reset one, add late past the deadline with the tick, edit an estimated Holiday by index, clear both deadlines, save cap `0`; a check cancelled mid-flight; the accessibility audit on every new screen, in light mode, dark mode and AX5; RTL mirroring; iPad landscape geometry, as in 205.
- **Gates g–l** on the four device and OS pairs (206b note 8's list), as in 204/205. Gate l's scheme log still shows only `evenrota-core://` files; the inputs kinds add no asset. 0 sockets.
- **Gates d–f:** d is non-applicable — no web source changes (209w holds them; its report carries the web sizes and the gate d budget of DECISIONS §48); e is justified — no owner-file surface, all data is user-entered, the Umm al-Qura table is the oracle (plan 009's gate e, same reasoning); f runs as every plan's does (`check:privacy`, then `--ref` for the branch, the planner's full local dictionary scan before merging).

## Records

Add the 209 row to `plans/README.md` (and 209w's row, if the planner approves R1); write `plans/reports/209.md` in the prompt's format. If the planner amends R1's contract when approving 209w, refresh this plan's drift check and step 2 table to 209w's real names before dispatch.

## Done criteria

- The step 1 oracle passed in the core worker, on a simulator, before any other step ran.
- The goldens are byte-identical, Apple against Node, for the whole script including the unfillable results; `make-inputs-goldens.mts --check` and `make-setup-goldens.mts --check` are both green.
- The five tabs and the section entry are complete, autosaving, and mirror 206y's approve, entitlement and Holiday-edit behaviours; gates a–c and g–l pass with evidence.
- `test.sh` passes on all four pairs, 0 warnings; the core size is recorded before and after (`selectors.ts` already entered the core with 206b's `openingBalanceView`; `inputs.ts` adds the inputs helpers — expect a small growth and record it).
- Engine, web and design source are unchanged (209w already holds the shared operations).
- **Mutation:** drop `status` from the request JSON Swift sends to `dayOffUnfillable` → the proposed input equals the baseline and the unfillable golden fails; commit an emptied cap draft as `0` → the `requestCapPerMonth`-absence golden fails.

## STOP conditions

- The core worker's `Intl` lacks `islamic-umalqura`, or its dates differ from the oracle table. Report the WebKit build and the parts; the bundled-table fallback is the planner's decision, and no Eid date is ever hard-coded.
- An operation the screens need is missing from 209w's `ops.ts`, or its behaviour differs from the merged components. Ask the planner; do not write it in Swift.
- Plan 206y or 209w has not merged, or behaves differently from its plan.
- Byte-identical parity cannot be reached.
- An engine change seems needed (none is; `validateRota` and `EmptySlot` are exactly what plan 009 specified).

## Planner notes

What I was unsure about, with the file each doubt comes from.

1. **R1's line-drawing.** 207 folded its web prep into step 2 and I nearly did the same; what decided me is scale and §28's split of run locations, not precedent alone (`EXECUTOR-PROMPT-P23.md` §§"Where you run"). If you would rather keep the plan count down, the fallback in R1 is fully specified.
2. **The Hijri fallback, costed.** If step 1 stops, the fallback is a generated TypeScript table of Umm al-Qura month starts (about 70 years, ~1 kB) committed under `apps/web/src/features/inputs/` and used by `hijriParts` on both platforms — one language still, but now data the project owns instead of the runtime's ICU. It needs its own oracle check against `Intl` in Node and the acceptance table. I did not spec it because WebKit has shipped full ICU calendars since Safari 15.4 and the target is iOS 26 (§24); the smoke test exists so the fallback decision is made on evidence, once (`holidays.ts:16`).
3. **`inputsView` is one aggregate, not five.** The tabs re-render together on every autosave anyway (`InputsScreen.tsx:37` mounts all five), and one reply keeps the countdowns and `deadlinePassed` consistent with a single `today`. The cost is a reply none of the five screens fully reads on a phone. Split per tab if the size offends; the kinds are additive.
4. **"Go to the Rota" has nowhere to land yet** (210). *Planner: hide it until 210; a button that opens a placeholder is a dead end. 210 adds it back.*
5. **`createdAt` needs `now`, which `Deps` lacks** (`apple/core/setup.ts:37`). 207's import module adds it for `revisionDate`; if 207 has merged, reuse its shape rather than adding a second spelling of the same member.
6. **The unfillable dialog's reasons are the engine's English messages** (`requests.ts:42`), verbatim through the core — the limitation 206y step 18(iv) records for core-produced words, held until the Arabic plan (DECISIONS §26). 207's planner note 3 says the same of its warnings.
7. **Invalid dates on Apple.** A `DatePicker` cannot produce one; they arrive in backups and imports, and the web's rule (list, badge, never engine, never crash) is enforced by `monthInput` in the core (`selectors.ts:52`) and by `inputsView`'s invalid flags. The UI tests seed the store's raw JSON directly, as 205's store tests do, to see them.
8. **The entitlement and cap refusals are quiet in the record.** `setLeaveEntitlement` and `setRequestCap` change nothing on refused text; the *fields* show the inline error (206y step 16's pattern, and the web's cap draft). The ops return the refusal so the Swift field can show it; only the golden pins that the record did not move.
9. **`todayISO`'s local-clock getters are the one sanctioned local read** (`months.ts:43`). On Apple the equivalent is `SetupClock.today()`, and `deps.today` carries it; nothing in the core ever calls `new Date()` without an injected anchor except `createdAt`'s `now`, which is an instant by design.
10. **206y's steps 14–17 were unimplemented when this was drafted** (worktree `plan-206y`, commits through step 12 only). Step 3's mirror is written from 206y's plan text; where its merged code words a behaviour differently — the abort notice's wording, which actions disable — the merged component wins, and the report should say so.

## Binding staffing contract from 215b (2026-10-12)

This text update coordinates with the separate plan-209 builder; no 209 source is implemented by 215b. Inherit the shared `dayOffUnfillable` / `newlyUnfillableSlots` count-aware comparison: each Slot's effective weekday/weekend/Holiday demand versus remaining distinct non-Hard-blocked eligible candidates. Warn if approving increases its lower bound of missing places, including count 2 with one candidate still available. Preserve count-one status policy and §51's injected validator, stale-request refusal and final cap recheck. This is a Slot-local capacity warning, not proof of joint feasibility, and runs no extra solve. Swift renders the returned names/reasons, never recomputes capacity. Add an inputs parity-golden step for count 2 / one remaining candidate; count-one goldens remain frozen.


## Plan 218b contract note (2026-10-13)

Schema 5 carries optional department session-hour defaults and Doctor contractedFraction (FTE). Monthly inputs and import review use the shared engine/setup validation through the core. FTE is in (0,1], absent means 1; session defaults are finite numbers in [0,24], absent means 0. Refuse malformed drafts without a write or id allocation. Sessions contribute no hours on Leave, approved Day-off or Holiday (G1). Do not compute hours or fair shares in Swift; returned fairness hours and targetHours remain display data. Doctor import accepts the optional fte/contractedFraction header through the shared model/apply; a missing column preserves existing bytes. This note does not implement another plan's screens or schema migration.
