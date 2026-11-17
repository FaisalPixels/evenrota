# Plan 242 — Release-build readiness

Subagent 3 track for the App Store launch split. Scope: unsigned Release
build evidence, privacy manifest audit, no-account submission checks, and a
repeatable 6.9-inch screenshot procedure with a draft set on invented data.
No signing, provisioning, App Store Connect or TestFlight work was done.
**App Store readiness remains NO-GO** — the three known native design defects
(Export Rota sheet title contrast, Compare summary row contrast, Fairness
large-text scaling), the unwired subscription gate, sandbox/physical-device
StoreKit testing, the signed archive and App Store Connect setup are all still
open and owned elsewhere.

Environment: macOS 26.6.2 (25G83), Xcode 26.6 (17F113), iOS Simulator
runtimes 26.5 (23F73) and 27.0 (24A434). No physical iPhone was visible to
`xcrun devicectl list devices`; `security find-identity -v -p codesigning`
reports `0 valid identities found`, matching the unsigned-build brief. Branch
`plan/242-release-readiness` from `phase-2` @ `d9b9fd2`; own DerivedData
(`~/DerivedData/subagent3-release*`, `subagent3-debug`) and one own simulator
(`Subagent3-Shots-17ProMax`, UDID `BDF2F420-BD32-4781-9E99-E180B2CD38CF`,
iPhone 17 Pro Max, iOS 26.5). No other agent's device, DerivedData or branch
was touched.

## 1. Unsigned Release build

Prerequisite: the engine core must be bundled first (an Xcode phase copies
`apple/.build-out/core` into the app). Verified:

```
./apple/scripts/build-core.sh
# core built into apple/.build-out/core (deterministic: two builds byte-identical)
#   core.js            3678212 B  sha256 01db9838bff396e10f091b4a94d2c0977180ee004ab03065e33316a71193a798
#   host.html             4319 B  sha256 b9af7fbdf73904e566e806b1e6b3cff6713cfa5a705b767ac53d570e36a787d3
#   highs.wasm         3531379 B  sha256 2cb79c5352537808c65dd5c99239bdb92d7edce237ea29e4eca34c35d3dfdd3c
#   pdf.worker.min.mjs 1266166 B  sha256 376cd725adf207b1e7132c24e6f8123c8ab2b488c26dc1409243b2872458a92c
# highs.wasm matches packages/highs-wasm/wasm/CHECKSUMS.txt
```

iOS Simulator, Release, unsigned — `** BUILD SUCCEEDED **`:

```
xcodebuild -project Evenrota.xcodeproj -scheme Evenrota -configuration Release \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath ~/DerivedData/subagent3-release \
  CODE_SIGNING_ALLOWED=NO build
```

Generic iOS device, Release, unsigned — `** BUILD SUCCEEDED **`:

```
xcodebuild -project Evenrota.xcodeproj -scheme Evenrota -configuration Release \
  -destination 'generic/platform=iOS' \
  -derivedDataPath ~/DerivedData/subagent3-release-device \
  CODE_SIGNING_ALLOWED=NO build
```

Both runs include `builtin-validationUtility ... -validate-for-store` with no
complaint. The only warning in either log, verbatim (identical in both):

```
2026-11-17 08:50:29.998 appintentsmetadataprocessor[2618:18781] warning: Metadata extraction skipped. No AppIntents.framework dependency found.
```

Benign: the app declares no AppIntents; nothing is extracted. Zero Swift or
asset warnings.

### DEBUG-only launch options are compiled out

`LaunchOptions` in `apple/Evenrota/EvenrotaApp.swift` and both files under
`apple/Evenrota/Debug/` (`EngineCheckView`, `EngineCheckSample`) are wrapped
in `#if DEBUG`. Proof on the built binaries:

