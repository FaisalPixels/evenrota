# Plan 204: the Evenrota Apple app scaffold (option A)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/204-apple-scaffold`, from `phase-2` after 204a has merged.
>
> **This plan runs on the owner's Mac** (§28: Xcode and simulators need macOS). The planner dispatches it as a local agent. Keep the machine load modest: one simulator booted at a time, all shut down at the end.
>
> **Drift check:**
> ```
> grep -q "Accepted (owner, 2026-10-02, DECISIONS §36): option A" docs/adr/0002-apple-app-architecture.md && test -d packages/highs-wasm && test -f design/generated/apple/Colors.xcassets/Contents.json && test -f design/generated/apple/AppIcon.appiconset/Contents.json && test -f design/generated/apple/Tokens.swift && xcrun simctl list runtimes | grep -q "iOS 26" && xcrun simctl list runtimes | grep -q "iOS 27" && echo OK
> ```

## Why

ADR 0002 (accepted, option A) and brief §3.4 item 2. This plan creates the product's Apple project:
- native SwiftUI screens for iPhone and iPad, with the Mac running the iPad app ("Designed for iPad");
- the unchanged TypeScript engine running in a hidden WKWebView;
- the shared design tokens and icon;
- CI-free local build and test scripts.

Every later Apple plan (205–214) builds on this.

## Decided inputs

| Input | Value |
|---|---|
| Bundle identifier | `com.faisalpixels.evenrota`; display name "Evenrota" (§39, §22) |
| Deployment target | iOS and iPadOS 26.0 (§24). Mac: "Designed for iPad" on Apple silicon (spec §10) |
| Provisioning | Free (§23): no capabilities that need the paid programme (no push, no iCloud containers, no App Groups) |
| Data | Stored in the app container and included in the user's own device backup (§25). Storage itself is plan 205 |
| Arabic | After the first release (§26). The layout must still be RTL-correct (leading/trailing; tested with `.environment(\.layoutDirection, .rightToLeft)`) |
| Engine | The patched HiGHS from `packages/highs-wasm` (204a, §37) |

## Current state (verified 2026-10-02)

**Plan 203's spike** (`spikes/apple/`, evidence only):
- option A's patterns: a `WKURLSchemeHandler` on `evenrota-core://`, a scheme-only navigation and resource policy, a Web Worker inside a hidden WKWebView, and `callAsyncJavaScript` with JSON in and out;
- the measurement method: `footprint` and `lsof` on the simulator PIDs;
- the reference test.

Copy the *patterns*, not the files.

