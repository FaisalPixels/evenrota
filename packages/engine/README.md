# @rota/engine

The scheduling engine. It takes one department's setup and one month's inputs and returns the Rota, every rule it had to break, and why. It is pure TypeScript plus the HiGHS solver (WebAssembly), and has no UI. It runs in Node, and should run in a browser Web Worker (see [Running it in a browser](#running-it-in-a-browser)).

Words follow [CONTEXT.md](../../CONTEXT.md). Why it is an optimiser: [ADR 0001](../../docs/adr/0001-optimiser-engine-with-rule-tiers.md). What it must do: [docs/spec.md](../../docs/spec.md).

## Use

```ts
import { generate, validateRota, whatWouldItTake, saudiScfhsPreset } from '@rota/engine';

const result = await generate({ department, month: '2026-05', leaves, dayOffRequests, preferences, history });
result.calls;      // the month's Calls: { date, slotId, doctorId }
result.empty;      // one entry per short Slot-date, with its message and individual candidates
result.breaks;     // every broken rule: Hard (only from Pinned Calls), Strict and Soft, with a message
result.fairness;   // per doctor: Calls, weekends worked, Holiday Calls, fair-share target, per-Slot counts
result.status;     // 'optimal' | 'time-limit' | 'failed' ('failed' keeps the fixed Calls and the stage reports)
```

- **Staffing:** `Slot.count?: { weekday: number; weekend?: number; holiday?: number }`, default one everywhere. Every configured value must be a positive safe integer; malformed objects and zero refuse generation before LP construction. Holiday resolution is `holiday ?? weekend ?? weekday`, including weekday Holidays, matching Call Hours. Non-running dates have zero demand. Counts and hours override independently.
- **Calls are individual:** keep flat `Call[]`, with identity `(date, slotId, doctorId)` and one Call per person per date. `callsForSlotDate(calls, date, slotId)` returns every holder. Grade order gives alternatives for each place, not Grade quotas.
- **Shortages:** for effective counts above one, `empty` includes `required`, `assigned`, `missing`; legacy entries omit those keys. Sum `missingPlaces(entry)` (equivalently `missing ?? 1`) to count missing doctors. Known invalid-Grade/Leave holders occupy a place and retain their Hard breaks; unknown doctors cannot supply coverage.
- **Team Pins and history:** distinct fixed Calls survive, partial Pins fill only the residual, excess Pins remain and receive Hard breaks. Earlier partial-regeneration dates remain unchanged. Weekend/Night Float consistency compares membership per doctor; varying team sizes can cause membership costs or Hard-consistency shortages. Rest and limits still apply to each Call.
- **Fairness:** filled places contribute once; Weekend Block demand estimates use maximum running demand less distinct continuing historical holders. Doctor weekends remain distinct weekends. Balance remains equal Calls across Slots, independent of demand.
- **Duty hours:** `Department.sessionHours?: { orDay?, opdAm?, opdPm?, academicDay? }` sets one length in hours per session kind; an unset kind is 0 h, never a hidden default. `sessionHoursOf(ctx, doctorId, date)` sums the sessions the doctor has that date (own or Attachment-inherited OR Day and OPD parts, Academic Day release); nothing accrues on Leave, an approved Day-off Request or a Holiday. The average-hours rule (`maxAverage × windowDays / 7`, unchanged) and rolling hours both price Call plus session hours through the same helper, with optimiser/validator parity; a window broken by sessions alone is charged exactly when the doctor holds a Call. `sessionHoursProblem` and `contractedFractionProblem` refuse bad values at setup.
- **FTE:** `Doctor.contractedFraction?` in (0, 1]; absent or explicit 1 is the identical full-time path (`fteFactor`). The fraction multiplies the availability weights in `fairnessPlan` for every measure, composed with the reduced-limit factor; prior counts, the Opening Balance "larger of the two", earlier weekends, time in Grade and the group's demand are never scaled. Once a department sets any session length, `fairness` rows also carry `hours` (this month's Call plus session hours) and `targetHours` (the doctor's share of the group's duty hours, one decimal); without session lengths the rows stay legacy, byte-identical to before.
- **Helpers:** `staffingCountProblem`, `slotStaffingCount`, `callsForSlotDate`, `missingPlaces` are pure and have no UI/i18n dependency. Setup/schema rollout is plan 215b; this checkpoint only enables the engine contract.
- **`validateRota({ department, month, calls, … })`** checks a Rota that was edited by hand. It uses the same rules and produces the same messages.
- **`whatWouldItTake(input, currentCalls, date, slotId)`** reports what fully staffing an empty or partial Slot would cost: extra Strict breaks and new or increased shortages elsewhere (`additionalMissing` on multi-count increases). Individual candidates are alternatives, not a guarantee they can all be chosen together. Fully staffed multi-count targets return a no-change result. When filling it is impossible, it names the Hard rule stopping each candidate.
- **Pinned Calls:** pass `pinned: Call[]`. They are kept even when they break a rule, and the break is reported.
- **Partial regeneration:** pass `keep: currentDraftCalls` and `regenerateFrom: '2026-05-15'`. Dates before that are left exactly as they were.
- **Following-month Hard boundary:** optionally pass `followingMonth: { month, calls }` with the authoritative Calls for the immediate next month (latest Published Revision, otherwise Draft). They are fixed context, not next-month demand or output; generated Calls cannot introduce new Hard breaks into them. Existing next-month Hard breaks are tolerated. If Pinned or kept Calls cause a new Hard break, generation returns `status: 'failed'` and `followingMonthRefusal.message` names the rule and Calls.
- **Variety:** `options.seed` produces a different Rota that is equally good. Leave it out to get the same result every run.
- **`failed`:** no Rota could be produced — a solving stage errored or was infeasible with no earlier solution to fall back on. The result keeps the fixed (Pinned or kept) Calls, the stage reports so far, and a warning saying why. A genuine time limit that still has a solution in hand stays `time-limit`, never `failed`.

## How it decides

`generate` solves three times, and each stage locks in the result of the one before:

1. **cover:** leave as few requested places uncovered as possible; one bounded integer shortage variable per multi-count cell, binary for count one.
2. **strict:** keeping that, break as few Strict rules as possible. The rule weights decide which gives way first. The OR Day rule has the highest weight and clinic Post-call the lowest.
3. **soft:** keeping both, optimise fairness and the Soft rules.

Hard rules are never variables. A Call that would break one is simply not a possible Call.

After solving, the **validator** re-checks the Rota from scratch. The Strict cost it finds must equal the optimiser's. If the two ever differ, the result carries an "Internal check failed" warning, and the tests fail.

## Shift-duty rules (216a)

Eight optional rules start Off: consecutive nights (cap 4, optional 46 h recovery), consecutive long shifts (cap 4, strictly over 10 h), consecutive working dates (cap 7), directional quick return (16 h), Post-call off, rolling hours (72 h in 168 h), free days (one in each 7 or four in each 28), and maximum shift length (the existing continuous-duty number). These inert values are editable department settings, not compliance standards. Off settings, including absent keys in older documents, emit no new LP rows or breaks. `ruleSetting` reads their defaults without migrating stored records.

Runs span Slots and count consecutive start dates. Overnight means `shift.postCallDate` exists. An optional Slot night cap narrows only runs confined to that Slot. Recovery starts at the last night, including a run of one: model rows subtract next-date overnight candidates, including fixed/history constants; validation checks the same run end. Free dates exclude both Calls and the previous night's recovery date. Continuous occupied-date variables separately dominate these facts, so overlapping occupancy counts once. All windows slide daily and include supplied history; enabled larger windows extend history reach beyond the unchanged default 42 days. Rolling windows must be whole numbers of days.

Counting Call pairs use the minimum of each Slot's override or inherited global gap. Q-call gap 3 with global 1 keeps two Q-calls three days apart while daily day shifts remain possible. Removing overrides restores inheritance. Hard caps can leave Slots empty; Strict caps give way only to coverage and are fixed before Soft preferences. The fifth-night tests exercise Hard with one doctor and Strict with an alternative doctor, so Soft Weekend Block weights cannot buy a fifth Strict night.

The Rules screen exposes these eight controls, including free-day mode. 216b exposes per-Slot form controls and starting Presets in web and Apple and coordinates schema 4. Old v1/v2 web backups and sparse stored departments generate without adding default keys; enabling a rule uses shared `patchRule` to write only that rule's settings. Candidate explanations include run/window overflow and run-ending recovery; `whatWouldItTake` reports resulting Strict costs or displaced Slots.

## Rule packs and reached-max recovery (222a)

`PACKS` contains four cited version-1 packs: `eu-wtd`, `eng-tcs`, `acgme-general` and the `acgme-em` overlay. They are settings based on the named sources, with explicit approximations, unconfirmed parameters and provisions the engine cannot model. There is no universal Saudi pack. Packs never apply automatically and do not certify a department's Rota.

```ts
import { rulePack, rulePackDiff, applyRulePackSettings } from '@rota/engine';

const pack = rulePack('eng-tcs', 1); // exact version; omit version for latest
const preview = rulePackDiff(department.rules, pack);
const nextRules = applyRulePackSettings(department.rules, pack);
```

Preview and apply are pure. Application returns rule settings, preserves the input, custom weights and unrelated keys, and writes only confirmed, unconditional parameters. Unconfirmed and conditional provisions stay in the diff for review. EM previews and applies its general base plus overlay together. Pack versions identify pack data; `published` identifies the source edition, and `effective` identifies the pack-data release dates. Once merged into phase-2 and shipped to users, an entry is immutable; a correction then requires a new version.

Long-shift and working-day settings accept optional `restHoursAfter`, absent by default. If enabled, recovery starts only after a consecutive start-date run that reached that rule's configured `max`, including supplied history. Next-date class membership continues the run. Editing max to five long shifts or eight days also changes when recovery starts. Nights retain recovery after any run, including one night.

The long/day model row is `x_a + x_b + Σ C_(d−k) − N_(d+1) ≤ max + s` for preceding dates k=1…max−1. Per-doctor/date Hard rows make each class sum zero or one; fixed/history terms fold into constants. Evaluation, validation and candidate explanations share the reached-max predicate. Night rows retain ruling E's bound 1 and omit the preceding-date terms. Removing recovery or leaving it Off emits no recovery rows or extra pair reach. No-pack complete-result, validation and LP bytes remain frozen.

This checkpoint adds engine APIs only. Pack selection/confirmation, stored provenance, web/Apple controls and the coordinated schema update remain plan 222b.

## Source map

| File | What it holds |
|---|---|
| `types.ts` | Every input and output type |
| `rules.ts` | The rule catalogue and default strengths and weights |
| `packs.ts` | Cited versioned pack data, exact/latest lookup and pure diff/apply |
| `presets.ts` | Presets, including Saudi (SCFHS), with the source of every value |
| `context.ts` | One department-month's facts: availability, OR Days via Attachments, shift times, weekends, Night Float Blocks |
| `evaluate.ts` | **The rule definitions**, shared by the optimiser, the validator and the explanations |
| `model.ts` | Turns the rules into the optimisation model |
| `fairness.ts` | Fair shares: bands around each doctor's share of their Grade's Calls, weekends worked and Holiday Calls |
| `generate.ts` | The three stages, Pinned Calls, partial regeneration and "what would it take" |
| `validate.ts` | Checks any Rota |
| `explain.ts` | Who else could have taken a Slot, and why they did not |
| `lp.ts`, `solver.ts` | A solver-neutral linear model, and the HiGHS adapter |
| `check.ts` | Set-up mistakes reported in plain words |

To add a rule:

1. Add its id to `RuleId`.
2. Add it to the `RULES` catalogue and to `defaultRuleSettings`.
3. Define it once in `evaluate.ts` (per Call or per pair of Calls), or in both `model.ts` and `validate.ts` for rules that count across a month.
4. Add a test in `test/rules.test.ts`.

## Checks

```bash
npm test                       # full suite, uses the real solver
npm run typecheck
npm run bench                  # 60 doctors × 8 Slots: ~4 s
npx tsx bench/compare-dmc.mts  # side by side with the first department's real April to June 2026 rotas (owner's machine only)
```

`test/fixtures/dmc-gs.ts` holds a full-size invented department modelled on a real one, with invented names (plan 017 F2; the private id to real-name mapping is git-ignored and must never be committed). The `dmc-gs` name is historical: never rename it casually, and never copy real data into it (see `CONTRIBUTING.md`). Its Calls and structure come from the real April to June 2026 rotas. Its OR Days, clinics, Call Hours and Training Levels are **placeholders** until the department supplies the real ones.

## Running it in a browser

HiGHS runs synchronously, so run `generate` inside a **Web Worker**, or the page will freeze while it solves. Pass a solver that can find the WebAssembly file:

```ts
import { createHighsSolver, generate } from '@rota/engine';
import wasmUrl from '@rota/highs-wasm/runtime?url'; // Vite

const solver = createHighsSolver({ locateFile: () => wasmUrl });
const result = await generate(input, solver);
```

Every input and output is plain JSON, so it passes through `postMessage` unchanged. Verified in Chromium and WebKit by `apps/web/e2e/engine.spec.ts`.

Requests through the web client (`apps/web/src/engine/client.ts`) time out instead of hanging: `generate` and `whatWouldItTake` get 3 × the stage time limit + 30 s (the stage limit defaults to 20 s, as here), everything else gets 30 s. A timeout rejects with `Error('timeout')` and the worker is terminated and replaced, exactly as on cancel; the UI shows `rota.generate.timeout` rather than hanging.

## Department shift codes and Slot Preferences (217a)

`Slot.code?: string` is identity only. `checkDepartment` refuses empty/untrimmed values, values outside 1-4 letters/digits, and department duplicates after case-folding and conversion of Arabic-Indic and Eastern Arabic-Indic digits. Missing code keys remain missing. A code alone changes no LP coefficient, complete solve result or validation byte; the frozen replay supports `--codes --check` without rewriting its expected bytes.

The existing `Preference` union also accepts `{doctorId, kind: 'want-slot' | 'avoid-slot', slotId, weight?}` (two discriminated members). Requests are month-wide. Avoid prices every matching Call; want prices one unmet-month shortage indicator, not each date and not an extra reward per Call. History never satisfies a want. Both inherit the Preferences rule's strength and weight and are inert when Off or absent. Strict and Soft model objectives agree with validator costs, including fixed Calls and doctors without available assignments. Candidate explanations name the department's Slot and optional code; a positive wish does not label a free candidate as breaking a rule.

The pure web/core sibling modules `import/rota/personGrid.ts`, `import/rota/codes.ts`, and `features/export/codesModel.ts` retain reviewed code conventions, a per-cell Call-set diff, and person-major export data. They use no DOM, store, clock or generated ids. No built-in token-to-duty mapping, solver setting, staffing count, date-major parser or name-grid renderer changes here. App controls and the coordinated schema bump are 217b.

## Shift starting Presets (216b)

`emergencyThreeByEightPreset()` seeds Morning 07:00/8 h, Evening 15:00/8 h and Night 23:00/8 h. `medicineTwelveHourPreset()` seeds Day 08:00/12 h and Night 20:00/12 h. Both copy Generic's weekend and Grades, use Call Gap 1, minimum rest 10 h, monthly limits 20/16 and weekend limit 8. All eight shift rules remain Off. These are editable starting points, not compliance standards or certification; the department sets every value. `Preset.slots` seeds new departments only. Slot override forms preserve absent fields and normalize inherited values to absence.

## Repeating cycles (219a)

A Slot may opt into `cycle: { anchorDate, onDays, offDays, phases?, fairnessUnit? }` alongside the unchanged Night Float option. Choose one: both together are refused. Positive whole on/off days must tile the full period into whole lines; 7/7 has two lines, Q4 is 1/3 with four. This is one Slot's rolling template, not a department-wide multi-Slot pattern.

An **On-segment** is a whole anchored calendar interval of `onDays` days. **Line** is its zero-based position in the repeated template. A doctor's **Start line** (`phases`) is a Hard eligibility pin; unphased doctors can cover any line. Weekday gaps omit Calls without shifting boundaries. A cycle does not restart on the first of a month.

`cycleBlock` (Strict, 300) preserves each doctor's membership throughout an on-segment, including staffing-count teams. `cycleRest` (Strict, 300) gives every segment holder the following `offDays` calendar dates free of every other Call anywhere in the department. A holder is any doctor who worked a running date in that segment, even when leave splits it or history is partial. `cycleRhythm` (Soft, 60) compares holder membership with the same line's preceding repetition. Each added or removed doctor is one unit; a replacement is two units. All three rules support Off, Soft, Strict and Hard. Cover precedes Strict continuity, which precedes Soft rhythm and fairness. Pinned Hard conflicts remain visible rather than silently dropping Pins.

History carries both rest and rhythm across months. With a cycle configured, lookback is at least `max(42, onDays + offDays)`; larger existing duty-rule windows still apply. Missing history remains unknown. Without cycles the original history, costs, model rows and frozen bytes stay unchanged. Cycles inherit ordinary Call/day-work semantics and never bypass enabled run caps or recovery. Setup names conflicting Hard/Strict run and rolling-hour caps; shorten the on-segment or explicitly change the cap's strength/limit.

`fairnessUnit: 'blocks'` counts a doctor once per held on-segment for **total** only, including historical segments. A block already counted in this Training Year is not counted again as it crosses into the month, also when carry-over is off. Expected total demand is scaled to staffed segments. Availability weights still multiply 218a's `fteFactor`; prior counts are never FTE-scaled. Weekend, holiday, `bySlot`, Call limits and duty hours retain their per-Call meanings. Omitted or explicit `'calls'` retains ordinary Call counting. Opening Balance entries remain per-Call numbers and are not reinterpreted as blocks; use entered history for block credit. App configuration and backup/schema changes belong to 219b.

Frozen replay entry points read `uptime` and follow planner ruling L (load at most 20, bounded 60-second polling and a single retry for solver non-optimality). They never rewrite a fixture or alter solver limits.

## Call types and home factors (220a)

Slots may store `presence: 'inHouse' | 'home'`, `tier: 'primary' | 'backup' | 'escalation'`, and an optional `primarySlotId` on backup/escalation Slots. Tolerant reads `slotPresence`, `slotTier` and `isHome` in `context.ts` interpret absent or unknown identity as in-house primary without changing JSON. Setup reports unknown values, dangling/self/non-primary targets and links on primary Slots. Grade chains remain the department's choice. Several backups may name one primary. Each Slot fills independently; the existing one-Call-per-doctor/date rule keeps simultaneous holders distinct, and an empty primary does not forbid a filled backup.

Seven rules accept an optional `homeFactor` in [0, 1], absent meaning 1. Under ruling V, **either side** being home multiplies the required hours for `minRest`, `noQuickReturn` and every run-recovery `restHoursAfter` (`maxConsecutiveNights`, `maxConsecutiveLongShifts`, `maxConsecutiveDays`). A break still costs one integer unit, including at Hard strength. Zero disables these rest thresholds for home-involving pairs; overlap remains separate. `pairWindowDays` stays unchanged. Night recovery starts after any run's last night; long-shift and working-day recovery require a run reaching max (222a R4). All three use the shared `runRecoveryConflict` predicate, so the model, validator and candidate explanations apply identical home scaling (N5). The two new recovery factors are engine fields; this checkpoint retains the five existing Rules inputs.

For `weeklyHours` and `rollingHours`, the per-date `MonthContext.callHours` scales only a home Call's availability hours. Both model and validator compose that contribution with 218a's unchanged `sessionHoursBetween`, which sums `sessionHoursOf`. Session hours stay full. The Rules step exposes the five optional factors, omits 1/cleared defaults from JSON, and refuses out-of-range drafts without writing.

Post-call off, Call Gap, all run caps, occupied dates, maximum shift length, staffing and the three fairness measures keep their existing meanings. `Call.callBackHours` is finite, non-negative actual-work data, bounded by that date's availability hours in validation. It changes no rule cost, break, LP bytes or fairness calculation. Forms, grid/export display, call-back editing and the coordinated schema bump are 220b, not this checkpoint. No factor value is a compliance standard.

The frozen `--calls --check` variant of `test/make-staffing-default-golden.mts` pins BASE complete results, validation and all three stage LP hashes. Its fractional factors are on Off rules; active fractional behavior is proved separately with threshold, hours and Strict-parity tests. Never regenerate a frozen fixture.


## Fairness measures (221a engine contract)

`rules.fairness` accepts optional `night`, `lateFinish`, `home`, `backup` prices and `burdenWeights: Record<string, number>`. Absent or zero means no Soft terms. Each positive price uses its own Grade share, with a floor/ceil band, summed deviations and the existing worst-deviation term. An unknown class weight prices nothing and produces a setup hint; an unpriced class is recorded without a target.

- **Night:** one counting Call with a Post-call Day. Day Calls count zero.
- **Late finish:** one counting Call whose end clock time is at or after `Department.lateFinishAfter` (`HH:MM`). An overnight Call ending the next morning compares that morning's clock time. Absent threshold counts zero, even with a price; malformed thresholds produce a setup problem.
- **Home / backup:** one counting Call with 220's home presence / backup or escalation tier. These are accounting identities, independent of rest/hours factors and recorded call-back hours.
- **Burden class:** `Slot.burdenClass` is an exact, case-sensitive free tag. Empty/whitespace-only is absent. Every counting Call contributes once to its class in `byBurden`, regardless of price. Tags never change cover, rest or paid hours.
- **Eligible exposure:** dates on which an active Doctor could fill a running counting Slot qualifying for that new measure. Leave, approved Day-off Requests, Holidays, blocked weekdays and incompatible cycle phases add no exposure. The weight is exposure multiplied by the existing reduced-limit factor and contracted fraction. Legacy total, holiday and default weekend denominators remain unchanged (F1).

For ten comparable nights, Doctor A / Doctor B / Doctor C with equal eligible exposure and contracted fractions 1 / 1 / 0.5 have share weights 1 / 1 / 0.5 and targets **4 / 4 / 2**. Counts and prior totals are never FTE-scaled. `availableDays` remains distinct from `eligibleExposure`; 221b will show contractual FTE and the eligible exposure alongside it, without redoing arithmetic in the UI.

`weekendUnit` selects one unit for the existing weekend price. Absent or `episodes` retains distinct weekend runs, counted in the month first worked. `days` counts distinct weekend start dates; `hours` sums full `shift().hours` on those dates, without a home/pay factor or handover addition. Day/hour shares use available weekend dates, as the contract specifies; demand and optimiser coefficients use the selected accounting unit. A continued weekend's day/hour Calls count in their actual month; episodes keep the earlier-month exclusion.

Carry-over counts each new measure/class from history in the Training Year and current Grade. Optional Opening Balance fields `night`, `lateFinish`, `home`, `backup`, `byBurden` default to zero. Through the supplied cut-off, each field takes the **larger of history and the Opening Balance, never their sum**; later Calls then add normally. Three-field legacy Opening Balances still generate identical legacy bytes. Cycle block fairness remains total-only, including its existing Opening Balance limitation.

Configured rows add counts, `priorNight`/`priorLateFinish`/`priorHome`/`priorBackup`, `priorByBurden`, and `eligibleExposure`. Positive prices also expose the corresponding `targetNight`/`targetLateFinish`/`targetHome`/`targetBackup` or `targetByBurden`, with nonnegative targets and full precision for floor/ceil bands. Legacy `targetTotal` retains its historical rounding. F5 configuration means **key presence**, including a price reset to zero: any new fairness key, threshold, Slot class key or extended Opening Balance key. Existing 220 identities alone keep the exact legacy row shape. Removing all 221 keys restores it.

Q1: named `holidayHistory` remains input to existing year-on-year Holiday equity and the later display. It adds no new priced credit and does not alter `priorHoliday`. Fairness counts, fatigue and remuneration remain separate. No UI or schema rollout is included in 221a.
