# Plan 210: Apple Rota generation, Draft month view and Call editing

**STATUS:** DRAFT FOR REVIEW. Planning authorised by the owner on 2026-10-28; implementation unbuilt and gated by Step 0.
**Branch:** `plan/210-draft`, from `phase-2` at `98b2cf75c37f7b9192f365aca3253ef34cd62b75`. No push.
**Dependencies:** 204/205, 206/206b, 207/208, 209/209w, 215a/215b and the merged 216–222 app/core contracts; **`integration/20261028` merged into `phase-2` after its four-device matrix passes**; Step 0's real-iPhone pass. Native slices also require 210w below.
**Build branches proposed:** `plan/210w-rota-ops`, then `plan/210a-rota-generation`, `plan/210b-rota-month`, `plan/210c-call-editor`, `plan/210d-rota-explanations`, each from the preceding accepted merge into `phase-2`.

This planning commit changes this file only. It runs no build, simulator, `test.sh` or simulator lock. Commands below are instructions for future builders after the gates open. Never read `*.names.local.ts` or `rota-backup-*.json`, or print real people's names. New fixtures use names such as Test Doctor A and Test Doctor B, including invented Arabic equivalents.

## Authority and evidence

Sources were read at `98b2cf7`, except references prefixed `integration/20261028:`, read without switching branches at `9967e9c`. File:line references identify the inspected source, not promises about later line numbers.

- Option A is native SwiftUI around the unchanged TypeScript engine in a hidden WKWebView. Identical inputs and seed must produce identical web/Apple Calls: `plans/DECISIONS.md:366`, `docs/adr/0002-apple-app-architecture.md:5`. Edits belong in shared pure TypeScript, called by both apps: `plans/DECISIONS.md:438`.
- The owner now permits planning before the physical measurement. This supersedes only the old *planning* prerequisite in the original `98b2cf7:plans/210-apple-rota-editor.md:3` and `plans/README.md:116`. The build prerequisite in §§38/47 remains hard: `plans/DECISIONS.md:390`, `plans/DECISIONS.md:474`. The planner updates the register on adoption; this draft does not edit it.
- The 210–214 sequence and staffing handoffs are `plans/README.md:116` and `plans/README.md:143`. The 215b report is merged; its old STOP header is historical: `plans/reports/215b.md:1`. Its operation and native-contract receipts are at `plans/reports/215b.md:16` and `plans/reports/215b.md:30`.
- Use Doctor, Scheduler, Grade, Slot, Call, Draft, Pinned Call and Swap as defined in `CONTEXT.md:17`, `CONTEXT.md:92` and `CONTEXT.md:113`. A Call is one Doctor, one Slot, one date. Slot counts request distinct Doctors; a Doctor still holds at most one Call per date.
- Generation, aggregate validation, manual auto-Pins and Undo come from `plans/010-rota-editor.md:137` and `plans/010-rota-editor.md:170`. Published working copies, partial-only regeneration, discard and Swap come from `plans/011-publish-revisions-swaps-cover.md:109` and `plans/011-publish-revisions-swaps-cover.md:146`; 215b's later full-identity rules supersede those plans' scalar examples.
- 209 supplies the bridge, parity-script, numbered-step and native-gate pattern: `plans/209-apple-monthly-inputs.md:64`, `plans/209-apple-monthly-inputs.md:96`, `plans/209-apple-monthly-inputs.md:107`. Its report distinguishes host evidence from unfinished native runs: `plans/reports/209.md:491`. Do not inherit old test counts as current evidence.
- Integration is a dependency, not a claimed pass: `integration/20261028:plans/reports/221b-uitest-hardening.md:3` and `:57`. Preserve its Apple changes, including full navigation/empty-state copy and 44 pt targets: `integration/20261028:plans/reports/apple-uiux.md:17`. That UI report is mostly source review, not rendered-screen acceptance (`:11`).

## Binding 215b consumer contract, retained

The following three paragraphs retain the original contract verbatim (`98b2cf7:plans/210-apple-rota-editor.md:5`, `:7`, `:9`). Only the old planning gate changed above.

After 215b merges, read Calls as lists per date/Slot via `callsForSlotDate`, and shortage as `missing ?? 1`. Display every full name and individual Pin/break information in growing rows; no scalar cell map, name truncation or +N substitute. Forward Add/Replace/Remove/Pin/Swap through the shared `features/rota/ops.ts` full Call identities. Source doctor is mandatory for an ambiguous team; swapping exchanges exactly two Calls and preserves peers/Pins in one Undo snapshot. Shared capacity/Grade rules remain TypeScript, never a Swift copy.

A delayed candidate/Draft/generate result must check current department/count and Calls before applying. Preserve generation lock, Cancel, retry, Undo/discard, partial shortages and what-would-it-take whole-Draft guard. Count decrease preserves excess Calls, Pins, history and Revisions and reports live validation. Pending kinds use transition keys, with legacy count-one cell keys still readable. Publish diffs keep individual scalar entries with deterministic pairing; do not rewrite history.

Native tests must exercise a second-holder edit, one/all removals, partial add, exact Pin intersection, a two-Call swap with teammates, delayed count change, cancellation and reload. Screens must pass normal pointer journeys, full names, RTL, dark/AX5, portrait/landscape and accessibility under the shared simulator lock. Plans 211–214 inherit the list/per-Call contracts for publish, exports, fairness, Compare and acceptance.

## Scope and handoffs

210 delivers Generate Draft, Another version, Regenerate from a date, Cancel, retry, shortages and What would it take; the month view; Add, Replace, remove one or all Calls **in a selected date/Slot**, Pin/unpin, breaks, Swap, Undo and discard. Edits autosave. There is no separate Save Draft button.

An unpublished month opens its Draft. A published/imported month opens its latest Revision read-only, without Draft Pins. **Make changes** opens its persisted Draft working copy; existing unpublished changes resume that copy. Regeneration there is partial-only. **Discard changes**, after confirmation, restores the latest Revision's Calls, clears Pins, pending kinds and Undo, and exits editing. It never deletes the Revision. An unpublished month has Undo and cancellation of open forms; do not invent a saved checkpoint for its discard. This follows `apps/web/src/features/rota/useRotaMonth.ts:172`, `:363` and `:369`.

Swap is offered in a published/imported month's editable working copy, matching the glossary and current web. It changes the Draft, not the official Calls. This makes Swap testable in 210 using an invented imported Revision, without implementing Publish. Add/Replace in a published working copy retain the web's `cover` attribution through the shared commit (`apps/web/src/features/rota/SlotPanel.tsx:242`); unpublished edits remain assignments. A dedicated Find cover entry point and its fairness ordering remain with 211. Preserve existing `cover` metadata loaded from web backups.

