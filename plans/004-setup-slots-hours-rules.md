# Plan 004: A Scheduler can define the On-call Team's Slots, Call Hours, Academic Day and every rule's strength

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat PLANNED_AT..HEAD -- packages/engine/src/types.ts packages/engine/src/rules.ts packages/engine/src/presets.ts`
> Also confirm plan 003 landed: `test -f apps/web/src/features/setup/SetupWizard.tsx && test -f apps/web/src/features/setup/useDepartment.ts && echo OK`.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (wrong Call Hours silently change every Post-call Day)
- **Depends on**: plans/003-setup-department-people-sessions.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is finished (`@rota/engine`). Use the vocabulary in `CONTEXT.md` exactly. The spec is `docs/spec.md`.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `useDepartmentEditor()` from `apps/web/src/features/setup/useDepartment.ts` (`update(d => newDept)`), with no mutation.
- The wizard is `apps/web/src/features/setup/SetupWizard.tsx`, with steps chosen by `?step=`. This plan replaces the placeholders for `slots` and `rules`.

## Why this matters

**Slots and Call Hours define the On-call Team**, and through Call Hours they define every Post-call Day. That drives the OR-Day, clinic and Academic Day rules. **The rules editor** is where each department makes the product fit its own practice. The product is sold worldwide, so nothing may be hard-coded to one department.

The spec is explicit on several points:
- Each Slot lists its allowed Grades in order of preference.
- Call Hours can differ on weekdays, weekends and holidays.
- There are Weekend Blocks, Night Float and balance groups.
- Every rule has an editable strength (Hard, Strict, Soft) and weight.
- Every unconfirmed Preset value shows its source.

## Current state

- **Slot type.** Excerpt of `packages/engine/src/types.ts`:
  ```ts
  export interface CallHours { start: string /* "07:00" */; hours: number; }
  export interface NightFloatSettings {
    blockLength?: number; restDaysBefore?: number; restDaysAfter?: number /* default 2 */;
    releasedFromDayWork?: boolean /* default true: OR-Day and clinic rules skip Night Float nights */;
  }
  export interface Slot {
    id: Id; name: string;
    gradeIds: Id[];                     // allowed Grades, in order of preference; later ones are fallbacks (Soft penalty)
    hours: { weekday: CallHours; weekend?: CallHours; holiday?: CallHours };
    weekdays?: Weekday[];               // runs only on these days; default every day
    balanceGroup?: string;              // Slots sharing a group are balanced per doctor (e.g. Junior Ward vs Junior ER)
    weekendBlock?: boolean;             // prefer one person for every weekend day of a weekend
    nightFloat?: NightFloatSettings;    // fill in Blocks of consecutive nights
    countsAsCall?: boolean;             // default true, except Night Float Slots (default false)
  }
  export interface AcademicDay {
    weekday: Weekday; start: string; end: string; releasedGradeIds?: Id[];
    alsoReleased?: Id[]; notReleased?: Id[]; noCallDayBefore?: boolean /* Family Medicine style */;
  }
  export type Strength = 'hard' | 'strict' | 'soft' | 'off';
  export interface RuleSetting { strength: Strength; weight: number; source?: string; }
  export interface RuleSettings {
    orDay: RuleSetting & { gradeIds?: Id[] };
    academicDay: RuleSetting;
    academicPostCall: RuleSetting;
    callGap: RuleSetting & { minDays: number };
    maxCallsPerMonth: RuleSetting & { default?: number; byGrade?: Record<Id, number>; byTrainingLevel?: Record<string, number> };
    maxWeekendsPerMonth: RuleSetting & { default?: number; byGrade?: Record<Id, number> };
    minRest: RuleSetting & { hours: number };
    maxContinuousHours: { hours: number; source?: string };
    nightFloatBlock: RuleSetting;
    nightFloatRest: RuleSetting;
    clinicPostCall: RuleSetting & { parts: ClinicPart[]; gradeIds?: Id[] };
    fairness: { strength: 'soft' | 'off'; carryOver: boolean; total: number; weekend: number; holiday: number };
    balance: RuleSetting; preferences: RuleSetting; weekendBlock: RuleSetting; fallbackGrade: RuleSetting;
    holidayEquity: RuleSetting;
    weeklyHours: RuleSetting & { maxAverage: number; windowDays: number };
    spacing: RuleSetting & { preferredGapDays: number };
  }
  ```
- **The rule catalogue** (`packages/engine/src/rules.ts`) exports `RULES: Record<RuleId, { id, title, description, structural }>` and `defaultRuleSettings()`. Structural rules (`leave`, `dayOff`, `grade`, `excludedSlot`, `blockedWeekday`, `inactive`, `doubleBooked`, `overlap`, `slotNotRunning`, `uncovered`) are always Hard and **must not appear as editable**.
- **Strength semantics** (ADR 0001):
  - Hard: never broken.
  - Strict: broken only when a Slot would otherwise be empty. Weights order which gives way first: the lowest weight breaks first. Defaults: OR Day 1000, Academic 400, Night Float 300, minimum rest 300, Call Gap 200, monthly limits 150, clinic Post-call 10.
  - Soft: weighed against the others.
- **Post-call rule** (engine `context.ts`, `shift()`): a Call whose end time is **after midnight** creates a Post-call Day on the day it ends. A Call ending at exactly 24:00 does not. Call Hours for a date use `holiday` if the date is a Holiday and it is set, else `weekend` on weekend days, else `weekday`.
- **Saudi Preset sources** (`packages/engine/src/presets.ts`): each `source` string explains where the value came from. Several begin with `Unconfirmed` or `Reported`, e.g. `maxContinuousHours.source = 'Unconfirmed: 24 h + up to 6 h handover, attributed to a 2014 SCFHS duty-hours committee'`.
- **Recorded decision** (`docs/spec.md` §9): "Post-call on the Academic Day" cannot be avoided, because the night-before residents are always Post-call on the Academic Day. The Saudi Preset therefore ships it as **Soft**. The rules screen must still make strength changes easy, and the callout below explains it if a department sets it back to Strict.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/setup/SlotsStep.tsx`, `SlotForm.tsx`, `AcademicDayForm.tsx`, `RulesStep.tsx`, `callHours.ts`, and their tests (all new).
- `apps/web/src/features/setup/SetupWizard.tsx`: wire the two steps.
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/setup-slots-rules.spec.ts`

**Out of scope**: engine code; state types; People and Residents steps (plan 003) except reading Grades and Doctors; the Opening Balance (plan 006).

## Git workflow

Branch `advisor/004-setup-slots-rules` from HEAD. Commit per step, with an imperative summary and `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Call Hours helper (pure, tested first)

