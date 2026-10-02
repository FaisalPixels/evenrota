# Plan 203: ADR 0002 and the Apple spike (options A, B and C)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/203-spike-adr`, from `phase-2` after plan 202 has merged.
>
> **This plan runs on the owner's Mac, not in the cloud** (DECISIONS §28): only macOS runs Xcode and the iOS simulators. The planner dispatches it as a local agent and keeps the run short. The planner verifies and merges.
>
> **Drift check (run first):**
> ```
> xcodebuild -version | grep -q "Xcode 2[6-9]" && xcrun simctl list runtimes | grep -q "iOS 2[6-9]" && test -f packages/engine/test/fixtures/dmc-gs.ts && grep -q "export function writeLP" packages/engine/src/lp.ts && test -f design/generated/apple/Colors.xcassets/Contents.json && echo OK
> ```

## Status

- **Priority:** P1. This plan decides the architecture for the whole of phase 3.
- **Effort:** L
- **Risk:** MEDIUM. It is a spike: its code is evidence, not product.
- **Depends on:** 202, Xcode 27.0, and the iOS 27.0 simulator runtime (DECISIONS §27 update).
- **Planned at:** `phase-2`, 2026-10-02.

## Why

The brief (§3.2) requires **identical** engine results on the web and on Apple. Before any Apple plan is written, three architectures are compared on real evidence:
- **(A)** native SwiftUI, with the TypeScript engine in a hidden WKWebView;
- **(B)** a WKWebView shell around the whole web app, plus native modules;
- **(C)** the engine ported to Swift, with HiGHS compiled for iOS.

The planner recommends one. **The owner decides.**

## Current state (verified 2026-10-02)

- **The engine (`packages/engine`):**
  - about 3.2k lines of TypeScript;
  - its only platform API is `performance.now()`;
  - `src/solver.ts` lazily loads `highs` 1.15.3 (MIT; the wasm is 3.4 MB at `node_modules/highs/build/highs.wasm`) and passes it **LP-format text** from `writeLP`, solving three stages (cover, strict, soft).
- **Determinism:**
  - with no `seed`, a run repeats only if no stage hits its 20 s limit;
  - `options.seed` adds xorshift tie-breaks;
  - the web app always passes a random seed (`useRotaMonth.ts`).
- **The fixture:** `packages/engine/test/fixtures/dmc-gs.ts`. Invented names; real structure: 43 doctors, 5 Slots, April–June `realCalls`. `bench/compare-dmc.mts` runs `generate` on it in Node. On this M4, a month solves in about 2–3 s.
- **The web worker protocol:** `apps/web/src/engine/protocol.ts` and `engine.worker.ts`. Cancel terminates the worker (`client.ts`).
- **Backups** (`apps/web/src/state/backup.ts`, `persistence.ts`):
  - shape `{ app: 'rota', schemaVersion: 2, exportedAt, state }`;
  - `migrate(raw)` is the reference;
  - there is no JSON schema; `Department` is a cast.
- **The web build** (`apps/web`):
  - absolute `/assets/...` paths;
  - a module worker;
  - the wasm through `?url`;
  - history routing;
  - IndexedDB (`rota:state`) and BroadcastChannel;
  - six `<a download>` paths and three `<input type=file>` paths.
- **Tooling on this Mac:**
  - Xcode 27.0 and the iOS 27.0 runtime;
  - simulator device types for iPhone SE (3rd gen), iPhone 17 Pro Max and iPad Air 11-inch (M4);
  - `esbuild` and `vite` in `node_modules/.bin`;
  - **no `cmake`**: see STOP conditions.
- **`.gitignore` excludes `ios/` and `build/`.** Spike code lives under `spikes/apple/`. Build outputs go under `spikes/apple/.build-out/`, which this plan adds to `.gitignore`. Nothing may be named `ios/`.

## Scope

**In scope:**
- `spikes/apple/**`:
  - `shared/` (fixture export, reference runs, the golden backup);
  - `A-hybrid/` (Xcode project), `B-shell/` (Xcode project), `C-native/` (CMake script, XCFramework script, a small Xcode test target);
  - `measure/` (scripts);
  - `README.md`;