| Later plan | Interface 210 supplies; work reserved for that plan |
|---|---|
| 211 publish | Existing `MonthRecord` with flat `draft`, `pinned`, optional `pendingKinds`, immutable `revisions`; full-identity transition keys and deterministic scalar `diffCalls`. 211 owns first Publish, Publish Revision, automatic backup, history UI and Find cover. On successful publish it must invalidate 210 Undo/previews and use the same solve lock. |
| 212 exports | Read-only `latestCalls` for official output, or an explicitly labelled Draft selection; ordered date/Slot lists, full holder names, Slot identity and shortages. Rendering, Files and share controls stay in 212. |
| 213 fairness/Compare | Shared input plus the explicitly selected Draft or Revision Calls; validation's fairness data and per-Call changes. No Swift fairness calculation or Compare screen in 210. |
| 214 acceptance | 210's scripts, seeds, state comparisons, UI identifiers and evidence; final release/offline/physical-device acceptance remains 214. Checkpoint 2 is still required after 210. |

Do not add dead Publish, Export, Fairness or Compare buttons. Existing Fairness/Compare shell placeholders are outside this plan; the release decision remains later. No engine rules, solver bytes, schema version, design tokens, fonts, new dependency or Revision history changes are planned. Preserve current schema 11, unknown JSON fields and `callBackHours`; this plan adds no new Call-back workflow (`apple/Evenrota/Store/DocumentStore.swift:40`, `apps/web/src/features/rota/ops.ts:55`).

## Drift check before any build round

Re-run these reads on the actual merged base. Expected differences must be explained against behaviour, never fixed by deleting an assertion. Do not merge the integration branch into this planning branch.

```sh
git merge-base --is-ancestor 98b2cf7 phase-2
git merge-base --is-ancestor 9967e9c phase-2
rg -n '^## (36|38|44|47|52|82|86|88)\.' plans/DECISIONS.md
rg -n 'editor|Draft|Pin|generate|What would it take|Undo' plans/DECISIONS.md
rg -n '210–214|Staffing dependency' plans/README.md
rg -n 'callsForSlotDate|missingPlaces|slotStaffingCount' packages/engine/src/staffing.ts
rg -n 'export (function|const|class)' apps/web/src/features/rota/ops.ts
rg -n 'pushUndo|withKinds|clearKinds|commitSwap|discardChanges|applyCalls' apps/web/src/features/rota/useRotaMonth.ts
rg -n 'inputFingerprint|running|base\.|lastGeneration|cancel' apps/web/src/features/rota/generationJobs.ts
rg -n 'guardedApply|whatChecked|newBreaks|previewDiff|sameCells' apps/web/src/features/rota/SlotPanel.tsx apps/web/src/features/publish/SwapDialog.tsx
rg -n 'sameCells|diffCalls|transitionKey|pendingKinds' apps/web/src/features/publish/revisions.ts
rg -n 'SOLVE_KINDS|CORE_KINDS' apple/core/protocol.ts
rg -n 'case solve|named|cancelSolves|withTimeout|kind.solves' apple/Evenrota/Engine/EngineHost.swift
rg -n 'func edit|loadGeneration|conflict|saveVersion' apple/Evenrota/Store/DocumentSession.swift
rg -n 'schemaVersion|func save' apple/Evenrota/Store/DocumentStore.swift
rg -n 'ListEdge|SwitchTouch|ContentPan|AuditChrome|edgeTexts|carry' apple/EvenrotaUITests/UITestSupport.swift
rg -n 'func panContent|func toggleSwitch' apple/EvenrotaUITests/SetupUITests.swift
rg -n 'monthlyInputs|rota|placeholder|nextStep' apple/Evenrota/Shell/SectionScreen.swift
rg -n 'SectionRouter|inputsMonth|Go to the Rota' apple/Evenrota/Inputs/InputsScreen.swift
rg -n 'DEFAULT_DEVICES|SCAN_MEDIA|preflight|build-for-testing|warnings' apple/scripts/test.sh
```

Confirm the integration report's final matrix receipt and merge SHA, not just ancestry. Re-read §§52/82/86/88 and each step's citations after drift. If §88 or its helpers are absent, or the hardware gate is still open, stop implementation. `phase-2` at the planning base is expected to fail the integration checks. Also check for already-landed `apple/core/rota.ts` or native Rota screens before creating them.

## Shared work required first

| Already pure and reusable | Still web-only; extract before Swift calls it |
|---|---|
| `apps/web/src/features/rota/ops.ts:7`: `callKey`, `transitionKey`, `sourceCall`, `editCall`, `toggleCallPin`, `setCallBackHours`, `applyDraftCalls`, `swapIndividualCalls`. These are low-level operations, not a complete guarded editor. | `apps/web/src/features/rota/useRotaMonth.ts:184`–`:391`: snapshots, kind cleanup, current-demand lookup, Swap Pin changes, commit, discard and Undo restoration. |
| `apps/web/src/features/publish/revisions.ts:25`: `sameCells`, `diffCalls`, `hasUnpublishedChanges`, `publish`, `swapCalls`; `apps/web/src/state/selectors.ts:52`: `monthInput`; `state/factory.ts`: `emptyMonth`. Publish remains unexposed. | `apps/web/src/features/rota/generationJobs.ts:115`–`:213`: input fingerprint, prepare/apply preconditions and generation metadata. Zustand, timers, Worker dispatch and navigation remain client adapters. |
| Engine `callsForSlotDate`, `slotStaffingCount`, `missingPlaces` (`packages/engine/src/staffing.ts:29`), `validateRota`, `slotCandidates`, `whatWouldItTake`. All four engine calls already reach Apple (`apple/core/entry.ts:51`). | `apps/web/src/features/rota/SlotPanel.tsx:15`, `:194`, `:252` and `apps/web/src/features/publish/SwapDialog.tsx:33`: break-multiset comparison, proposed changes, whole-Draft guard and preview freshness. React state stays outside the pure module. |

Keep existing imports compatible. Add pure `features/rota/editor.ts` and `generation.ts` beside `ops.ts`, with tests; the Apple adapter imports these shared modules. Do not make web code import `apple/core`. Add an atomic `removeSlotCalls` operation to `ops.ts`: the current panel has individual removal only (`apps/web/src/features/rota/SlotPanel.tsx:311`); looping UI removals would make several Undo entries.

