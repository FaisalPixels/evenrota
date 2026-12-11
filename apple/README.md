# Evenrota for iPhone

The iPhone app: native SwiftUI screens around the unchanged TypeScript engine, which runs in a Web Worker inside a hidden `WKWebView` ([ADR 0002](../docs/adr/0002-apple-app-architecture.md), option A). macOS is a build/test host, not a supported product platform. iPad and Mac product work is frozen.

Debug and Release target iPhone only and disable Mac Catalyst, Designed for iPhone/iPad on Mac, and Apple Vision compatibility. `check-iphone-targets.py` verifies the resolved settings during preflight. App Store Connect availability and the signed archive still require separate release verification; these settings do not change an existing store listing.

Plan 204 built the scaffold: the project, the engine core, `EngineHost`, the navigation shell, the tests and these scripts. Plan 205 added the document store and web-compatible backups. The product's screens come in plans 206–214.

## Requirements

- macOS with **Xcode 27** (the project is Xcode 16+ format, object version 77, with folder-synchronised groups).
- The **iOS 26.5** and **iOS 27.0** simulator runtimes. iOS 26.5 is the deployment target (DECISIONS §94 D6).
- **Node 22** and `npm ci` at the repository root. The core bundle is built with the repository's own `esbuild`.
- Nothing else: the only Swift package is the local `apple/Subscriptions` (no remote packages), and there is no project generator or CocoaPods.

## Build and test

From the repository root:

| Command | What it does |
|---|---|
| `npm run apple:core` | `apple/scripts/build-core.sh`: builds the engine core into `apple/.build-out/core/` (see below) |
| `npm run apple:build` | `apple/scripts/build.sh`: the core, then a clean Debug build for the iOS Simulator. Prints the warning count, which must be 0. `-- --configuration Release` builds Release |
| `npm run apple:test` | `apple/scripts/test.sh`: the full test run (below) |
| `apple/scripts/no-network.sh` | Gate l: runs the debug engine check on one simulator and samples `lsof -i` on the app and its WebKit processes. Expects 0 sockets and only `evenrota-core://` in the scheme log. Run `build.sh` first |

`test.sh` runs, in order:

1. `test-iphone-targets.py` and `check-iphone-targets.py`, then `check-assets.sh`: `npm run tokens:check` and `npm run icons:check`, so the app never builds against stale design tokens or icons;
2. `build-core.sh`;
3. `npx tsx apple/scripts/make-reference.mts --check` and `make-backup-goldens.mts --check`: the reference and backup fixtures are current;
4. one `build-for-testing`, with its warning count;
5. the unit and UI tests on each simulator, one booted at a time:
   - iPhone SE (3rd generation), iOS 26.5;
   - iPhone 17 Pro Max, iOS 27.0.

   A missing simulator is created by name. After each device, `make-backup-goldens.mts --verify` has the web's `parseBackup()` read every backup that device's tests exported (Apple → web).
6. `xcrun simctl shutdown all`.

Options: `--device "iPhone SE (3rd generation)@27.0"` (repeatable) picks devices; `--only EvenrotaTests/WorstSeedTests` (repeatable) picks tests; `--probe` also runs the throttling probe.

Everything a run produces goes to `apple/.build-out/` (git-ignored): derived data, result bundles, logs, the JSON each measuring test writes (`results/<run>/json/`), and the screenshots the UI tests attach (`results/<run>/screenshots/<device>/`).

## Uploading to TestFlight

After release sign-off and explicit upload authorization, use an Xcode version
accepted by App Store Connect, a paid Apple Developer team with the Evenrota
app record (`com.faisalpixels.evenrota`), and a team API key with signing and
upload permissions. From the repository root after `npm ci`:

```sh
DEVELOPMENT_TEAM=YOUR_TEAM_ID \
APP_STORE_CONNECT_KEY_PATH=/path/outside/repo/AuthKey_KEY_ID.p8 \
APP_STORE_CONNECT_KEY_ID=YOUR_KEY_ID \
APP_STORE_CONNECT_ISSUER_ID=YOUR_ISSUER_ID \
npm run apple:testflight
```

Xcode manages the upload build number by default. Set `BUILD_NUMBER` to an
unused positive integer to preserve that number instead. The Release archive
is saved under `apple/.build-out/testflight.*/`. Keep the API key outside the
repository. After processing, select the build for a tester group in App
Store Connect; external testing may require Beta App Review.

## Running on your own device (free provisioning)