Create `features/setup/callHours.ts`:
- `describeHours(h: CallHours): string` → e.g. `"16:00–07:00 next day (15 h)"`, `"07:00–07:00 next day (24 h)"`, `"07:00–17:00 (10 h)"`.
- `createsPostCallDay(h: CallHours): boolean`. This must match the engine: end minute = start minute + hours × 60, and the result is true when it is **> 1440**.
- `endTime(h): { time: 'HH:MM'; nextDay: boolean }`.

`callHours.test.ts` checks:
- `07:00` + 24 → post-call true.
- `18:00` + 14 → true.
- `07:00` + 10 → false.
- `14:00` + 10 (ends at exactly midnight) → false.
- `21:00` + 10 → true.

**Verify**: `npm test -w @rota/web -- callHours` → all pass.

### Step 2: Slots step

`SlotsStep.tsx`:
- An ordered list of Slots. **Their order is the column order in the Rota grid, the PDF and Excel.** Up and down buttons reorder them (`dept.slots` order), plus Add, Edit and Remove. Removing a Slot also removes it from every Doctor's `exception.excludedSlotIds`, after confirmation.
- Each row shows: name, allowed Grades (the first bold, the rest as "fallback: …"), `describeHours` for weekday and, if different, weekend and holiday, the days it runs, and badges for Weekend Block, Night Float and balance group.
- Offer a **"Start from a template" menu** that appends ready-made Slots, for speed. The hours are exact:

  | Template | Grade | Weekday hours | Weekend and Holiday hours | Other |
  |---|---|---|---|---|
  | "Consultant (24 h, Weekend Block)" | consultant | 07:00, 24 h | same | `weekendBlock: true` |
  | "Senior" | senior | 16:00, 15 h | 07:00, 24 h | |
  | "Junior Ward + Junior ER (balanced)" | junior | 16:00, 15 h | 07:00, 24 h | two Slots, `balanceGroup: 'junior'` |
  | "Night Float (Sun–Thu)" | junior | 21:00, 10 h | (none) | `weekdays: [0, 1, 2, 3, 4]`, `nightFloat: {}` |

  Residents start at 16:00 on weekdays, so they never overlap a daytime Academic Day session. Consultants' Grade is not released for it.

  **Grade matching**: the Grade whose name equals `Consultant`, `Senior Resident` or `Junior Resident` exactly (case-insensitive) wins. Otherwise, the Grade whose name **starts with** `consultant`, `senior` or `junior`. So "Assistant Consultant" never matches the consultant template. If there is no match, leave the Grade list empty for the Scheduler to fill.