Extract by characterisation first, including both existing break-difference policies. Ordinary edit keys include strength, cost and Slot ids; Swap's current key is narrower. Do not silently unify these during refactoring. Add explicit counterexamples for strength/cost/Slot changes; if they expose an unsafe Hard acceptance, stop the extraction for a separately reviewed shared correction. Never copy either rule into Swift.

Stale-result checks must include complete Call data, not only triple identity: `sameCells` compares triples and ignores `callBackHours` (`apps/web/src/features/publish/revisions.ts:25`). Keep that function's publish semantics; use a separate full-content fingerprint for asynchronous editor commits. Pin membership still uses the exact triple. Document any behaviour correction in 210w separately from mechanical extraction.

## Native design contract

The actual populated Rota is the signature artifact. This is a working clinical screen, not a marketing page. Follow theatre calm (`plans/019-design-system.md:14`), generated tokens and native SF/SF Arabic (`design/README.md:3`, `:40`); use existing shell/navigation and the owner's loop mark. The brief's established app identity takes precedence over the supplied law's generic font/palette defaults. No palette, logo or font redesign.

- **First screen:** a compact month title, department and Draft/Published state, then the real dates and Calls. An empty month gives one Generate Draft action plus meaningful Setup/Inputs guidance. Use the existing document status and failure/conflict banners. No hero, eyebrow, metric cards or decorative illustration.
- **Phone and accessibility sizes:** a date-grouped vertical list. Each date contains Slots in department order and each Slot contains all its Calls. Whole names wrap; rows grow. A concise `1 of 2; 1 missing` is beside the holder list, never instead of it. Empty and non-running Slots have different text; non-running Slots cannot be edited.
- **Wide iPad:** a month grid with a fixed date axis and Slot headers, plus a selected-Call inspector when width permits. Each date's height is the maximum needed by any Slot that day; use one shared row, not independently scrolling columns. At narrow split view or AX5, use the same date-list layout as iPhone. Selection and scroll position survive layout changes. Every Slot/header remains reachable.
- **Detail:** tapping a Slot opens a native sheet on phone, an inspector on wide iPad. Each holder gets separate Replace, Remove and Pin actions with a full Call identity. Add doctor is separate and unavailable when full; the core decides capacity. Remove all names the date/Slot and count in a confirmation. Swipe actions are optional shortcuts, never the only way.
- **Breaks:** visible shortage and Rule Strength summary, then a disclosure list. Strict first by cost, shortages, Hard, then Soft initially collapsed, as in `plans/010-rota-editor.md:208`. Never attribute every Hard break to Pins. Aggregate breaks without a Doctor remain visible and navigate to their affected dates/Slots. Detail explains the engine's reasons verbatim.
- **Slot identity:** code, home/backup/escalation and primary link are plain words, not coloured chips. Use shared identity parts (`apps/web/src/state/selectors.ts:99`, `plans/DECISIONS.md:1032`). New UI words live in `Localizable.xcstrings`; engine messages remain English until the Arabic plan. Arabic names and both digit families must still work now.
- **Controls:** native SwiftUI Button, Menu, DatePicker, disclosure and sheet primitives. Bare system symbols only where useful; full accessible labels and 44 pt targets. One prominent action per context; no filled/outlined default action pair. Actions never lift or scale on hover. Pin state uses text plus its mark, not colour alone.
- **Layout:** leading/trailing alignment; mirrored directional symbols; date and number speech formatted accessibly. Use `AnyLayout` to stack at accessibility sizes, retaining one control identity (`plans/DECISIONS.md:990`). No text scaling, ellipses, fixed-height name rows or opacity-zero entrances. Pad content beyond the floating chrome and sheet edges; test the first and last rows.
- **Motion:** native selection and sheet transitions, a truthful progress indicator and elapsed time. Never fake stage completion, animate whole rows perpetually or delay visibility. Respect Reduce Motion. No new glass, glow, shadow, texture, grid wallpaper or decorative separators.

## Common test contract

Each numbered step below is one builder round, with a commit and evidence. Start with failing tests for that step, then unit/parity tests, then the named UI journeys. A pure-only step uses web UI journeys and explicitly has no new native surface. A host-only round cannot claim its queued native tests passed. Reuse current fixtures; never regenerate frozen engine/solver goldens to hide drift.

**Native UI profile U:** every new surface is exercised with real taps, not direct action calls: light/default, RTL with invented Arabic names, **dark + AX5 together**, iPhone portrait/landscape, and both iPads portrait/landscape plus narrow split view. Check finite frames, complete labels, 44 pt targets, reachable first/last content, focus return and no overlapping text. Tap every control at normal size and each responsive control in U. Audit each screen and each sheet/preview/error state after it settles. Record actual screenshots and inspect them, including clipped edges at pixel scale. Automation supplements a manual VoiceOver reading-order/action pass at checkpoint 2.

Use the merged `auditScreen` unchanged, including `integration/20261028:plans/DECISIONS.md:1042` (§88): iPhone and real iPad strict; iPad simulator findings remain recorded under §52 (`plans/DECISIONS.md:527`). Located failures carry across attempts; audit throws fail. §88's Add request exception stays label + identifier + Button + contrast specific. Use `AuditChrome.clearBand`, `ContentPan`, `panContent` and `SwitchTouch`/`toggleSwitch` for any native switch; measured movement, one touch and an asserted value change. Source: `integration/20261028:apple/EvenrotaUITests/UITestSupport.swift:25`, `:63`, `:82`, `:358`; `integration/20261028:apple/EvenrotaUITests/SetupUITests.swift:2465`, `:2537`.

`ListEdge` geometry may help place test content (`integration/20261028:apple/EvenrotaUITests/UITestSupport.swift:130`), but **do not extend §88's Engine-check-only phantom allowance to Rota rows**. Rota calls `auditScreen` with the default zero allowance. The audit always runs. No new exceptions, weakened assertions, repeated switch touches or relaxed thresholds. If helper reuse requires visibility changes, move the existing helper unchanged with its geometry tests; do not fork an OS-specific variant.

Identifiers below are a contract. Suffixes are escaped stable ids/date keys, never names or list indices. Every Call suffix includes `date`, `slotId`, `doctorId`; Slot-level actions omit only `doctorId`. Existing `screen.rota`, shell and Inputs ids stay stable.

## Steps and split

### Step 0. Clear the real-iPhone and integration gates