- `docs/adr/0002-apple-app-architecture.md`;
- `plans/reports/203.md`;
- `.gitignore`: the one line for `spikes/apple/.build-out/`.

**Out of scope:**
- any change to `packages/engine/src` or `apps/web/src`. The spike consumes them;
- a production Xcode project (plan 204);
- committing any built `.app`, `.xcframework`, `.wasm` copy or binary. Builds go to the ignored output directory. The privacy scan fails on tracked binaries, by design.

## Steps

### Step 1: shared inputs and the reference

1. `spikes/apple/shared/export-fixture.mts` (tsx) writes `fixture-july.json`: the `generate` input for the DMC fixture's department, month `2026-07`, with April–June `realCalls` as history.

   **Privacy:** the file holds invented names only, from the committed anonymised fixture. **Never** use `dmc-gs.names.local.ts`. Verify with `npm run check:privacy`.
2. `reference.mts` runs `generate` in Node, for no seed and for `seed: 1`. For each it writes:
   - `reference-<seed>.json`, holding the Calls sorted by (date, slot), the Strict cost, the stage statuses and the Soft cost;
   - the per-stage LP text, `lp-<seed>-<stage>.lp`, through `writeLP`. Read how `generate` builds each stage; do not change the engine. Hook the solver through its public `Solver` interface, wrapping `createHighsSolver` to record the LP text it receives.

   A run counts only if every stage is `optimal`; otherwise STOP. Run each reference twice and confirm byte equality.
3. `golden-backup.json`: a web backup produced by the real web code. Use a Playwright script that seeds the sample department (`seedSample`), generates, publishes and keeps the downloaded backup. Invented data only.

**Verify:**
- both references are reproducible;
- `check:privacy` and `--ref plan/203-spike-adr` pass.

### Step 2: option A, SwiftUI with a hidden WKWebView engine

- **The core bundle:** `esbuild` bundles a small entry point (`spikes/apple/A-hybrid/core/entry.ts`) into one ES module. It exposes `generate`, `validateRota`, `whatWouldItTake`, `slotCandidates` and `migrate`, plus `parseRotaGrid` as a portability probe. `highs.wasm` is copied next to it at build time and never committed.
- **Serving:** a `WKURLSchemeHandler` for `evenrota-core://` serves the bundle and the wasm, with correct MIME types (`application/wasm`).
  - A navigation and resource policy denies every other scheme and records each attempt.
  - The engine runs in a Web Worker inside the hidden view, so solving does not block that page's main thread. Cancel terminates and recreates the worker.
- **The bridge:** Swift calls `callAsyncJavaScript` with the JSON input and receives JSON back. A minimal SwiftUI screen offers "Generate July", "Cancel" and "Round-trip backup", and shows the timings.
- **The backup round trip:**
  1. Swift reads `golden-backup.json`.
  2. It keeps the document as raw JSON (`JSONSerialization` or a `[String: Any]`-preserving model) and passes it through the core's `migrate()`.
  3. It saves.
  4. The web app's real import path re-imports the result, through vitest or Playwright, and it is compared deep-equal.

  Also record what a `Codable`-only model would lose (unknown keys). That is evidence for plan 205.

### Step 3: option B, a WKWebView shell around the whole web app

- Build `apps/web` into the spike's ignored output directory, with `--base` if needed. **Change no web source.** If the web app needs source changes to run here, record each one as a finding, not a fix.
- Serve the build through the same scheme-handler pattern (`evenrota-app://`), with an `index.html` fallback for history routes.
- **Prove, or disprove, each of these:**
  1. the module worker and wasm generate;
  2. IndexedDB survives an app relaunch;
  3. `crypto.randomUUID` (a secure context);
  4. BroadcastChannel;
  5. the backup `<a download>` on publish, captured through `WKDownloadDelegate` and handed to the share sheet;
  6. `<input type=file>` for the rota import;
  7. Excel, PDF and page-file export downloads.
- **Scan import:** a stub native bridge that only *calls* VisionKit's document camera and returns a fixed page count. It sizes the bridging work; it does not need to read text.

### Step 4: option C, HiGHS native, with a solver-equivalence probe only