```
strings -a .../Release-iphonesimulator/Evenrota.app/Evenrota \
  | grep -E 'EvenrotaResetStore|EvenrotaAppearance|EvenrotaSecondWindow|EvenrotaEngineCheck|openSecondWindow|forceDark|resetStoreIfAsked|engineCheckAutorun|EngineCheck'
# exit 1 — zero matches (simulator binary, x86_64 + arm64 slices)
strings -a .../Release-iphoneos/Evenrota.app/Evenrota | grep -E '<same>'
# exit 1 — zero matches (device binary)
```

Contrast check: `EvenrotaForceRTL` **is** present in the Release binary (1
match) — intentionally, since it is not DEBUG-gated: it exists so every
screen stays RTL-verifiable before Arabic ships (DECISIONS §26). The
UI-test-only options listed in the brief are all absent.

## 2. Privacy manifest audit

`apple/Evenrota/PrivacyInfo.xcprivacy` exists and lands in both Release
bundles (`Evenrota.app/PrivacyInfo.xcprivacy`, verified in the generic-device
product). Declared: `NSPrivacyTracking=false`, empty
`NSPrivacyTrackingDomains`, empty `NSPrivacyCollectedDataTypes`, and one
accessed API — `NSPrivacyAccessedAPICategoryUserDefaults` reason `CA92.1`.

Audited usage across `apple/Evenrota/**/*.swift` and the bundled web core:

| Required-reason category | Used? | Evidence |
|---|---|---|
| UserDefaults | Yes | `EvenrotaApp.swift` (launch options; only `EvenrotaForceRTL` survives Release), `InputsRequestsTab.swift` (`EvenrotaInputsHoldApproval`, `#if DEBUG`) — declared CA92.1 covers this |
| File timestamp | No | no `attributesOfItem`, `creationDate`, `contentModificationDate`, `stat` calls |
| Disk space | No | no `volumeAvailableCapacity*`, `statfs` |
| System boot time | No | no `systemUptime`, `mach_absolute_time`, `KERN_BOOTTIME` |
| Active keyboard | No | no `UITextInputMode`/`activeInputModes` |

The bundled core (`core.js`, `highs.wasm`, `pdf.worker.min.mjs`, fonts) runs
inside a hidden `WKWebView` served by `CoreSchemeHandler` on the custom
scheme `evenrota-core://`; JavaScript cannot invoke native required-reason
APIs, and WebKit is a system framework with its own manifest. **No manifest
gaps found** — the current declaration is complete; no change is proposed.

Tracking/network: no `URLSession`, `URLRequest` to `http(s)` (the only
`URLRequest` targets `evenrota-core://core/host.html`), no `NWConnection`, no
`NSAppTransportSecurity` needed, no tracking domains. `apple/scripts/
no-network.sh` already exists as a guard.

Usage strings vs capabilities:

- `NSCameraUsageDescription` — present (en + InfoPlist.xcstrings); used by
  `VNDocumentCameraViewController` (VisionKit scan). Required and correct.
- `PHPickerViewController` (PhotosUI) — used for scan import; out-of-process
  picker, **no** `NSPhotoLibraryUsageDescription` required. No direct
  `PHPhotoLibrary` calls.
- `fileImporter` (document picker) — backup restore / rota import; no string
  required.
- No location, contacts, microphone, Bluetooth, motion or health usage —
  and no such strings declared. Correct.

`ITSAppUsesNonExemptEncryption = NO` is already in the built `Info.plist`
(export compliance covered).

## 3. No-account App Store submission checks

From `Release-iphoneos/Evenrota.app/Info.plist`:

| Key | Value | Verdict |
|---|---|---|
| `CFBundleIdentifier` | `com.faisalpixels.evenrota` | OK; must match the App Store Connect record when created |
| `CFBundleShortVersionString` | `0.1` | **Change to `1.0` for launch** (owner decision; not a review rejection, but a 0.x public version looks wrong) |
| `CFBundleVersion` | `1` | OK |
| `UIDeviceFamily` | `[1]` | iPhone only — matches product scope |
| `CFBundleSupportedPlatforms` | `[iPhoneOS]` | OK |
| `MinimumOSVersion` | `26.0` | Owner decision D6 raises to 26.5; the change lands on the subscription branch — reported only |
| `UISupportedInterfaceOrientations~iphone` | portrait, landscape left+right | Supported; verify landscape layout in the final visual pass |
| `UIApplicationSupportsMultipleScenes` | true | Harmless on iPhone-only; second-window path is DEBUG-gated anyway |
| `LSRequiresIPhoneOS` | true | OK |
| `LSApplicationCategoryType` | `public.app-category.productivity` | Consider `medical` as secondary; primary category is an App Store Connect choice, not binary |
| `ITSAppUsesNonExemptEncryption` | false | Export-compliance covered |
| `UILaunchScreen` | present | OK |
| `NSCameraUsageDescription` | present | OK |
| App icon | `AppIcon-1024.png` + dark + tinted variants in `Assets.car`; rendered `AppIcon60x60@2x.png` in bundle | Complete |
| `UIRequiredDeviceCapabilities` | `[arm64]` | OK |
| `CFBundleLocalizations`/`*.lproj` | `en` only | English-only build; Arabic post-1.0 (DECISIONS §26) |
| Background modes, URL schemes, `LSApplicationQueriesSchemes` | absent | Consistent with local-first, no-network app |

## 4. Screenshot procedure + draft set

Required size: 6.9-inch iPhone → iPhone 17 Pro Max simulator renders
1320×2868, the current App Store 6.9-inch requirement.

Repeatable procedure (worked end-to-end here):

```
UDID=$(xcrun simctl create "Shots-17ProMax" "iPhone 17 Pro Max" \
        com.apple.CoreSimulator.SimRuntime.iOS-26-5)
xcrun simctl boot $UDID && xcrun simctl bootstatus $UDID -b
# Debug build ONLY to seed invented data via -EvenrotaResetStore:
xcodebuild -scheme Evenrota -configuration Debug \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath <own-path> CODE_SIGNING_ALLOWED=NO build
xcrun simctl install $UDID <own-path>/Build/Products/Debug-iphonesimulator/Evenrota.app
xcrun simctl launch $UDID com.faisalpixels.evenrota -EvenrotaResetStore YES
sleep 8 && xcrun simctl terminate $UDID com.faisalpixels.evenrota
CONT=$(xcrun simctl get_app_container $UDID com.faisalpixels.evenrota data)
mkdir -p "$CONT/Library/Application Support/Evenrota"
cp apple/EvenrotaTests/Fixtures/acceptance-state.json \
   "$CONT/Library/Application Support/Evenrota/state.json"
xcrun simctl launch $UDID com.faisalpixels.evenrota \
  -AppleLanguages "(en)" -AppleLocale en_US
# navigate on screen, then per shot:
xcrun simctl io $UDID screenshot <name>.png      # 1320x2868, no bezel
xcrun simctl ui $UDID appearance dark            # dark-mode variants
```

Draft set captured this run, all 1320×2868, invented data only
(`acceptance-state.json`: "Example General Hospital: General Surgery
(invented)" + "Alternative Cover (invented)", 16 invented doctors, months
2026-04/05 — canonical Rota/Doctor/Department/Call/Slot vocabulary):

| File | Screen |
|---|---|
| `01-home.png` | Home — department card, 16 doctors / 4 slots |
| `02-setup.png` | Setup summary |
| `03-inputs.png` | Monthly Inputs |
| `04-rota-published.png` | Rota May 2026, Published · Read only |
| `05-rota-days.png` | Rota day rows with assigned positions |
| `06-fairness.png` | Fairness card |
| `07-fairness-list.png` | Fairness doctor list |
| `08-settings.png` | Settings / backup |
| `09-home-dark.png` | Home, dark |
| `10-rota-dark.png` | Rota, dark |

Draft set lives at `~/screenshot-draft/` on this machine (kept out of the
repo; binary assets belong to the final capture pass).

Caveats for the **final** set:

- These drafts came from a **Debug** build: the Settings row "Engine check"
  (visible in `08-settings.png`) is `#if DEBUG` and will not exist in the
  Release app. Final captures must either run a Release-for-simulator build
  (no `-EvenrotaResetStore` — seed `state.json` into a fresh container
  directly instead) or drop/replace that shot.
- English only: no Arabic strings ship in 1.0 (DECISIONS §26), so no Arabic
  set exists. `-EvenrotaForceRTL` can preview RTL chrome but strings stay
  English — do not use it for store shots.
- Finals wait for the three design-defect fixes (design session) and the
  paywall screen (subscription branch), so the paywall itself can be shown.

## Gaps ranked by App Review impact

| Gap | Blocks review? | Owner |
|---|---|---|
| Version string `0.1` (should read `1.0` for launch optics) | No (not rejection) but should change | whoever bumps release version |
| Draft shots are Debug-build (Engine check row leaks) | Would misrepresent UI if submitted as-is | final capture pass |
| iPhone landscape support declared — unverified visually | No | visual acceptance pass |
| Privacy manifest | **None — already complete and bundled** | — |
| Export compliance key | **None — set** | — |
| Usage strings vs capabilities | **None — camera declared, pickers exempt** | — |
| Icons, launch screen, iPhone-only targeting | **None — all present** | — |
| Minimum iOS 26.0 → 26.5 | tracked on subscription branch (D6) | parent |

No submission-blocking defect was found in the unsigned Release product on
this branch. The remaining NO-GO items are the other tracks' (native design
defects, subscription wiring, signed archive, sandbox/device StoreKit
testing, App Store Connect + pages).

---

# Performance baseline, no-network run, landscape audit (2026-11-17)

Devices: `Subagent3-Perf-SE3` iPhone SE (3rd gen) iOS 26.5, `Subagent3-Perf-17PM-27`
iPhone 17 Pro Max iOS 27.0 — both fresh simulators, own DerivedData, seeded with the
invented acceptance fixture (`acceptance-state.json`, "General Surgery (invented)",
16 doctors, month 2026-11). Debug build for seeding flags; timings are UI-level on the
simulator (faster silicon than a phone; treat as relative, not absolute).

## Method

The app has no os_log milestones, so times are wall-clock screen-region deltas:
first frame change after the tap → first of 3 consecutive identical frames (≈0.25 s
sample). Median of 5 for Generate on identical re-seeded state. RSS sampled every
0.1 s via `ps` on the app and its WebKit.WebContent child.

## Results

| Metric | iPhone SE 3 (26.5) | iPhone 17 Pro Max (27.0) |
|---|---|---|
| Cold launch → interactive Home | ~3.9 s (first paint ~1.0 s) | ~5.4 s (first paint ~1.5 s) |
| Engine start (WebContent spawn / engine-check warm-up) | ~1.8 s / 1,716 ms (SE3@27.0 check) | ~1.8 s (proc spawn) |
| Generate full month, acceptance Dept (median of 5) | **2,017 ms** (1,750/1,999/2,017/2,339/2,532) | **2,178 ms** (2,108/2,145/2,178/2,555/2,655) |
| Engine-side generate (engine-check fixture, 60 calls) | 1,243 ms | — |
| Compare proposal time | **blocked — see defect** | **blocked — see defect** |
| Publish (sheet → done) | 1,675 ms | 2,076 ms |
| Peak memory during Generate | app 281 MB, WebContent 537 MB | app 357 MB, WebContent 511 MB |
| Release .app bundle | — | 22 MB |

Largest files in `Release-iphoneos/Evenrota.app`:

| Size | File |
|---|---|
| 13.9 MB | `Evenrota` Mach-O — of which **9.2 MB is `__LINKEDIT`** (symbol/string table of the unsigned build; stripped at signing). Code (`__TEXT`+data) ≈ 4.7 MB |
| 3.6 MB | `core/core.js` (engine bundle) |
| 3.5 MB | `core/highs.wasm` (HiGHS solver) |
| 1.2 MB | `core/pdf.worker.min.mjs` |
| 92 KB | `Assets.car` |