- **Files:** read `apple/REAL-IPHONE.md:33`–`:47`, `apple/EvenrotaTests/WorstSeedTests.swift:13`, `plans/reports/real-iphone-kit.md:3`, integration reports and §88. Future measurement evidence goes under ignored `apple/.build-out/real-iphone/`; planner records acceptance. No product source change.
- **Core / Swift:** no 210 implementation, including 210w, before this passes. Run the existing measurement on the oldest supported real iPhone available, on the accepted integrated core. It must show seeds **1–10**, all three stages **optimal** for every seed, 1 passed/0 failed/0 skipped, timing and memory present. Record model/OS, revision, thermal conditions, options, WASM hash, per-stage wall time, WASM linear-memory capacity and host footprint separately. Optional physical WebContent samples are labelled separately; do not sum unrelated peaks.
- **Red / unit / parity:** the kit's missing-stage/memory/non-optimal assertions are the failure oracle. Compare same-seed canonical Calls against Node using the same fixture and solver, not just the ten stages' status or Call count. Keep the kit's all-stage assertions intact; its simulator worst-seed test merely records some non-optimal runs and is not this pass (`apple/EvenrotaTests/WorstSeedTests.swift:177`).
- **UI / identifiers:** no new surface. `engineCheck.run`/`engineCheck.status` are diagnostics, not a hardware gate substitute (`apple/Evenrota/Debug/EngineCheckView.swift:75`). Profile U begins with new screens below; physical memory evidence cannot be replaced by U.
- **Gate:** recorded physical pass, planner review of memory, integration merged with its matrix receipt, and drift check clear. This draft claims neither pass. A time-limit failure reopens shared `stageTimeLimitSeconds`, request watchdogs, progress copy and UI-test budgets in Steps 2/4/8. Memory pressure or process death reopens worker lifecycle/warm-spare policy and possibly the solving approach/ADR. Do not silently raise limits, remove seeds, accept time-limit parity or switch architectures. Any approved engine change gets its own scope and all parity/frozen gates, then repeats Step 0.

### Step 1. 210w: shared guarded Call operations

- **Files:** `apps/web/src/features/rota/{ops,editor}.ts` and tests; existing `useRotaMonth.ts`, `SlotPanel.tsx`, `features/publish/SwapDialog.tsx` and their tests. `features/publish/revisions.ts` remains the existing public helper boundary.
- **Core / Swift:** pure TypeScript only. Extract proposed edit, before/after validation with injected `validate`, current-input/full-Call fingerprint, pending-kind updates, Swap commit, snapshots and discard. Add `removeSlotCalls`. Preserve public low-level wrappers. Web components call the shared layer; store writes, local presentation, random seed and clock injection remain adapters. No new engine rules.
- **Red first:** characterise second-holder Replace/Remove/Pin and Swap with peers; ambiguous source refusal; count-2 partial Add; duplicate/full refusal; remove all as one snapshot; Hard aggregate rejection; pre-existing Hard preservation; Strict messages; delayed count/Grade/Leave/Call change; full-data staleness; exact Pin intersection; deterministic transitions and legacy keys.
- **Unit / parity:** pure input immutability and exact after-state tests, including unknown fields and Call-back metadata. A new `editor-parity.shared.ts` scenario script runs shared ops and the web adapter with fixed deps, comparing Draft/Pins/pending kinds after each action. Distinguish known old semantics from new remove-all or guard corrections. Every refused/no-op action writes nothing and adds no Undo entry.
- **UI:** extend `apps/web/e2e/rota-editor.spec.ts`/staffing journeys with real clicks and existing ids (`slot-panel`, `swap-dialog`, `generate`); add stable `remove-slot-calls`/confirmation ids for the new action. Light/dark/RTL and keyboard access; axe. Native U is N/A until exposed in Steps 6/7.
- **Gate:** W below plus the shared script green. Break-key safety contradiction, changed engine rules or unreviewed semantics stops this round.

### Step 2. 210w: shared generation and restoration policy

- **Files:** `features/rota/{generation,editor}.ts`, `generationJobs.ts`, `useRotaMonth.ts`, tests; `apps/web/src/engine/client.ts` and a shared request-budget helper if needed.
- **Core / Swift:** extract `prepareGeneration`, `commitGeneration`, full-content freshness token, generation pending-kind cleanup and `restoreEditorSnapshot`. Proposed names, fixed semantics. Prepare carries `monthInput`, Pins, seed/options; partial adds `keep` and inclusive `regenerateFrom`. Commit receives current record, prepared base, result and injected `now`; failed/cancelled/stale results are no-write. Put Draft, generation metadata and kind cleanup in one state transition. Keep Job/React lifetimes outside pure code.
- **Red first:** one global generation lock across months; navigation during generation; failed solve returning only fixed Calls must not replace the Draft; missing department; input/count/Pin/Revision/metadata changes; partial boundary; latest job id cannot release a newer lock; cancel then success; Undo after generation; kind cleanup even after navigating away.
- **Unit / parity:** same fixture/seed produces identical input payloads and committed state through web/shared paths. Retry keeps the captured seed on unchanged input; Another version injects a new seed. Undo max 50, session-only, restores Draft/Pins/kinds without touching inputs, Revisions or historical `lastGeneration`; clear it on month/department/reload/Revision change. After Undo, show fresh validation and label any retained generation status as a past run, never as a claim about the restored Draft. Failed jobs add no Undo entry. Keep previous kinds before the partial boundary.
- **UI:** real web generate, navigate away/back, Cancel, retry, Another version and partial generation; preserve `generate` and existing toolbar ids. Dark/RTL, keyboard and axe. No new native surface; Steps 4/5 implement U.
- **Gate:** W; 210w shared operations ready for native import, no DOM/React/Zustand imports transitively in the pure API. Preserve the current web seeded outputs and count-one contracts. `apps/web/src/features/rota/generationJobs.ts:169`–`:213` is the baseline, not its outdated comments about only applying while a page is shown.

### Step 3. 210a: core adapter and native parity harness