**Spike lessons to carry over:**
- the reference JSON must be in the **test target only**, never in the app bundle (checkpoint 1, finding 4);
- worker-per-solve and the `webViewWebContentProcessDidTerminate` restart are hygiene;
- A's solve times varied more than B's on the SE and iPad: investigate whether WebKit throttles a hidden web view (for example, the view's size and whether it is in a window);
- a stage that hits the 20 s limit is not reproducible (finding 3).

**Design outputs** (`design/generated/apple/`): `Colors.xcassets` (20 colour sets, light and dark), `AppIcon.appiconset` (single-size 1024 universal, plus dark and tinted) and `Tokens.swift` (radii, spacing, `TextStyle` mapping, `Identity`). These are generated from `design/tokens.json`. **Never edit them; reference them.**

**`.gitignore` excludes `ios/` and `build/`.** The project lives under `apple/`. Derived data goes under `apple/.build-out/`; add that ignore line.

## Scope

**In scope:**
- `apple/**`:
  - `Evenrota.xcodeproj`;
  - the `Evenrota/` app sources;
  - `EvenrotaTests/`, `EvenrotaUITests/`;
  - `core/` (the TypeScript entry point and build config for the core bundle);
  - `scripts/`;
  - `README.md`;
- `.gitignore` (the `apple/.build-out/` line, and generated core outputs if they live inside `apple/`);
- the root `package.json` scripts (`apple:core`, `apple:build`, `apple:test`);
- `plans/reports/204.md`.

**Out of scope:**
- any change to `packages/engine/src`, `apps/web/src` or `design/` (if a token is missing, STOP);
- storage, setup and every product screen beyond the shell (plans 205+);
- committed binaries (the wasm and the core bundle are build products).

## Steps

### Step 1: the project

1. Create `apple/Evenrota.xcodeproj` with Xcode 27, with three targets:
   - **Evenrota**, an iOS app for iPhone and iPad, with "Designed for iPad" enabled for Mac;
   - **EvenrotaTests**, unit tests;
   - **EvenrotaUITests**.
2. Use folder-synchronised groups, so adding files later does not churn `project.pbxproj`. Record the Xcode version and the project format in the report.
3. Set the deployment target to 26.0, Swift 6 language mode with strict concurrency, and **warnings as errors** for the app target. Gate g needs 0 warnings from day one.
4. Set the bundle identifier and display name as in "Decided inputs". Use automatic signing with the personal team, written as a placeholder in an xcconfig that the owner can set; simulator builds must not need it.
5. **Assets:** the app's asset catalogue includes `design/generated/apple/Colors.xcassets` and `AppIcon.appiconset` **by reference**. They must not be copied. Use a folder reference, or a build phase that verifies they are unchanged. `Tokens.swift` is compiled by reference too.
6. Run `apple/scripts/check-assets.sh` as part of the test script. It runs `npm run tokens:check && npm run icons:check`, so the Apple build can never use stale tokens.

### Step 2: the core bundle (build product, never committed)

1. `apple/core/entry.ts` exposes, over a small message protocol mirroring `apps/web/src/engine/protocol.ts`:
   - `generate`, `validateRota`, `whatWouldItTake`, `slotCandidates`, `checkDepartment` and `warmup` from `@rota/engine`;
   - `migrate` from `apps/web/src/state/persistence.ts`;
   - `parseRotaGrid` from `apps/web/src/import/rota/parse.ts`.

   If importing a web module drags in browser- or React-only code, STOP. Do not edit web source.
2. `apple/scripts/build-core.sh` runs `esbuild` from `node_modules/.bin` to make one ES-module worker script plus a tiny host page, and copies the **patched** `highs.wasm` from `packages/highs-wasm`. It writes them into a git-ignored folder, which an Xcode build phase copies into the app bundle.
3. **Determinism check:**
   - the core bundle's SHA-256 is printed;
   - building twice gives the same bytes;
   - the copied wasm's SHA-256 equals the one recorded in `packages/highs-wasm`.

### Step 3: `EngineHost` (Swift)

`actor EngineHost` owns one hidden `WKWebView`.
- **Scheme handler:** for `evenrota-core://`, with correct MIME types (`application/wasm`).
- **Scheme-only policy:** every other scheme is denied and logged, for navigations and subresources.
- **Worker per solve:** a fresh Web Worker for each solve (hygiene).
- **Calls:** each request carries an id. `callAsyncJavaScript` with JSON in and out, typed as `Codable` request and response wrappers around **raw JSON payloads**. Department data stays raw JSON (`Data`); there is no `Codable` domain model (ADR: a typical one kept 15 of 145 key paths).
- **Cancel:** terminates the worker and rejects the pending request. The next request works.
- **Late results:** a result whose request id is no longer current is dropped.
- **Recovery:** `webViewWebContentProcessDidTerminate` rebuilds the web view, and pending requests fail with a clear error.
- **Throttling probe:** test whether keeping the web view at a minimum size inside the key window (alpha 0, not `isHidden`) changes solve-time variance. Report both configurations' medians and ranges on the iPhone SE simulator, and adopt the better one.

### Step 4: the app shell

A SwiftUI shell with the product's navigation:
- **iPhone:** `TabView`. **iPad and Mac:** `NavigationSplitView` sidebar.
- **Sections:** Home, Setup, Monthly Inputs, Rota, Fairness, Compare, Settings. Each is a placeholder with the "Evenrota" branding, using the token colours (`Color("Canvas")` and so on) and the Dynamic Type text styles from `Tokens.TextStyle`.
- **A debug-only "Engine check" screen** (`#if DEBUG`): it runs `warmup`, then generates the bundled sample (Step 5's fixture is **not** in the app; use a tiny invented department created in code), and shows status and time.
- **Settings shows** "Stored on this device only", matching the web.
- **Strings:** a String Catalog (`Localizable.xcstrings`), English only, with every user-facing string in it.

### Step 5: tests

**Unit tests (`EvenrotaTests`):**
1. **The reference test.** The test bundle holds `fixture-july.json` (from the anonymised fixture; regenerate it with the spike's `export-fixture.mts` against the current engine) and a reference generated with the **patched** engine in Node by `apple/scripts/make-reference.mts`. `generate` through `EngineHost` must give Calls **byte-equal** to the reference for no seed, `seed: 1`, and the Arabic-named copy.
   - A `--check` mode of `make-reference.mts` fails if the committed reference is stale.
   - If any reference stage is `time-limit`, the test reports "not reproducible", not a failure. The report shows which.
2. **Cancel** mid-solve, then a normal solve succeeds.
3. **A late result is dropped:** two requests, the first is superseded, and only the second is delivered.
4. **The scheme policy** blocks an `https://` subresource attempted from the core, and the attempt is logged.
5. **`migrate()` through the core** returns the golden web backup (`spikes/apple/shared/golden-backup.json`, invented data) deep-equal to what the web's own `migrate()` returns in Node.
6. **The worst seed:** generate with seeds 1–10 and record time and status per seed. A test asserts that every stage is optimal, or else reports it as not reproducible.

**UI tests (`EvenrotaUITests`):**
1. Launch, visit every section, and run `performAccessibilityAudit()` on each.
2. The same at the largest accessibility Dynamic Type size, and in dark mode.
3. An RTL launch argument that forces right-to-left; the sidebar and tabs mirror.

**Mutation for the report:** change one byte of the reference and the reference test fails. Restore it.

### Step 6: scripts

- `apple/scripts/build.sh`: `build-core.sh`, then `xcodebuild build` for the generic iOS simulator. It prints the warning count, and must print 0.
- `apple/scripts/test.sh`: `check-assets.sh`, `build-core.sh`, `make-reference.mts --check`, then `xcodebuild test` on:
  - iPhone SE (3rd generation) with iOS 26.x;
  - iPhone 17 Pro Max with iOS 27.0;
  - iPad Air 11-inch (M4) with iOS 26.x **and** 27.0.

  It creates any missing simulator by name and boots one at a time. Derived data goes to `apple/.build-out/`. It ends with `xcrun simctl shutdown all`.
- `apple/scripts/no-network.sh`: during the Engine-check run on one simulator, samples `lsof -i -a -p <pid>` for the app process and every WebContent process. It expects 0 sockets, and prints the scheme log's denied list.
- Root `package.json`: `apple:core`, `apple:build` and `apple:test`.

### Step 7: `apple/README.md`

Document:
- the requirements (Xcode 27, the iOS 26 and 27 runtimes, Node 22);
- how to build, test and run on a device with free provisioning;
- the core bundle;
- tokens by reference;
- where things live.

## Done criteria

- `apple/scripts/build.sh`: 0 warnings.
- `apple/scripts/test.sh`: all unit and UI tests pass on the four device and OS combinations.
- The reference test is byte-equal for every reproducible case; any time-limit case is listed.
- The worst-seed table (seeds 1–10) is in the report, with medians on the SE. Compare it with the reviewer's Node numbers and 204a's patched numbers.
- The no-network check shows 0 sockets, with only `evenrota-core://` in the log.
- The throttling probe's result and the chosen configuration are in the report.
- **Never in the app bundle:** the reference, the fixture, or anything from `spikes/`. Prove it with a listing of the built `.app`.
- **No binary tracked:** `git ls-files apple | xargs file` shows text only. The PNGs are referenced from `design/`, not copied.
- Web checks are unchanged: `npm test` and `tokens:check` / `icons:check` pass, and `check:privacy` passes (planner-local).

## Gates

- **a:** not applicable; no persisted data yet. State this.
- **b:** the Arabic-named fixture is byte-equal, and RTL mirroring is tested.
- **c:** not applicable; no dates, though the engine's date strings pass through untouched.
- **d:** the web build is unchanged.
- **e:** not applicable; no real files in this plan.
- **f:** planner-local.
- **g:** 0 warnings.
- **h:** iPhone and iPad simulators, iOS 26 and 27.
- **i:** layout screenshots of the shell (SE, 17 Pro Max, iPad portrait and landscape), outside the repo.
- **j:** dark mode, AX5 Dynamic Type, the accessibility audit and VoiceOver labels.
- **k:** the airplane-mode substitute (no sockets).
- **l:** `no-network.sh`.

## STOP conditions

- The core needs a change to engine or web source.
- A token or colour the shell needs is missing from `design/`.
- The reference is not byte-equal on any device for a reproducible case.
- Any tool or Swift package beyond Xcode, Node and the repo's `node_modules` would need installing.
- Signing would need the paid programme.
