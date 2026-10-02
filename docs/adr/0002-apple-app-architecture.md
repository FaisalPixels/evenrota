# Build the Apple app as native SwiftUI around the unchanged TypeScript engine

**Status: Accepted (owner, 2026-10-02, DECISIONS §36): option A.** Evidence from plan 203's spike, 2026-10-02, as corrected by reviewer checkpoint 1 (`plans/reports/CHECKPOINT-203.md` §6). Raw numbers: `plans/reports/203.md`.

The Apple app (iPhone, iPad, and Mac running the iPad app) must give **identical** Calls to the web app for the same input and seed, open and save web backups both ways, and run with no network (brief §3). We built three small spikes under `spikes/apple/` and measured them on iOS 27.0 simulators: iPhone SE (3rd generation), iPhone 17 Pro Max and iPad Air 11-inch (M4). The input was the DMC General Surgery fixture (43 doctors, 5 Slots, invented names) for July 2026, with April–June as history.

We recommend **option A**: native SwiftUI screens, with the TypeScript engine running unchanged in a Web Worker inside a hidden WKWebView. Nothing is ported, the rules exist in one language, and identical Calls come for free. Option C, the native port, *can* give identical Calls, but only with a patched, flag-pinned HiGHS build, a byte-exact Swift port of the engine and its LP writer, and a permanent parity test: the divergence the spike saw comes from a compiler flag and a HiGHS bug that only affects 32-bit builds, not from anything inherent to HiGHS. Option B, wrapping the whole web app, works surprisingly well. But it leaves the product a web page on iPhone, with the App Store Guideline 4.2 and accessibility risks that come with that.

## Considered Options

- **(A) SwiftUI + the engine in a hidden WKWebView.** One esbuild bundle (211 KB) exposes `generate`, `validateRota`, `whatWouldItTake`, `slotCandidates`, the web's backup `migrate()` and `parseRotaGrid`. It is served with `highs.wasm` from `evenrota-core://` by a `WKURLSchemeHandler`. Swift calls it with `callAsyncJavaScript` and gets JSON back.
- **(B) A WKWebView shell around the whole web app**, served from `evenrota-app://` with an `index.html` fallback, plus native modules: downloads, the share sheet and a VisionKit bridge. No web source changed.
- **(C) The engine ported to Swift, with HiGHS compiled for iOS.** HiGHS 1.15.1 (git `04024d7`, the version inside `highs` 1.15.3) was built with CMake as an XCFramework. An XCTest solved the engine's own LP text for each stage and compared the results with the wasm solves. As the plan asked, the engine itself was not ported.

## Evidence

Medians of 5 launches, with the range in brackets. "Cold" is the first solve after launch; "warm" is the next solve in the same process. Cells read **SE / 17 Pro Max / iPad**. Node on the Mac takes 2.5–2.7 s for the same month.