- **Files:** new `apple/core/rota.ts`; `core/{entry,protocol}.ts`; `Evenrota/Engine/EngineMessages.swift`; new `Evenrota/Rota/{RotaCore,RotaSnapshot}.swift`; `EvenrotaTests/{RotaCoreTests,RotaParityTests}.swift`; `scripts/make-rota-goldens.mts`, `Fixtures/rota-{script,goldens}.json`; test registration/preflight scripts only as required.
- **Core / Swift:** bridge the table below. Shared modules decide all operations, dates, capacity, Grade, grouping, breaks and state writes. Swift decodes display DTOs and raw state only; it never serialises a domain model or edits JSON members itself. Reuse the `{ value, idsUsed }` envelope and `DocumentSession.edit` pattern (`apple/core/inputs.ts:43`, `apple/Evenrota/Store/DocumentSession.swift:157`).
- **Red first:** every bridge kind missing/refused/accepted; malformed input; second-holder identities; stale prepared token; unknown fields; legacy `missing` absent; excess Calls after count reduction; schema and Revision bytes unchanged.
- **Unit / parity:** new Node script calls the shared web operations directly, not `runRota` to manufacture both expected and actual outputs. Fixed ids/today/now/seeds. Swift replays through the real WKWebView worker and compares AppState JSON after every edit and structured read replies. Include removal/reload, partial coverage, Swap/Undo/discard, old transition keys, schema-11 Call-back fields and count-one frozen cases. `--check` refuses drift.
- **UI:** no new production screen yet. Protocol probes are unit tests, not U. Register forthcoming `RotaUITests`/`RotaGatesUITests`; retain the existing Shell U journeys and audit with ids `screen.rota`, `settings.engineCheck`.
- **Gate:** H plus new core/parity tests on SE; W because core changes. Existing six golden checks remain green. No schema bump or refresh of frozen fixtures.

| Proposed core kind | Request and result |
|---|---|
| `rotaView` | `{state, departmentId, month, editing, deps.today}` -> ordered dates/Slots/holder lists, identities, Pin/break associations, running dates, required/assigned/missing, published/dirty state, Opening Balance/Due Date summaries and action availability. `missingPlaces = sum(empty.missing ?? 1)`; keep affected date/Slot count separate. |
| `rotaPrepareGeneration` | State + month + mode/from + injected seed/options -> exact GenerateInput, freshness token and request budget. No write. |
| `rotaCommitGeneration` | Current state + token + successful result + `deps.now` -> new state or typed stale/failed refusal, one Undo snapshot. |
| `rotaCandidates`, `rotaPreviewEdit` | Current state + explicit source/action -> candidates/proposed Calls plus full before/after validation and a freshness token. Inject `validateRota` in core; web injects its worker validator. |
| `rotaCommitEdit` | Current state + preview/action/token -> shared operation rechecked against current input and Calls; new raw state + previous editor snapshot, or refusal. Includes Add, Replace, remove one/all, Pins and Swap. Never accept arbitrary unchecked Calls. |
| `rotaPrepareWhatWouldItTake`, `rotaPreviewDraft` | Exact seeded GenerateInput/current Calls/date/Slot; then proposed full Calls -> whole-Draft validation, full change list, added breaks/new shortages and token. Actual solve uses the existing solve kind. |
| `rotaRestoreSnapshot`, `rotaDiscardChanges` | Current state + month and guarded session snapshot, or published working-copy discard -> state. Restore only editor fields; preserve all other months/history. Discard refuses an unpublished month. |

Use existing `EngineHost.generate`, `.whatWouldItTake`, `.validateRota` and `.slotCandidates` where appropriate. `rota*` utility kinds must not run HiGHS: `SOLVE_KINDS` must retain fresh-worker cancellation (`apple/core/protocol.ts:33`). Keep errors as codes plus engine reasons; names are resolved only for display. Month navigation reuses shared `shiftMonth`. Live validation runs on initial load and each input/Draft change, with the existing 150 ms debounce and latest-request guard; failed validation stays visibly failed and retryable (`apps/web/src/features/rota/useRotaMonth.ts:393`).

### Step 4. 210a: generation lifetime, lock and recovery

- **Files:** new `Evenrota/Rota/{GenerationCoordinator,RotaModel}.swift`; targeted `EngineHost.swift`, `Store/DocumentSession.swift`/`AppEngine`, `Debug/EngineCheckView.swift` only if needed for the common solve lease; `RotaGenerationTests.swift`, `EngineHostTests.swift`, `DocumentSessionTests.swift`.
- **Core / Swift:** one app-wide solve lease, tagged by job id, window/document, department and month. It covers Generate and What would it take, including Debug Engine check, across all windows. Hold it until completion/cancellation cleanup; late completion cannot unlock a newer job. Swift manages Tasks/UI state; shared TypeScript prepares/commits. Prove concurrent first use creates one AppEngine host. Separate named lanes for view, validation and candidates, scoped to window/month.
- Keep generation alive across tab/month navigation while its owning session lives; display the running month and a return action elsewhere. Other solves wait; source-month edit actions/Undo/discard are disabled and refused by the commit boundary. Inputs may change, but then the result is stale. Closing the owner window or a background interruption cancels without a write; do not promise background completion. Store conflict/reload/restore invalidates every pending token.
- Run the solve **outside** `DocumentSession.edit`: that closure may retry on newer data. Only the pure guarded commit runs inside it, so an autosave/backup timestamp change cannot rerun HiGHS. Keep unrelated current-state fields. Await settled pending edits before preparing. Push Undo only once when the commit lands; a save failure keeps the normal retry/banner semantics, never a false saved message.
- Cancel terminates the owned task/worker; `.cancelled` and `.superseded` are not error alerts. Worker/process restart and timeout have explicit retry. Add a bounded solve watchdog using the shared budget (currently 3 × 20 s + 30 s, `apps/web/src/engine/client.ts:35`); Apple currently times only non-solves (`apple/Evenrota/Engine/EngineHost.swift:106`). Timeout cancels the worker and clears the lease, without changing the Draft. Revisit this budget if Step 0 changes the solve policy.
- **Red first:** fake delayed engine completes after cancel/count change/reload; two windows start together; navigation out/back; restart; timeout; failed result; save refusal; utility requests recover after solve cancellation; lock release from an obsolete job. Then run real worker Cancel followed by success.
- **Unit / parity:** assert exact JSON/no-write and one snapshot; seeds/options equal Step 2; do not infer Call parity from totals. Test `DocumentSession.edit` retry without duplicate solves or Undo entries.
- **UI:** delivery is exercised in Step 5 through `rota.generate`, `rota.cancel`, `rota.retry`, `rota.runningMonth`; reserve these ids now. Existing Shell audit/U must remain intact; no hidden debug-only control may stand in for the product journey.
- **Gate:** H, W and focused native tests. At the 210a merge, full N. No unbounded spinner, stale write or unlocked second solve.

### Step 5. 210b: Draft month and generation controls