For the first-time setup and the plan-210 timing/memory owner gate, follow
[REAL-IPHONE.md](REAL-IPHONE.md). Once signing is ready, run
`apple/scripts/test.sh --real-device` (or `--device-id <UDID>`).
It runs only the opt-in measurement, with seeds 1–10 and strict all-stage
optimal assertions. JSON/text attachments are exported under
`apple/.build-out/real-iphone/<timestamp>-<suffix>/`. Memory includes stage-boundary WASM linear-memory capacity (the solver heap
inside WebContent), optional JS heap samples, and the host app footprint
separately. These are not total WebContent physical memory; the guide includes
an optional Instruments capture for that.

1. Create `apple/Config/Signing.local.xcconfig` (git-ignored) with your personal team: `DEVELOPMENT_TEAM = ABCDE12345`. `Signing.xcconfig` includes it.
2. Run `npm run apple:core` once, then open `apple/Evenrota.xcodeproj`, choose your iPhone, and Run.

The app needs no capability that requires the paid Apple Developer Program (DECISIONS §23): no push, no iCloud containers, no App Groups. Free-provisioning installs expire after 7 days. Simulator builds need no signing set-up.

The bundle identifier is `com.faisalpixels.evenrota` and the display name is "Evenrota" (DECISIONS §39, §22). Never change the identifier: on-device data and App Store continuity depend on it.

## The engine core

`apple/core/` holds the TypeScript side:

| File | What it is |
|---|---|
| `entry.ts` | The worker. It runs `generate`, `validateRota`, `whatWouldItTake`, `slotCandidates`, `checkDepartment` and `warmup` from `@rota/engine`, plus the web's `migrate()` (`apps/web/src/state/persistence.ts`) and `parseRotaGrid` (`apps/web/src/import/rota/parse.ts`), unchanged |
| `protocol.ts` | The message protocol, mirroring `apps/web/src/engine/protocol.ts`. Payloads and results travel as JSON text |
| `canonical.ts` | The comparison form of a result, used by the reference test and its Node reference |
| `host.html` | The hidden page that owns the workers. Its inline script is pinned by a CSP hash at build time |
| `tsconfig.json` | `npx tsc -p apple/core` type-checks the core |

`build-core.sh` bundles `entry.ts` with esbuild into one ES module (`core.js`), writes `host.html`, and copies the **patched** `highs.wasm` from `packages/highs-wasm` (plan 204a). It fails unless two builds are byte-identical and the wasm matches `packages/highs-wasm/wasm/CHECKSUMS.txt`. The output, `apple/.build-out/core/`, is a build product and is never committed. The Xcode build phase "Copy the engine core" copies it into the app as `Evenrota.app/core/`.

### `EngineHost`

`apple/Evenrota/Engine/EngineHost.swift` is the only way the app reaches the engine, as `getEngine()` is on the web.

- **Raw JSON.** Inputs and outputs are `Data` holding the engine's own JSON. There is no `Codable` domain model (ADR 0002: a typical one kept 15 of the backup's 145 key paths). Only the request and reply envelopes are `Codable`.
- **`evenrota-core://` only.** `CoreSchemeHandler` serves the three core files from the app bundle. Navigations to any other scheme are denied, a content rule list blocks every other load, and the page's CSP blocks and reports the rest. Everything is recorded in the scheme log (`schemeLog()`).
- **A fresh worker per solve.** `generate` and `whatWouldItTake` each get a new Web Worker, terminated afterwards; a spare is warmed ahead of time. Other kinds share one utility worker.
- **Cancel.** `cancelSolves()`, or cancelling the Swift task, terminates the worker; the request fails with `EngineError.cancelled`, and the next request works.
- **Late results.** Requests may name a `Lane`. A newer request on the same lane makes the older one stale; when the stale result arrives it is dropped and its caller gets `EngineError.superseded`. Superseding does not stop the older solve: call `cancelSolves()` for that.
- **Recovery.** If WebKit's content process ends, the web view is rebuilt; requests that were running fail with `EngineError.restarted`.
- **Placement.** The web view is never on screen. Plan 204's throttling probe measured where to keep it (see `EngineHost.defaultPlacement` and `plans/reports/204.md`).

## The document store and backups (plan 205)

`Evenrota/Store/` keeps the one AppState document exactly as the web does (`apps/web/src/state/persistence.ts`, `backup.ts`), as raw JSON, never a Swift model:

| File | What it is |
|---|---|
| `DocumentStore.swift` | The `actor` that owns `Application Support/Evenrota/state.json` (in the app container, included in the device backup, DECISIONS §25). The file is the AppState plus `saveVersion`, the web's stored form. Loading runs the web's `migrate()` through the core; a newer schema is refused and never overwritten. Saving is compare-and-swap on `saveVersion`, written to a temporary file and moved into place with `rename(2)`; a crash's leftover temporary file is removed on the next load |
| `DocumentSession.swift` | One window's copy (each iPad or Mac window has its own, as each browser tab does): `update(_:)` on raw JSON, autosave after 0.4 s, "Saving…" / "All changes saved", a failed-save banner, and the conflict block when another window saved first |
| `BackupFile.swift` | Export: `{ app: 'rota', schemaVersion: 2, exportedAt, state }`, byte-identical to the web's `serialiseBackup()`, named `rota-backup-YYYY-MM-DD-HHmm.json` in local time. Import: checks `app`, refuses an outer or inner `schemaVersion` above 2, migrates through the core |
| `JSONText.swift` | Raw JSON handled as text: one top-level member read or replaced byte for byte, and `JSON.stringify(value, null, 2)`'s exact layout and string escaping |

