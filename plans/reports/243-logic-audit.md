# Report 243 — Logic audit

STATUS: The all-seven weekend finding was authorized under provisional policy
approval. Engine, shared setup, and core-view compatibility fixes are
implemented and committed. Policy-owner confirmation is not a blocker for
these approved changes. The broader fairness/determinism/degenerate audit
remains paused for a later increment.

BRANCH / BASE: `audit/engine-logic` / `d9b9fd2f0e6c3e89f414c5a364635190aab7314e`.
Implementation HEAD before the report-only commit:
`14ef729533b04ffcfc8157e38de6aa74f8090885`.
Runtime: isolated, checksum-verified Node v22.23.5 under `/Users/devin`.

Implementation commits:

- Engine: `759173a00a048579ecf069cdf9c863d016c01398`.
- Shared setup and legacy backup/export tests: `56137ed9254056b70415529b069fb9684cf651bf`.
- Core Rota-view compatibility fallback: `14ef729533b04ffcfc8157e38de6aa74f8090885`.

## Finding #1 — all-seven weekend configuration crashes validation and generation

**Severity: crash (fixed).** Before the engine fix, with
`weekendDays: [0, 1, 2, 3, 4, 5, 6]`, both `validateRota` and `generate`
threw `Not a YYYY-MM-DD date: "999-12-31"`. The failure was a long,
unbounded backward search, not an infinite loop: the date parser rejected the
short year after `weekendKey` walked back from the 2027 Rota.

The minimal validation regression is isolated in
`packages/engine/test/logic-audit-weekend-boundary.test.ts`. Its child process
has a 5-second timeout. A one-Doctor, one-Grade, one-Slot invented Department
and one Call were sufficient. Before the fix, the focused test failed in about
250 ms with:

```text
Error: Not a YYYY-MM-DD date: "999-12-31"
    at toDayNumber (src/dates.ts:29:17)
    at weekdayOf (src/dates.ts:49:13)
    at MonthContext.isWeekend (src/context.ts:134:33)
    at weekendKey (src/fairness.ts:143:14)
    at groupWeekends (src/fairness.ts:401:15)
    at fairnessPlan (src/fairness.ts:219:20)
    at evaluateMonth (src/validate.ts:234:16)
    at validateRota (src/validate.ts:39:10)
```

A separate bounded child probe of `generate` also failed before returning a
Rota. Its stack reached `weekendKey` through `groupWeekends` → `fairnessPlan`
→ `addFairnessTerms` (`packages/engine/src/model.ts:594`) → `solveStages` →
`generate`.

The engine fix adds and exports pure `weekendDaysProblem`, which detects all
seven distinct valid weekday values. `checkDepartment` reports its clear
message as a warning; `generate`, `validateRota`, `whatWouldItTake`,
`slotCandidates`, and `evaluateMonth` refuse the configuration with
`Weekend days must leave at least one non-weekend day.` `weekendKey` now makes
at most seven backward checks and returns `undefined` when no bounded episode
start exists. Empty arrays and duplicate weekday values retain their prior
membership semantics.

### Reachability

- Before the fix, `DepartmentStep` passed selected days directly to
  `setWeekendDays`; `WeekdayPicker` exposes seven independently toggleable
  checkboxes (`apps/web/src/features/setup/WeekdayPicker.tsx:14–24`), and the
  operation stored the selection unchanged. Now the operation rejects all
  seven before writing, while the component uses `weekendDaysProblem` to show
  a catalogue-backed inline `role="alert"`. An already-invalid legacy
  Department is warned on display and can be repaired by deselecting a day.
- State migration and legacy backup parsing still do not reject all-seven
  `weekendDays`. A regression migrates a schema-v1 all-seven backup, preserves
  its stored Calls through serialization, and confirms the export model still
  contains the stored Doctor name.
- The reachable web validation path remains `useRotaMonth` → engine client
  and worker → `validateRota`; `evaluateMonth` calls `fairnessPlan`, which
  groups weekends through `weekendKey`. Generation reaches the same fairness
  plan through `addFairnessTerms`. These public engine paths now refuse before
  scanning or solving.