`SlotForm.tsx` fields:
- **Name**, required and unique in the department. **id** = `crypto.randomUUID()` for new Slots.
- **Allowed Grades in order**: add a Grade from a select, reorder with up and down, remove. Helper: "The first Grade is preferred. Later Grades are used only when needed, and each use counts against the Soft rule 'Fallback Grade'." At least one is required.
- **Call Hours**: weekday start time and number of hours. "Different at weekends" and "Different on Holidays" checkboxes reveal their own inputs; when unticked, those keys are **omitted** from the object. Under each, show `describeHours` and "Creates a Post-call Day" / "No Post-call Day" from Step 1.
- **Runs on**: seven weekday checkboxes, all ticked by default. Store `weekdays` only when not all seven are ticked.
- **Balance group**: free text with suggestions from the other Slots' groups. Helper: "Slots in the same group are shared evenly within each doctor, e.g. Ward and ER."
- **Weekend Block** checkbox. Helper: "Prefer the same person for every weekend day. The days of one Weekend Block count as one stretch for the Call Gap."
- **Night Float** checkbox, revealing:
  - Block length (blank means the whole run of nights).
  - Rest days before (default 0).
  - Rest days after (default 2).
  - "Released from day work" (default ticked). Helper: "OR-Day and clinic rules do not apply to Night Float nights".
- **Counts as a Call**: a checkbox defaulting to ticked, or unticked for Night Float. Store it only when it differs from the default (`!nightFloat`). Helper: "Counts toward the Call Gap, monthly limits and fairness".
- **Continuous-duty warning**: show a warning, not an error, when any of the Slot's hours exceed `dept.rules.maxContinuousHours.hours`. Use the same wording as the engine's `checkDepartment`.

**Verify**: in the dev server, add "Junior Ward" (Junior Resident; 16:00, 15 h weekdays; 07:00, 24 h weekends) and "Junior ER" in balance group `junior`. The rows show "16:00–07:00 next day (15 h)" and the Set-up checks no longer say "no Slots".

### Step 3: Academic Day (in the Slots step, below the Slots list)

`AcademicDayForm.tsx`:
- An "Academic Day" toggle. Off means `academicDay` is undefined.
- Weekday, start and end times.
- Released Grades: checkboxes of resident Grades, all by default. Store `releasedGradeIds` only when not all resident Grades are selected.
- "Also released" and "Not released": pick individual Doctors.
- "Family Medicine style: no Call on the Academic Day or the day before" (`noCallDayBefore`).
- Explanatory text from the glossary: **Academic Day**, "A weekly session during which residents are released from clinical duties for teaching." Also: "There is no session on a Holiday."

**Verify**: toggle it on and set Thursday 12:00–15:00. After a reload it persists.

### Step 4: Rules step

`RulesStep.tsx` renders one row per **configurable** rule, in this order, with `RULES[id].title` and `.description` from the engine:

| Group | Rules |
|---|---|
| Protected time | orDay, academicDay, academicPostCall, clinicPostCall |
| Rest and spacing | callGap, minRest, spacing, weeklyHours |
| Monthly limits | maxCallsPerMonth, maxWeekendsPerMonth |
| Night Float and blocks | nightFloatBlock, nightFloatRest, weekendBlock |
| Fairness and wishes | fairness (special row), balance, preferences, fallbackGrade, holidayEquity |

**Two rows are not rule ids and have no `RULES` entry**: `fairness` and `maxContinuousHours`. Give them their own text keys (`rules.fairness.title` / `.description` and `rules.maxContinuousHours.title` / `.description`), and never index `RULES` with them.

Each row has:
- **Strength**: a select of Hard, Strict, Soft and Off, with a one-line explanation that updates as it changes:
  - Hard: "Never broken; the Slot is left empty instead."
  - Strict: "Broken only if the Slot would otherwise be empty."
  - Soft: "Weighed against fairness and other wishes."
  - Off: "Ignored."

  The fairness row allows only Soft and Off.
