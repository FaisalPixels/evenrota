## Consolidated Compare checkpoint — three passed together

The current six-target candidate completed **one** iPhone SE (3rd generation),
iOS 26.0 test-without-building invocation: 3 selected, 3 executed, 3 passed;
0 failed, skipped, not run or expected failures. No retry or rebuild occurred.
This supersedes the separate-checkpoint limitation below for these selectors
only; it does not combine their historical results into a new total.

| `ProductAcceptanceUITests` selector | Current result |
|---|---|
| `testCompareOnlyChangesDraftAfterConfirmation` | Passed |
| `testCompareProposalContrastDiagnostic` | Passed |
| `testCompareProposalRangeContrastWithoutTargetExemptions` | Passed |

The confirmation journey reached contrast and remaining-category audits,
preserved the saved month until confirmation, changed the Draft afterward and
verified unchanged saved Revisions. The diagnostic preserved the saved month.
The focused test reached all six uniqueness, pre/post clear-band and exact
frame-equality checks, then verified the saved month remained unchanged.
No required assertion was unreached; these state conclusions come from reached
native assertions, not screenshots.

All six named targets remained strict and emitted no contrast finding. The
unchanged helper filtered 4 findings in the journey, 4 in the diagnostic and
5 unrelated findings in the focused test. The first two selectors do not use
the focused strict-target override. No audit category or exception changed;
this is not an app-wide, ignore-nothing accessibility sign-off or proof of a
product color defect.

The verified existing build was reused. Candidate ZIP SHA256:
`c0fe4628dbab0da6a473b415d6c9f476e3461ded8cfd6905a3f5786191a932af`.
Its 915 tracked files were compared with this PR's code: only README/report
documentation differed; app, tests, shared code and build configuration
matched in bytes and Git modes. This is code-equivalent frozen-build evidence,
not a new compilation of the entire documentation-updated tree.