- **Files:** `Evenrota/Rota/{RotaScreen,RotaMonthView,RotaGenerationControls}.swift`; `Shell/{SectionScreen,RootView}.swift`; `Inputs/InputsScreen.swift` (`SectionRouter` currently lives there); `Localizable.xcstrings`; `RotaUITests.swift`, responsive view-model tests.
- **Core / Swift:** `.rota` replaces only its placeholder (`apple/Evenrota/Shell/SectionScreen.swift:16`). Add a month target to `SectionRouter`; show 209's promised Go to the Rota link and an Inputs return link at the same month (`apple/Evenrota/Inputs/InputsScreen.swift:9`). Adopt current month on first entry; explicit navigation wins. Empty department leads to working Setup. Render `rotaView`, never compute staffing in Swift.
- Implement the design contract's list/grid, all full names, individual Pins/breaks, today/weekend/Holiday/Academic Day indications and plain-text Slot identity. Retain excess Calls after count reduction and show validation. No generated content is hidden while validation refreshes; visibly label validation as pending/failed, not zero breaks.
- Generate on a nonempty Draft confirms replacement with Pins retained. Another version changes seed. Partial generation requires an in-month date and clearly says the boundary is inclusive. Busy UI shows elapsed time and truthful general stage wording; the bridge has no live stage stream. Display warnings and truthful `optimal`/`time-limit`/failed outcomes as plain user language, never a claim of fairness compliance. A time-limit result may be shown for arbitrary user inputs, but cannot pass the Step 0 parity fixture.
- **Red first:** no-department path, missing month, multi-holder last row, wrong shortage sum, narrow width/AX5, month router, disabled non-running Slots, stale validation, published full-generation refusal. Existing placeholder assertion is updated to a real Rota assertion, not removed.
- **Unit / parity:** compare displayed ids/order/demand/break mapping with Node `rotaView`; include `missing ?? 1`, Holiday precedence, excess Calls and removed-Slot fallback. Full generate and partial same-seed Calls match web; save/relaunch preserves state.
- **UI:** profile U + audit for month and confirmation/partial sheets. Ids: `screen.rota`, `rota.month.previous`, `.next`, `rota.inputs`, `inputs.goToRota`, `rota.generate`, `.anotherVersion`, `.regenerateFrom`, `.cancel`, `.retry`, `.runningMonth`, `.status`, `.shortages`; `rota.slot.<date>.<slotId>`, `rota.call.<date>.<slotId>.<doctorId>`. Test Generate, Cancel then success, navigate during a job and return, partial boundary, relaunch and imported read-only month. Verify no dead controls or clipped last Call.
- **Gate:** H/W, new native journeys, then N on the 210b merge. Full names, U screenshots, geometry and audits are separate evidence.

### Step 6. 210c: Call detail, Add/Replace/remove and Pins

- **Files:** `Evenrota/Rota/{CallDetailView,CandidateListView,BreaksView}.swift`, `RotaModel.swift`, `Localizable.xcstrings`; `RotaEditingTests.swift`, `RotaUITests.swift`, parity scenarios.
- **Core / Swift:** use Step 1's guarded operations. Selecting a holder always sends all three identity fields. Add is explicit and preserves peers; Replace never means clear the entire Slot. Manual Add/Replace auto-Pin the new Call. Remove one deletes only that Call/Pin. Remove all deletes the selected date/Slot's holders/Pins in one atomic commit and one Undo snapshot. Clear only affected transition kinds, then apply the existing published-mode `cover` attribution for Add/Replace. Count decrease never performs removal by itself.
- Candidates appear Free / Would break / Busy / Blocked with full reasons; Busy/Blocked cannot be chosen. A local candidate label is not proof of aggregate safety. A proposed candidate gets whole-Draft validation; any new Hard break refuses with reasons and no write. Ordinary Strict trades retain the web's apply-with-explanation behaviour; show their effect before presenting an aggregate-safe choice. Existing imported/Pinned Hard problems stay visible rather than being silently removed.
- Read-only published view has no editing controls until Make changes. Every real error has retry; cancellation returns focus without an error. Refresh before accepting delayed candidates or proposals. Pin-only changes use current exact identities; validation never rewrites Calls to make the screen green.
- **Red first:** second holder A→C preserving B; remove B only; remove all with Cancel/confirm; Add one into count 2; capacity drops while chooser is open; forbidden Grade; duplicate Doctor/date; aggregate Hard; Strict trade; stale Pin; count decrease with excess Calls; per-Doctor vs aggregate breaks; reload.
- **Unit / parity:** each action and refusal through web/shared/core paths; same snapshot bytes and unknown-field preservation. Undo each removal restores Calls/Pins/kinds exactly. Wrong-source and scalar-map mutations must fail. Revalidate restored Calls against current inputs without changing those inputs.
- **UI:** U + audit on detail, candidates, removal confirmation, break disclosure and failure/retry state. Ids: `rota.add.<date>.<slotId>`, `rota.replace.<call>`, `rota.remove.<call>`, `rota.pin.<call>`, `rota.removeAll.<date>.<slotId>`, `rota.removeAll.confirm`, `rota.candidate.<doctorId>`, `rota.candidates.retry`, `rota.break.<stableBreakKey>`, `rota.makeChanges`, `rota.undo`. Test peers and full VoiceOver labels after each touch; audit the final holder at AX5.
- **Gate:** H/W and focused U journeys. No direct Swift business rule, name truncation, swallowed refusal or multiple snapshots for remove all.

### Step 7. 210c: Swap, Undo and discard

- **Files:** `Evenrota/Rota/{SwapView,RotaModel}.swift`, `Localizable.xcstrings`; `RotaEditingTests.swift`, `RotaParityTests.swift`, `RotaUITests.swift`; shared fixes only if a characterised defect is approved.
- **Core / Swift:** Swap starts from an explicit holder and selects an explicit second Call in the month, filterable by Doctor. Preview both validations and new/removed breaks. Reject new Hard; confirm other trade-offs. A same-date/Slot swap is a no-op; absent or ambiguous source refuses. Apply exactly two replacements; peers/Pins keep their identities and order. Replace the two source Pins with resulting Calls, record transition-specific Swap kinds, one Undo snapshot. Recheck at Confirm.
- Undo restores the last committed editor snapshot (maximum 50) through core, then live validation; no restore over another document/Revision. Discard semantics are those above. Cancel in a sheet discards only that uncommitted proposal, with no write. Neither Undo nor discard can reintroduce superseded Revision history.
- **Red first:** two multi-holder Slots, selected second holder on each, peers unchanged, same-cell no-op, empty source, delayed count/inputs change, new Hard, Strict confirmation, later direct edit clears only relevant Swap kinds, reload retains kinds, Undo restores them, discard removes them and empties Undo.
- **Unit / parity:** Step 3's script compares entire state after Swap, Undo and discard, plus deterministic `diffCalls` results for 211. Keep old count-one keys readable. Canonical triple equality is not enough for metadata-preservation assertions.
- **UI:** U + audit for `rota.swap.<call>`, `rota.swap.filter`, `rota.swap.target.<call>`, `rota.swap.preview`, `rota.swap.confirm`, `rota.undo`, `rota.discard`, `rota.discard.confirm`. Seed an invented imported Revision, Make changes, Swap with peers, Cancel a second preview, Undo, Swap again, relaunch, discard and relaunch. Verify official Calls/Revision bytes throughout.
- **Gate:** H/W, focused journeys, then N on the 210c merge. No publish side effect or new Revision is allowed.

