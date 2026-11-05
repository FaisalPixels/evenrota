# iPhone execution addendum

EvenRota is an iPhone-only product. Product scope, layouts and acceptance
coverage in this plan are exclusively for iPhone.

Plan 210w Steps 1–2 are the shared TypeScript/web prerequisite only: they
extract editor and generation policies, add atomic remove-all behavior, and
characterize the existing guards. The earlier physical iPhone 16 Pro Max
solver prerequisite passed with all 30 stages optimal. This web slice does
not rerun or establish device coverage; later RC testing remains required.
Steps 1–2 do not install an app, change signing, run native tests, or access
staff data.

## Authority and sequencing

This is the execution addendum to [Plan 210](210-apple-rota-editor.md), not a
competing plan. The owner's decision is: **“Option 1: build now, keep all
acceptance checks required.”** Isolated implementation may proceed while
baseline acceptance or integration is unresolved. This supersedes the older
requirement to wait for every preceding accepted merge before starting
210a–210d; it does not turn implementation, a local pass, or an open PR into
acceptance or integration.

Plan 210 retains its shared TypeScript contracts, full Call identities,
stale-write protections, solver/parity requirements and regression coverage.
Its numbered slices are implementation units, not separate product releases.
The milestones below group those slices into usable deliverables. Drift
review remains required: record the exact base and dependencies of each
isolated branch and reconcile them before integration.

This addendum governs over older sequencing and platform language in Plan
210 and its historical references. Only iPhone product layouts, device
matrices and acceptance tasks apply. All applicable iPhone checks remain
required.

## Delivery milestones

| Milestone | Usable deliverable | Existing plan mapping |
|---|---|---|
| **1 — Working Draft Rota** | Generate → review → edit → close/reopen without losing changes. | 210w shared policies, 210a bridge/controller, 210b visible month and the safe basic-edit portion of 210c. A read-only month screen alone does not complete this milestone. |
| **2 — Complete scheduling** | Find cover, Swap, Pins/Undo, Call-back-hour entry and explanations. | Remaining 210c scheduling controls and 210d explanations. Preserve shared Published/Draft action boundaries. Include a bounded Call-back-hour editing round using the shared operation, Arabic number handling and parity; read-only hours alone are not completion. |
| **3 — Complete product** | Publish/Revisions, recovery, exports, Fairness and Compare. | Plans 211–213 and their existing data-safety contracts; complete Home/Settings entry points without dead controls. |
| **4 — Release candidate** | Accessibility, offline/data safety, physical devices, privacy/archive, authorized TestFlight and independent review. | Plan 214 and all unresolved applicable acceptance/release checks, including hosted CI. Release-candidate completion does not authorize submission or public launch. |

**Current priority:** review the bounded Insights checkpoint, then prepare
one frozen-candidate acceptance matrix and a conditional iPhone verification
proposal for the remaining scheduling and product workflows. Preserve prior
Working Draft evidence; do not count core/model tests as UI acceptance or
integration.

## Department-configurable physician coverage

**Owner decision:** “It varies by Department; support both configurations.”
Junior Resident, Senior Resident, Specialist and Consultant remain distinct
Grades. Training Level, Grade eligibility, approved competency and supervisory
authority are separate concepts; a title alone grants no clinical authority.
This section records the agreed configuration requirement, not implemented
capability or acceptance of the report's wider policy proposals.

### Two supported configurations

| Configuration | Requirement | What must not happen |
|---|---|---|
| Separate required Specialist position | Configure a distinct Specialist Slot with its own demand and eligibility, alongside the Department's other required Slots. | Filling the Senior Resident Slot must not satisfy the Specialist requirement or hide its shortage. |
| Approved Specialist alternative | Explicitly allow the Specialist Grade in the designated senior decision-maker Slot, with the Department's approved eligibility and preference/fallback order. | Specialist must not become eligible for every senior or Consultant-only Slot merely because the alternative is allowed in one position. |

The Department owns these choices; the designated Slot carries the concrete
eligibility/demand configuration. Do not introduce a global title hierarchy or
an app-wide toggle that silently rewrites every Slot. The configurations can
coexist for different positions in one Department. Keep the existing one-Call-
per-Doctor-per-date constraint: qualifications must not double-count one Doctor
as two required people. Existing ordered Grade eligibility is a starting point,
not evidence of current privileges or enforced supervision.