Boot, bootstatus, test and normal shutdown exited 0. Fresh safety gates passed;
source, dependencies, build products and prior evidence remained unchanged.
The reused build's warning counter remains 0; no new build result is claimed.
Native test details, assertion reachability, raw findings, screenshots,
recording and preservation receipts remain in the
[native verifier session](https://app.devin.ai/sessions/53a5b520a3ca40828b41b2ea2626cf2f).
Canonical evidence ZIP SHA256:
`5724568db03914d94673cd4ea4f3d49628f18eeb3660eb23f52d1c61dc9b8091`.
Rendered review confirms the confirmation flow and visible strict target group;
historical failures and their evidence remain preserved.

**Bounded Compare acceptance passed. App Store readiness remains NO-GO.**
Scheduling, broader recovery/export-content and integrated iPhone acceptance,
physical-device/offline/privacy checks, signed Release archive, independent
release review and Store materials remain open. The historical Explanation
replay mismatch remains unclassified. Release uploads/submission still require
explicit authorization.

## Compare audit correction — bounded SE checks passed

This addendum supersedes the unresolved status below **only for the tested
generated-proposal Compare journey and six-target contrast regression**.
Historical reports and failed runs remain unchanged. It is not app-wide
accessibility acceptance or release approval.

[`ProductAcceptanceUITests`](../../apple/EvenrotaUITests/ProductAcceptanceUITests.swift)
now audits contrast before the remaining accessibility categories. All
categories remain covered; layout-changing audits no longer precede contrast
sampling in that journey. Stable metric/Grade identifiers in
[`InsightsScreen`](../../apple/Evenrota/Rota/InsightsScreen.swift) distinguish
repeated labels. No product colors or existing audit exemptions changed.

Two separate iPhone SE (3rd generation), iOS 26.0 checkpoints provide the evidence:

| Checkpoint | Results and limits |
|---|---|
| Contrast-first candidate | `testCompareOnlyChangesDraftAfterConfirmation` and `testCompareProposalContrastDiagnostic` passed. The focused range test failed on a different, partially clipped Weekend Specialist label; 2 passed, 1 failed. |
| Six-target positioning correction | Only `testCompareProposalRangeContrastWithoutTargetExemptions` ran; 1 passed, none failed/skipped. The two preceding passes were not rerun and are not current-candidate executions. |

The first journey executed `.contrast` then `.all.subtracting(.contrast)`,
retained its proposal/action, opened confirmation, preserved the saved month
until confirmation, changed the Draft afterward and verified unchanged saved
Revisions. The focused correction changed only its test method: it centers the
union of six target frames, including the clipped Specialist label and value,
inside the clear scroll viewport. Product and shared audit code were unchanged.

All six targets passed uniqueness, pre/post full-frame visibility and exact
frame-equality assertions; the saved month remained unchanged. No required
assertion was unreached. Named targets cannot use the helper's chrome,
offscreen or verified-false-positive exceptions. No target finding occurred,
so the forced-strict callback branch was not exercised. Five unrelated
offscreen/chrome findings used unchanged filtering; this is not an
app-wide ignore-nothing audit.

Preflight, build and normal SE shutdown passed for both checkpoints, with zero
warnings counted by the repository script (three raw AppIntents notices each).
Each native test invocation ran once without retries. Source hashes/modes,
dependencies, previous builds and evidence were preserved. The candidate ZIP
hashes, in table order, are:

- `de2ba9ca1e026def37133ae5ecb658ae8c5ee798eab258666181d0f3bf8b7f42`
- `c0fe4628dbab0da6a473b415d6c9f476e3461ded8cfd6905a3f5786191a932af`

Original recordings, screenshots, trees, issue frames, command exits and
XCResults remain in the
[native verifier session](https://app.devin.ai/sessions/53a5b520a3ca40828b41b2ea2626cf2f).
Rendered review confirms the six targets are fully visible after positioning.
These results support correcting audit order and test positioning, not a
claim of fixing a demonstrated product color defect.

Broader scheduling, recovery/export-content and integrated iPhone acceptance,
physical-device/offline/privacy checks, signed Release archive, independent
release review and Store materials remain open. TestFlight upload and App Store
submission still require explicit authorization. **App Store NO-GO.**

## Integrated checkpoint addendum — five passed, release gates remain open

The unchanged clipping-helper candidate, exercising
[`ProductAcceptanceUITests`](../../apple/EvenrotaUITests/ProductAcceptanceUITests.swift),
completed one additional iPhone SE (3rd generation), iOS 26.0 checkpoint using
its verified existing build:

| `ProductAcceptanceUITests` selector | Result |
|---|---|
| `testInvalidBackupLeavesAcceptanceStateUnchanged` | Passed |
| `testPublishAppendsRevisionAndDeliveredBackupRestoresIt` | Passed |
| `testFairnessMonthlyAndTrainingYearAreReadOnly` | Passed |
| `testPDFExcelAndHTMLDeliverNamesAndCodesWithoutChangingCalls` | Passed |
| `testProductScreensAtLargestTextDarkAndRTL` | Passed |

Candidate hashes, build-product identity and exact commands remain in the
retained verifier evidence. These candidate names distinguish the
backup/publication run before the clipping helper from the unchanged
clipping-helper build used for both later checkpoints.

Five executed and passed; none failed, skipped or not run. No required
assertions were unreached. Preflight and test-without-building exited 0;
there was no rebuild or retry. Existing build products, all 915 source
hashes/modes, the lockfile and prior evidence remained unchanged.

Publication appended a Revision without changing the original; the delivered
backup restored the published state, including after relaunch. Fairness
monthly/year filtering and return navigation preserved the saved month.
All six export format/name-mode combinations delivered files and preserved
Calls: PDF parsing/page count, XLSX ZIP signature and HTML table checks passed.
These are the existing tests' checks, not complete exported-content validation.

The dark/largest-text/forced-RTL test audited Fairness, pre-generation Compare,
export and publication review. Screenshots show enlarged, right-aligned text
and the separate Rota footer; some content is outside the scroll viewport.
The run recorded three contrast findings ignored by the unchanged
scroll-clipping rule, zero strict failures and no AUDIT-H2 measurements.
This is not a global contrast or usability sign-off.

The two authorized non-target simulator shutdowns and normal SE shutdown
exited 0; all simulators were Shutdown at completion, with no data erased.
The preceding blocked attempt ran zero tests and remains preserved separately.
All 22 original screenshots, test activities, logs, provenance and XCResult
are retained in the
[native verifier session](https://app.devin.ai/sessions/53a5b520a3ca40828b41b2ea2626cf2f).

Hosted checks for the clipping-helper candidate also settled: Web & engine
gates and Playwright e2e passed, Devin Review completed and CodeRabbit skipped.
Those results belong to that revision; a later documentation commit does not
change their provenance.

**The strict generated-proposal Compare journey below still fails.**
Its confirmation/application assertions remain unreached; this checkpoint
did not rerun or resolve it. Broader scheduling/integrated acceptance,
physical-device and offline/privacy validation, signed Release archive,
independent release review and Store materials remain separate gates.
TestFlight upload and submission require explicit authorization.
**Not merge-ready or release-ready; App Store NO-GO.**

## Native verification addendum — strict Compare still blocked

The reconciled backup/publication candidate, before the
[`AuditContrast.isClippedOut`](../../apple/TestShared/AuditContrast.swift) change,
completed four focused native regressions on iPhone SE (3rd generation), iOS 26.0:

- `BackupFileTests/testBackupDeliveryOnlyReportsSavedAfterSuccessfulExport`
- `BackupFileTests/testBackupExportOutcomeSeparatesDeliveryAndPreparationGuidance`
- `RotaCoreTests/testCallBackOnlyEditsPublishAndRemainInRevisionHistory`
- `RotaModelTests/testPublicationRequiresReviewAndReturnsExactPublishedBackup`

All four passed, with no skips or retries. Preflight, build-for-testing and
test-without-building exited 0. The repository warning counter reported 0.
These results precede the subsequent clipping-helper change.

The clipping-helper candidate, including
[`AuditContrastTests`](../../apple/EvenrotaTests/AuditContrastTests.swift),
then completed a separate three-test checkpoint:

| Test | Result |
|---|---|
| `AuditContrastTests/testOnlyContentWhollyBeyondItsScrollViewIsClippedOut` | Passed |
| `ProductAcceptanceUITests/testCompareProposalContrastDiagnostic` | Passed, diagnostic only |
| `ProductAcceptanceUITests/testCompareOnlyChangesDraftAfterConfirmation` | Failed at strict contrast audit |

Preflight and build exited 0; the repository warning counter reported 0,
with three AppIntents metadata notices in the raw build output.
The test command exited 65: 3 executed, 2 passed, 1 failed, none skipped.
The failed test reported Weekend, Specialist, 7–8 and Consultant on screen.
All four crop measurements were 21:1, but measurements remain diagnostic and
the findings remain strict. Confirmation/application assertions were not
reached. The diagnostic selector ignored its findings under existing
chrome/top-edge rules; it did not establish strict acceptance. No
"clipped by its scroll view" verdict occurred in this UI run, so the new
clipping rule has unit coverage but no observed integration hit here.

Both runs preserved all 915 candidate source hashes/modes and previous
evidence, passed the safety gates unchanged, and shut down only the SE
normally without erasing it. Full reports and XCResults are retained in the
[native verifier session](https://app.devin.ai/sessions/53a5b520a3ca40828b41b2ea2626cf2f).
These bounded results do not establish integrated iPhone or release acceptance.
**App Store readiness remains NO-GO; strict Compare remains unresolved.**

## Authorized PR #16 review-fix addendum — before native verification

This branch now includes the authorized review fixes. The historical report
below and its 912-file manifest describe the frozen V19 archive, not current
HEAD.

- Restored backup-delivery outcomes and guidance for Settings and Conflict,
  including success-only backup timestamps; restored the `fix/**` push trigger.
- Call-back-hours-only Draft changes now enable publication, retain full Calls
  in the appended Revision, and show a localized explanation on web and native
  publication review.
- Linux checks for this addendum passed: the focused four-file Vitest run
  (84 tests), Apple-core and workspace TypeScript checks, schema validation,
  RTL lint, web production build, localization JSON/catalog checks, and
  comparison of the restored backup files with `origin/phase-2`.
- No native build, XCTest, simulator, or physical-iPhone run was performed.
  The prior strict Compare contrast-audit failure remains unresolved; integrated
  iPhone acceptance and the other native/device gates below still require the
  authorized Mac verifier.
- Compare audit triage from retained V19 evidence: "Rules and balance details"
  was reported at y 508–536.5, wholly below the Compare scroll view's clipping
  edge (y 98–508); its crop measured 1.09:1 because it sampled other pixels.
  The audit helper now excuses contrast only on text laid out wholly beyond the
  scroll view that contains it (matched by type, label and frame), with unit
  coverage; overlap stays strict. "Specialist" (y 453, inside the viewport)
  measured 21:1 yet was flagged; it is **not waived** and remains an open
  strict failure. Neither change has run natively yet.

# Frozen iPhone V19 candidate and verifier readiness

## Status: preserved snapshot, not merge-ready

This branch uploads the previously tested V19 source candidate for review.
It is **not an integrated release candidate** and must not be merged as-is.
App Store readiness remains **NO-GO**.

The 912 source files are byte-identical to the frozen archive. This report
and the accompanying source-hash manifest are additional documentation.
No native run or source correction was performed for this upload.

### Reconciliation required before integration

V19 predates changes already present on `phase-2`. Preserving its exact source
therefore exposes older implementations in this branch:

- [PR #13](https://github.com/FaisalPixels/evenrota/pull/13): the frozen
  workflow lacks the merged `fix/**` push trigger.
- [PR #14](https://github.com/FaisalPixels/evenrota/pull/14): the frozen
  backup exporter, Settings/Conflict consumers, localization and tests predate
  the merged file-delivery error handling.

These are known integration gaps, not proposed reversions. Reconcile the
candidate with the current target branch in a separate reviewed change,
including all consumers of the backup-export completion API, and verify the
result. Other target-branch differences still require integration review.
Historical V19 results must not be relabeled as tests of that future revision.

## Included implementation

- Native Rota core/model/screens, generation coordination, Find Cover,
  Swap, Pins, Undo and recorded Call-back hours.
- Publication, Revisions, exports and stale-result/document-session guards.
- Native Fairness and Compare backed by the shared TypeScript core.
- Invented acceptance fixtures, parity/model tests and focused iPhone
  accessibility and workflow checks.

Implemented behavior does not establish completed acceptance.

## V19 native evidence

The last bounded SE checkpoint compiled and executed three tests:

| Test | Result |
|---|---|
| `testInsightsReturnAtLargestText` | Passed |
| `testCompareProposalContrastDiagnostic` | Passed; diagnostic only |
| `testCompareOnlyChangesDraftAfterConfirmation` | Failed at strict contrast audit |

The full Compare audit reported `Specialist` and `Rules and balance details`.
Confirmation/application assertions were not reached in this checkpoint.
No accessibility exception or waiver is justified by the diagnostic pass.

Earlier focused passes do not replace full integrated acceptance. Remaining
release gates include strict Compare accessibility, integrated iPhone
acceptance, physical-device/offline/privacy verification, hosted CI, a signed
Release archive, independent review, Store materials, and separately
authorized TestFlight and submission. Billing remains excluded.

## Clean replacement verifier

The original verification host and the failed first replacement were
preserved. The clean replacement completed setup and stopped before native
execution:

| Prerequisite | Reviewed evidence |
|---|---|
| Architecture | Apple Silicon arm64 |
| Xcode | 27.0, build 27A266a |
| Runtime | iOS 26.0, build 23A343 |
| Node | Official isolated Node 22.23.4 arm64; npm 10.9.9 |
| Dependencies | One `npm ci --ignore-scripts --no-audit --no-fund`; resolution checks passed |
| Functional dependency checks | esbuild in-memory transform and fsevents native binding load passed; no watcher started |
| SE target | One iPhone SE (3rd generation) definition created and left Shutdown |
| Source preservation | All 912 hashes and archived modes unchanged |
| Default tool runtime | Existing Node24 unchanged |
| Final free space | 32,999,256 KiB (31.47 GiB) |
| Minimum launch gate | 10,485,760 KiB (10 GiB), to be rechecked before execution |

No build, XCTest/UI test, simulator boot, or app launch ran on the replacement
verifier. Disk measurements are not a guarantee that a future run fits.
Apple services registered default device definitions during runtime
installation, including iPads; none was used for iPad product work.
Product support remains iPhone-only.

The isolated Node installation avoided Homebrew dependency mutation:
installing Homebrew Node22 on the first replacement upgraded `simdjson` and
broke its Node24-backed command wrapper. No repair or cleanup was performed
on that retained host.

## Frozen inputs

| Artifact | SHA-256 |
|---|---|
| V19 source ZIP | `17b7ba5a7401f4752d5ba891c481bec7f012399169c67dd22876dd709e51d243` |
| V19 source manifest | `6d666312cd8dbe1215cd57a96c2787503c2130c6db2f807ade1866e59c39674e` |
| Official Node22 Darwin arm64 archive | `c9e1dbc748b33ed2d14f42445191ecaf14c56259c7a9a26d0042c49ec2b66428` |

The source manifest is preserved as
[`iphone-v19-source-hashes.json`](iphone-v19-source-hashes.json).

Raw recordings, result bundles, verifier logs, local device identifiers,
personal signing configuration, backups and dependencies are not committed.
Evidence remains in the authenticated sessions:

- [V19 native verifier](https://app.devin.ai/sessions/fa6d03fba43643baa78cdccf05a7e0f8)
- [Replacement readiness and addendum](https://app.devin.ai/sessions/53a5b520a3ca40828b41b2ea2626cf2f)
- [Implementation and readiness review](https://app.devin.ai/sessions/27868aff85a64e2cafff6eeaad669b9e)
