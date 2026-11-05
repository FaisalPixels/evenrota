## Authorized PR #16 review-fix addendum — current branch HEAD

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