Existing Departments retain their current Slots, demand and eligibility. Do
not infer a mode from Grade names or silently change defaults, Pins or saved
Calls. Configuration changes require an impact preview and confirmation;
pending generation/edit proposals must become stale when relevant inputs
change. Preserve historical Revisions and report affected existing assignments,
rather than silently rewriting them or certifying them as qualified cover.

### Delivery and acceptance within the existing milestones

1. **Milestone 2, first physician slice:** use invented four-Grade Departments
   to prove both configurations through Setup, generation, candidate selection,
   Find cover, Swap, Pins/Undo, save/reopen and shared/native parity. Reuse
   existing Grade/Slot rules before introducing a new policy model.
2. **Capability/dependency design slice:** define approved and time-valid
   competencies, supervision/escalation dependencies and full-interval coverage.
   Confirm governance, policy applicability and first-release scope before
   implementing these extensions. Backup links and resident Attachments are
   not supervision credentials; unsupported checks stay explicitly unverified.
3. **Milestone 3:** preserve the selected configuration and actual Grade/Slot
   identity through Publish/Revisions, exports, backup and restore. Keep
   qualified coverage distinct from raw assigned headcount.
4. **Milestone 4:** retain all affected iPhone accessibility, offline,
   physical-device, privacy/archive, hosted-CI and independent-review gates.

| Acceptance case | Required evidence |
|---|---|
| Four distinct Grades | Create/edit/save/reopen without conflating Specialist and Consultant or deriving authority from Training Level. |
| Separate Specialist position | A filled senior position leaves the unfilled Specialist position visibly short; no double-counted Doctor. |
| Approved alternative | Specialist can fill only explicitly permitted positions; disallowed junior substitution and unapproved Consultant substitution are refused. |
| Department isolation | Two Departments can use different configurations without either changing the other's eligibility or demand. |
| Configuration change | Preview impact; reject stale generation/edit proposals; preserve history and expose newly invalid assignments/Pins. |
| Shared action consistency | Generation, Add/Replace, Find cover, Swap and Undo apply the same relevant shared rules; unknown fields and unrelated Calls survive. |
| Persistence and recovery | Save/reopen and backup/restore preserve configuration, Grade identities and shortages; legacy documents keep their semantics. |
| Later capability/dependency extension | Missing/expired privileges, absent or partially available supervision and dependent Swaps cannot be presented as verified coverage. |

Scalar Call-back-hour entry remains Milestone 2 work, not actual-work/recovery
accounting. A time-stamped actual-work ledger, timezone/handover semantics and
accounting rules need their own approved design. Do not adopt the supplied
report's unverified legal limits, change solver priorities or promise a
compliance certificate. Institution/jurisdiction, authority approval ownership,
escalation availability and expanded first-release scope remain open decisions.

## Execution rules

- Keep focused regression checks during implementation; batch broader
  verification at coherent milestones on a pinned candidate. Do not rerun
  every broad suite for every small edit. Retain all required coverage and
  change-triggered checks; record any deferred verification explicitly.
- Parallelize only independent work on separate branches/worktrees with
  explicit file ownership. Dependent work waits for its required evidence;
  do not have two writers editing the same files or competing for a native
  test host.
- Keep unresolved checks and prior failures visible. Implementation progress
  does not count as acceptance. A skip, time limit or queued run is not a
  pass; do not weaken assertions, audits or solver limits to clear a gate.
- Leave billing untouched. Hosted CI remains a release requirement; local
  verification is useful evidence, not a substitute for hosted acceptance.
- Preserve existing approvals and their bounds for native runs, simulator
  lifecycle, cleanup, merges and distribution. This text authorizes none of
  those actions by itself. Before an approved native run, check for competing
  work and stop rather than interrupt it. Preserve frozen sources and prior
  evidence; no extra run, retry or cleanup beyond the approval.
- Keep each frozen verification candidate separate from concurrent plan
  drafts. Apply documentation changes after the checkpoint or in an isolated
  worktree; never expand test scope or alter its recorded source manifest.

## Progress reporting

For **each milestone**, report:

- **Implemented:** which usable behavior exists and which remains unbuilt.
- **Verified:** exact tested revision, checks/devices and results, with gaps,
  skips and failures retained. Focused evidence is not full acceptance.
- **Integrated:** what is actually merged into the target branch and verified
  together. An open PR, local checkpoint or isolated candidate is not integrated.
- **Remaining blockers** and the **next usable deliverable**.

Use these separate states rather than a single “done” label or an unsupported
percentage. Link evidence and PRs where available.

## Timing