### Step 8. 210d: What would it take and partial shortages

- **Files:** `Evenrota/Rota/WhatWouldItTakeView.swift`, `RotaModel.swift`, `GenerationCoordinator.swift`, `Localizable.xcstrings`; `RotaExplanationTests.swift`, `RotaParityTests.swift`, `RotaGatesUITests.swift` and parity script cases.
- **Core / Swift:** show the action for any shortage, including a partly filled Slot. Prepare input/current Calls/Pins/seed in core, acquire the common solve lease, run existing `whatWouldItTake`. Display possible/impossible, engine reasons, added breaks and newly missing places. The proposal concerns the **whole Draft**, not just the selected Slot. Show every affected Call/date/Slot before Apply; do not claim joint feasibility from individual candidates.
- Apply only if `possible && calls`, after whole-Draft Hard guard and exact current-input/full-Call/Pin token check. Use `applyDraftCalls`: retain only the exact triple intersection of Pins, preserve peers represented in the proposal, clear superseded pending kinds, and push one snapshot. Cancel, retry, timeout, navigation and worker restart follow Step 4. An impossible result never offers Apply.
- **Red first:** count 2/one missing; count-one missing field; jointly impossible candidates; another Slot loses coverage; new Hard; stale count/Leave/Pin; delayed answer; Cancel then retry; exact Pin intersection; Undo whole-Draft Apply; a published working-copy proposal changes no official Revision.
- **Unit / parity:** same input/current Calls/Pins/options and seed through web worker and Apple. Compare proposed Calls, missing-place deltas, added breaks and committed state. On a published working copy, show all proposed dates explicitly and retain the whole-Draft confirmation. The partial regeneration boundary applies to Regenerate from, not to every manual edit or What would it take; there is no clock-based past-date lock (`plans/011-publish-revisions-swaps-cover.md:115`).
- **UI:** U + audit for `rota.whatWouldItTake.<date>.<slotId>`, `rota.what.cancel`, `rota.what.retry`, `rota.what.changes`, `rota.what.apply`. Test partial staffing, impossible result, whole-Draft review, Cancel, applied proposal and Undo. Keep the source Call visible or restore focus on dismissal.
- **Gate:** H/W and focused explanation parity/journeys. No apply based only on the returned `possible` flag.

### Step 9. 210d: integrated evidence and checkpoint-2 handoff

- **Files:** `RotaGatesUITests.swift`, applicable Rota/native parity tests, test-class manifest/preflight registration; `plans/reports/210{w,a,b,c,d}.md` and planner's eventual 210–214 register update. Product files only for a reproduced in-scope failure. No new feature.
- **Core / Swift:** verify the whole flow through Setup/Inputs → generate → edit → reload, plus imported working-copy edits. Preserve imported Revisions, unknown fields and backup round trips; wire no later-plan controls. Reports state exact base/head, tested source, sizes, devices and failure/retry history.
- **Red first:** any discovered defect gets a specific failing test before repair. Keep the original assertion/audit. Prove mutations for omitted source Doctor, dropped `missing ?? 1`, weakened stale-count guard, cell-only Pin intersection, two-snapshot Swap and ignored cancellation are caught, then restore them completely.
- **Unit / parity:** all scripted states; real-worker same-seed web/Apple canonical Calls, default and multi-holder fixtures; full input + Draft + Pin comparisons under New York and Riyadh. Re-run Step 0 only if solver/input/options changed enough to invalidate its evidence, with the planner deciding that from the diff.
- **UI:** U for all listed ids; two-window lock/conflict/save-failure recovery; long names and full final row on every device; imported Revision never mutated; no button behind chrome. Existing Setup/Inputs/import/backups journeys still run. No simulator result proves physical-device VoiceOver, iPad audit or memory acceptance.
- **Gate:** all H/W/N below, complete visual/design-law review and checkpoint-2 report. The planner separately rechecks real-iPad strict audit and two-window behaviour per `plans/DECISIONS.md:532`. An unrun check is pending, never passed or silently deferred to 214.

## Gate commands and evidence

These are future build commands only. Respect the owner-run matrix; do not run, stop, requeue or contend with it during this planning task.

**H: host/native build, each native slice.** After Step 0 and drift checks, bootstrap per `plans/EXECUTOR-PROMPT-P23.md:41`; then typecheck core, check assets, schema and all existing six golden generators plus the new Rota generator. `make-rota-goldens.mts --check` must also enter future preflight. Record deterministic core bytes and WASM checksum. Build with **0 warnings**, not merely no new warnings:

```sh
./apple/scripts/build-core.sh
npx tsc --noEmit -p apple/core/tsconfig.json
npx tsx apple/scripts/make-rota-goldens.mts --check
xcodebuild build-for-testing -project apple/Evenrota.xcodeproj -scheme Evenrota \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath apple/.build-out/dd-210 \
  -resultBundlePath apple/.build-out/build-210.xcresult
python3 apple/scripts/sim.py warnings apple/.build-out/build-210.xcresult
```

Use unique result-bundle paths for later attempts and retain failures. `build-core.sh` and build-for-testing must exit 0; result-bundle warning count must be 0. Record raw metadata notices separately, never silently count warnings away. A warning or compile failure stops the gate.

**W: web/core.** Required for 210w and any slice changing shared/core or web code, including bridge integration. Run `npm run typecheck`, `npm test`, engine and relevant date/editor suites in both `TZ=America/New_York` and `TZ=Asia/Riyadh`, `npm run lint:rtl -w @rota/web`, `npm run build -w @rota/web`, `npm run tokens:check`, `npm run icons:check`, and `npm run e2e -w @rota/web` in Chromium and WebKit. Include existing axe light/dark and new editor RTL journeys, zero violations. Record raw/gzip main/lazy sizes and warnings; >5 kB main gzip growth or a new >50 kB gzip chunk stops per `plans/EXECUTOR-PROMPT-P23.md:65`. Do not add lazy splitting to evade the budget. Pure Swift-only rounds may cite an unchanged, already-accepted W tree explicitly.