Settings → Backups exports through the system's exporter (Files, iCloud Drive, another app) and restores through the file picker, with a confirmation naming what is replaced. "Last backup" is in the iPad sidebar's footer and in Settings.

`apple/scripts/make-backup-goldens.mts` writes the backup goldens with the web's own code (v1, a v2 sample with Arabic and a published month, unknown fields, v3); `--check` keeps them current, `--verify <dir>` checks Apple exports with the web's `parseBackup()`.

## Design tokens and the icon, by reference

The app compiles the generated design outputs in place. They are never copied into `apple/`:

- `design/generated/apple/Tokens.swift`: radii, spacing, the Dynamic Type `TextStyle` mapping and `Identity`;
- `design/generated/apple/Colors.xcassets`: the 20 colour sets, light and dark (`Color("Canvas")` and so on);
- `design/generated/apple/AppIcon.appiconset`: the app icon, through the folder `design/generated/apple` referenced as an asset catalog.

They are generated from `design/tokens.json` (`design/README.md`). Never edit them here; change the tokens and run `npm run tokens && npm run icons`. `check-assets.sh` fails the test run if they are stale.

## Text and layout

- Every user-facing string is in `Evenrota/Localizable.xcstrings` (English only for now; Arabic follows the first release, DECISIONS §26). The catalogue generates Swift symbols (`Text(.sectionHome)`), so a string missing from it does not compile.
- Leading and trailing only, never left and right. `-EvenrotaForceRTL YES` lays the app out right to left; the UI tests check that the tabs and the sidebar mirror.
- iPhone shows four tabs and a More tab of our own for Fairness, Compare and Settings. The system's own overflow would nest a second navigation bar over each section's stack.

## Launch arguments

| Argument | Effect |
|---|---|
| `-EvenrotaForceRTL YES` | Right-to-left layout |
| `-EvenrotaAppearance dark` | Dark mode for this launch (Debug builds) |
| `-EvenrotaEngineCheck autorun` | Opens Settings → Engine check and runs it, writing `Documents/engine-check.json` (Debug builds; used by `no-network.sh`) |
| `-EvenrotaResetStore YES` | Deletes the store before the first window loads (Debug builds; UI tests) |
| `-EvenrotaSecondWindow YES` | Opens a second window once the first has loaded, and shows "Close this window" in Settings (Debug builds; the iPad two-window test) |

## Where things live

| Path | What it holds |
|---|---|
| `Evenrota.xcodeproj` | The project: targets Evenrota, EvenrotaTests, EvenrotaUITests; one shared scheme |
| `Config/Signing.xcconfig` | Signing; your team goes in the git-ignored `Signing.local.xcconfig` |
| `Evenrota/` | App sources: `EvenrotaApp.swift`, `Shell/` (navigation, placeholder sections, the document status and conflict views), `Store/` (the document store and backups), `Settings/` (Backups), `Engine/` (`EngineHost` and the web view), `Debug/` (the engine check, Debug builds only), `Localizable.xcstrings` |
| `EvenrotaTests/` | Unit tests; `Fixtures/` holds the reference test's inputs and expected outputs, **in the test target only, never in the app** |
| `EvenrotaUITests/` | UI tests: every section, the accessibility audit, dark mode, AX5 text, right to left, iPad landscape geometry, backups through the Files picker and exporter, two windows on iPad |
| `core/` | The engine core's TypeScript (above) |
| `scripts/` | `build-core.sh`, `build.sh`, `test.sh`, `check-assets.sh`, `no-network.sh`, `make-reference.mts`, `make-backup-goldens.mts`, and `sim.py` (simulator and result-bundle helpers) |
| `.build-out/` | Every build product and result (git-ignored) |

## The reference test's fixtures

`apple/scripts/make-reference.mts` writes `EvenrotaTests/Fixtures/`: the full-size engine fixture for July 2026 (invented names, from `packages/engine/test/fixtures/dmc-gs.ts`), an Arabic-named copy, the Node references for no seed, seed 1 and the Arabic copy, the golden web backup and the web's own `migrate()` of it. Regenerate them after any engine or solver change; `--check` (run by `test.sh`) fails while they are stale.