1. Read which HiGHS version `highs` 1.15.3 bundles, from its package or build metadata. Fetch that tagged HiGHS source **into the ignored output directory** (MIT; a one-time download, no runtime network).
2. Build a static library for iOS device and simulator (arm64) with CMake, and wrap it as an XCFramework (`spikes/apple/C-native/build-highs.sh`).
3. A small XCTest target loads each `lp-<seed>-<stage>.lp` from step 1. It solves it with native HiGHS, using the same options as `solver.ts` (`output_flag false`, the same `time_limit` and `mip_rel_gap`). It compares, stage by stage, the status, the objective (exact, or within 1e-9 if exact equality fails; record which) and the full primal vector against the wasm result.
4. **Estimate the port. Do not port.** Count the engine's lines and rules, and the tests that would need mirroring. Describe how "identical Calls" would be proven continuously, for example by a cross-language golden-test corpus.

### Step 5: measurements (`spikes/apple/measure/`)

For A, B and C (C: solve time and memory of the native solve only), on these simulators:
- iPhone SE (3rd generation), iOS 27.0;
- iPhone 17 Pro Max;
- iPad Air 11-inch (M4).

Measure:
- **Solve time,** cold and warm. Run 5 times and report the median and the range.
- **Peak memory** of the app process and, for A and B, of the WebContent process. Sample with `footprint` or `vmmap --summary` on the simulator PIDs during the solve.
- **Start-up time** to engine-ready, and the **app size** of a Release build.
- **Identical Calls:** the A and B outputs for no seed and `seed: 1` must be **byte-equal** to `reference-*.json`, with Strict and Soft costs equal. For C, the solution vectors must match per stage.
- **No network:** the scheme-policy log, plus a host-side `lsof -i -a -p <pid>` or `nettop -p` sample for the app and WebContent processes during a full run. Expect 0 sockets.

An owner device is optional: if the owner connects an iPhone or iPad and trusts the Mac, repeat A's timing under free provisioning. Do not ask for it; record "not run" otherwise.

### Step 6: ADR 0002 and the report

`docs/adr/0002-apple-app-architecture.md`, in ADR 0001's style. It contains:
- the context;
- the three options;
- **the evidence table**: one row per measurement above, one column per option;
- the risks, including Apple's App Review rules on web-content apps (Guideline 4.2, minimum functionality, matters for B);
- a recommendation, with "Status: proposed (owner decides)";
- the consequences for plans 204–214: what is native and what is reused.

`plans/reports/203.md` follows the standard format, with every measurement's raw numbers.

## Done criteria

- The step 1 references are reproducible.
- **A:** identical Calls (byte-equal for both seeds), the backup round trip deep-equal, and no network.
- **B:** each of the seven capabilities marked works or fails with evidence, identical Calls and no network.
- **C:** a solver-equivalence result per stage, the build script reproducible, and the port estimate.
- Every measurement in the table is filled in, or marked "not possible" with the reason.
- No binary is tracked (`git ls-files spikes | xargs file | grep -v text` shows nothing beyond the expected).
- `check:privacy` and `--ref` pass.
- The engine and web source are unchanged (`git diff phase-2 -- packages/engine/src apps/web/src` is empty).

## Gates

- **a, b, c:** not applicable to a spike with no product UI. State this.
- **b:** add one Arabic-named invented doctor to a *copy* of the fixture input and show that the A path round-trips it byte-equal.
- **d:** the web build is unchanged, because no web source changes.
- **e:** real files are not needed. The fixture holds the real structure with invented names. Gate e applies from plan 207.
- **f:** privacy, local and full.
- **g–l:** build warnings, simulator runs and no network are measured as above. Accessibility (j) is not applicable to throwaway screens.

## STOP conditions

- A reference stage is not `optimal`, or a reference run cannot be reproduced.
- **`cmake` is missing.** The planner asks the owner to approve `brew install cmake` (BSD-3-Clause, free). Do not install it unasked.
- A or B gives Calls that are not byte-equal. Record it. This is the key finding, not a failure to hide.
- Any step would need a change to `packages/engine/src` or `apps/web/src`.
- Any binary would need committing.

## Maintenance notes

The spike is evidence for the ADR. Plan 204 starts a fresh project under `apple/`, never under `ios/`, which `.gitignore` excludes. It may copy patterns from the chosen option, but not its throwaway code.