**N: native acceptance.** Preflight output is required before each queue. Generate the invented scan image from the committed source; it is a regression prerequisite even though 210 adds no scan UI:

```sh
mkdir -p apple/.build-out/210-media
xcrun swiftc -parse-as-library apple/scripts/invented-scan-ui.swift \
  -o apple/.build-out/210-media/invented-scan-ui
apple/.build-out/210-media/invented-scan-ui apple/.build-out/210-media/invented-scan.png
export EVENROTA_SCAN_MEDIA="$PWD/apple/.build-out/210-media/invented-scan.png"
test -r "$EVENROTA_SCAN_MEDIA"
./apple/scripts/test.sh --preflight
lockf -k "/Users/faisal/Rota app/.claude/worktrees/.simulator.lock" ./apple/scripts/test.sh
```

The final command is the **full matrix**, no `--only` filter: SE (3rd generation)@26.0, iPhone 17 Pro Max@27.0, iPad Air 11-inch (M3)@26.0, iPad Air 11-inch (M4)@27.0 (`apple/README.md:25`; integration script defaults). Before it, run the new/changed classes on SE under the same lock and media environment. Preserve one-simulator-at-a-time operation; do not remove the lock file. Source-pin queues and record results per device; pending queues and skipped feature tests do not satisfy N. Follow P23's targeted-rerun policy after fixes (`plans/EXECUTOR-PROMPT-P23.md:51`); shared changes justify a new full run.

For each native merge, gates a–c cover removal/zero, Arabic/digits and both time zones. Gates g–j require 0 build warnings, unit/UI counts, inspected portrait/landscape screenshots and actual audits. Gate k records the offline journey; gate l records only `evenrota-core://` resources and 0 app/WebKit Internet sockets using the existing harness under the shared lock. A simulator network observation is labelled as such, not physical Airplane Mode. Gate e uses the invented full-size fixture and imported-Revision regression; any owner-file checks stay planner-local and counts-only. Gate f runs `npm run check:privacy` and `npm run check:privacy -- --ref <build-branch>` with prerequisites; missing private scan inputs are reported to the planner, never opened or printed by this builder. No changed solver/golden can bypass its frozen checks.

## Risks and recommended defaults

1. **Physical parity/time/memory:** optimal host or simulator solves do not prove the phone. Default: hard Step 0, unchanged 20 s stage policy until evidence warrants an approved shared change; record memory with its actual meaning.
2. **Stale writes and concurrent solves:** the host has fresh workers/lanes, not an app-wide business lock; session transforms can retry. Default: one app-wide solve lease, solve outside `edit`, guarded pure commit and full-content fingerprints; cancellations and save conflicts never overwrite the Draft.
3. **Incomplete extraction:** low-level pure ops omit guard/Undo/kind orchestration; Swap and ordinary break keys differ. Default: 210w characterisation before extraction, regression-backed shared fixes only, no Swift rule copy.
4. **Dense multi-holder accessibility:** long names, AX5, multiple Slots and recycled List edges can hide Calls or destabilise audits. Default: phone/AX date list, shared-height wide grid, stable identities, measured placement, strict Rota audits and the full four-device matrix; no new §88 exception.
5. **Revision and metadata loss:** scalar assumptions, old pending keys, Call-back fields and removed Slots can corrupt working copies. Default: exact triple operations, opaque/raw JSON, append-only Revisions, one Swap snapshot, restore/reload parity and explicit 211 handoff.

## Owner open questions, with recommended defaults

- **Split:** accept 210w (Steps 1–2), 210a (3–4), 210b (5), 210c (6–7), 210d (8–9)? Recommended: yes. The boundaries separate shared policy, bridge/lifetime, month layout, edits and solver explanations; each is reviewable and has an acceptance gate. Treat them as one feature until checkpoint 2, not five partial releases.
- **Swap/discard boundary:** should these extend to an unpublished month? Recommended: preserve the web/glossary behaviour specified here: Swap and full discard on a published/imported working copy; Undo and sheet Cancel on an unpublished Draft. A new unpublished reset baseline needs an explicit shared product decision.
- **Memory ceiling:** what device/physical-memory budget should become a permanent acceptance threshold? Recommended: use the oldest supported available iPhone, require complete kit measurements and no termination, then have the owner/planner set any ceiling from those results. No invented MB threshold or host-footprint-only claim.
- **Call-back editing:** expose the existing 220b `setCallBackHours` control in this first native Call detail? Recommended: preserve/display loaded values now and keep a new editing control out of 210; if required, add a bounded 210c round with its existing pure operation, Arabic number handling and parity. Do not reinterpret it as rest/fairness data.

The integration merge and real-iPhone pass are required evidence, not optional questions. The owner's planning-before-measurement decision is already settled.

## Contract concerns and final design check

No 215b data rule is rejected. Its old introductory requirement to measure *before writing the detailed plan* is superseded by the owner. “Shared ops” means reusable low-level TypeScript today, not an already complete core editor. “Remove all” means the selected date/Slot and needs a new atomic operation. “Swap” and “discard” need the published-working-copy boundary above. These clarifications preserve the contract rather than weaken it.

Before dispatch and again before each native merge, walk the supplied design law point by point. For this plan: the real month view provides specificity and the signature; native SF/tokens/mark follow the explicit existing-app brief. Every hero/pricing/testimonial/footer/mock-window composition, Google-font rotation, ornamental label/rule, icon tile, gradient/glow/grain/glass/shadow preset and background illustration is inapplicable and is not introduced. Check type roles, copy, full names, tonal/semantic contrast, bare icons, action hierarchy, alignment/centering, row baselines, gutters, chrome clearance and every clipping edge. Check all visibility/motion/fill/hover rules and Reduce Motion. Check every interactive control with a pointer, keyboard where supported and accessibility actions. Preserve integration's real controls and identity. If any relevant rule fails, fix the product and repeat its focused proof without weakening the audit.

Draft review completed against every supplied design-law point for applicability, the source citations, scope and the three unchanged binding paragraphs. It caught and corrected two planning errors: treating partial regeneration as a global past-date lock, and losing the web's cover attribution on published Add/Replace. Planning review does not claim rendered pixels, device gestures, build warnings, parity execution or accessibility acceptance. Those remain the explicit build gates above.