The earlier **4–9 weeks was a rough estimate, not a measured forecast**.
Re-estimate after the first usable Rota milestone using actual delivery and
verification time, including time spent blocked on approvals or environment
availability. Do not present that earlier range as a commitment.

## Bounded milestone verification

This section extends the delivery milestones and execution rules above; it
does not create a separate plan or grant native-run, retry, cleanup, merge or
distribution approval.

### Finish and review the current checkpoint

Keep the approved candidate frozen through its before/after source-hash
checks. Review the exact invocation, toolchain, build exit, counted warnings,
raw notices and individual test results. The exit condition is a reviewed
result, not necessarily a pass. Zero tests after a build failure is not test
coverage. Preserve the original evidence before preparing a correction.

Insights v1 checkpoint reviewed: the approved SE/iOS 26.0 build and eight
`InsightsTests` passed, with zero failures/skips and zero counted build
warnings (raw toolchain notices retained separately). Manifest
`8a861a00caef558aa60b9f1ecce091020acf72ad225952739ba6fc3217ca740a`
matched all 906 paths before/after. Evidence remains in the
[verification session](https://app.devin.ai/sessions/ae22fe53276148f0acefa5aec8a14e82),
run `20261101-082407`. This closes focused compilation/core/model verification,
not UI, accessibility, integration or release acceptance.

### Reusable verification-host runbook

Keep one host runbook with the verification evidence, referenced by each
batch proposal. Update observed values, not assumptions; do not embed local
credentials or private data. The host is infrastructure for iPhone testing,
not a product target.

| Field | Required record and readiness check |
|---|---|
| Toolchain | Exact Xcode/build number, Node version/architecture and available simulator runtimes. |
| Dependencies | Existing dependency locations/link targets and required package availability; no automatic installs or upgrades. |
| Simulator lock | Approved VM-wide path, ownership/acquisition/release convention and holder identity. Never bypass another holder or remove its lock. |
| Safety | Check for competing builds, tests, debuggers and writers before acquisition and again under the lock. A lock only coordinates clients that honor it. |
| Storage | Available capacity before a build; stop on insufficient space and request bounded cleanup separately. |
| Candidate | Base revision, complete source inventory/hashes, overlay hash, changed files and expected selected-test inventory. |
| Evidence | Unique directory, invocation logs, build/test XCResults, before/after hashes and prior-evidence preservation check. |

Before requesting the next batch approval, perform permitted inexpensive
readiness checks. Do not consume a new native invocation, start a simulator,
modify dependencies or repair the host as an implicit readiness check.
Repeat transient safety/storage checks immediately before execution.

Observed host baseline from that report: Xcode 27.0 (`27A266a`) at
`/Applications/Xcode-27.0-RC.app/Contents/Developer`; Node v22.23.4 arm64 at
`/opt/homebrew/opt/node@22/bin/node`; candidate dependencies linked to
`/Users/devin/evenrota-verify-c9f1151/node_modules`. Recheck availability,
do not reinstall implicitly. The stable VM-wide lock is
`/Users/Shared/evenrota-simulator.lock`, held with nonblocking
`fcntl.flock(LOCK_EX | LOCK_NB)` for the whole run and released only by its
holder; never unlink the file. Check competing work even when the lock is
available. The last report had about 1.35 GiB free, not a guarantee of capacity
for a broader batch. Evidence is under the candidate's
`apple/.build-out/results/<unique-run>/`; retain existing results and snapshots.

### Prepare one complete acceptance candidate

Review Swift API signatures and actor isolation; shared-core reply shapes
against Swift decoders; localization and navigation; accessibility identifiers
against actual view structure; Settings save-status and persistence assertions;
cancellation and solve-lock ownership; stale-result protection; Draft/Published
boundaries and explicit confirmations. Static review does not replace Xcode.

Run affected shared tests and required static checks once after the final
related changes. Freeze the candidate and map each requirement to an actual
test or a named unimplemented acceptance check. A desired journey without a
test or recorded manual proof remains a gap; do not invent test selectors.

### One proposal, conditional iPhone stages

Each proposal must name the source manifest, exact selected tests/commands,
devices/runtime versions, build/test invocation limits, expected counts,
evidence to retain and explicit stop conditions. It may request conditional
stages together, but does not expand an earlier approval.

| Stage | Coverage | Condition to proceed |
|---|---|---|
| A — SE core/model regressions | New and affected scheduling, publication, recovery, export and Insights behavior. | Readiness, build and all selected tests pass with no unexpected omissions. |
| B — SE user journeys | Complete workflow matrix below with relevant accessibility audits. | Stage A passes; exact UI coverage is implemented, reviewed and authorized. |
| C — Pro Max UI coverage | Required large-screen journeys and layout checks. | All SE stages pass and approval explicitly includes this stage. |
| D — Integrated candidate regression | Remaining required suite on the reconciled candidate. | Focused acceptance and review are complete; candidate identity and integration authority are explicit. |

A failure stops dependent stages. Report it without silently repairing or
retrying. Fixes, changed candidates and reruns require their agreed scope;
bounded conditional approval is not unlimited iteration. Prior evidence is
reused only with an explicit change-impact assessment, never relabeled as a
pass for untested source.

| Journey | Required proof |
|---|---|
| Scheduling | Generate → review → Find cover/Swap → Pin/Undo → Call-back-hour entry → save/reopen. Hours remain recorded data, not actual-work accounting. |
| Explanations | Review coverage consequences → Dismiss or Apply → Undo; pinned Calls remain protected. |
| Publish | Review → confirm → inspect Revision → deliver exact published backup; retry cannot create another Revision. |
| Recovery | Restore safely; reject stale work after reload, restore or document changes; prove persisted recovery. |
| Exports | PDF/Excel/HTML delivery, Draft/Revision labeling, phone-number rules and retry behavior, not only renderer output. |
| Fairness | Monthly/Training Year views, Grade filters, carry-over and configured measures from the shared core. |
| Compare | Published/imported baseline → generate → review → explicit Use as Draft; preserve Revisions and reject stale proposals. |
| Physician configurations | Separate required Specialist coverage and explicitly permitted alternatives, distinct Grades and Department isolation; no clinical-authority inference. |

Include applicable largest-text/dark-mode, long/invented Arabic names,
empty/error-state and offline-persistence coverage. Keep existing unresolved
accessibility findings visible rather than assuming new journeys cover them.

### Independent work while verification runs

Keep the frozen checkout single-writer/read-only during verification. Use
separate worktrees with explicit file ownership for independent edits, or
prepare documentation patches outside the checkout for later application.
Release-copy/support/privacy drafts, screenshot requirements, read-only source
review, requirement-to-test mapping and diagnostic classification can proceed
without touching the tested candidate. Public claims, URLs and contact details
still require owner approval. Review findings become proposed changes for the
next candidate, not mid-run edits.

### Failure classification and measured progress

For each failure report: location and observed failure; whether tests ran;
confirmed cause or remaining uncertainty; smallest justified correction;
affected checks to rerun; and whether broader evidence is invalidated.
Distinguish environment/setup, compilation, test-assumption and product
failures. Test-only corrections rerun affected coverage; shared behavior
changes require the relevant broader checks. Never weaken assertions,
accessibility audits, warning gates or solver limits to obtain a pass.

At each checkpoint retain **implemented / verified / integrated**, remaining
blockers and next usable deliverable. Add build/test elapsed duration,
environment/setup and approval delay, and failure category from observed
timestamps/logs; mark unavailable timings unknown. Use these measurements to
revise estimates, not the earlier rough 4–9-week range as a commitment.

Keep user updates concise: **completed / verified / blocked / next**; state
integration separately whenever implementation or verification could be
mistaken for merged acceptance. Improve usability through complete workflows,
readable controls, useful errors and dependable save/recovery, not a redesign.

### Release gates remain separate

Product acceptance does not clear physical-iPhone/offline/recovery acceptance,
privacy validation, a signed Release archive, hosted CI, Store materials,
separately authorized TestFlight, independent final review, or separately
authorized submission/public launch. Billing remains untouched. Local passes
cannot replace hosted CI or establish App Store readiness.

### First-release boundary and reusable acceptance data

Finish the agreed scheduling and product workflows before adding features.
Competency/supervision enforcement and actual-work accounting stay outside
implementation until their design and first-release scope are explicitly
approved. Distinct Grades and explicit Slot eligibility do not certify
clinical authority, supervision availability or legal compliance.

Prepare one deterministic, versioned invented Department fixture named
**Example General Hospital: General Surgery (invented)**. Include all four
Grades, distinct required Specialist coverage and a designated Slot permitting
Specialist alternatives, Draft and Published months, shortages, Pins, invented
Arabic/long names and recorded Call-back hours. Keep stable identities and
explicit expected Calls/Revisions. Use a small isolated second Department
variant for cross-Department isolation checks, not real staff data.

Reuse the same baseline across journeys, but load an independent copy per
test: no ordering dependencies or state shared between tests. Scenario
variants must be deterministic and declare their differences. Prepare states
through existing schema/migration and shared operations; do not add production
behavior solely to make tests pass. Prove fixture invariants before relying
on UI outcomes. Keep at least one actual Setup journey: fixture seeding does
not prove Setup entry or validation. No fixture or test change belongs in an
already-frozen candidate.

### Release preparation without publication

Draft description, support/privacy content, reviewer instructions and a
screenshot checklist during verification in an isolated documentation area.
Every capability or data-handling claim must map to observed code/evidence;
mark unknowns and owner-supplied URLs/contact details as unresolved. Use only
invented data in screenshots. Reviewer instructions must describe the real
offline/sample workflow and distinguish unavailable or unaccepted behavior.
Do not publish pages, upload Store assets, claim clinical compliance or treat
draft materials as an approved release scope.

### Single remaining-blocker register

Maintain the register here, with evidence links in checkpoint reports rather
than competing lists. Owners below identify the next responsible role, not
an assertion that an external approval has been granted. Split rows when
investigation finds different causes; close them only against stated evidence.

| Class | Remaining item | Owner / next action | Required authority | Evidence to close |
|---|---|---|---|---|
| Test/environment | Capacity/readiness for broader acceptance | Devin: recheck host baseline above and capacity for the exact batch | Fresh batch approval; any cleanup separate | Current safety/storage checks; preserved sources/evidence; no competing lock holder |
| Product/acceptance | SE largest-text dark-mode finding | Devin: inspect original finding and classify cause before correcting | New bounded native validation if needed | Passing unchanged audit plus rendered-screen review on affected iPhone |
| Diagnostic, unclassified | Same-seed Explanation mismatch | Devin: compare retained inputs/results and distinguish engine, harness or expectation defect | Further runs only under explicit scope | Reproducible cause and reviewed correction or justified equivalence |
| Product/acceptance | Missing integrated scheduling/product UI journeys | Devin: implement reusable fixture and missing coverage, then propose staged batch | New exact iPhone-batch approval | Workflow matrix, UI/file-delivery evidence and persistence results |
| Integration | Local changes not reconciled/accepted together | Devin: review diff and dependencies, prepare candidate | Owner authorization for push/PR/merge as applicable | Reviewed integrated revision and required regression results |
| External prerequisite | Hosted CI unavailable due to billing | Owner: decide when to restore eligibility; Devin leaves billing untouched | Explicit owner action/authorization | Required hosted checks passing on release candidate |
| Release prerequisite | Physical-iPhone, offline/recovery and privacy/archive checks | Devin: prepare bounded validation; owner supplies required access/signing | Device/signing authority and approved runs | Physical-device results, privacy validation and signed Release archive |
| External prerequisite | Store details, TestFlight, independent review and launch | Devin: draft materials; owner approves details/distribution and reviewer | Separate TestFlight, submission and launch approvals | Approved materials, beta acceptance, independent review and launch decision |

Priority remains completing missing UI journeys and executing the approved
consolidated acceptance plan, not adding another feature track.

### Acceptance candidate v1 — proposed bounded batch, not authorization

The Insights checkpoint passed its eight tests; that original frozen candidate
and its evidence remain untouched. The next candidate adds the invented fixture,
seven scheduling acceptance tests, six product acceptance tests, accessibility
identifiers and fixture preflight validation. The source ZIP and SHA-256 manifest
prepared alongside this proposal identify the exact new candidate. No commits,
pushes, integration or new native invocations have been authorized.

| Requirement | Selected native proof in this candidate |
|---|---|
| Actual Setup | `SetupUITests/testCreateDepartmentAndWalkSteps123`: required-name rejection and real Setup entry, not fixture seeding |
| Working Draft | `RotaUITests/testGenerateReviewRemoveAndReopen`; sample-based existing regression retained as a declared exception to the new fixture |
| Find cover / Swap / hours | `SchedulingAcceptanceUITests`: explicit review, cancellation/Apply, both swapped identities, Undo and Arabic hours persisted after relaunch |
| Pins / Explanations | Same fixture's April Draft: Pin/Undo exact restoration and Explanation Dismiss/Apply/Undo with the pre-existing pinned Call retained |
| Physician configurations | Both fixture Departments: separate Specialist addition or explicitly permitted senior-position alternative, other Department and Revisions unchanged |
| Publish / recovery | `ProductAcceptanceUITests`: append-only Revision, exact delivered backup, restore after a later edit and persistence after relaunch; invalid backup refused without mutation |
| Export | Actual PDF, Excel and HTML delivery in both names/codes layouts, nonempty bytes and format checks, unchanged saved Calls |
| Fairness / Compare | Monthly/Training Year, Grade filtering, read-only inspection, actual comparison generation and explicit confirmed Draft application preserving Revisions |
| Layout / accessibility | Existing empty/RTL Rota regressions plus fixture-based Fairness, Compare, export and Publish review at AX5, dark mode and RTL; unchanged audit policy |

This batch covers the main journeys, not every release gate. Worsened-coverage
Explanation UI warnings, imported Compare baseline, injected file-provider
failure/retry, meaningful phone-data opt-in/privacy checks, deeper exported-file
content/render review, all error/empty views and the original outstanding SE
accessibility diagnostic still require evidence. Core/model tests cover some
of these invariants but do not substitute for missing UI/file-delivery proof.
Do not close the blocker register or label the complete product accepted merely
because this batch passes.

#### Exact stages and invocation limits

Host baseline: Xcode 27.0 (`27A266a`) selected per process through
`DEVELOPER_DIR=/Applications/Xcode-27.0-RC.app/Contents/Developer`; Node 22
through `/opt/homebrew/opt/node@22/bin` at the front of `PATH`. Require installed
iOS 26.0 and 27.0 runtimes, verified existing dependencies, sufficient capacity
for a separate candidate checkout plus preserved results, and no competing work.
Readiness is checked anew; historical free-space figures are not permission to
clean or proof the batch fits.

Each stage uses the official runner once: it performs preflight, one
build-for-testing and one test-without-building invocation. No separate clean
build, retry, repair, install or expanded class selection. Preserve its timeout,
warning and accessibility policy. Zero failed, skipped or missing selected tests,
zero counted build warnings and unchanged source hashes are required to proceed.
If a stage fails, stop before the next stage; preserve the whole failed result.

Stage A — iPhone SE (3rd generation), iOS 26.0: **49 core/model tests**.

```sh
apple/scripts/test.sh --device "iPhone SE (3rd generation)@26.0" \
  --only EvenrotaTests/RotaCoreTests \
  --only EvenrotaTests/RotaModelTests \
  --only EvenrotaTests/GenerationCoordinatorTests \
  --only EvenrotaTests/InsightsTests
```

Stage B — same SE, only after A passes: **17 UI tests**.

```sh
apple/scripts/test.sh --device "iPhone SE (3rd generation)@26.0" \
  --only EvenrotaUITests/SchedulingAcceptanceUITests \
  --only EvenrotaUITests/ProductAcceptanceUITests \
  --only EvenrotaUITests/RotaUITests/testGenerateReviewRemoveAndReopen \
  --only EvenrotaUITests/RotaUITests/testEmptyDepartmentLeadsToSetup \
  --only EvenrotaUITests/RotaUITests/testDarkLargestTextAndRTLMonthNavigation \
  --only EvenrotaUITests/SetupUITests/testCreateDepartmentAndWalkSteps123
```

Stage C — iPhone 17 Pro Max, iOS 27.0, only after A and B pass:
**16 UI tests**; the same B command with the Pro Max device and without the
Setup selector. Maximum total: three runner invocations, three builds and
three test invocations. Existing approvals do not cover these stages.

Acquire `/Users/Shared/evenrota-simulator.lock` with nonblocking
`fcntl.flock(LOCK_EX | LOCK_NB)` for the entire authorized batch, never unlink
or bypass it. Idle simulator shutdown must be included in approval because
the runner performs it. Stop if another holder/process is present. Before any
reset, preserve existing simulator documents and Files exports in a new
evidence location; do not overwrite previous backups, exports or screenshots.
The tests intentionally reset only their test app's store to independent
invented state. A conflicting export filename is a stop, not permission to
overwrite or clean.

Retain source hashes before/after, toolchain/readiness output, build logs and
warning reports, xcresults, selected/executed counts, audits, screenshots,
delivered files and restored state. Copy the actual published backup into
the unique result's export evidence and run the existing web backup verifier
on that copy. Inspect generated PDF/Excel/HTML files, not just their signatures.
Record elapsed build/test and setup time separately; unknown timings stay
unknown. No recording-only rerun is included. The integrated regression
(Stage D), physical-device/privacy/archive/CI checks, distribution and launch
still need their own exact scopes and authority.
