# Apple spike (plan 203)

Throwaway evidence for [ADR 0002](../../docs/adr/0002-apple-app-architecture.md). Nothing here is product code; plan 204 starts a fresh project under `apple/`.

Every build output goes to `spikes/apple/.build-out/` (git-ignored): the apps, the XCFramework, the wasm copies, the web build, the LP text and the raw results. Nothing binary is committed.

## Layout

| Folder | What it holds |
|---|---|
| `shared/` | The July input from the anonymised DMC fixture (`fixture-july.json`, plus an Arabic-named copy for gate b), the Node references, the canonical result form, the golden web backup, and the backup check |
| `A-hybrid/` | Option A: SwiftUI, with the engine bundled (`core/entry.ts`) and run in a Web Worker inside a hidden WKWebView on `evenrota-core://` |
| `B-shell/` | Option B: the unchanged web build in a WKWebView on `evenrota-app://`, with downloads, the share sheet and a stub VisionKit bridge; one XCUITest for the file picker |
| `C-native/` | Option C: HiGHS 1.15.1 built for iOS as an XCFramework, and an XCTest that compares native and wasm solves of the engine's own LP text |
| `common/` | Swift shared by A and B: the scheme handler, the scheme-only policy, the event log and the memory sampler |
| `measure/` | The Xcode project generator (no tool to install) and the measurement harness |

## Reproduce

From the repository root, on a Mac with Xcode 27 and the iOS 27 simulator runtime:

```sh
# Step 1: inputs and references (Node)
npx tsx spikes/apple/shared/export-fixture.mts
npx tsx spikes/apple/shared/reference.mts           # every stage optimal, two runs byte-identical
(cd apps/web && npx vite build --outDir ../../spikes/apple/.build-out/web-root --emptyOutDir)
npx tsx spikes/apple/shared/golden-backup.mts        # Chromium: sample, Generate, Publish → golden-backup.json

# Projects (already committed; regenerate after editing the generator)
python3 spikes/apple/measure/gen_xcodeproj.py

# Option A
spikes/apple/A-hybrid/core/build-core.sh
xcodebuild -project spikes/apple/A-hybrid/SpikeA.xcodeproj -scheme SpikeA -configuration Release -sdk iphonesimulator \
  -derivedDataPath spikes/apple/.build-out/dd-A-rel ARCHS=arm64 ONLY_ACTIVE_ARCH=YES build

# Option B
npx tsx spikes/apple/B-shell/make-inputs.mts
xcodebuild -project spikes/apple/B-shell/SpikeB.xcodeproj -scheme SpikeB -configuration Release -sdk iphonesimulator \
  -derivedDataPath spikes/apple/.build-out/dd-B-rel ARCHS=arm64 ONLY_ACTIVE_ARCH=YES build

# Option C (fetches the tagged HiGHS source once, into .build-out)
spikes/apple/C-native/build-highs.sh                  # FP_CONTRACT=off for the no-FMA variant
xcodebuild -project spikes/apple/C-native/SpikeC.xcodeproj -scheme SpikeCTests -configuration Release \
  -destination 'id=<simulator udid>' -derivedDataPath spikes/apple/.build-out/dd-C build-for-testing

# Step 5: measure one simulator (boots it, runs A, B, C, shuts it down)
python3 spikes/apple/measure/measure.py <simulator udid> <label> A B C

# The web import path re-reads a backup saved by option A
npx tsx spikes/apple/shared/check-backup.mts <Documents>/roundtrip-backup.json
```

The apps take launch arguments (`-autorun measure|full|relaunch|uitest -runLabel <n>`), write `results-<label>.json` and the canonical outputs into their Documents folder, and exit. Without arguments they show a small screen for manual use.

The C probe's XCTest fails on purpose when native and wasm solutions differ; that failure is the finding (see the ADR).
