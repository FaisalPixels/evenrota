# Build the Apple app as native SwiftUI around the unchanged TypeScript engine

**Status: proposed (owner decides).** Evidence from plan 203's spike, 2026-10-02. Raw numbers: `plans/reports/203.md`.

The Apple app (iPhone, iPad, and Mac running the iPad app) must give **identical** Calls to the web app for the same input and seed, open and save web backups both ways, and run with no network (brief §3). We built three small spikes under `spikes/apple/` and measured them on iOS 27.0 simulators: iPhone SE (3rd generation), iPhone 17 Pro Max and iPad Air 11-inch (M4). The input was the DMC General Surgery fixture (43 doctors, 5 Slots, invented names) for July 2026, with April–June as history.

We recommend **option A**: native SwiftUI screens, with the TypeScript engine running unchanged in a Web Worker inside a hidden WKWebView. It was the only native option that gave byte-identical Calls. Option C, the native port, cannot meet "identical" even before anyone ports a line: native HiGHS, built from the same tagged source, picks different optimal solutions from the WebAssembly build. Option B, wrapping the whole web app, works surprisingly well. But it leaves the product a web page on iPhone, with the App Review and accessibility risks that come with that.

## Considered Options

- **(A) SwiftUI + the engine in a hidden WKWebView.** One esbuild bundle (211 KB) exposes `generate`, `validateRota`, `whatWouldItTake`, `slotCandidates`, the web's backup `migrate()` and `parseRotaGrid`. It is served with `highs.wasm` from `evenrota-core://` by a `WKURLSchemeHandler`. Swift calls it with `callAsyncJavaScript` and gets JSON back.
- **(B) A WKWebView shell around the whole web app**, served from `evenrota-app://` with an `index.html` fallback, plus native modules: downloads, the share sheet and a VisionKit bridge. No web source changed.
- **(C) The engine ported to Swift, with HiGHS compiled for iOS.** HiGHS 1.15.1 (git `04024d7`, the version inside `highs` 1.15.3) was built with CMake as an XCFramework. An XCTest solved the engine's own LP text for each stage and compared the results with the wasm solves. As the plan asked, the engine itself was not ported.

## Evidence

Medians of 5 launches, with the range in brackets. "Cold" is the first solve after launch; "warm" is the next solve in the same process. Cells read **SE / 17 Pro Max / iPad**. Node on the Mac takes 2.5–2.7 s for the same month.

| Measurement | A: SwiftUI + hidden web view engine | B: web app in a WKWebView shell | C: native HiGHS (solver only) |
|---|---|---|---|
| **Identical Calls**, no seed and `seed: 1` | **Byte-equal** to the Node reference on all 3 devices, both seeds, plus the Arabic-named input. 6 runs per device | **Byte-equal** on all 3 devices, both seeds. 6 runs per device | **Not identical.** Same status everywhere. The cover stage matches exactly. The strict stages differ in 155 of 6,184 columns. The soft stages differ in 221 (no seed) and 107 (seed 1) of 6,534 columns. The seed-1 soft objective differs too: 6000.22338 against wasm's 6000.22363. Identical across the 3 devices. Still not identical to wasm with `threads=1` or with `-ffp-contract=off` |
| **Cold solve** (ms) | 4,338 [3,616–6,852] / 3,416 [2,868–3,618] / 4,356 [3,319–7,645] | 3,689 [3,188–3,908] / 2,951 [2,837–3,005] / 2,921 [2,689–3,086] | 2,528 / 2,702 / 2,518 (first run; native, 3 stages) |
| **Warm solve** (ms) | 3,717 [3,206–6,223] / 2,665 [2,554–2,787] / 4,140 [2,664–7,113] | 3,219 [3,030–3,293] / 2,430 [2,408–2,569] / 2,405 [2,389–2,520] | 2,770 [2,750–2,935] / 2,656 [2,558–2,698] / 2,484 [2,479–2,486] |
| **Peak memory: app process** | 27 / 28 / 27 MB | 22 / 22 / 22 MB | — (the solve runs in-process; see the next row) |
| **Peak memory: solver process** | WebContent: 394 / 392 / 381 MB for one solve. **1.06–1.08 GB** after a run of 5 solves in one worker, including a cancelled one | WebContent: 434 / 439 / 433 MB for one solve. **1.34–1.55 GB** after the full journey (two workers, PDF export) | 343 / 352 / 353 MB (test process; 25 MB before solving) |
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

