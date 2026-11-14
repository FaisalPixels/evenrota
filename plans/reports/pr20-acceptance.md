# PR #20 — native rendered acceptance at 046cdb48

Branch: `verify/pr20-acceptance` = PR head `046cdb48` + harness fix (below).
Runner: `apple/scripts/test.sh`,
`DEVELOPER_DIR=/Applications/Xcode-27.0-RC.app/Contents/Developer`.
Manifest: `EvenrotaUITests/ProductAcceptanceUITests` +
`EvenrotaUITests/ShellUITests` on iPhone SE (3rd gen) @ iOS 26.5 and
iPhone 17 Pro Max @ iOS 27.0 — both legs in one runner invocation, one
build-for-testing each (0 warnings).
Evidence: `apple/.build-out/results/20261114-011651/`
(device logs, xcresults, 108 + 101 screenshots), `run2.log`.
SE ran iOS 26.5 — 26.0 is unavailable on this Mac.

## Result: FAILED — real product findings at the PR head

| | SE @ 26.5 | Pro Max @ 27.0 |
|---|---|---|
| pass | 15/21 | 16/21 |
| `testBrandScreensAndSheetsInLightMode` | FAIL | FAIL |
| `testBrandScreensAndSheetsInDarkMode` | pass | pass |
| `testProductScreensAtLargestTextDarkAndRTL` | pass | pass |
| `testEverySectionPassesTheAccessibilityAudit` | FAIL (ghost) | FAIL (44 pt) |
| `testCompareOnlyChangesDraftAfterConfirmation` | FAIL | FAIL |
| `testFairnessMonthlyAndTrainingYearAreReadOnly` | pass | FAIL |
| `testInsightsReturnAtLargestText` | pass | FAIL |
| shell largest-text home/dark routes (3 tests) | FAIL (ghost) | pass |

## Real product findings (reproduce on both devices)

1. **Sheet nav-bar contrast, light mode** — `auditBrandNavigation` flags a
   contrast issue inside the "Export Rota" sheet's navigation chrome: the
   `"Export Rota"` StaticText title is the last element resolved before the
   audit throws (`ProductAcceptanceUITests.swift:138`). Deterministic on both
   devices; the dark-mode walk passes, so this is light-mode-specific.
2. **Compare summary rows fail contrast** — `Weekend` (32,255.5,74,20.5) and
   `7–8` (32,223,30.5,20.5) recorded as `AUDIT-ISSUE FAILED` when fully
   visible in `testCompareOnlyChangesDraftAfterConfirmation`
   (`UITestSupport.swift:685`). Both devices.
3. **Fairness summary table does not scale with Dynamic Type** — 10 recorded
   issues on Pro Max: Available days, Total Calls, `31`, `0–0`,
   Fair-share band, `1`, Above band (+ doctor heading). Same finding as the
   210 staged batch — real, previously masked because the rows clip under the
   scroll view on SE.

## Environment artifacts (disclosed, not product defects)

- **43.99999999999997 vs 44.0**: two assertions fail on a 3e-14 pt deficit —
  `insights.month.previous` (ProductAcceptance:327) and the strict shell
  audit's month control check (ShellUITests:176). iOS 27 layout returns
  43.99999999999997 for a 44 pt control. Reported, not patched (assertion
  tolerance is an owner call per "don't weaken assertions").
- **Phantom element `(inf, inf, 0.0, 0.0)`**: iOS 26.5 emits a label-less,
  degenerate-frame contrast issue that the audit marks `unlocatable`; it
  recorded as failed in 4 SE shell tests (strict audit, light/dark largest
  text home routes, largest-text dark audit). The same phantom appears on
  Pro Max only as `unlocatable` (not recorded), so PM's shell tests pass.

## Harness change on the verify branch (test code only)

`UITestSupport.swift` `pick()`: engage the modern Files-picker path from
iOS 26.5 (same backported picker as 27 — icon Image never hittable) and
scroll until the matched row is `exists && isHittable` — cells below the
fold aren't materialized and can stop clipped at the fold edge. Without it
the backup/restore journeys deterministically fail on both devices.
Same fix landed on `plan/230c-apple-extensions` @15768d6 and
`verify/210-apple-acceptance`.

## Verdict

The PR's brand journey, largest-text dark/RTL walk and most rendered checks
pass, but the acceptance is **not green**: two cross-device contrast defects
plus the fairness-table Dynamic-Type defect stand at the PR head. These are
product issues for the design layer — reported, not patched.
