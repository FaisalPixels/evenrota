# Plan 210: Apple Rota generation, Draft month view and Call editing

**STATUS:** IMPLEMENTATION IN PROGRESS; acceptance and integration remain evidence-based. Adopted by the planner on 2026-10-29 after two independent reviews (DECISIONS §90). The owner's later “build now, keep all acceptance checks required” decision and [iPhone execution addendum](210-iphone-execution.md) govern sequencing, delivery milestones and reporting.
**Branch:** written on `plan/210-draft` from `phase-2` at `98b2cf75c37f7b9192f365aca3253ef34cd62b75`; merged into `phase-2` on 2026-10-29.
**Dependencies:** 204/205, 206/206b, 207/208, 209/209w, 215a/215b and the 216–222 app/core contracts. Accepted shared behavior, integrated-baseline evidence and applicable real-iPhone checks remain acceptance requirements. Unresolved baseline checks do not prohibit isolated implementation under the addendum; record them without claiming acceptance. Product and acceptance scope are iPhone-only.
**Build branches:** retain `plan/210w-rota-ops`, `plan/210a-rota-generation`, `plan/210b-rota-month`, `plan/210c-call-editor` and `plan/210d-rota-explanations` as implementation slices. Record the exact base and dependencies; isolated dependent branches may precede accepted merges, with drift review before integration. Parallel work requires separate worktrees and explicit, non-overlapping file ownership.

Plan maintenance changes this file and the existing iPhone execution addendum only; it does not authorize builds, native runs, simulator lifecycle, cleanup, merges or distribution. Commands below require the applicable approvals. Never read `*.names.local.ts` or `rota-backup-*.json`, or print real people's names. New fixtures use names such as Test Doctor A and Test Doctor B, including invented Arabic equivalents.

## Delivery and precedence

Use the addendum's four milestones: **Working Draft Rota → Complete scheduling
→ Complete product → Release candidate**. Milestone 1 includes basic safe
editing from Step 6 as well as generation/month review and close/reopen
persistence; do not stop at a read-only screen. Milestone 2 includes
Call-back-hour entry, superseding the former read-only-only default with a
bounded shared-operation/parity round. The numbered steps retain their
technical contracts, not an all-or-nothing feature-delivery sequence.