## Current empty/duplicate weekend probes

Before any policy change, a Node 22 probe used the same invented January 2027
Department in both cases: one Doctor, one Grade, one Slot running on Fridays,
and seed 243 for generation.

```text
{"weekendDays":[],"validation":"returned","fairnessWeekend":0,"generationStatus":"optimal","generatedCalls":5,"warnings":[]}
{"weekendDays":[5,6,6],"validation":"returned","fairnessWeekend":1,"generationStatus":"optimal","generatedCalls":5,"warnings":[]}
```

An existing setup-operation test explicitly accepts `[]`
(`apps/web/src/features/setup/ops.test.ts:110`). Duplicates are currently
accepted; the probe counted the Friday/Saturday weekend episode once.

## Existing refusal and message conventions

- `validateRota` and `generate` throw a clear `Error` for an invalid Slot
  staffing count (`packages/engine/src/validate.ts:27–31`,
  `packages/engine/src/generate.ts:39–43`). Other `checkDepartment` findings
  are returned as strings; `generate` includes them in `warnings` and
  continues rather than refusing generation.
- The web worker posts thrown engine errors as `{ ok: false, error }`; the
  worker client rejects with that message, and `useRotaMonth` stores it in
  `validationError` (`apps/web/src/engine/engine.worker.ts:19–31`,
  `apps/web/src/engine/client.ts:68–73`,
  `apps/web/src/features/rota/useRotaMonth.ts:387–401`).
- Setup record setters such as `setLateFinishAfter` and `setSessionHours`
  refuse invalid input by returning the original record. `setWeekendDays`
  instead throws `Error(t('setup.department.weekendDays.error'))` before
  modifying the input; the catalogue entry is in `apps/web/src/i18n/en.ts`.
  `DepartmentStep` prechecks the same exported helper, so it renders the
  inline alert rather than throwing, and clearing one day removes the warning.
  Tests cover operation immutability, shared `runSetup` error propagation,
  rejected selection, and warning/deselection for invalid legacy state.
  `doctorFromForm` uses a typed `{ ok: false, error: 'fte' }` result, which the
  form maps to `t('setup.doctor.fte.error')`. `t()` reads the typed English
  catalogue at `apps/web/src/i18n/en.ts`.
- The iPhone core deliberately calls the web's shared setup operations:
  `apple/core/setup.ts` maps `setWeekendDays` in `RECORD_OPS` and wraps a
  successful result as `{ value, idsUsed }`. The new thrown error uses the
  existing `CoreReply` engine-error transport (`apple/core/entry.ts:115–120`);
  no protocol change was required.

## Policy status and preservation constraints

The provisional policy authorization is implemented as requested:

- Engine generation and validation refuse all-seven input with a clear error;
  the pure helper and bounded `weekendKey` terminate safely.
- Shared setup refuses saving all seven using the catalogue message. The
  DepartmentStep shows the same message inline and allows deselection from an
  invalid legacy state.
- Legacy all-seven backup parsing, serialization, and raw export remain
  available. `apple/core/rota.ts`'s `rotaView` checks the helper before
  validation and preserves shown Calls, Slots, and raw capacity. For invalid
  legacy state, it emits exactly
  `{breaks:[],empty:[],fairness:[],strictCost:0,softCost:0}` as a decodable
  placeholder and sets top-level `validationError` only on that invalid path.
  Capacity shortages are derived from Slot cells. `canEdit`, `canMakeChanges`,
  `canPublish`, and `canUndo` are disabled; `canDiscardChanges` remains
  available when published/editing because that operation restores the stored
  Revision without validating.
- Valid view output does not add a `validationError` key; existing core tests
  for valid bridge/golden output pass. No golden data was regenerated and no
  Swift files were edited.

**Mandatory native follow-up:** Swift must display `validationError` and
suppress any placeholder-success/validated presentation for the invalid
legacy view. Native decoding/display work is owned by the parent and remains
open; no `apple/Evenrota` Swift changes were made here.