### Three biggest costs

1. **WebKit engine solve + resident core** — `apple/.build-out/core/` (`core.js`
   3.6 MB + `highs.wasm` 3.5 MB) loaded by `CoreSchemeHandler.swift` /
   `EngineHost` into a WebContent process holding ~0.5 GB RSS; Generate itself is
   ~1.2–2.6 s. Not cheap to fix structurally (it is the solver); the memory is
   inherent to running HiGHS in WASM inside WKWebView.
2. **Cold launch ~4–5 s** — engine warm-up (~1.7 s engine-check measured) plus
   WebContent/WebKit process start and `state.json` load
   (`DocumentSession`/`EvenrotaApp.swift`). Cheap-ish: engine start is not needed
   for Home to be interactive — deferring/pre-warming overlap is a bounded change
   in `EvenrotaApp`/`EngineHost`.
3. **Binary/bundle weight** — 9.2 MB `__LINKEDIT` in the unsigned build is free
   (disappears with real signing); `pdf.worker.min.mjs` 1.2 MB is cheap to
   lazy-load if ever needed; `core.js` could be minified further but that's an
   engine-repo change, not app code.

### Defect found during measurement (functional, not perf)

`compare.generate` ("Generate comparison") is **inert after publish**: rendered,
but the tap does nothing — no progress, no error, no proposal. Reproduced on
iPhone 17 Pro Max / iOS 27.0 across fresh screen entry (4+ taps). `InsightsModel
.canGenerate` requires `isCurrent(session)` (`route.matches` — state/epoch
equality), `!isSolving`, `!isApplying`, `!lease.isBusy`; a stale `route` after
the publish state-write would leave `canGenerate == false` with no disabled
styling and no hint. **Compare proposal time therefore could not be measured**
through the UI; the engine solve path is shared with Generate (~1.2–2.6 s class).
File + function: `InsightsModel.generate()` (`apple/Evenrota/Rota/
InsightsModel.swift`), likely the `canGenerate`/`route.matches` guard.
This is a user-visible defect independent of performance work — recommend the
Compare/owner session reproduces it.

## apple/scripts/no-network.sh — verbatim output

```
device: iPhone SE (3rd generation)@27.0 (241EBCA3-A1D1-44B1-AEB5-035E91CEB059)
app pid: 46728
samples: 20 (lsof could read the processes' open files in 26 process samples)
Internet sockets (max): app 0; WebContent 0 (pids 47044 ); Networking 0 (pids 47046 )
engine check: passed (status optimal, 60 Calls, warm-up 1716 ms, generate 1243 ms)
scheme log:
  navigationAllowed  evenrota-core://core/host.html 
  served             evenrota-core://core/host.html 4319 bytes
  served             evenrota-core://core/core.js 3678212 bytes
  served             evenrota-core://core/highs.wasm 3531379 bytes
  served             evenrota-core://core/core.js 3678212 bytes
  served             evenrota-core://core/core.js 3678212 bytes
schemes loaded: evenrota-core
denied: 0
no-network: PASS (0 sockets, only evenrota-core://)
```

Script caveat for other runs: `sim.py boot` shuts down every other booted
simulator and the script's EXIT trap runs `simctl shutdown all` — run it last
on a shared Mac (I did).

## iPhone landscape audit

The app declares portrait + landscape in `Info.plist` (supports both). Findings:

**iOS 27.0 / iPhone 17 Pro Max** — system adapts the tab bar into a sidebar in
landscape. Home, Setup, Monthly Inputs, Rota and Fairness all render cleanly; no
clipped, overlapping or unreachable controls observed
(`17pm-01-home.png` … `17pm-05-fairness.png`, `17pm-05b-fairness-scrolled.png`).

**iOS 26.5 / iPhone SE (3rd gen)** — the floating tab bar overlays bottom
content in landscape:

| Screenshot | Defect |
|---|---|
| `se3-01-home.png` | Doctors counter "16" and its label clipped behind the tab bar |
| `se3-02-setup.png` | Second set-up step row partially hidden behind the tab bar |
| `se3-03-monthly-inputs.png` | "Preferences" and "Holidays" action buttons overlapped by the tab bar (still tappable at edges, but visually covered) |
| `se3-04-rota.png` | Bottom of the Export Rota card and the "Make…" action pill clipped/under the tab bar |
| `se3-05-fairness.png` / `se3-05b-fairness-scrolled.png` | No defect — summary card and doctor rows scroll correctly |

Root cause (for whoever owns design): on iOS 26.x the tab bar stays floating
in landscape and screens don't add enough bottom inset; on iOS 27 the sidebar
adaptation removes the overlap entirely. Same class as the known
large-text/landscape polish items — not an App Review blocker but worth fixing
since landscape is declared.

## Perf caveats

- Simulator timings understate device cost; compare SE3-vs-17PM deltas, not
  absolutes. No physical device on this Mac.
- `xcodebuild test -scheme EvenrotaMeasurement` could not run: the test target
  fails to compile on Xcode 26.6 with a pre-existing error unrelated to this
  branch — `EvenrotaTests/ScanSmokeTests.swift:61:27: error: pattern that the
  region-based isolation checker does not understand how to check`. Engine-side
  warm-up/generate numbers above come from the `-EvenrotaEngineCheck` run inside
  no-network.sh instead (fixture: engine-check, not the acceptance department).

## Follow-up: compare.generate "inert" — root cause (2026-11-17)

**Verdict: not a functional defect — a UX defect.** The tap works; the result
is invisible.

Reproduced deterministically on both sims (SE3 iOS 26.5, 17PM iOS 27.0):
reset store → seed `acceptance-state.json` → Rota → Generate Draft →
Review Publish → Publish this Revision → More → Compare → tap
"Generate comparison". On both devices the tap produced a proposal — found by
scrolling two viewports down past the long `compare.real` metrics card:
"Proposal" card with `Changed Calls 92` and `Use as Draft`.

Temporary `#if DEBUG` instrumentation (reverted, uncommitted) logging to the
app container showed at tap time: `canGenerate = true` — `isCurrent` true
(route epoch/state/month/dept all match), `eligible` true, `isSolving` and
`isApplying` false, `lease.isBusy` false, no `compareBusy` hint. `generate()`
is entered and completes: prepare ok (+21 ms) → solve ok (+363 ms) → review ok
(+22 ms), ~0.4 s total, then `proposal` is set.

Root cause, two parts:
- `InsightsScreen.swift` `compareContent` appends the `compare.proposal` card
  below the full `compare.real` metrics card; with the acceptance fixture that
  card alone is >2 viewports tall.
- There is no scroll-to-result, highlight, or announcement when `proposal`
  lands, and the `compareSolving` spinner is visible for only ~0.4 s — far too
  brief to perceive. The button looks inert because nothing on screen changes.

A disabled `SetupButtonStyle(kind: .primary)` IS visually distinguishable
(Muted on `Surface2` with `Line` border vs apricot on `HomeOnHighlight`), and
the button was apricot — i.e. enabled, consistent with `canGenerate=true`.

Web parity: `apps/web/src/features/compare/CompareScreen.tsx` renders the
proposal in the same page column (no scroll-into-view); same "lands off-screen"
shape, though a desktop viewport shows more so the symptom is milder.

Failing test: `testCompareGenerateMakesProposalReachable` in
ProductAcceptanceUITests on branch `fix/compare-generate-inert` (from
d9b9fd2, pushed, no PR) — taps compare.generate, waits for
`compare.useDraft` to exist, asserts `isHittable` (fails today: element exists
but is off-screen).

Smallest fix proposal: on `proposal` becoming non-nil in InsightsScreen,
scroll `compare.proposal` into view (ScrollViewReader + `scrollTo`), or show a
transient "Proposal ready" banner linking down. Either is a one-place SwiftUI
change in `InsightsScreen.swift`; no model change needed.