**The timings and the one-solve memory figures are unseeded** (`-autorun measure` solves `fixture-july.json` with no seed). The web always seeds, and seeded solves are slower and larger: see [Seeded solves](#seeded-solves).

| Measurement | A: SwiftUI + hidden web view engine | B: web app in a WKWebView shell | C: native HiGHS (solver only) |
|---|---|---|---|
| **Identical Calls**, no seed and `seed: 1` | **Byte-equal** to the Node reference on all 3 devices, both seeds, plus the Arabic-named input. 6 runs per device | **Byte-equal** on all 3 devices, both seeds. 6 runs per device | **Not identical as built, but not inherently different.** Same status everywhere. The cover stage matches exactly. The strict stages differ in 155 of 6,184 columns. The soft stages differ in 221 (no seed) and 107 (seed 1) of 6,534 columns. The seed-1 soft objective differs too: 6000.22338 against wasm's 6000.22363. Identical across the 3 devices. **The reviewer traced both causes:** FMA contraction (with `-ffp-contract=off` the LP relaxations are identical to wasm on all three stages) and the 32-bit `size_t` truncation of the cut hash in wasm (`HighsCutPool::isDuplicate`, DECISIONS §37). With both aligned, all six committed LPs matched wasm exactly: objective and every primal column. Either change alone is not enough |
| **Cold solve** (ms) | 4,338 [3,616–6,852] / 3,416 [2,868–3,618] / 4,356 [3,319–7,645] | 3,689 [3,188–3,908] / 2,951 [2,837–3,005] / 2,921 [2,689–3,086] | 2,528 / 2,702 / 2,518 (first run; native, 3 stages) |
| **Warm solve** (ms) | 3,717 [3,206–6,223] / 2,665 [2,554–2,787] / 4,140 [2,664–7,113] | 3,219 [3,030–3,293] / 2,430 [2,408–2,569] / 2,405 [2,389–2,520] | 2,770 [2,750–2,935] / 2,656 [2,558–2,698] / 2,484 [2,479–2,486] |
| **Peak memory: app process** | 27 / 28 / 27 MB | 22 / 22 / 22 MB | — (the solve runs in-process; see the next row) |
| **Peak memory: solver process** | WebContent: 394 / 392 / 381 MB for one unseeded solve. **1.06–1.08 GB** after a run of 5 solves in one worker, including a cancelled one. That peak is the seed-1 solve itself, not reuse ([Seeded solves](#seeded-solves)) | WebContent: 434 / 439 / 433 MB for one unseeded solve. **1.34–1.55 GB** after the full journey (two workers, PDF export); the web's solves are seeded ([Seeded solves](#seeded-solves)) | 343 / 352 / 353 MB (test process; 25 MB before solving), seed 1 included: native HiGHS keeps the full 64-bit cut hash |
| **Start-up to engine-ready** (ms) | 1,482 / 1,381 / 2,232. First launch after install: 4.6–5.3 s | 1,171 / 1,010 / 1,001. First launch: 1.8–3.3 s | Not applicable: the solver is linked in, with no load step |
| **App size** (Release, device, unsigned) | 4.3 MB (3.5 MB of it is `highs.wasm`) | 9.3 MB | Not built as an app. HiGHS links to 4.1 MB, plus the ported engine |
| **Backup round trip** | The golden web backup was kept as raw JSON, migrated by the core and saved. The web's own `parseBackup` re-read it **deep-equal** | Not applicable: the web code reads its own backups. The publish backup downloaded and parsed | Not built. It would need a Swift `migrate()` |
| **No network** | 0 Internet sockets on the app, WebContent and Networking processes in every run. The scheme log shows only `evenrota-core://`. A deliberate `https://blocked.invalid` fetch was blocked and recorded | 0 sockets. Only `evenrota-app://` and `blob:` downloads were seen. The probe fetch was blocked | Not sampled. The library has no networking code; the test reads local files only |
| **Build warnings** (new project) | 0 | 0 (the UI test target's isolation warnings were fixed) | 0 (the HiGHS CMake build had 0 too) |

**B's seven capabilities: all work.**
1. The module worker and wasm generate.
2. IndexedDB survives a relaunch.
3. `crypto.randomUUID` works: `evenrota-app://` is a secure context.
4. BroadcastChannel delivers messages.
5. The publish backup is captured by `WKDownloadDelegate`, and the share sheet presents it.
6. `<input type=file>` opens the system document picker on iPhone and on iPad (XCUITest), and a file given to it imports (30 days, 150 Calls).
7. Excel, PDF and page-file exports download.

On iPad, the PDF needed a shell fix: pdfmake navigates to a `data:` URL there, not to an `<a download>`, and the downloaded file loses its name. The scan bridge, a stub that calls VisionKit's camera and returns a fixed page count, is about 20 lines.

**Port estimate for C:**
- **The engine:** 3,246 lines of TypeScript (2,639 without comments) in 15 files, with 27 rule ids.
- **Its tests:** 52 tests (1,014 lines) to mirror.
- **Web code A reuses as is:** 3,214 lines of rota-import parsing and backup migration, which C would also need in Swift.

A port *could* be held to identical Calls, but only with all of these, kept for as long as the app exists:
- a patched HiGHS build (its cut-hash behaviour aligned with the wasm the web ships, §37) compiled with `-ffp-contract=off`, and pinned to those flags;
- a byte-exact Swift port of `writeLP` (or of the model handed to HiGHS) and of the engine: 3,246 lines and 52 tests;
- a permanent cross-language parity test.

### Seeded solves

The spike measured time and one-solve memory unseeded only, but **the web always seeds** (`useRotaMonth.ts` passes `options: { seed: opts?.seed ?? newSeed() }`). The reviewer measured seeded solves in Node with the same wasm, one fresh process per `generate`, giving the wasm heap after the solve:

| Seed | Time | Wasm heap |
|---|---|---|
| none | 2.9 s | 261 MB |
| 1 | 6.4 s | 1,299 MB |
| 2 | 7.2 s | 991 MB |
| 3 | 6.6 s | 903 MB |
| 4 | 8.5 s | 1,146 MB |
| 5 | 5.3 s | 542 MB |

(Seed 42 gave 542 MB and seed 12345 gave 638 MB.)

- **Reusing a worker does not grow memory.** Three solves in one instance stay at 261 MB unseeded and at 1,299 MB with seed 1. The seeded solve itself is what is large: a fresh worker's first seeded solve still reaches about 0.5–1.3 GB.
- **The HiGHS cut-hash bug is the main cause** (§37). Native seed-1 soft stage peak: 402 MB with the correct 64-bit hash, 1,024 MB with the wasm32 truncation emulated (`none-soft`: 120 against 264 MB).
- **Seeded solves are 1.3–3× slower** than unseeded (3.9–8.5 s in Node, against 2.9 s), and A on the SE was already about 1.6× Node.
- **The per-stage time limit threatens identity.** `generate.ts` gives HiGHS a 20-second wall-clock `time_limit` per stage (`DEFAULT_STAGE_SECONDS = 20`). A stage that stops at the limit returns a timing-dependent incumbent, so its Calls are not reproducible, in A, B or C, on a slow or throttled device.

## Risks

- **Memory, all options.** An unseeded solve of this month needs about 350 MB, but a seeded one, which is what the web runs, takes about 0.5–1.3 GB of wasm heap ([Seeded solves](#seeded-solves)). Reuse does not grow memory; the seeded solve itself does, and the HiGHS cut-hash bug is the main cause. The web app on iPhone Safari carries the same risk today. The simulator does not enforce device memory limits, and no real device was measured.
  - **Fix:** plan 204a builds a HiGHS wasm with the one-line hash fix and measures it, seeded and unseeded (§37).
  - **Hygiene for A, not the memory mitigation:** keep a fresh worker for each solve, and handle `webViewWebContentProcessDidTerminate` by restarting it and retrying.
  - **Check before plan 210:** measure seeded memory and time on a real iPhone, ideally the oldest supported model (§38).
- **Time limit, all options.** A stage that reaches the 20-second limit is not reproducible ([Seeded solves](#seeded-solves)). Plan 204 measures the worst seed on the SE or a real device, shows `time-limit` outcomes as "not reproducible" in the identity test, and considers whether the limit should scale.
- **A: priority of a hidden web view.** On the SE and the iPad, A's solves varied more than B's (up to 6.9–7.6 s against B's 3.9 s at most). A's view is 1×1 point at 1 % opacity, so WebKit may treat it as background work; simulator noise is also possible. Plan 204 should test whether a view the screen covers, rather than a hidden one, steadies it.
- **A and B: the engine's results depend on WebKit's WebAssembly being deterministic.** It was, and Node's V8 agreed byte for byte. Keep the spike's reference comparison as a standing test (`reference-*.json`).
- **B: App Store Guideline 4.2 (minimum functionality).** Apple rejects apps that are mainly a repackaged website. B would be exactly that, apart from scanning.
  - B also inherits the web's layout on the iPhone SE.
  - Web content does not follow Dynamic Type, so gate j would depend on web CSS work.
  - On iPad, WKWebView's desktop-class user agent sends some libraries down Mac code paths, as the pdfmake case showed.
- **C: identical Calls are possible, but costly and fragile** (above). They need a patched, flag-pinned HiGHS, a byte-exact port of `writeLP` and the engine (3,246 lines and 52 tests), and a parity test kept up forever. The port is also the largest piece of work, and it would split the rule logic into two languages to keep in step.
- **One spike launch failed.** In the first iPhone SE batch, one launch of B did not start (no crash report). It did not happen again in the 30-odd launches after it.

## Recommendation

**A**, accepted by the owner (DECISIONS §36), for these reasons:
- **Nothing is ported.** It reuses the 3,246-line engine and the 3,214 lines of web parsing and migration (`migrate()`, `parseRotaGrid`) unchanged.
- **The rules exist in one language**, not two kept in step.
- **Identical Calls come for free**, by construction, rather than through a patched, flag-pinned HiGHS fork and a byte-exact Swift port. The spike showed them byte-equal on all three devices, for both seeds and for Arabic text, and the reviewer reproduced and mutation-tested that.
- **B carries the App Store Guideline 4.2 risk**, and A does not: its screens are SwiftUI, so Vision, VisionKit, Dynamic Type, VoiceOver and the share sheet are first-class.

Its cost is a JSON bridge, measured at no more than 13 ms of overhead per call. Cancelling took 11–14 ms on the iPhones and 303 ms on the iPad, and the next solve gave the same Calls. A's memory risk is shared by B and by the web app, and is closed before plan 210 whichever option is chosen.

## Consequences for plans 204–214

| Plan | What is native | What is reused |
|---|---|---|
| **204a Patched HiGHS wasm** | — | Our own HiGHS WebAssembly build from the same tagged source with the one-line `isDuplicate` hash fix, measured before and after, seeded and unseeded. It may change the Calls for a given seed once; the owner accepted that (§37). The web app and the Apple core both use it |
| **204 Scaffold** | The Xcode project under `apple/` (never `ios/`), the tokens, the icon and the build/test scripts | Build steps: an esbuild "core" bundle from `packages/engine` and selected `apps/web/src` modules, with `highs.wasm` copied at build time (never committed). An `EngineHost` actor owns the hidden web view, the `evenrota-core://` handler, the scheme-only policy and the worker-per-solve rule (hygiene, not the memory fix). It ports the spike's reference test. **The reference JSON (`reference-*.json`) lives in the test target only, never in the app bundle.** It measures the worst seed and reports `time-limit` stages as "not reproducible" |
| **205 Storage and backups** | The app-container file store | Documents stay raw JSON and go through the core's `migrate()`. **No `Codable`-only model:** a typical one kept 15 of the backup's 145 key paths, and dropped a field a newer web build would add |
| **206 Setup and doctor import** | The screens; paste, and CSV/Excel picking | Parsing rules in the core where the web has them |
| **207 Rota import (Excel, PDF)** | File reading | `parseRotaGrid` and its tests through the core (it ran there in the spike) |
| **208 Scan import** | VisionKit and Vision `RecognizeDocumentsRequest` | A recognised grid goes to the same core parser and review screen |
| **209 Monthly inputs** | Screens | Engine types |
| **Before 210** | — | Seeded memory and solve time measured on a real iPhone, ideally the oldest supported model, under free provisioning (§38). This is a gate for 210 |
| **210 Rota editor** | Every screen | `generate`, `validateRota`, `whatWouldItTake` and `slotCandidates` through the core. Cancel terminates the worker. A late result is dropped by request id |
| **211 Publish and backups** | Share sheet and Files | Backup on every publish, in the web's format |
| **212 Exports** | The share sheet | Decide per format: the web's exporters in the core give identical files; PDFKit gives native rendering |
| **213 Fairness and compare** | Screens | Engine results |
| **214 Acceptance** | — | The spike's no-network method (scheme log plus `lsof`) and the reference test |

B was not chosen: with it, plans 206–213 would have shrunk to shell work, but every screen would stay web, and the web would need the iPad fix above, Dynamic Type, and a review of its iPhone layout. C is not recommended in any combination.