Even a perfect port could only be held to "equally good" (the same Strict cost, and a Soft cost within the gap), never to identical Calls, because the solvers themselves diverge. Proving that continuously would need a cross-language corpus of inputs, checked by cost rather than by Calls.

## Risks

- **Memory, all options.** One solve of this month needs about 350 MB whatever runs it: native HiGHS needs about the same as the web view. WebAssembly memory never shrinks, so a worker that is reused grows past 1 GB. The simulator does not enforce device memory limits, and no real device was measured.
  - **Mitigation for A:** start a fresh worker for each solve, and handle `webViewWebContentProcessDidTerminate` by restarting it and retrying.
  - **Check before plan 210:** measure on a real iPhone (free provisioning).
- **A: priority of a hidden web view.** On the SE and the iPad, A's solves varied more than B's (up to 6.9–7.6 s against B's 3.9 s at most). A's view is 1×1 point at 1 % opacity, so WebKit may treat it as background work; simulator noise is also possible. Plan 204 should test whether a view the screen covers, rather than a hidden one, steadies it.
- **A and B: the engine's results depend on WebKit's WebAssembly being deterministic.** It was, and Node's V8 agreed byte for byte. Keep the spike's reference comparison as a standing test (`reference-*.json`).
- **B: App Store Guideline 4.2 (minimum functionality).** Apple rejects apps that are mainly a repackaged website. B would be exactly that, apart from scanning.
  - B also inherits the web's layout on the iPhone SE.
  - Web content does not follow Dynamic Type, so gate j would depend on web CSS work.
  - On iPad, WKWebView's desktop-class user agent sends some libraries down Mac code paths, as the pdfmake case showed.
- **C: identical Calls are impossible against the web engine** (above). The port is also the largest piece of work, and it would split the rule logic into two languages to keep in step.
- **One spike launch failed.** In the first iPhone SE batch, one launch of B did not start (no crash report). It did not happen again in the 30-odd launches after it.

## Recommendation

**A.** It is the only native option with byte-identical Calls, on all three devices, for both seeds and for Arabic text. It reuses the engine, the backup `migrate()` and the rota-grid parser unchanged. Its screens are SwiftUI, so Vision, VisionKit, Dynamic Type, VoiceOver and the share sheet are first-class. Its cost is a JSON bridge, measured at no more than 13 ms of overhead per call. Cancelling took 11–14 ms on the iPhones and 303 ms on the iPad, and the next solve gave the same Calls.

## Consequences for plans 204–214 (if A is chosen)

| Plan | What is native | What is reused |
|---|---|---|
| **204 Scaffold** | The Xcode project under `apple/` (never `ios/`), the tokens, the icon and the build/test scripts | Build steps: an esbuild "core" bundle from `packages/engine` and selected `apps/web/src` modules, with `highs.wasm` copied at build time (never committed). An `EngineHost` actor owns the hidden web view, the `evenrota-core://` handler, the scheme-only policy and the worker-per-solve rule. It ports the spike's reference test |
| **205 Storage and backups** | The app-container file store | Documents stay raw JSON and go through the core's `migrate()`. **No `Codable`-only model:** a typical one kept 15 of the backup's 145 key paths, and dropped a field a newer web build would add |
| **206 Setup and doctor import** | The screens; paste, and CSV/Excel picking | Parsing rules in the core where the web has them |
| **207 Rota import (Excel, PDF)** | File reading | `parseRotaGrid` and its tests through the core (it ran there in the spike) |
| **208 Scan import** | VisionKit and Vision `RecognizeDocumentsRequest` | A recognised grid goes to the same core parser and review screen |
| **209 Monthly inputs** | Screens | Engine types |
| **210 Rota editor** | Every screen | `generate`, `validateRota`, `whatWouldItTake` and `slotCandidates` through the core. Cancel terminates the worker. A late result is dropped by request id |
| **211 Publish and backups** | Share sheet and Files | Backup on every publish, in the web's format |
| **212 Exports** | The share sheet | Decide per format: the web's exporters in the core give identical files; PDFKit gives native rendering |
| **213 Fairness and compare** | Screens | Engine results |
| **214 Acceptance** | — | The spike's no-network method (scheme log plus `lsof`) and the reference test |

If the owner picks B instead, plans 206–213 shrink to shell work, but every screen stays web. The web would need the iPad fix above, Dynamic Type, and a review of its iPhone layout. C is not recommended in any combination.
