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
