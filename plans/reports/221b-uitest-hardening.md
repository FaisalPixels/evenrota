# 221b UI-test hardening

STATUS: MERGED into phase-2 on 2026-10-29 on the iPhone legs (DECISIONS §89). The iPad failures are pre-existing and go to plan 223.

BRANCH: `claude/dreamy-shtern-57df0a`. It contains the round-9 test changes (`bc89428`…`7185696`), then the planner's rounds (`2e0da30`, `a50dd87`, `55d2720`, `517cdba`, the pan retry `1a90e14`). Integration tree: `integration/20261028`, which is the branch plus phase-2 `98b2cf7` (Kimi's web pass merged) plus `plan/apple-uiux` `7aa169f` (Opus's Apple pass).

Only test code, `apple/scripts/test.sh` and `plans/DECISIONS.md` §88 change. No app code.

## What changed

- **Switch touches** (`SetupUITests.toggleSwitch`, `SwitchTouch`). A switch is placed from measured geometry. `SwitchTouch.offset` gives the move that puts the switch in the middle half of the clear band and keeps its whole row in the band; nil when no move does.
  - When the content stops moving, the touch-safe band is used instead: two pans in a row of under 1 pt is a boundary, and `SWITCH-BOUNDARY` is printed. The SE's last Slot-form card ends at 547…575 and can never reach the middle half.
  - The touch point comes from one snapshot that is checked again just before the touch. One touch only, then a 10 s wait for the value.
- **Pans** (`panContent`). Each leg is computed from how far the element actually moved. A band too short for the pan threshold fails. An element that leaves the tree is "unmeasured", not a failed frame query. A leg that moved nothing is tried once more further inside the band (`ContentPan.starts`): a dropped drag and a scroll boundary look the same.
- **Audit carry-forward** (`runAudit`). Located failures from every attempt are recorded once each, keyed per occurrence, with no extra synthetic failure. When the audit throws, what it carried is recorded and the error is rethrown.
- **"Add request" contrast** (DECISIONS §88). This is the fourth pixel-verified false positive. It is matched by label, identifier `inputs.requests.add` and Button type.
- **Engine check results at a window edge** (`ListEdge`, DECISIONS §88). The audit always runs.
  - The result row is placed so that no List cell crossing a window edge shows text, trying the nearest move each way. Scroll limits are tracked as row-top positions in window coordinates.
  - Where no reachable place exists, the audit expects at most the measured number of unlocatable contrast issues, on the last attempt only. Everything else stays strict.
- **Scan image**. `test.sh` refuses an `EVENROTA_SCAN_MEDIA` that is set but is not a readable file. The scan tests now name a missing one instead of reading `""`, which earlier showed up as an error about a file called "Data".

## Reviews

Astra (gpt-6-astra, xhigh) reviewed in four rounds, all read-only:

1. **Rounds 1 and 2, on the round-9 code.** Findings on the carried-issue accounting, the switch snapshot checks, the pan legs and the tall-row offset. All fixed in `2e0da30`, together with the boundary rule, which came from the SE run.
2. **Review of `2e0da30`.**
   - Blocker: the first `ListEdge` version skipped the whole audit.
   - Should-fix: text extrema treated the gap between texts as text, and margins could rule out a narrow place.
   - Nit: the "Add request" match was too wide.
   - Should-fix: an empty scan path got through.

   All fixed in `a50dd87` and `517cdba`.
3. **Re-check of `a50dd87`.** Two should-fix items: a blocked direction stayed blocked for good, and the edge-pan budget could end in a false "never cleared chrome". Fixed in `55d2720`.

## Evidence

The SE's full leg, run `20261028-171934`, was on the round-9 code without the scan image: 144 passed, 5 failed.

- `testCycleSlotControlsSaveReopenAndRemove`: the boundary rule above.
- `testWalkTheFiveTabs`: "Add request", attempt 1 only.
  - Pixels: text `#095c50` on `#ffffff`, 7.90:1.
  - The audit itself scrolled the content 23.5 pt.
  - Attempt 2 was clean.
- `testLargestTextSizeInDarkModePassesTheAccessibilityAudit`: two phantoms, matching the two texts of the warmup cell across the top edge.
- Two scan tests: no image was provided.

Targeted SE runs on the integration tree, with the invented scan image:

- **`20261028-200753`** (`e14cce7`: the `2e0da30` code, the skip version). Backup, Scan, Shell, five-tabs, cycle and geometry: 11 passed, 0 failed, 1 skipped (iPad-only).
  - The cycle test now finishes its whole walk; the switch toggled on the first touch at the boundary.
  - The Engine check calls row: content stops 12 pt into the 111 pt move a clean place needs (scroll end).
- **`20261028-210431`** (`71fe00c`). Shell and geometry: all passed, build 0 warnings.
  - Warmup reached a clean place after two pans.
  - Calls: row-top limit 352, no reachable moves. The audit ran, with exactly 2 "expected (List edge cell, DECISIONS §88)" issues on attempt 3.

## Matrix

Four devices on `integration/20261028` `71fe00c`, run `20261028-210831`, 21:08–06:53, with `EVENROTA_SCAN_MEDIA` set.

| Device | Passed | Failed | Skipped |
|---|---:|---:|---:|
| iPhone SE (3rd generation), iOS 26.0 | 147 | 1 | 7 |
| iPhone 17 Pro Max, iOS 27.0 | 149 | 0 | 7 |
| iPad Air 11-inch (M3), iOS 26.0 | 127 | 19 | 2 |
| iPad Air 11-inch (M4), iOS 27.0 | 122 | 20 | 3 |

- **SE:** `testStaffingCountsAndOpeningLists` failed on a dropped drag. The same leg from the same state moved 136 pt in `20261028-171934` and 0 pt here. Fixed by the pan retry (`1a90e14`).
  - Rerun `20261029-065342` on the fix: that test, the geometry test and the dark AX5 Shell test passed.
  - The cycle test lost keystrokes once (no pan came before it) and passed alone in `20261029-082825`.
- **iPads:** pre-existing on phase-2. Muse Wonder's baseline at `98b2cf7` (`20261029-071739`) fails 15 of them with the same errors. The other 3 pass alone at both commits (`20261029-085440`).
  - Causes: tab-bar taps on the iPad sidebar, an 820×486 window left by earlier suites, drags at x=8 on the sidebar, form-sheet keyboard and switch placement, the landscape card identifier, and the iOS 27 Files picker.
  - Plan 223 fixes these; DECISIONS §89 records the decision.
