# Plan 210 — staged acceptance batch (owner's Mac, 2026-11-14)

Branch: `verify/210-apple-acceptance` at 7c80d8f (`plan/230c-apple-extensions` tip).
Runner: `apple/scripts/test.sh`, one invocation per stage, under
`/Users/Shared/evenrota-simulator.lock` (flock, exclusive, non-blocking).
Toolchain: `DEVELOPER_DIR=/Applications/Xcode-27.0-RC.app/Contents/Developer`
(Xcode 26.6 cannot compile the committed ScanSmokeTests target — pre-existing).
Evidence: `apple/.build-out/acceptance-210/` + `apple/.build-out/results/`.

## Stages

| Stage | Device | Selector set | Result | Time |
|-------|--------|--------------|--------|------|
| A | iPhone SE (3rd gen) @ iOS 26.5 | `EvenrotaTests` unit classes (RotaCore, RotaModel, GenerationCoordinator, Insights) | **51/51 pass** | 77 s |
| B | iPhone SE (3rd gen) @ iOS 26.5 | SchedulingAcceptanceUITests + ProductAcceptanceUITests + 3 RotaUITests + 1 SetupUITests | **24/24 pass** | 3346 s |
| C | iPhone 17 Pro Max @ iOS 27.0 | stage B minus the Setup selector | **21/23 — FAILED** | 2999 s |

Build-for-testing per stage: 0 warnings. Source hashes before/after: **no drift**
(`batch-meta-2.json`). Stage A evidence is from the first batch run
(`results/20261113-212515`); stages B and C from the retry run
(`results/20261113-225705` and `20261113-235250`).

iOS 26.0 is unavailable on this Mac (runtimes: 26.5, 27.0), so the SE leg ran on
26.5 — disclosed substitution, same as the 230c gate runs.

## Stage C failures (iPhone 17 Pro Max, iOS 27.0)

Both are Pro-Max-only; the identical tests pass on SE @ 26.5.

### 1. `testInsightsReturnAtLargestText` — measurement boundary, not a layout bug

`ProductAcceptanceUITests.swift:327`:
`XCTAssertGreaterThanOrEqual failed: ("43.99999999999997") is less than ("44.0")`.

`insights.month.previous` measured 43.99999999999997 pt on iOS 27's layout pass
(INSIGHTS-MONTH-ACTION log line). The control is laid out at exactly 44 pt; the
deficit is `3e-14` pt of float error. Left unfixed — patching the assertion
needed owner sign-off per the "don't weaken assertions" rule; reported here.

### 2. `testFairnessMonthlyAndTrainingYearAreReadOnly` — real latent audit issue

10 `AUDIT-ISSUE FAILED (recorded)`: "Dynamic Type font sizes are partially
unsupported" on fairness summary rows — Available days, Total Calls, `31`,
`0–0`, Fair-share band, `1`, Above band (`UITestSupport.swift:695`).

On SE @ 26.5 these rows sit **below the fold inside their scroll view**, so the
audit skips them entirely ("ignored (clipped by its scroll view)"). On Pro Max's
taller viewport they render fully visible and get measured — and the summary
table's text does not scale with Dynamic Type. This is a genuine accessibility
finding that the smaller viewport was masking, not a harness artifact. No
product files were changed for it; it needs a product-side fix decision (or an
audit-exemption decision) on the fairness summary table.

## Harness adaptations (test code only, disclosed)

`UITestSupport.swift` — two changes for iOS 26.5, which ships the same
backported Files picker as iOS 27:

- `#available(iOS 27, *)` → `#available(iOS 26.5, *)` (two sites): the 26.5
  icon-mode Cell's Image is not hittable either, so the modern List-Mode path
  must engage from 26.5.
- Scroll loop before the row assertions: a matched row can start below the fold
  (`rota-backup-*` sorts last in a fuller File Provider Storage), and the cell
  is only materialized once scrolled on screen — `waitForExistence` alone times
  out.

Without these, stage B deterministically failed `pick()` twice; with them both
picker journeys pass on SE and Pro Max. No product assertions were relaxed.

## Manifest items

- Published backup copied to `results/20261113-225705/export-evidence/` and run
  through the web's own verifier (`apps/web/src/state/backup.ts::parseBackup`):
  parses clean — `app: "rota"`, `schemaVersion: 11`, 2 departments,
  months 2026-04/2026-05 (`backup-verify.json`).
- Delivered files inspected, not just signatures: PDF (1 page, valid
  xref/EOF, 15 text ops, 2 font refs), XLSX (zip ok, shared strings carry the
  invented hospital name, bilingual rows), HTML (table + month render).
- Timings per stage in `batch-meta-2.json` and the stage logs (build/test split
  inside `stage-*.log`); setup time is the orchestrator's own seconds.
- Screenshots retained under each result's `screenshots/<device>/`.

## Outcome

Stage C failed → batch stops, whole failed result preserved. The 210 staged
acceptance batch is **not green**: SE acceptance complete (A 51/51, B 24/24);
Pro Max acceptance blocked on the fairness-table Dynamic-Type finding plus one
float-precision assertion boundary. Both need owner decisions before a clean
stage-C rerun.
