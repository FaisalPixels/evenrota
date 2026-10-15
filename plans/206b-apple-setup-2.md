# Plan 206b: Apple setup, part 2 (Slots and Call Hours, Rules, Opening Balance) and the set-up checks

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206b-apple-setup-2`, from `phase-2` **after both 206 and 206y have merged** (read the `plan-206` worktree for the patterns; the merged 206 is the base, its Swift is the finished one). **It runs on the owner's Mac** (§28). One simulator at a time, all shut down at the end.
>
> **Drift check:**
> ```
> test -f apple/core/setup.ts && test -f apple/scripts/make-setup-goldens.mts && \
> grep -q "Number.isFinite(parsed) ? Math.max(0, parsed) : 0" apps/web/src/features/setup/ops.ts && \
> grep -q "error: 'times'" apps/web/src/features/setup/ops.ts && grep -q "pinned: m.pinned.filter" apps/web/src/features/setup/ops.ts && \
> grep -q "pendingKinds" apps/web/src/state/types.ts && \
> grep -q "case .slots, .rules, .opening" apple/Evenrota/Setup/SetupScreen.swift && \
> ! grep -q "'upsertSlot'" apple/core/setup.ts && echo OK
> ```
> Assertions 3–6 are 206y's merged shape; 1, 2 and 7 are 206's; the last is this plan's own precondition, that the kinds are not exposed yet. If a check fails only because 206y's builder spelled a line differently, read the operation and confirm the *behaviour* (`setOpeningTotal` never stores `NaN` or a negative, `slotFromForm` rejects a start that is not `HH:MM`, `removeSlot` strips the Slot's Calls from every month's `draft` and `pinned` and never from `revisions` or `history`, `patchAcademicDay` returns the record unchanged while the Academic Day is off, `pendingKinds` on `MonthRecord`), then STOP to the planner with the actual text.

## Why

Brief §3.4 item 4 and §44: the setup wizard's remaining steps, with every edit going through the **shared pure operations** from plan 206w (`apps/web/src/features/setup/ops.ts`) called through the Apple core, exactly as plan 206 did for steps 1–3. Swift collects input and shows results; it never builds department JSON itself (ADR 0002). Spec §2 steps 4–5 and the Opening Balance paragraph fix the product; spec §3 (Slots, Grades per Slot, Call Hours, weekday runs, Balance groups, Weekend Block and Night Float) and §4 (the three strengths plus Off, weights, and the source notes) describe the data.

This plan covers wizard steps 4–6 and the set-up checks:

- **step 4, Slots and Call Hours** — the template menu, the Slot list with its order and badges, the Slot form (name, Grades, weekday/weekend/holiday hours with start and length, weekday runs, Balance group, Weekend Block, Night Float, Counts as a Call), and the **Academic Day** card the web shows inside the same step;
- **step 5, Rules** — the grouped editor with Hard / Strict / Soft / Off, weights, the per-rule parameters and the Preset source notes, and Reset to Preset;
- **step 6, the Opening Balance** — the first month, the required last days of the previous month, the optional year-to-date totals and last year's Holidays, and Skip for now;
- **the set-up checks**, which the web renders on **every** step, so this plan also adds the card to the six steps plan 206 built.

Known interactions, all of which 206b must survive:

- **Plan 206y (must be merged first).** `removeSlot` now also strips the Slot's Calls from every month's `draft` and `pinned`, so removing a Slot can change a month that already has Calls; `slotFromForm` returns a new `error: 'times'` with `badTimes`, alongside `error: 'hours'` with `badHours`; `setOpeningTotal` stores `0` for anything unreadable, never `NaN`; `patchAcademicDay` is a no-op while the Academic Day is off, so the Academic Day form may patch, tick and untick safely; `MonthRecord` gains the optional `pendingKinds`, which `removeSlot`'s months rewrite must carry through untouched.
- **206y §18(iv) is deferred**: the template Slot names come from `t()` *inside* `ops.ts`, and the core's catalogue is English, so `templateSlots()`'s names are English on every device. This plan exposes them as the core returns them and records the limitation; the locale-free constants are the Arabic plan's job (DECISIONS §26).
- **Plan 206 owns the files this plan extends**: `apple/core/setup.ts`, `apple/core/protocol.ts`, `apple/Evenrota/Engine/EngineMessages.swift`, `apple/Evenrota/Setup/{SetupCore,SetupScreen,SetupControls}.swift`, `apple/scripts/make-setup-goldens.mts` and `apple/EvenrotaTests/SetupParityTests.swift`. Extend them; do not fork them.

## Steps

### Step 1: the core gains the operations steps 4–6 use, and the goldens cover them

1. **Twenty-one new record-op kinds** in `apple/core/setup.ts`, added to `RECORD_OPS` and therefore to `SETUP_KINDS` and to Swift's `EngineKind` (`apple/Evenrota/Engine/EngineMessages.swift`), each with the same `{ state, departmentId, input, deps }` shape and the same `{ value, idsUsed }` reply as plan 206's sixteen. Every one of them exists in `apps/web/src/features/setup/ops.ts`; none is new TypeScript:

   | Kind | `ops.ts` function | `input` |
   |---|---|---|
   | `addTemplateSlots` | `addTemplateSlots` | `{ templateId }`, one of `consultant` \| `senior` \| `junior-balanced` \| `night-float`; an unknown id changes nothing |
   | `moveSlot` | `moveSlot` | `{ index, delta }`, delta `-1` or `1` |
   | `upsertSlot` | `upsertSlot` | `{ slot }`, raw Slot JSON from `slotFromForm` |
   | `removeSlot` | `removeSlot` | `{ slotId }` |
   | `setAcademicDayEnabled` | `setAcademicDayEnabled` | `{ on }` |
   | `patchAcademicDay` | `patchAcademicDay` | `{ change }`, a partial `AcademicDay`; a JSON `null` member means the key is omitted |
   | `setAcademicGradeReleased` | `setAcademicGradeReleased` | `{ gradeId, on }` |
   | `addAcademicDoctor` | `addAcademicDoctor` | `{ list: 'alsoReleased' \| 'notReleased', doctorId }` |
   | `removeAcademicDoctor` | `removeAcademicDoctor` | `{ list, doctorId }` |
   | `patchRule` | `patchRule` | `{ id, change }`, a partial of that rule's settings; `null` members omit keys |
   | `setRuleGradeLimit` | `setRuleGradeLimit` | `{ rule: 'maxCallsPerMonth' \| 'maxWeekendsPerMonth', gradeId, value }`, `value` a number or `null` to clear |
   | `setTrainingLevelLimit` | `setTrainingLevelLimit` | `{ key, value }`, `key` `"1"`–`"5"` |
   | `setClinicPostCallPart` | `setClinicPostCallPart` | `{ part: 'am' \| 'pm', on }` |
   | `resetRulesToPreset` | `resetRulesToPreset` | `{}` |
   | `ensureFirstMonth` | `ensureFirstMonth` | `{}` — the one kind that needs `deps.today` and no id |
   | `setFirstMonth` | `setFirstMonth` | `{ month }`, `"YYYY-MM"` or `null` |
   | `setOpeningCell` | `setOpeningCell` | `{ date, slotId, doctorId }`, `doctorId` `""` clears the cell and leaves the skip flag as it was |
   | `setOpeningTotal` | `setOpeningTotal` | `{ doctorId, field: 'total' \| 'weekend' \| 'holiday', raw }`, `raw` the text as typed |
   | `setHolidayWorked` | `setHolidayWorked` | `{ holidayName, doctorId, on }` |
   | `skipOpeningBalance` | `skipOpeningBalance` | `{}` |
   | `completeSetup` | `completeSetup` | `{}` |

   `ops.setRule` is deliberately **not** exposed: its only callers are inside `ops.ts` (`patchRule`, `setRuleGradeLimit`, `setTrainingLevelLimit`) and the unit tests, so each of those three has its own kind instead.

2. **Seven new helper kinds**, mirroring `doctorFromForm` and `setupView`:

   | Kind | Function | In / out |
   |---|---|---|
   | `slotFromForm` | `ops.slotFromForm` | in `{ state, departmentId, slotId }` (`slotId` null for a new Slot, resolved inside the core as `doctorFromForm` resolves `initial`) plus the `SlotFormInput` fields; out `{ ok: true, slot }` or `{ ok: false, error }` with `badHours` or `badTimes` |
   | `gradeSelection` | `ops.gradeSelection` | in `{ grades, selected, gradeId, on }`; out the `Id[]` in department Grade order, or `null` when it is exactly the resident Grades |
   | `templateSlots` | `ops.templateSlots` | in `{}`; out `[{ id, name }]` — the menu's four entries, names as the core's `t()` writes them (see §18(iv)) |
   | `callHoursEnd` | `callHours.endTime` | in `{ start, hours }`; out `{ time, nextDay }` — the web's `callHours.ts` arithmetic, kept in one language |
   | `createsPostCallDay` | `callHours.createsPostCallDay` | in `{ start, hours }`; out a bool |
   | `rulesCatalog` | `RULES` from `@rota/engine` | in `{}`; out `[{ id, title, description, structural }]` for the seventeen configurable rules. The two rows with no `RULES` entry — `fairness` and `maxContinuousHours` — keep their titles and descriptions in the String Catalog on Apple, as the web keeps them in `en.ts` |
   | `openingBalanceView` | a new aggregate over `openingBalance.ts`, `state/selectors.ts` (`latestCalls`, `monthInput`) and the record | in `{ state, departmentId }`; out `{ firstMonth, dates, previousMonth, imported, importedCalls, slots, totalsDoctors, holidayNames, carryOver, trainingYearStart, resolved, skipped, cells, totals, holidaysWorked }`, where `dates` is `lastDaysBefore(firstMonth)`, `slots[i].doctorIds` is the step's `eligible(slot.gradeIds)`, `totalsDoctors` the doctors any Slot is open to, `cells` the typed Calls on those dates, `totals` the saved `openingTotals`, and `holidaysWorked` the `holidayHistory` rows |

   `setup.ts` imports only types from `@rota/engine` today; add the value import `checkDepartment`.

3. **`setupView` grows one member**, so the checks card needs no second call and stays in step with every autosave: `checkProblems`, which is `checkDepartment(dept).map((p) => readable(p, names))` — the web's `SetupChecks` exactly, with the id-to-name map built inside the core so `readable()`'s substitutions stay in one language. The rules catalogue is fetched once through `rulesCatalog` and cached on the Swift side; the reset dialog's Preset name comes from `SetupWords.preset`, which the catalogue already spells the way the engine's `Preset.name` does.

4. **Parity goldens.** `apple/scripts/make-setup-goldens.mts` gains a `Step` case per new op and an `apply()` branch each, in the script's existing style (deterministic `id-N` ids from the counter, the fixed `TODAY`, `updateRecord` as the store's). Cover, with invented data:
   - `addTemplateSlots` for all four templates, including `junior-balanced` (two Slots, two ids) and an unknown id;
   - `saveSlot` for a new Slot and a re-edit of an existing one that empties every optional key (weekend and holiday hours off, all weekdays ticked, no Balance group, no Weekend Block, no Night Float, `countsAsCall` back to its default), plus the three refusals (`nameRequired`, `nameTaken`, `gradesRequired`), an `hours` refusal and — 206y's new one — a `times` refusal with a start of `25:00` and one of `9:5`;
   - `moveSlot` past both ends, `upsertSlot`, and `removeSlot` on a Slot that appears in a doctor's Exception **and** in a month's `draft` and `pinned`, with a Call of the same Slot in `history` and in a `revisions` entry that must survive untouched;
   - the Academic Day off, on, patched (weekday, start, end, `noCallDayBefore` on and off), every Grade unticked and reticked, both doctor lists added to and emptied, and a patch attempted while it is off (206y's no-op);
   - `patchRule` on a strength, a weight, a parameter and a `null` member, `setRuleGradeLimit` set and cleared, `setTrainingLevelLimit` set and cleared, `setClinicPostCallPart` both parts both ways, and `resetRulesToPreset`;
   - `setFirstMonth` set and cleared, `ensureFirstMonth` on a record with none, `setOpeningCell` filled and cleared across the whole window, `setOpeningTotal` with `''`, `0`, a negative, a huge number and 206y's unreadable text, `setHolidayWorked` both ways, `skipOpeningBalance`, and `completeSetup`;
   - the three 206y step-1 paths plan 206's script never reaches (the planner's 206 review): a doctor import naming the same person twice in one file, once in Arabic and once in English sharing a `nameKey` (the later row unticked with `duplicateInFile`); a resident with a `trainingLevel` re-saved as a non-resident (the key absent from the JSON); and `addUnit` after deleting "Unit 2" of three (the new Unit is "Unit 2" again);
   - each step also records `checks`, the `checkProblems` for the state after it, so `readable()`'s id-to-name substitution is proven, not just the bytes.

   `SetupParityTests.swift` mirrors every case through `SetupCore` and asserts the AppState after each step is byte-identical to the golden, the ids used match, and `setupView(...).checkProblems` matches the step's `checks`. Keep `--check` green.

   Id discipline: `slotFromForm` peeks one id for a new Slot and none for an edit; `addTemplateSlots` peeks two, the most any template makes, and the core commits only what it used, as it does today.

### Step 2: Slots and Call Hours (step 4)

Mirror `apps/web/src/features/setup/SlotsStep.tsx`, `SlotForm.tsx` and `AcademicDayForm.tsx`. `DepartmentSnapshot` gains the read-only fields these screens read — a full `Slot` (`gradeIds`, `hours` with optional `weekend` and `holiday`, `weekdays`, `balanceGroup`, `weekendBlock`, `nightFloat` with `blockLength`, `restDaysBefore`, `restDaysAfter` and `releasedFromDayWork`, `countsAsCall`), the `academicDay`, and the `rules` the step and step 5 read. Nothing there is ever written back.

1. **The Slots card.** Heading, the "Start from a template" menu (a `Menu` where the web has a `<details>`), "Add Slot", the table (Name with the Weekend Block, Night Float and Balance group badges, Grade with the web's `fallback: …` reading, Call Hours, Runs on, Actions), move up and down, Edit, Delete, and the order note. "No Slots yet" when there are none. Rows are ordered by the Slot's position; `moveSlot` is the only reorder.
   - **Call Hours** in a row is the web's `hoursText`: the weekday reading, then weekend and holiday only when they differ, joined by " / ". Build each reading from `callHoursEnd` and the catalogue (`%1$@–%2$@ next day (%3$lld h)`), so the arithmetic stays in TypeScript and the words in the String Catalog.
   - **Runs on** is "Every day" or the short weekday names, as `runsOnText` has it.
   - **Delete** confirms with the web's `setup.slots.remove.*` words, which mention the Exceptions; the removal itself is `removeSlot`, which 206y widened to the working Calls.
2. **The Slot form** (a sheet), from `SlotForm.tsx`: name (inline `nameRequired` and `nameTaken`); the ordered Grade list with move, remove and add, where the first Grade is preferred and the rest read as "fallback: …"; Call Hours with the weekday group, the "Different at weekends" and "Different on Holidays" toggles and their groups, each showing the reading `describeHours` produces and "Creates a Post-call Day" / "No Post-call Day", the `overLimit` warning when a group exceeds `rules.maxContinuousHours.hours`, and the inline errors `hours.required` and — 206y's — `time.invalid`; Runs on (`WeekdayChips`, sorted, the web's hint); Balance group with the other Slots' groups as suggestions; Weekend Block and its hint; Night Float with Block length, rest days before and after, and Released from day work, where ticking Night Float clears Counts as a Call; Counts as a Call and its hint. Every field seeds from the Slot being edited, and the save is `slotFromForm` then `upsertSlot`, exactly as `SlotForm.save` and `saveSlot` do it. Nothing is saved while the sheet is open.
3. **The Academic Day card**, from `AcademicDayForm.tsx`, below the Slots card on the same step: the heading and toggle, the definition and holiday notes, then, only while on, the weekday picker, start and end, the released Grades checkboxes, the two doctor lists ("Also released" and "Not released") with pick, add and remove, and the "Family Medicine style" checkbox. Every edit is one operation — `setAcademicDayEnabled`, `patchAcademicDay`, `setAcademicGradeReleased`, `addAcademicDoctor`, `removeAcademicDoctor` — and the card has no Save button, as on the web.

### Step 3: Rules, the Opening Balance and the set-up checks (steps 5 and 6)

1. **Rules**, from `RulesStep.tsx`: the same five groups (Protected time, Rest and spacing, Monthly limits, Night Float and blocks, Fairness and wishes) in the same order, one row per rule, structural rules never appearing, each row with its title, description and source note (the "Unconfirmed" badge on a source that begins "Unconfirmed" or "Reported"), a Strength picker — Hard, Strict, Soft, Off, except fairness, which offers only Soft and Off — with the matching `strengthExplain` line under it, a Weight field for the weighed rules with its note, and the row's parameters: `callGap.minDays`, `minRest.hours`, `spacing.preferredGapDays`, `weeklyHours.maxAverage` and `windowDays`, `maxCallsPerMonth`'s default plus one optional field per Grade plus the five Training Levels, `maxWeekendsPerMonth`'s default and per Grade, `orDay`'s and `clinicPostCall`'s Grade checkboxes, `clinicPostCall`'s morning and afternoon parts, `fairness`'s carry-over and three weights, and `maxContinuousHours.hours` with its note. Every edit is `patchRule`, `setRuleGradeLimit`, `setTrainingLevelLimit` or `setClinicPostCallPart`; Reset rules to Preset confirms with the web's words and runs `resetRulesToPreset`. The Saudi callout shows for the `saudi-scfhs` preset while `academicPostCall` is Strict, and links to its row. The Grade checkbox lists are computed by `gradeSelection`, so the "exactly the resident Grades means the key is omitted" rule stays in TypeScript.
2. **The Opening Balance**, from `OpeningBalanceStep.tsx`, all of it read from `openingBalanceView` and written through the operations:
   - the first month (a month-and-year picker; a fresh record gets today's month through `ensureFirstMonth`, and a cleared field stays cleared — 206y step 9);
   - the previous month's last days, required: a date row per day and a Slot column per Slot, each cell a doctor picker from that Slot's eligible doctors, `setOpeningCell` on change; when the previous month was imported, the read-only table the web shows instead;
   - the year-to-date totals, one row per doctor any Slot is open to and three fields, `setOpeningTotal` as typed, with the carry-over badge and the Training Year hint from `trainingYearStart`;
   - last year's Holidays, one group per named Holiday with a checkbox per doctor, `setHolidayWorked`;
   - the skipped warning, "Skip for now" (`skipOpeningBalance`) and "Finish setup" (`completeSetup`, then back to the step list — the web navigates to `/inputs/<firstMonth>`, which has no Apple screen yet).
   The numbers go through `NumberText.digits`, as every other numeric field on the setup screens does.
3. **The set-up checks**, from `SetupChecks.tsx`: one card, on all six steps, below the Back and Next row. `setupView.checkProblems` gives the messages already made readable; the card shows the shield and "No problems found" when there are none, otherwise the warning triangle, the count and one bullet per problem. The web's comment holds: two problems can read identically once ids become names, so the list is keyed by index. This touches `SetupScreen.swift`'s `SetupStepContent`, which plan 206 wrote for steps 1–3, and removes the `.setupStepLater` placeholder from steps 4–6.

### Step 4: tests and gates

- **Unit:**
  - every new core operation, and `openingBalanceView`'s derived members against the web's own helpers;
  - the parity goldens, extended as step 1.4 — byte-identical Apple against Node after every step, ids used matching;
  - `rulesCatalog` and `gradeSelection` against `RULES` and the web's own results;
  - **gate a:** remove every removable thing — every Slot (one of them holding Calls in a month's `draft` and `pinned`, one of them named in a doctor's Exception), the Academic Day and both its doctor lists, every optional rule limit, the first month and every totals field — then re-edit one existing Slot emptying every optional key, save, reload from a new store and compare the document exactly;
  - **gate b:** Arabic Slot names, Arabic Balance groups and Arabic holiday names through the forms, and both Arabic digit families through the Slot hours fields and the Opening Balance totals;
  - **gate c:** the Opening Balance window and `ensureFirstMonth` under New York and Riyadh — inject the clock as `SetupParityTests` does, or set the simulator's time zone.
- **UI:**
  - create a department from the sample and walk steps 4–6: add a template Slot, save a Slot, refuse a bad start time, move and remove a Slot, turn the Academic Day on and patch it, change a rule's strength and weight, clear a Grade limit, fill an Opening Balance cell and a total, finish setup;
  - the checks card on a department the engine complains about, and on a clean one;
  - the accessibility audit on every new screen, in light mode, dark mode and AX5;
  - RTL mirroring;
  - iPad landscape geometry, as in 205.
- **Gates g–l:** as in plans 204 and 205, on all four device and OS pairs.

## Done criteria

- The parity goldens are byte-identical, Apple against Node, for the whole script including steps 4–6, and `make-setup-goldens.mts --check` is green.
- Steps 4–6 and the set-up checks are complete, autosaving, and pass gates a–l.
- `test.sh` passes on all four pairs, with 0 warnings.
- Engine, web and design source are unchanged (206w and 206y already hold the shared operations).
- Steps 1–3 are unchanged except for the checks card, and plan 206's tests still pass untouched.
- **Mutation:** break one operation's input mapping in Swift — drop `gradeIds` from the Slot form's JSON, or send `weekendDifferent` as always true. The parity golden fails.

## STOP conditions

- An operation steps 4–6 need is missing from `ops.ts` after 206y. Ask the planner; do not write it in Swift.
- Plan 206y has not merged, or its operations behave differently from its plan.
- The `templateSlots()` names being English on every device (206y §18(iv)) is not acceptable for this release.
- Byte-identical parity cannot be reached.

## Planner notes

What I was unsure about, with the file each doubt comes from.

1. **`templateSlots()` names are English on Apple.** `ops.templateSlots()` calls `t('setup.template.*')`, and the core bundle includes only `i18n/en.ts` (plan 204's esbuild metafile: `i18n/en.ts` is pulled in by `parse.ts`'s `t()`), so the core has no Arabic catalogue. I chose to expose the function and show what it returns, because the ids and the ordering are what matter for parity and 206y §18(iv) already defers the fix. If you would rather Apple owned those four menu labels, the alternative is a `templateSlots` kind returning only the ids and the catalogue owning the names — which then risks the two lists drifting apart.
2. **`describeHours` is not exposed.** It returns a finished English sentence ("07:00–07:00 next day (24 h)"), and the executor prompt requires every user-facing string on Apple to go through the String Catalog. I split it into `callHoursEnd` (structured) plus a catalogued format string, so the arithmetic is still one language and the words are localisable. This is the one place the plan does not call a web function verbatim. `callHours.ts:28` is the function; `SlotForm.tsx:66` and `SlotsStep.tsx:44` are its two uses.
3. **`setupView` gained `checkProblems` rather than a separate `setupChecks` kind.** The web renders `<SetupChecks dept={dept} />` on every step and it re-renders on every state change (`SetupWizard.tsx:134`), and `SetupScreen.swift` already re-reads `setupView` once per document change, so one call keeps the card in step with autosave at no extra cost. The alternative — keeping the already-exposed `readable` kind and building the id-to-name map in Swift — was rejected because it would rebuild the map the web builds inside `SetupChecks.tsx:13` and split `readable()`'s inputs across two languages. `readable` has no other web caller.
4. **`openingBalanceView` is a new aggregate.** `OpeningBalanceStep.tsx` derives nine things from the record on every render (`lastDaysBefore`, `monthOf`, `latestCalls`, `eligible`, the totals doctor set, the holiday names, `openingBalanceResolved`, `carryOver`, `trainingYearStart`), and `openingBalanceResolved` (`openingBalance.ts:31`) needs `monthInput` from `state/selectors.ts`. Folding all of it into one helper keeps Swift out of that arithmetic and keeps the snapshot small; the cost is that `state/selectors.ts` (and, through it, `lib/validDates.ts` — which imports only from `@rota/engine`) now enters the core bundle. I verified that import chain has no DOM dependency, but I did not measure the bundle growth.
5. **The snapshot grows `Slot`, `academicDay` and `rules`.** Today `DepartmentSnapshot.Slot` holds only `id` and `name` (`DepartmentSnapshot.swift`), so steps 4–6 could not read a Slot's hours at all. The rules editor needs the whole `RuleSettings` shape, including each rule's `source` for the "Unconfirmed" badge. I kept `history`, `openingTotals` and `holidayHistory` out of the snapshot by putting them in `openingBalanceView` instead, which is a judgement call: it makes the view bigger but leaves the snapshot to the department's own shape.
6. **"Finish setup" has nowhere to go.** The web navigates to `/inputs/<firstMonth>` (`OpeningBalanceStep.tsx:244`); Monthly Inputs is plan 209. I wrote "runs `completeSetup`, then back to the step list". If you want it to land on the section root or the Home tab instead, say so.
7. **The first-month picker has no web equivalent widget.** The web uses `<input type="month">` (`OpeningBalanceStep.tsx:93`), which constrains nothing. I specified a month-and-year wheel pair built from the catalogue; the exact control is the builder's, as long as it can express "cleared" (206y step 9).
8. **The g–l and a–c evidence is written as 204 and 205 wrote it**, with the same four pairs (`iPhone SE (3rd generation)@26.0`, `iPhone 17 Pro Max@27.0`, `iPad Air 11-inch (M3)@26.0`, `iPad Air 11-inch (M4)@27.0`), because `test.sh`'s default matrix is that and the iPad-on-iOS-26 substitution is DECISIONS §42/§43. Nothing new is claimed about it.
9. **One thing I could not check:** whether plan 206's builder lands `SetupScreen.swift`'s placeholder for steps 4–6 exactly as `case .slots, .rules, .opening:`. The drift check asserts that string; if 206 merged a different shape, adjust the check, not the plan.

## Planner rulings, follow-up round 4 (2026-10-12)

- **H1 (approves the round-3 proposal):** the strict audit helper may excuse a **Contrast** issue whose finite, positive-size frame crosses the top window edge, when all four hold: the frame starts above the window top and ends below it; its horizontal bounds lie within the window; a measured navigation bar overlaps that horizontal range and starts below the window top; and the frame ends at or above that navigation bar's top, so its whole visible part lies in the status-bar band. It is printed as `ignored (top edge)`. Everything else stays strict: any frame reaching into content below the navigation bar's top, any non-contrast issue, any non-finite frame. Add a regression that proves those three stay strict, and audit the same totals caption once it is scrolled fully into content. The planner checked the evidence (Pro Max 27.0, `Holiday Calls` at y −8.5…9.1, navigation bar from y 62): the visible sliver is status-bar background.
- **`.c2`:** first run the unchanged test on the merged source (it includes round 2's direct DocumentSession observation, a plausible cure for the stale Opening Balance render). Diagnose only if it still fails there.

### 216b built-contract addendum

206b's screens are built (ruling B). 216b adds all eight shift-rule rows and matching parameters, including the free-day-mode picker, plus both optional Slot overrides through `slotFromForm`. Row coverage compares the real Swift groups with the core catalogue. The two starting Presets appear at department creation with explicit non-compliance wording; notes come from the core. No rule enforcement or migration lives in Swift.