Report **implemented / verified / integrated**, blockers and the next usable
deliverable for every milestone. Run focused regressions as changes land;
batch broader H/W/N verification at coherent milestones without dropping
required coverage or treating pending checks as passes. Current priority:
review the bounded Insights checkpoint, then prepare the acceptance matrix
and conditional iPhone batch proposal described in the addendum's
[bounded milestone verification](210-iphone-execution.md#bounded-milestone-verification).
Its host runbook, candidate review, stage gates, failure classification and
measured-progress requirements govern future execution without expanding
existing approvals.

Use iPhone-only layouts, matrices and acceptance; retain applicable
store-conflict and data-safety coverage. The
addendum also governs timing: 4–9 weeks was provisional, not measured.

## Physician coverage configuration

The owner selected **Department-configurable Specialist coverage**, supporting
both a separate required Specialist position and an explicitly approved
Specialist alternative for a designated senior decision-maker position. Use
the [addendum's coverage contract and acceptance matrix](210-iphone-execution.md#department-configurable-physician-coverage).
Junior Resident, Senior Resident, Specialist and Consultant must stay distinct;
neither Grade titles nor Training Levels prove clinical authority.

Extend Milestone 2's Setup/shared-rule fixtures and Steps 3, 6–8 parity/action
coverage for both configurations. Use separate Slots for separately required
positions and explicit per-Slot allowed Grades for alternatives; no global
substitution rule, double-counted Doctor or automatic Consultant eligibility.
Retain existing eligibility/fallback and one-Call-per-date semantics.
Configuration changes must invalidate stale proposals and expose their impact
without silently rewriting saved Calls or historical Revisions.

This decision settles configuration support, not the wider clinical-policy
model. Competency/privilege validity and enforced interval supervision remain
separately designed gaps, not properties already enforced by backup links.
Milestone 3 carries configuration through exports, Revisions and recovery;
Milestone 4 retains all release gates. Do not retrofit these requirements into
the frozen Working Draft evidence or count those runs as physician-coverage
acceptance. No source/schema/default change or native run is authorized by
this plan edit.

## Authority and evidence

Sources were read at `98b2cf7` and rechecked for these rulings at draft head `9d652f0`; references prefixed `integration/20261028:` were read without switching branches at `9967e9c`. File:line references identify inspected source, not promises about later line numbers.

- Option A is native SwiftUI around the unchanged TypeScript engine in a hidden WKWebView. Identical inputs and seed must produce identical web/Apple Calls: `plans/DECISIONS.md:366`, `docs/adr/0002-apple-app-architecture.md:5`. Edits belong in shared pure TypeScript, called by both apps: `plans/DECISIONS.md:438`.
- The owner's later **“Option 1: build now, keep all acceptance checks required”** decision supersedes the earlier implementation-start restrictions, including the early-210w question and blanket 210a stop. See the execution addendum. Historical prerequisite wording in `plans/DECISIONS.md` and `plans/README.md` does not override that decision. Technical/data-safety contracts and applicable acceptance requirements remain; no native-run or merge approval is implied.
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

210 delivers Generate Draft, Another version, Regenerate from a date, Cancel, retry, shortages and **What would it take on unpublished Drafts only**; the month view; Add, Replace, remove one or all Calls **in a selected date/Slot**, Pin/unpin, breaks, Swap, Undo and discard. **Find cover is complete in 210c**, including its heading, fairness ordering and `cover` marking. Edits autosave; there is no separate Save Draft button.

An unpublished month opens its Draft. A published/imported month opens its latest Revision read-only, without Draft Pins. **Make changes** opens its persisted Draft working copy; existing unpublished changes resume that copy. Regeneration there is partial-only. **Discard changes**, after confirmation, restores the latest Revision's Calls, clears Pins, pending kinds and Undo, and exits editing. It never deletes the Revision. An unpublished month has Undo and cancellation of open forms; do not invent a saved checkpoint for its discard. This follows `apps/web/src/features/rota/useRotaMonth.ts:172`, `:363` and `:369`.

Swap is offered in a published/imported month's editable working copy. It changes the Draft, not official Calls, and is testable using an invented imported Revision without Publish. That working copy's candidate chooser **is Find cover** (`apps/web/src/features/rota/SlotPanel.tsx:115`, `:385`, `:398`): order within each status group by fairness total, then name, then id; mark accepted Add/Replace as `cover` (`:242`). Build the heading, ordering and marking together in Step 6's commit. Unpublished candidates keep engine order. Preserve imported `cover` metadata.

| Later plan | Interface 210 supplies; work reserved for that plan |
|---|---|
| 211 publish | Existing `MonthRecord` with flat `draft`, `pinned`, optional `pendingKinds`, immutable `revisions`; full-identity transition keys and deterministic scalar `diffCalls`. 211 owns first Publish, Publish Revision, automatic backup and history UI. Find cover is already complete in 210c. On successful publish invalidate 210 Undo/previews and use the same solve lock. |
| 212 exports | Read-only `latestCalls` for official output, or an explicitly labelled Draft selection; ordered date/Slot lists, full holder names, Slot identity and shortages. Rendering, Files and share controls stay in 212. |
| 213 fairness/Compare | Shared input plus the explicitly selected Draft or Revision Calls; validation's fairness data and per-Call changes. No Swift fairness calculation or Compare screen in 210. |
| 214 acceptance | 210's scripts, seeds, state comparisons, UI identifiers and evidence; final iPhone release/offline/physical-device acceptance remains 214. Checkpoint 2 remains required after 210. Carry unresolved applicable iPhone checks explicitly, never as passes. |

Do not add dead Publish, Export, Fairness, Compare or History buttons. View only the latest Revision until 211 supplies history. Complete Fairness/Compare entry points in Milestone 3. No engine rules, solver bytes, schema version, design tokens, fonts, dependency or Revision history changes are planned. Preserve schema 11, unknown JSON fields and `callBackHours`; Step 6 initially displays home-Slot values, then the bounded Milestone 2 round adds entry using the shared operation (`apple/Evenrota/Store/DocumentStore.swift:40`, `apps/web/src/features/rota/SlotPanel.tsx:337`).

## Drift check before any build round

Re-run these reads on the approved base before each round. Record integration ancestry and applicable matrix evidence as confirmed or pending; inspect integration contracts read-only for drift. Under the addendum, pending acceptance does not itself stop isolated 210a onward implementation. Explain expected differences against behaviour; never delete assertions. Do not merge integration into this planning branch.

```sh
git merge-base --is-ancestor 98b2cf7 phase-2
git merge-base --is-ancestor 9967e9c phase-2
rg -n '^## (36|38|43|44|47|52|82|86|88)\.' plans/DECISIONS.md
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

Confirm integration's applicable iPhone matrix receipt and merge SHA before claiming integrated acceptance, not just ancestry. Re-read each step's contracts; missing required helpers must be reconciled before dependent implementation. Open hardware or baseline checks stay visible rather than imposing the superseded blanket implementation stop. Check for already-landed `apple/core/rota.ts` or native Rota screens before creating them.

## Shared work required first

| Already pure and reusable | Still web-only; extract before Swift calls it |
|---|---|
| `apps/web/src/features/rota/ops.ts:7`: `callKey`, `transitionKey`, `sourceCall`, `editCall`, `toggleCallPin`, `setCallBackHours`, `applyDraftCalls`, `swapIndividualCalls`. These are low-level operations, not a complete guarded editor. | `apps/web/src/features/rota/useRotaMonth.ts:184`–`:391`: snapshots, kind cleanup, current-demand lookup, Swap Pin changes, commit, discard and Undo restoration. |
| `apps/web/src/features/publish/revisions.ts:25`: `sameCells`, `diffCalls`, `hasUnpublishedChanges`, `publish`, `swapCalls`; `apps/web/src/state/selectors.ts:52`: `monthInput`; `state/factory.ts`: `emptyMonth`. Publish remains unexposed. | `apps/web/src/features/rota/generationJobs.ts:115`–`:213`: input fingerprint, prepare/apply preconditions and generation metadata. Zustand, timers, Worker dispatch and navigation remain client adapters. |
| Engine `callsForSlotDate`, `slotStaffingCount`, `missingPlaces` (`packages/engine/src/staffing.ts:29`), `validateRota`, `slotCandidates`, `whatWouldItTake`. Apple already exposes `generate`, `validateRota`, `whatWouldItTake`, `slotCandidates` (`apple/core/entry.ts:51`, `:57`, `:59`, `:63`). | `apps/web/src/features/rota/SlotPanel.tsx:15`, `:51`, `:194`, `:252` and `features/publish/SwapDialog.tsx:33`: break multisets, private `sortForCover`, proposals, whole-Draft guard and preview freshness. React state stays outside pure modules. |

Keep existing imports compatible. Add pure `features/rota/editor.ts` and `generation.ts` beside `ops.ts`, with tests; the Apple adapter imports these shared modules. Do not make web code import `apple/core`. Add an atomic `removeSlotCalls` operation to `ops.ts`: the current panel has individual removal only (`apps/web/src/features/rota/SlotPanel.tsx:311`); looping UI removals would make several Undo entries.

Extract by characterisation first, including both existing break-difference policies. Ordinary edit keys include strength, cost and Slot ids; Swap's current key is narrower. Do not silently unify these during refactoring. Add explicit counterexamples for strength/cost/Slot changes; if they expose an unsafe Hard acceptance, stop the extraction for a separately reviewed shared correction. Never copy either rule into Swift.

**Web-first corrections, not extraction:** today generation applies after navigation (`generationJobs.ts:185`), but kind cleanup requires the hook to remain on its route (`useRotaMonth.ts:261`). `sameCells` ignores Call metadata (`features/publish/revisions.ts:25`); the stricter full-content asynchronous fingerprint is a behaviour change. Keep publish equality unchanged and Pin membership triple-based. Land the separately reviewed correction commits below before claiming web/Apple parity.

## Native design contract

Follow the repo's native design sources: theatre calm (`plans/019-design-system.md:14`), generated tokens and native SF/SF Arabic (`design/README.md:3`, `:40`), existing shell/navigation and the owner's loop mark. The populated month and individual Calls carry the screen. No palette, logo or font redesign.

- **First screen:** a compact month title, department and Draft/Published state, then the real dates and Calls. A never-generated empty month gives one Generate Draft action plus meaningful Setup/Inputs guidance; generated-empty months retain the toolbar variations. Use the existing document status and failure/conflict banners. No hero, eyebrow, metric cards or decorative illustration.
- **Phone and accessibility sizes:** a date-grouped vertical list. Each date contains Slots in department order and each Slot contains all its Calls. Whole names wrap; rows grow. A concise `1 of 2; 1 missing` is beside the holder list, never instead of it. Empty and non-running Slots have different text; non-running Slots cannot be edited.
- **Detail:** tapping a Slot opens a native iPhone sheet. Each holder gets separate Replace, Remove and Pin actions with a full Call identity. Add doctor is separate and unavailable when full; the core decides capacity. Remove all names the date/Slot and count in a confirmation. Swipe actions are optional shortcuts, never the only way.
- **Breaks:** visible shortage and Rule Strength summary, then a disclosure list. Strict first by cost, shortages, Hard, then Soft initially collapsed, as in `plans/010-rota-editor.md:208`. Never attribute every Hard break to Pins. Aggregate breaks without a Doctor remain visible and navigate to their affected dates/Slots. Detail explains the engine's reasons verbatim.
- **Slot identity:** code, home/backup/escalation and primary link are plain words, not coloured chips. Use shared identity parts (`apps/web/src/state/selectors.ts:99`, `plans/DECISIONS.md:1032`). New UI words live in `Localizable.xcstrings`; engine messages remain English until the Arabic plan. Arabic names and both digit families must still work now.
- **Controls:** native SwiftUI Button, Menu, DatePicker, disclosure and sheet primitives. Bare system symbols only where useful; full accessible labels and 44 pt targets. One prominent action per context; no filled/outlined default action pair. Actions never lift or scale on hover. Pin state uses text plus its mark, not colour alone.
- **Layout:** leading/trailing alignment; mirrored directional symbols; date and number speech formatted accessibly. Use `AnyLayout` to stack at accessibility sizes, retaining one control identity (`plans/DECISIONS.md:990`). No text scaling, ellipses, fixed-height name rows or opacity-zero entrances. Pad content beyond the floating chrome and sheet edges; test the first and last rows.
- **Motion:** native selection and sheet transitions, a truthful progress indicator and elapsed time. Never fake stage completion, animate whole rows perpetually or delay visibility. Respect Reduce Motion. No new glass, glow, shadow, texture, grid wallpaper or decorative separators.

## Common test contract

Keep numbered steps and named 210w corrections reviewable with their own evidence; never hide behavior corrections in extraction. They are not mandatory broad-suite reruns or separate releases. Start with failing regressions and focused unit/parity checks and named UI journeys; batch broader verification at the addendum's coherent milestones. Pure-only rounds use web journeys and add no native surface. Host evidence never proves queued native tests. Preserve frozen engine/solver goldens.

**Solve parity precondition:** every same-seed Call comparison, including Steps 3/4 where they solve and Steps 5/8/9, first asserts every stage `optimal` on both runtimes. A time-limit parity fixture is inconclusive, neither a diff failure nor a pass; preserve evidence and rerun under suitable load, never change frozen output (`plans/reports/215b.md:7`).

**Native UI profile U:** every new surface is exercised with real taps, not direct action calls: light/default, RTL with invented Arabic names, **dark + AX5 together**, and narrow/large iPhone portrait/landscape layouts. Check finite frames, complete labels, 44 pt targets, reachable first/last content, focus return and no overlapping text. Tap every control at normal size and each responsive control in U. Audit each screen and each sheet/preview/error state after it settles. Record actual screenshots and inspect them, including clipped edges at pixel scale. Automation supplements a manual VoiceOver reading-order/action pass at checkpoint 2.

Use the merged `auditScreen` unchanged, including `integration/20261028:plans/DECISIONS.md:1042` (§88): iPhone strict. Located failures carry across attempts; audit throws fail. §88's Add request exception stays label + identifier + Button + contrast specific. Use `AuditChrome.clearBand`, `ContentPan`, `panContent` and `SwitchTouch`/`toggleSwitch` for any native switch; measured movement, one touch and an asserted value change. Source: `integration/20261028:apple/EvenrotaUITests/UITestSupport.swift:25`, `:63`, `:82`, `:358`; `integration/20261028:apple/EvenrotaUITests/SetupUITests.swift:2465`, `:2537`.

**Before every Rota audit**, place content with `ListEdge` (`integration/20261028:apple/EvenrotaUITests/UITestSupport.swift:130`) and print placement evidence. Keep the Rota allowance at **zero**; never extend §88's Engine-check-only allowance. If no clean place is reachable, stop and bring printed frames/moves/edge-text evidence to the planner for a §88-style decision. Builders never add an allowance. Keep audits, thresholds and assertions intact; helper visibility changes reuse the existing helper and geometry tests, never a fork.

Retain store/session concurrency and conflict-unit coverage. Report actual iPhone results; historical receipts do not establish current acceptance.

Identifiers use escaped ids/date keys, never names; Call suffixes contain `date`, `slotId`, `doctorId`. **`rota.break.<key>`** encodes rule id + dates + Slot ids + message + an occurrence index within that identical tuple, assigned in deterministic core output order. Duplicate breaks cannot collide; RuleBreak has no stable key today (`packages/engine/src/types.ts:440`). This occurrence index is not a general list-index identity. Existing `screen.rota`, shell and Inputs ids stay stable.

## Steps and split

### Step 0. Clear the real-iPhone and integration gates

- **Files:** read `apple/REAL-IPHONE.md:33`–`:47`, `apple/EvenrotaTests/WorstSeedTests.swift:13`, `plans/reports/real-iphone-kit.md:3`, integration reports and §88. Future measurement evidence goes under ignored `apple/.build-out/real-iphone/`; planner records acceptance. No product source change.
- **Core / Swift:** Step 0 is a physical acceptance requirement, not the superseded blanket implementation-start gate. The addendum records the earlier physical solver prerequisite; do not extrapolate it to changed source or lower-memory coverage. Any approved measurement uses the oldest supported available real iPhone on the accepted integrated core: seeds **1–10**, all three stages **optimal** for each, 1 passed/0 failed/0 skipped, timing and memory present. Record model/OS, revision, thermal conditions, options, WASM hash, per-stage time, WASM capacity and host footprint separately; optional WebContent samples stay separate, never summed unrelated peaks.
- **Red / unit / parity:** retain the kit's existing missing-stage/memory/non-optimal assertions. **Planner-side only:** compare each seed's recorded `callsSha256` in `real-iphone.json` against the Node baseline hashes from `packages/engine/bench/real-iphone.ts:44` and `plans/reports/real-iphone-kit.md:16`, using identical fixture/solver/options and all stages optimal on both sides. No kit change or new device assertion. Simulator worst-seed reporting is not this pass (`apple/EvenrotaTests/WorstSeedTests.swift:177`).
- **UI / identifiers:** no new surface. `engineCheck.run`/`engineCheck.status` are diagnostics, not a hardware gate substitute (`apple/Evenrota/Debug/EngineCheckView.swift:75`). Profile U begins with new screens below; physical memory evidence cannot be replaced by U.
- **Gate:** recorded physical pass, planner review of memory, integration merged with its matrix receipt, and drift check clear. This draft claims neither pass. A time-limit failure reopens shared `stageTimeLimitSeconds`, request watchdogs, progress copy and UI-test budgets in Steps 2/4/8. Memory pressure or process death reopens worker lifecycle/warm-spare policy and possibly the solving approach/ADR. Do not silently raise limits, remove seeds, accept time-limit parity or switch architectures. Any approved engine change gets its own scope and all parity/frozen gates, then repeats Step 0.

### Step 1. 210w: shared guarded Call operations

- **Files:** `apps/web/src/features/rota/{ops,editor}.ts` and tests; existing `useRotaMonth.ts`, `SlotPanel.tsx`, `features/publish/SwapDialog.tsx` and their tests. `features/publish/revisions.ts` remains the existing public helper boundary.
- **Core / Swift:** pure TypeScript only. Extract edit proposal/validation, current freshness checks, kind updates, Swap commit, snapshots and discard without changing their semantics. Extract private `sortForCover` (`SlotPanel.tsx:51`) into shared `editor.ts`; web calls it. Add atomic `removeSlotCalls`. Store writes, React state, seeds and clocks remain adapters. The full-content guard is correction C2, not this extraction.
- **Red first:** second-holder Replace/Remove/Pin and Swap with peers; ambiguous/full/duplicate refusal; partial Add; atomic remove all; aggregate Hard rejection/pre-existing Hard preservation; Strict messages; delayed count/Grade/Leave/Call change; exact Pin intersection; transitions/legacy keys. Assert both Swap results become Pinned from **unpinned sources**, count-one and team paths (`useRotaMonth.ts:330`–`:353`); assert Apply clears the **whole** kind map, including unrelated/legacy entries (`:323`–`:327`). Characterise cover totals, missing-row zero fallback, name/id ties, non-mutation and unpublished engine order.
- **Unit / parity:** pure input immutability and exact after-state tests, including unknown fields and Call-back metadata. A new `editor-parity.shared.ts` scenario script runs shared ops and the web adapter with fixed deps, comparing Draft/Pins/pending kinds after each action. Distinguish known old semantics from new remove-all or guard corrections. Every refused/no-op action writes nothing and adds no Undo entry.
- **UI:** extend `apps/web/e2e/rota-editor.spec.ts`/staffing journeys with real clicks and existing ids (`slot-panel`, `swap-dialog`, `generate`); add stable `remove-slot-calls`/confirmation ids for the new action. Light/dark/RTL and keyboard access; axe. Native U is N/A until exposed in Steps 6/7.
- **Gate:** W below plus the shared script green. Break-key safety contradiction, changed engine rules or unreviewed semantics stops this round.

### Step 2. 210w: shared generation and restoration policy

- **Files:** `features/rota/{generation,editor}.ts`, `generationJobs.ts`, `useRotaMonth.ts`, tests; `apps/web/src/engine/client.ts` and a shared request-budget helper if needed.
- **Core / Swift:** extract generation prepare/commit and `restoreEditorSnapshot`, preserving existing guards and the route-dependent kind-cleanup trigger. Prepare carries input/Pins/seed/options; partial carries `keep` and inclusive `regenerateFrom`. Commit receives current record/base/result/injected `now`; failed/cancelled/stale results are no-write. Keep Job/React lifetimes outside pure code. Atomic navigation-independent kind cleanup and full-content freshness land only as C1/C2.
- **Red first:** global generation lock; navigation during generation; failed solve preserves Draft; missing department; input/count/Pin/Revision changes; partial boundary; obsolete job cannot release newer lock; cancel then success; generation Undo. Characterise existing post-navigation kind retention before C1, metadata-blind equality before C2, and every Undo reset/retention boundary below.
- **Unit / parity:** identical input/committed state through web/shared paths; Retry keeps seed on unchanged input, Another version changes it. **Match actual web Undo:** max 50 (`useRotaMonth.ts:16`), hook-local `useRef` (`:111`); clear on month/department route change (`:140`), Revision-count change (`:158`), discard (`:379`) and unmount/remount/browser reload. A same-route rerender or unchanged Revision count alone does not clear it. Apple must mirror this view lifetime, not retain a document-wide history across navigation. Restore Draft/Pins/kinds only; retain inputs/Revisions/`lastGeneration`, revalidate and label the latter as a past run. Match the hook's push-at-start/drop-on-no-apply stack behaviour, including its 50-entry cap; navigating away must not resurrect history on completion.
- **UI:** web generate, navigate away/back, Cancel/retry, Another version, partial generation and Undo lifecycle probes; retain toolbar ids. Dark/RTL, keyboard and axe. No native surface; Steps 4/5 supply U. Match current Undo lifetime; any additional clearing/retention needs correction C3 below.
- **Gate:** W; pure imports contain no DOM/React/Zustand. Preserve seeded outputs and count-one contracts. Each approved correction below needs its own red regression and review; pin these dependencies for isolated 210a work and reconcile them before integrated acceptance. `generationJobs.ts:169`–`:213` is the baseline; its route comments do not override executable hook cleanup.

**210w correction rounds, each separately reviewed and committed after Steps 1–2:**

- **C1: navigation-safe kind cleanup.** Red regression: generate, leave route/unmount, complete, return; stale kinds remain today. Move boundary cleanup into atomic generation commit with Draft/metadata; preserve kinds before partial boundary, no cleanup on failed/stale/cancelled jobs. This changes web behaviour first.
- **C2: full-content freshness.** Red regression: change only `callBackHours`/other Call metadata or Pin content while preview/generation is pending; old triple equality wrongly accepts. Use a separate complete-input/Call/Pin token at asynchronous commits; preserve `sameCells` publish semantics. No Apple parity claim before the reviewed web change lands.
- **C3 only if Undo lifetime changes:** default is Step 2's exact hook lifetime. Any retained history across navigation, extra reset on same-route restore/Revision replacement, or changed completion lifetime requires its own failing lifecycle regression and separately approved web correction commit before Apple adopts it. Never hide it in C1/C2 or a bridge refactor.

Each correction retains W and shared-script coverage; record red/green evidence and its exact source revision. Isolated native implementation may consume reviewed, pinned corrections before merge under the addendum. Do not claim integrated parity until dependencies are accepted and integrated. Native test dispatch still needs its existing approval; batch broader checks at milestones.

### Step 3. 210a: view and edit bridge, with its parity subset

- **Files:** new `apple/core/rota.ts`, `core/{entry,protocol}.ts`, `Evenrota/Engine/EngineMessages.swift`, `Evenrota/Rota/{RotaCore,RotaSnapshot}.swift`; `RotaCoreTests.swift`, `RotaParityTests.swift`; `scripts/make-rota-goldens.mts`, `Fixtures/rota-{script,goldens}.json` and required registration.
- **Core / Swift:** implement only the view/edit kinds below. Shared TypeScript owns dates/capacity/Grade/grouping/validation/state writes. Swift decodes DTOs/raw state, not domain rules or JSON-member edits. Reuse `{ value, idsUsed }` and `DocumentSession.edit` (`apple/core/inputs.ts:43`, `Store/DocumentSession.swift:157`).
- **Red first:** missing/refused/accepted kinds, malformed input, second-holder identity, stale token, unknown fields, legacy `missing`, excess Calls, duplicate breaks, fairness order, home Call-back metadata and unchanged schema/Revision bytes.
- **Unit / parity:** **view/edit goldens subset** generated by direct shared web operations, not `runRota` on both sides. Fixed ids/today/now; Swift replays in real WKWebView and compares read DTOs and full state after edits, Swap/Undo/discard/reload. Include legacy kinds/count-one cases; `--check` refuses drift. No solve belongs here; any added solve first asserts every stage optimal on both runtimes before same-seed Calls, otherwise parity is inconclusive.
- **UI / gate:** no new screen; probes are unit tests, not U. Retain Shell journeys/audits (`screen.rota`, `settings.engineCheck`). H/W plus new core/parity tests on SE; existing six goldens stay green. One builder round/commit, no schema bump or frozen-fixture refresh.

| Step 3 core kind | Request and result |
|---|---|
| `rotaView` | State/department/month/editing/today -> ordered dates/Slots/holders, identities/Pins/break associations, required/assigned/missing, published/dirty state, Opening Balance/Due Date summaries and `neverGenerated`/actions. `missingPlaces = sum(empty.missing ?? 1)`; affected cell count stays separate. Holder DTO includes optional `callBackHours` and Slot presence. |
| `rotaCandidates`, `rotaPreviewEdit` | State + explicit source/action -> candidates/proposal, full before/after validation and freshness token. Candidate DTO carries `coverMode`, core-computed `fairness` rows (including `doctorId`/`total`) and core/shared-ordered status groups; never Swift fairness/sorting. Inject core `validateRota`; web uses its worker. |
| `rotaCommitEdit` | Current state + preview/action/token -> rechecked Add/Replace/remove one/all/Pin/Swap, raw state + previous snapshot, or refusal. Never arbitrary unchecked Calls. |
| `rotaRestoreSnapshot`, `rotaDiscardChanges` | Current state/month + guarded snapshot or published-working-copy discard -> state; restore editor fields only, preserve other months/history; discard refuses unpublished months. |

Reuse `.validateRota`/`.slotCandidates`, shared `shiftMonth`, coded errors and engine reasons. Live validation runs on load/input/Draft changes with 150 ms debounce/latest-request guard; failures stay visible/retryable (`useRotaMonth.ts:393`).

### Step 4. 210a: generation/explanation bridge, lifetime, lock and recovery

- **Files:** generation/What-would-it-take additions to Step 3 bridge/protocol/Swift messages and goldens; `Evenrota/Rota/{GenerationCoordinator,RotaModel}.swift`, `RotaGenerationTests.swift`, `RotaParityTests.swift`, `EngineHostTests.swift`, `DocumentSessionTests.swift`. Touch host/session/AppEngine/EngineCheck only if required for the shared lease.
- **Core / Swift:** bridge the table below, plus one app-wide solve lease tagged by job/session/document/department/month, covering Generate, What would it take and Debug Engine check. Hold through cancellation cleanup; late jobs cannot unlock new ones. Prove first-use creates one host. Swift owns Tasks/UI; TypeScript prepares/commits. Named utility lanes are scoped to session/month.

| Step 4 core kind | Request and result |
|---|---|
| `rotaPrepareGeneration`, `rotaCommitGeneration` | State/month/mode/from/seed/options -> input/token/budget/editor snapshot; current state/token/successful result/now -> new state or typed no-write refusal. The originating view owns the snapshot lifetime. |
| `rotaPrepareWhatWouldItTake`, `rotaPreviewDraft`, `rotaCommitDraft` | Unpublished shortage/input/current Calls/Pins/seed -> solve request; proposed whole Draft -> validation/change list/breaks/shortages/token; guarded commit rechecks freshness/Hard safety, applies Calls, clears the whole kind map and returns one prior snapshot. |

- Utility `rota*` kinds never run HiGHS. Use existing `EngineHost.generate`/`.whatWouldItTake`; `SOLVE_KINDS` keeps fresh-worker cancellation (`apple/core/protocol.ts:34`). **Generation/explanation goldens subset** is separate from Step 3. Record same-run stage evidence in the test harness: WhatWouldItTake's public DTO has no stages (`packages/engine/src/types.ts:535`), so trace the same solve through the existing injected `Solver` seam (`packages/engine/src/generate.ts:84`, `:119`) in the parity harness, never infer optimal from `possible` or another run. Missing stage evidence is inconclusive.
- Generation survives tab/month navigation while its owning session lives; show running month/return action. Source-month edits/Undo/discard are locked; input changes stale the result. Ending the owning document session/background interruption cancels without writes. Conflict/reload/restore invalidates tokens. Generation lifetime does **not** extend Step 2's view-local Undo lifetime.
- Solve outside `DocumentSession.edit`, whose transform can retry; only guarded pure commit runs inside. Preserve unrelated fields and await settled edits before preparing. Match web Undo: push the captured snapshot when generation starts, drop it on no-apply, and never push again at completion or resurrect it after navigation. Characterise the full-stack cancellation case; any changed retention needs C3. Save failure keeps normal retry/banner semantics.
- Cancel terminates task/worker; cancelled/superseded are not alerts. Timeout/restart has retry. Shared watchdog budget is currently 3 × 20 s + 30 s (`apps/web/src/engine/client.ts:35`); Apple currently times only utilities (`Engine/EngineHost.swift:106`). Timeout releases lease with no write; revisit only if Step 0 changes solve policy.
- **Red first:** each bridge kind, delayed cancel/count/reload, competing session requests, navigation, restart/timeout/failure/save refusal, utilities after cancellation and obsolete lease release; real-worker Cancel then success. Assert JSON/no-write/one snapshot and no duplicate solve on session retry.
- **Unit / parity:** Step 2 seeds/options; new generation/explanation subset plus unchanged view/edit subset. **Every stage must be optimal on both sides before same-seed Call comparison**; time-limit is inconclusive, neither diff failure nor pass. Same-run traces cover explanation solves without changing solver rules/bytes.
- **UI / gate:** production journeys arrive in Step 5 (`rota.generate`, `.cancel`, `.retry`, `.runningMonth`). H/W and focused native tests; retain new/changed classes plus Shell including Engine check on SE then Pro Max under lock for native acceptance. Batch broader N at the milestone, or when shared UI-test helpers/existing screens change. No stale write, unbounded spinner or concurrent solve.

### Step 5. 210b: Draft month and generation controls

- **Files:** `Evenrota/Rota/{RotaScreen,RotaMonthView,RotaGenerationControls}.swift`; `Shell/{SectionScreen,RootView}.swift`; `Inputs/InputsScreen.swift` (`SectionRouter` currently lives there); `Localizable.xcstrings`; `RotaUITests.swift`, responsive view-model tests.
- **Core / Swift:** replace the Rota placeholder routed through `apple/Evenrota/Shell/SectionScreen.swift:22` (shared fallback; `integration/20261028:apple/Evenrota/Shell/SectionScreen.swift:25`). Add a month target to `SectionRouter`; wire Go to the Rota and Inputs return at the same month (`apple/Evenrota/Inputs/InputsScreen.swift:9`). Current month on first entry; explicit navigation wins. Empty department leads to Setup. Render `rotaView`, never calculate staffing in Swift.
- Render the design contract's date-grouped iPhone list, full names, Pins/breaks, day indications and Slot identity. **Above the toolbar**, render Opening Balance and Due Date summaries/actions, matching `apps/web/src/features/rota/RotaScreen.tsx:154`. Core supplies banner visibility/severity and `neverGenerated`: `calls.length === 0 && lastGeneration === undefined` (`:79`). A generated-empty Draft retains regeneration/version controls. Preserve excess Calls and visible content while validation is pending/failed.
- Generate on a nonempty Draft confirms replacement with Pins retained. Another version changes seed. Partial generation requires an inclusive in-month boundary. Busy UI gives elapsed time and truthful general stage wording, not a fabricated live stage stream. Label `optimal`/`time-limit`/failed outcomes plainly. Time-limit output may be shown for ordinary user inputs, but every parity fixture remains inconclusive until all stages are optimal.
- **Red first:** no department/missing month; multi-holder last row; shortage sum; narrow/AX5/router; disabled non-running Slots; stale validation; published full-generation refusal. Test Opening Balance missing/skipped/resolved and first-month visibility; Due Date unset/published suppression, future/three-day/overdue states in both time zones; never-generated versus generated-empty toolbar. Replace the placeholder assertion with a real screen assertion.
- **Unit / parity:** compare view ids/order/demand/break mapping, both banners and toolbar state with Node; include `missing ?? 1`, Holiday precedence, excess Calls and removed-Slot fallback. **First assert every stage optimal on both runtimes**, then compare full/partial same-seed Calls. A time-limit fixture is inconclusive, neither Call-diff failure nor pass. Save/relaunch preserves state.
- **UI:** U + audit for month and confirmation/partial sheets. Ids: `screen.rota`, `rota.month.previous`, `.next`, `rota.inputs`, `inputs.goToRota`, `rota.generate`, `.anotherVersion`, `.regenerateFrom`, `.cancel`, `.retry`, `.runningMonth`, `.status`, `.shortages`; `rota.openingBalance`, `rota.openingBalance.fix`, `rota.dueDate`, `rota.toolbar.neverGenerated`, `rota.toolbar.generated`; `rota.slot.<date>.<slotId>`, `rota.call.<date>.<slotId>.<doctorId>`. Tap banner repair; verify both toolbar states, generation/cancel/navigation/partial/relaunch and imported read-only month, with no clipped last Call.
- **Gate:** H/W, new native journeys, then N on the 210b merge. Full names, U screenshots, geometry and audits are separate evidence.

### Step 6. 210c: Call detail, Find cover, Add/Replace/remove and Pins

- **Files:** `Evenrota/Rota/{CallDetailView,CandidateListView,BreaksView}.swift`, `RotaModel.swift`, `Localizable.xcstrings`; `RotaEditingTests.swift`, `RotaUITests.swift`, parity scenarios.
- **Core / Swift:** use Step 1's guarded operations. Selecting a holder always sends all three identity fields. Add is explicit and preserves peers; Replace never means clear the entire Slot. Manual Add/Replace auto-Pin the new Call. Remove one deletes only that Call/Pin. Remove all deletes the selected date/Slot's holders/Pins in one atomic commit and one Undo snapshot. Clear only affected transition kinds, then apply the existing published-mode `cover` attribution for Add/Replace. Count decrease never performs removal by itself.
- Candidates show Free / Would break / Busy / Blocked with reasons; Busy/Blocked cannot be chosen. Published working copies show **Find cover**, sorted within groups by shared `sortForCover` using core-computed fairness rows from the candidates DTO; Swift never calculates fairness or re-sorts. Unpublished candidates keep engine order. Ship heading/order/`cover` marking together. Whole-Draft validation rejects new Hard without a write; ordinary Strict trades retain web apply-with-explanation behaviour. Imported/Pinned Hard problems stay visible.
- Published viewing is read-only until Make changes; errors have retry and cancellation returns focus. For **home Slots in editable detail**, initially show each holder's `callBackHours` read-only, with absent distinct from zero, matching field placement at `SlotPanel.tsx:337`; other Slots omit it. Preserve the DTO/raw value. Milestone 2 adds a separately tested entry round through the shared operation, including Arabic number handling, validation, exact identity, absent/zero distinction and persistence. Refresh delayed candidates/proposals; Pin actions use exact identities and validation never rewrites Calls.
- **Red first:** second-holder Replace preserving peers; one/all removals with Cancel; partial Add; capacity changes; forbidden Grade/duplicate date; aggregate Hard/Strict; stale Pin; excess Calls; aggregate breaks and duplicate break-id collisions; reload. Test Find cover heading/order/ties/marking and unpublished order, home-Slot Call-back absent/zero/nonzero per holder, non-home omission and no editing control.
- **Unit / parity:** each action and refusal through web/shared/core paths; same snapshot bytes and unknown-field preservation. Undo each removal restores Calls/Pins/kinds exactly. Wrong-source and scalar-map mutations must fail. Revalidate restored Calls against current inputs without changing those inputs.
- **UI:** U + audit on detail, candidates, confirmation, breaks and retry. Ids: `rota.add.<date>.<slotId>`, `rota.replace.<call>`, `rota.remove.<call>`, `rota.pin.<call>`, `rota.removeAll.<date>.<slotId>`, `rota.removeAll.confirm`, `rota.findCover`, `rota.candidate.<doctorId>`, `rota.candidates.retry`, `rota.callBackHours.<call>`, `rota.break.<key>`, `rota.makeChanges`, `rota.undo`. Verify cover heading/order and stored kind after a real selection, read-only hours, peers and full VoiceOver labels; audit the final AX5 holder.
- **Gate:** H/W and focused U journeys. No direct Swift business rule, name truncation, swallowed refusal or multiple snapshots for remove all.

### Step 7. 210c: Swap, Undo and discard

- **Files:** `Evenrota/Rota/{SwapView,RotaModel}.swift`, `Localizable.xcstrings`; `RotaEditingTests.swift`, `RotaParityTests.swift`, `RotaUITests.swift`; shared fixes only if a characterised defect is approved.
- **Core / Swift:** select two explicit Calls, filterable by Doctor. Preview validations/new/removed breaks; reject new Hard and confirm other trade-offs. Same date/Slot is a no-op; absent/ambiguous source refuses. Apply exactly two replacements and preserve peers and unrelated Pins/order. **Always Pin both resulting Calls, even if both sources were unpinned**, replacing any source Pins in count-one and team paths (`useRotaMonth.ts:330`–`:353`). Record transition-specific Swap kinds, one Undo snapshot; recheck at Confirm.
- Undo restores the last editor snapshot (max 50) through core and live validation, with **Step 2's hook-equivalent lifetime**, including loss when leaving the Rota view or changing month/department. Snapshots belong to the originating document/month and Revision-count epoch. Any stronger reset on same-count Revision replacement or same-route document restore requires reviewed web correction C3 first. Discard follows the scope contract; sheet Cancel only abandons its uncommitted proposal.
- **Red first:** two teams/second-holder selection; unpinned sources become two Pins in both count-one/team paths; peers unchanged; same-cell no-op; empty source; delayed inputs; new Hard/Strict confirmation; direct edit clears relevant Swap kinds; reload keeps kinds but clears Undo; Undo restores kinds; route/unmount/Revision-count/discard resets; discard clears Pins/kinds/Undo.
- **Unit / parity:** Step 3's script compares entire state after Swap, Undo and discard, plus deterministic `diffCalls` results for 211. Keep old count-one keys readable. Canonical triple equality is not enough for metadata-preservation assertions.
- **UI:** U + audit for `rota.swap.<call>`, `rota.swap.filter`, `rota.swap.target.<call>`, `rota.swap.preview`, `rota.swap.confirm`, `rota.undo`, `rota.discard`, `rota.discard.confirm`. Seed an invented imported Revision, Make changes, Swap with peers, Cancel a second preview, Undo, Swap again, relaunch, discard and relaunch. Verify official Calls/Revision bytes throughout.
- **Gate:** H/W, focused journeys, then N on the 210c merge. No publish side effect or new Revision is allowed.

### Step 8. 210d: What would it take and partial shortages

- **Files:** `Evenrota/Rota/WhatWouldItTakeView.swift`, `RotaModel.swift`, `GenerationCoordinator.swift`, `Localizable.xcstrings`; `RotaExplanationTests.swift`, `RotaParityTests.swift`, `RotaGatesUITests.swift` and parity script cases.
- **Core / Swift:** offer only on **unpublished Drafts with `holders.length < required`**, including partial staffing (`SlotPanel.tsx:424`). Published working copies never offer it. Core prepares current input/Calls/Pins/seed; acquire the shared solve lease and run `whatWouldItTake`. Show possible/impossible, engine reasons, added breaks and new shortages. Review **the whole Draft**, every affected Call/date/Slot; individual candidates do not establish joint feasibility.
- Apply only if `possible && calls`, after whole-Draft Hard guard and current-input/full-Call/Pin token check. Shared `applyCalls` orchestration uses `applyDraftCalls`, retains only exact triple Pin intersection, preserves proposal peers, **clears the entire pending-kind map** (`useRotaMonth.ts:323`–`:327`) and pushes one snapshot. Cancel/retry/timeout/navigation/restart follow Step 4. Impossible results never offer Apply.
- **Red first:** partial count 2; count-one missing field; jointly impossible candidates; lost coverage elsewhere; new Hard; stale count/Leave/Pin; delayed answer; Cancel/retry; exact Pin intersection; whole-map kind clearing including unrelated/legacy entries; Undo whole-Draft Apply. Test action availability only for unpublished shortages.
- **Unit / parity:** same input/current Calls/Pins/options/seed through web worker and Apple. **Assert every solve stage optimal on both sides before same-seed proposed-Call comparison**, then compare shortage deltas, breaks and committed state; time-limit is inconclusive, neither diff failure nor pass. Non-solving refusals/impossible results are tested separately and claim no solved-Call parity. Capture same-run stage evidence via Step 4's parity harness; `possible` alone proves no stage status. Partial regeneration boundaries apply to Regenerate from, not all manual edits; no clock-based past-date lock (`plans/011-publish-revisions-swaps-cover.md:115`).
- **UI:** U + audit for `rota.whatWouldItTake.<date>.<slotId>`, `rota.what.cancel`, `rota.what.retry`, `rota.what.changes`, `rota.what.apply`. Test partial staffing, impossible result, whole-Draft review, Cancel, applied proposal and Undo. Keep the source Call visible or restore focus on dismissal.
- **Gate:** H/W and focused explanation parity/journeys. No apply based only on the returned `possible` flag.

### Step 9. 210d: integrated evidence and checkpoint-2 handoff

- **Files:** `RotaGatesUITests.swift`, applicable Rota/native parity tests, test-class manifest/preflight registration; `plans/reports/210{w,a,b,c,d}.md` and planner's eventual 210–214 register update. Product files only for a reproduced in-scope failure. No new feature.
- **Core / Swift:** verify the whole flow through Setup/Inputs → generate → edit → reload, plus imported working-copy edits. Preserve imported Revisions, unknown fields and backup round trips; wire no later-plan controls. Reports state exact base/head, tested source, sizes, devices and failure/retry history.
- **Red first:** any discovered defect gets a specific failing test before repair. Keep the original assertion/audit. Prove mutations for omitted source Doctor, dropped `missing ?? 1`, weakened stale-count guard, cell-only Pin intersection, two-snapshot Swap and ignored cancellation are caught, then restore them completely.
- **Unit / parity:** all scripted states; real-worker same-seed default/team comparisons under New York and Riyadh. **First assert every stage optimal on both runtimes**, then compare canonical Calls and full input/Draft/Pins; time-limit is inconclusive, never a Call-diff failure or pass. Planner decides whether solver/input/options changes invalidate Step 0 and require repeating it.
- **UI:** U for all ids, iPhone conflict/save recovery, full last rows, immutable imported Revisions and chrome clearance; existing Setup/Inputs/import/backups journeys. Retain store/session concurrency units. Simulator results cannot prove physical VoiceOver, audit or memory acceptance.
- **Gate:** H/W/N, concrete native design review and checkpoint-2 report. Retain applicable physical iPhone and later-runtime acceptance; carry unresolved checks into 214 explicitly, never as passes.

## Gate commands and evidence

These are future build commands only. Respect the owner-run matrix; do not run, stop, requeue or contend with it during this planning task.

**H: host/native build.** After drift checks and within the approved run scope, bootstrap per `plans/EXECUTOR-PROMPT-P23.md:41`; then typecheck core, check assets, schema and all existing six golden generators plus the new Rota generator. Step 0 remains physical acceptance, not permission for extra native runs. `make-rota-goldens.mts --check` must also enter future preflight. Record deterministic core bytes and WASM checksum. Build with **0 warnings**, not merely no new warnings:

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

The full N command has no `--only` filter and uses the iPhone-only matrix: SE (3rd generation)@26.0 and iPhone 17 Pro Max@27.0. Verify the runner's configured matrix before an approved invocation. **Batch full N at coherent delivery milestones**, retaining the required journeys from 210b/210c/210d and rerunning affected coverage when shared UI-test helpers or existing screens change. 210a focused acceptance covers new/changed classes plus Shell including Engine check on SE then Pro Max. Before full N, run new/changed classes on SE with the same media/lock. Keep serial, source-pinned queues and the lock file. Preserve targeted verification: test-only fixes on both phones, layout classes SE then Pro Max; shared behavior can require a new full leg. Every invocation remains subject to its existing approval scope; this paragraph grants no extra run. Pending queues never count as passes.

For each native merge, gates a–c cover removal/zero, Arabic/digits and both time zones. Gates g–j require 0 build warnings, unit/UI counts, inspected portrait/landscape screenshots and actual audits. Gate k records the offline journey; gate l records only `evenrota-core://` resources and 0 app/WebKit Internet sockets using the existing harness under the shared lock. A simulator network observation is labelled as such, not physical Airplane Mode. Gate e uses the invented full-size fixture and imported-Revision regression; any owner-file checks stay planner-local and counts-only. Gate f runs `npm run check:privacy` and `npm run check:privacy -- --ref <build-branch>` with prerequisites; missing private scan inputs are reported to the planner, never opened or printed by this builder. No changed solver/golden can bypass its frozen checks.

## Risks and recommended defaults

1. **Physical parity/time/memory:** optimal host or simulator solves do not prove the phone. Default: retain Step 0 physical acceptance and unchanged 20 s stage policy until evidence warrants an approved shared change; record memory with its actual meaning.
2. **Stale writes and concurrent solves:** the host has fresh workers/lanes, not an app-wide business lock; session transforms can retry. Default: one app-wide solve lease, solve outside `edit`, guarded pure commit and full-content fingerprints; cancellations and save conflicts never overwrite the Draft.
3. **Incomplete extraction:** low-level pure ops omit guard/Undo/kind orchestration; Swap and ordinary break keys differ. Default: 210w characterisation before extraction, regression-backed shared fixes only, no Swift rule copy.
4. **Dense multi-holder accessibility:** long names, AX5, multiple Slots and recycled List edges can hide Calls or destabilise audits. Default: growing iPhone date list, duplicate-safe identities, mandatory ListEdge placement and zero Rota allowance. Stop with evidence if placement fails; use focused verification and milestone N, never add an exception.
5. **Revision and metadata loss:** scalar assumptions, old pending keys, Call-back fields and removed Slots can corrupt working copies. Default: exact triple operations, opaque/raw JSON, append-only Revisions, one Swap snapshot, restore/reload parity and explicit 211 handoff.

## Owner open questions, with recommended defaults

- **Split:** retain 210w (Steps 1–2 plus separate C1/C2 and any C3 correction rounds), 210a (3–4), 210b (5), 210c (6–7), 210d (8–9) as reviewable implementation slices. Deliver usable milestones per the addendum; milestone delivery is not release or distribution approval.
- **Swap/discard boundary:** should these extend to an unpublished month? Recommended: preserve the web/glossary behaviour specified here: Swap and full discard on a published/imported working copy; Undo and sheet Cancel on an unpublished Draft. A new unpublished reset baseline needs an explicit shared product decision.
- **Memory ceiling:** what device/physical-memory budget should become a permanent acceptance threshold? Recommended: use the oldest supported available iPhone, require complete kit measurements and no termination, then have the owner/planner set any ceiling from those results. No invented MB threshold or host-footprint-only claim.
- **Call-back editing:** required for Milestone 2. Add a bounded 210c round using `setCallBackHours`, Arabic number handling and parity. Initial read-only display is not completion. Never reinterpret it as rest/fairness data.
- **What would it take on published working copies?** Default: no, match the web; Step 8 is unpublished-only.
- **Find cover complete in 210c?** Default: yes, heading, fairness ordering and `cover` marking in the same Step 6 commit; 211 keeps publishing/backup/history.
- **Implementation start:** resolved by the owner's build-now decision in the execution addendum. Applicable hardware/integration acceptance remains required; it is not a blanket prohibition on isolated implementation.
- **Separate reviewed web corrections C1/C2 and any C3 approved?** Default: yes, each with a regression that fails first and an independent review/commit; claim parity only after each web change lands. Default Undo remains hook-equivalent.
- **Latest-Revision-only viewing until 211 history?** Default: yes, no dead History control.

## Contract concerns and final design check

No 215b data rule is rejected. Its old introductory requirement to measure *before writing the detailed plan* is superseded by the owner. “Shared ops” means reusable low-level TypeScript today, not an already complete core editor. “Remove all” means the selected date/Slot and needs a new atomic operation. “Swap” and “discard” need the published-working-copy boundary above. These clarifications preserve the contract rather than weaken it.

Before dispatch and each native merge, review against `plans/019-design-system.md` and `design/README.md`, plus the concrete native bullets above. Check type roles, full names, contrast, bare symbols, action hierarchy, alignment, centering, row baselines, gutters, chrome clearance and clipping edges. Check visible-by-default content and Reduce Motion. Tap every control, including banners, Find cover and retries; check keyboard/accessibility actions where supported. Repair product defects and repeat focused proof without weakening audits.

This plan text is not execution evidence. Report implementation, verification and integration separately using the addendum. Applicable hardware/integration and release acceptance remain required; the earlier blanket implementation-start restriction is superseded.