The three implementation changes were kept in separate commits: engine
`759173a00a048579ecf069cdf9c863d016c01398`, setup
`56137ed9254056b70415529b069fb9684cf651bf`, and core adapter
`14ef729533b04ffcfc8157e38de6aa74f8090885`. No push was made.

## First audit increment and remaining scope

The existing independent checker remains in
`packages/engine/test/logic-audit-support.ts` with its generated tests in
`packages/engine/test/logic-audit.test.ts`. Its earlier focused run covered
100 deterministic invented Departments/seeds (2 Grades, 1–3 Slots, 0–10
Doctors, month lengths 28/29/30/31, availability, Leave, requests, Holidays,
previous-month history, independent demand/eligibility/interval accounting,
and explicit Hard rest/Post-call checks):

```text
Audited 100 deterministic Department/seed cases.
Test Files  1 passed (1)
     Tests  3 passed (3)
```

The 100-case audit and its two direct checker tests pass when run separately
from the isolated finding regression. This increment is paused before adding
the requested weekend-episode/day/hour and Holiday oracle, finite/nonnegative
fairness checks, repeat-seed/tie assertions, Opening Balance/history/YTD and
mid-month/FTE expectations, or degenerate-input refusal coverage. Nonvacuity
assertions for successful/nonempty generated Rotas and reported shortage-reason
text are also pending. The existing generated Department display names remain
to be normalized; the isolated regression uses
`Example General Hospital: General Surgery (invented)`.

## Failing-first and passing checks

The first engine regression run reproduced the baseline date-parser exception
shown above. The engine implementation was then committed; the final focused
weekend-boundary regression and engine typecheck passed in the prior handoff.
Engine files have not changed since that passing run. The typecheck output was:

```text
> @rota/engine@0.1.0 typecheck
> tsc --noEmit
```

Setup tests were added before the setup implementation. Before the fix, the
new operation and UI assertions failed while the legacy migration/export test
already passed:

```text
npm test -- src/features/setup/ops.test.ts src/features/setup/DepartmentStep.test.tsx src/state/backup.test.ts --reporter=verbose
```

```text
Test Files  2 failed | 1 passed (3)
     Tests  3 failed | 125 passed (128)
```

After the setup fix, the focused operation and component tests passed; the
backup migration/export test had passed in the failing-first run:

```text
npm test -- src/features/setup/ops.test.ts src/features/setup/DepartmentStep.test.tsx --reporter=dot
npm run typecheck
```

```text
tokens:check: 33 generated files match design/tokens.json.
icons:check: 17 generated brand files match.
Test Files  2 passed (2)
     Tests  95 passed (95)
> @rota/web@0.1.0 typecheck
> tsc --noEmit
Exit code: 0
```

The adapter regression was also run failing-first. Before the fallback,
`rotaView` reached the engine guard and threw instead of preserving the legacy
view:

```text
npm test -- src/features/rota/rota-core.test.ts --reporter=dot
```

```text
Error: Weekend days must leave at least one non-weekend day.
 ❯ validateRota ../../packages/engine/src/validate.ts:29:29
 ❯ rotaView ../../apple/core/rota.ts:240:22
Test Files  1 failed (1)
     Tests  1 failed | 54 passed (55)
```

After the adapter change, the core bridge suite and web typecheck passed:

```text
npm test -- src/features/rota/rota-core.test.ts --reporter=dot
npm run typecheck
```

```text
tokens:check: 33 generated files match design/tokens.json.
icons:check: 17 generated brand files match.
Test Files  1 passed (1)
     Tests  55 passed (55)
> @rota/web@0.1.0 typecheck
> tsc --noEmit
Exit code: 0
```

The focused 100-case audit previously passed (100 deterministic cases; 3
tests). The new setup legacy test verifies the schema-v1 all-seven backup
path. `git diff --check` passed before both setup and adapter commits. `npm ci`
was performed with isolated Node 22; no dependency remediation or golden
regeneration was run.
