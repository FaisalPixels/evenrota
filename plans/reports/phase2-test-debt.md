# phase-2 test debt: the three classes the canonical list restored (r1)

Branch `plan/phase2-test-debt` at phase-2 `d58dcdb` (clean base). The canonical
`apple/scripts/test-classes.txt` (R0, issue 12) brought `ShellUITests` and `InputsUITests`
back into the per-plan simulator queues, and three tests fail on the iPhone SE
(3rd generation, iOS 26.0) — diagnosed in plan 221b round 4
(`plans/reports/221b.md` §"Round 4", items 2 and 6–7; SE log
`…/plan-221b/apple/.build-out/results/20261016-133405/iPhone_SE_-3rd_generation--26.0.log`,
screenshots alongside). This round fixes all three; **no simulator run was started** —
the queue `apple/.build-out/debt-r1/queue.sh` is prepared, not started.

## 1+2. `ShellUITests.testEverySectionPassesTheAccessibilityAudit` and
`testLargestTextSizeInDarkModePassesTheAccessibilityAudit` — fixed product-side

Both fail at ShellUITests.swift:114, `Monthly Inputs is on screen`: after tapping the
tab, `screen.monthlyInputs` never appears (SE log t=17.59–22.63 light, t=16.33–21.38
dark AX5 — identical mechanism). **Cause with evidence:** that identifier exists only
in `SectionScreen`'s *placeholder* branch (`SectionScreen.swift` `screen.\(section.id)`);
plan 209's `f53978c` wired the real `InputsScreen()` in for `.monthlyInputs` without a
`screen.*` marker — the real screen carries `inputs.monthTitle`/`inputs.card`/… only.
The assertion was deterministically unsatisfiable, in both light and AX5 dark.

**Why the fix is product-side:** the identifiers InputsScreen genuinely exposes are
data, not identity. `inputs.monthTitle` is the current month ("October 2026"), and it
renders only when `session.status == .ready` *and* a department exists — on a pristine
store (ShellUITests launched alone) the screen shows only the Wordmark and banners, so
a test-side switch to `inputs.monthTitle` would make the walk depend on which classes
ran before it. The brief's fallback applies: the screen exposes no sensible identity,
so it gains one, in the same style as the other real section screen.

**Fix:** `InputsScreen` now renders a section eyebrow above the month header, exactly
`SetupScreen`'s `screen.setup` pattern (`SetupScreen.swift` header): uppercase
`Text(.sectionMonthlyInputs)`, `TextStyle.sm` semibold, `AccentStrong` on `Canvas`,
`.isHeader`, `.accessibilityIdentifier("screen.monthlyInputs")` — unconditional
(available with no department, at every Dynamic Type, in both appearances and both
layout directions). `ShellUITests` is unchanged: its generic
`app.staticTexts["screen.\(id)"]` assertion is now satisfiable on the real screen, and
every audit runs exactly as before. The eyebrow reuses the setup eyebrow's exact
tokens, which already pass the audit on all four devices.

## 3. `InputsUITests.testDarkModeAX5EveryTab` — fixed test-side

Fails with `No matches … "inputs.tab.leave"` (SE log t=42.14–45.95; the same failure
in plan 209 round 5, `results/20261012-222147`). **Cause with evidence:** at AX5 the
tabs are a native `Menu` (`inputs.tabs.menu`, InputsScreen.swift). `goToTab` opened it
(t=38.00), then the shared `tapVisible` → `scrollClearForTap`
(SetupUITests.swift extension) treated the menu *item* as scrollable content:
`SCROLL-CLEAR inputs.tab.leave: (16.0, 30.0, 343.0, 118.5), viewport 82.0...576.0,
correction -52.0` → a drag (8, 98)→(8, 150) **inside the open popover**, which
dismissed it; the frame query then found no matches. It is a test-interaction problem,
not a product one: the items are exposed and reachable at AX5 (the `waitForExistence`
before the drag succeeded and read a real frame) — only the scroll-correction drag
dismissed the menu.

**Fix:** `goToTab`'s menu branch now taps the item directly — `waitForExistence` →
`waitForStableFrame` (its documented purpose: a menu animating open) → `tap()` — and
returns. The scroll-clear still runs on the *menu button* while the menu is closed
(that placement is correct and unchanged), and the non-AX grid-tab path is byte-for-byte
its old behaviour. Nothing in the audit, assertions or timeouts was relaxed.

## The other three devices (confirmed by reading the code)

- **iPhone 17 Pro Max@27.0** — same compact paths as the SE: tab-bar navigation and the
  generic `screen.<id>` assertion in `visitEverySection`; the eyebrow has no
  size-class branch, and at AX5 `dynamicTypeSize.isAccessibilitySize` still selects the
  `Menu` branch, now tapped without a scroll-correction. More vertical space only
  relaxes the geometry the helpers adapt to.
- **iPad Air 11-inch (M3)@26.0 and (M4)@27.0** (`DEFAULT_DEVICES` in
  `apple/scripts/test.sh`; the M3 stands in for the M4 on the 26.0 runtime) — regular
  width: `visitEverySection` taps sidebar items instead of tabs but asserts the same
  `screen.<id>` markers; `openSetup`/`openInputs` already branch on `usesTabBar` for
  the sidebar. The Menu-vs-Grid choice keys only on `dynamicTypeSize`, which the AX5
  launch argument sets on iPads too, so the fixed menu path is the one they take. The
  iPad audit's DECISIONS §52 non-strict wrapper is untouched.

## Gates (actual results)

| Gate | Result |
|---|---|
| `npm run typecheck` | exit 0 (web `tsc --noEmit`; engine clean) |
| `apple/scripts/test.sh --preflight` | exit 0 — "preflight passed (assets, core, six goldens, check:schema, scan-host; no simulator)" |
| `xcodebuild build-for-testing` (`-scheme Evenrota -destination 'generic/platform=iOS Simulator'`, `-derivedDataPath "$TMPDIR/debt-r1-dd"`) | exit 0, `** TEST BUILD SUCCEEDED **`, 3 warnings (the pre-existing appintentsmetadataprocessor notices; log `apple/.build-out/debt-r1/build.log`); the derivedData was **deleted** after the build |

No simulator was booted at any point in this round.

## The queue (prepared, not started)

`apple/.build-out/debt-r1/queue.sh`, modelled on `…/plan-221b/apple/.build-out/221b-r2/queue.sh`
(git-ignored, like every queue): copies its `bin/` (the npx load-gate wrapper) and
`evenrota-uitest-scan.png`; runs `test.sh --device "iPhone SE (3rd generation)@26.0"`
first, then `--device "iPhone 17 Pro Max@27.0"`, both legs always run under the shared
`lockf` simulator lock, with `--only EvenrotaUITests/ShellUITests
--only EvenrotaUITests/InputsUITests`; `expected-head.txt` holds this round's final
commit and each leg re-checks a clean tree at that commit before running.
`bin/InputsUITests` runs before `ShellUITests` (alphabetical), leaving a department in
the store — though the eyebrow no longer depends on it.