- **Weight**: a number input with a note ("Strict rules with lower weight give way first").
- **Parameters**, per rule:
  - `callGap.minDays`, with helper "A gap of 3 means a Call on Sunday allows the next Call on Wednesday" (from the glossary).
  - `minRest.hours`
  - `spacing.preferredGapDays`
  - `weeklyHours.maxAverage` and `windowDays`
  - `maxCallsPerMonth`: default, per-Grade map (inputs per Grade) and per-Training-Level map (inputs R1–R5). Helper: "Training Level limits win over Grade limits; a doctor's Exception wins over both."
  - `maxWeekendsPerMonth`: default and per-Grade.
  - `orDay.gradeIds` and `clinicPostCall.gradeIds`: Grade checkboxes. Blank means resident Grades.
  - `clinicPostCall.parts`: Morning and Afternoon checkboxes.
  - `fairness.carryOver` (helper: "Count Calls from earlier in the Training Year") and the weights for total, weekend and holiday.
  - `maxContinuousHours.hours`, shown in the "Rest and spacing" group as a plain number with its source. It has **no strength or weight**: it is only checked against Slot hours at set-up.
- **Source**: if `source` is set, show it in muted text. If it starts with `Unconfirmed` or `Reported`, prefix a `Badge` variant `strict` saying "Unconfirmed".
- **"Reset rules to Preset"** (with a confirm `Dialog`) replaces `dept.rules` with the Preset's rules.
- **A callout above the table** when the Preset is Saudi and `academicPostCall.strength === 'strict'`: "Whoever covers the night before the Academic Day is Post-call on it. With every resident released, this rule is broken every week. Consider Soft or Off." It links to the row.

**Verify**: set `callGap.minDays` to 4 and `academicPostCall` to Strict, check that the callout appears, then reload. Both persist. The Unconfirmed badge shows on `maxContinuousHours` (Saudi Preset).

### Step 5: Tests

Component tests in `apps/web/src/features/setup/`:
- `SlotForm.test.tsx`:
  - Unticking "Different at weekends" removes `hours.weekend`.
  - All seven weekdays ticked saves no `weekdays` key.
  - Night Float defaults give `countsAsCall` undefined and `nightFloat.restDaysAfter === 2`.
  - An empty Grade list blocks saving.
- `SlotsStep.test.tsx`:
  - Reordering changes `dept.slots` order.
  - Removing a Slot strips it from a Doctor's `excludedSlotIds`.
  - The "Junior Ward + Junior ER" template creates two Slots with the same `balanceGroup`.
- `RulesStep.test.tsx`:
  - Structural rules are absent. There is no row titled "On leave".
  - Changing strength persists.
  - The fairness row offers only Soft and Off.
  - "Reset rules to Preset" restores `callGap.minDays === 3`.
  - The Saudi callout is hidden by default (the Preset ships Soft), appears after setting `academicPostCall` to Strict, and disappears again at Soft.

E2E `apps/web/e2e/setup-slots-rules.spec.ts`:
1. Create a Saudi department.
2. Use the "Junior Ward + Junior ER" template.
3. Set weekday hours to 16:00, 15 h.
4. Change `callGap.minDays` to 4.
5. Reload. Both Slots show "16:00–07:00 next day (15 h)", and the Call Gap shows 4.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

The files in Step 5. `callHours.test.ts` is the guard that the UI's Post-call statement matches the engine.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rn "structural" apps/web/src/features/setup/RulesStep.tsx` → shows that structural rules are filtered using `RULES[id].structural`.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- `RuleSettings` in the engine has keys not listed in Step 4, or is missing some. List the difference and stop; don't guess groupings.
- The engine's Post-call boundary disagrees with Step 1's tests (e.g. the engine treats ending at exactly midnight as overnight). Report: the UI must mirror the engine, never the other way round.
- plan 003's `useDepartmentEditor` is missing.

## Maintenance notes

- If the engine gains a rule, `RulesStep` needs a row. The unit test "every non-structural `RULES` id has a row" (add it in `RulesStep.test.tsx`) will fail and remind you.
- Slot order is load-bearing for exports (plan 012). Never sort Slots alphabetically anywhere.
- The Saudi Preset's Academic Day Post-call default (Soft) is a recorded product decision (spec §9). Don't change Preset defaults here.
