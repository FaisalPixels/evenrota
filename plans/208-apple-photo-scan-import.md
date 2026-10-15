# Plan 208: Apple photo and scan rota import

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/208-apple-photo-scan-import`, from `phase-2` after **206, 206b, 206i and 207** have merged (206y rides 206b's dependency; 207 is the hard one: its `apple/core/import.ts`, `ImportRotaSheet.swift` and above all `RotaImportReview(parsed:labels:model:)` are what this plan feeds). Read the merged 207 in the repository, not only its plan text. **It runs on the owner's Mac** (§28). One simulator at a time, all shut down at the end.
>
> **Drift check:**
> ```
> grep -q "export function itemsToGrid" apps/web/src/import/rota/pdfGrid.ts && \
> grep -q "export class ScannedPdfError" apps/web/src/import/rota/pdf.ts && \
> grep -q "totalChars < 20" apps/web/src/import/rota/pdf.ts && \
> ! grep -q "rotasFromPages" apps/web/src/import/rota/pdf.ts && \
> grep -q "export function fixSlotName" apps/web/src/features/import-rota/review.ts && \
> test -f apple/core/import.ts && \
> grep -rq "rotaFilesInit" apple/core/ && \
> grep -rq "RotaImportReview" apple/Evenrota/ && \
> test -f apple/scripts/make-import-goldens.mts && \
> ! grep -rq "RecognizeDocumentsRequest" apple/ && echo OK
> ```
> Assertions 1–3 are the web's shape today (`pdfGrid.ts`, `pdf.ts`; the `< 20` refusal is the scan boundary this plan builds the Apple side of); 4 is the state this plan *changes* (step 2); 5–9 are 207's merged shape; the last is this plan's own precondition, that no Vision symbol is in `apple/` yet. 207 has not run when this was drafted: if one of 5–9 fails only because 207's builder named a file differently, confirm the *behaviour* (a core module holding the rota-import kinds including `rotaFilesInit`; a Swift review screen taking parsed rotas plus labels; `make-import-goldens.mts` green), then STOP to the planner with the actual text.

## Why

Brief §3.4 item 6 and ADR 0002's 208 row: VisionKit camera and Vision `RecognizeDocumentsRequest` are native, and "a recognised grid goes to the same core parser and review screen". Brief §3.1 fixes more, under "do not reopen": reading photos and scans is **exclusive to the Apple app**, on-device, feeding the same review-screen import as Excel and PDF, with nothing saved before the Scheduler confirms (spec §2). DECISIONS §24 chose iOS 26 as the minimum **because of** `RecognizeDocumentsRequest`, so scan import works on every device the app installs on.

One premise this plan corrects on evidence: **the web has no scan/photo import to mirror.** The web refuses a textless PDF (`ScannedPdfError`, under 20 characters, `pdf.ts:58`), MASTER-PLAN.md:59 says "The web app reads Excel and text PDFs only. Add no OCR", and the README's rejected findings close the AI-reader route. So 208 is the first OCR either platform has. "Parity" therefore cannot mean "the same OCR as the web"; R1 defines what it means instead: **the same `ParsedRota` from the same boxes**, byte-identical, with the boxes themselves produced by the device's own recogniser.

The seam the web already owns: `readPdfText` produces `PdfPage[]` — `{ items: TextItem[], width, height }`, `TextItem` in page-top coordinates (`pdf.ts:18–22`, `pdfGrid.ts:25–32`) — and everything below it (`itemsToGrid`, `pdfGrid.ts:114`, then `parseRotaGrid`) is pure TypeScript that 207 already runs in the core for text PDFs. 207's step 4.3 built its review screen to be fed exactly `[ParsedRota]` plus source labels; this plan is that new source.

## Recommendations this plan makes (for planner approval)

**All three approved by the planner on 2026-10-11.** R1 is the spec's own route (brief §3.1, DECISIONS §24); tesseract.js is not reopened. R3 is kept.

- **R1 — OCR runs in Apple Vision; the boxes are converted in Swift to the web's `PdfPage[]` intermediate and parsed by the web's own TypeScript in the core.** Verified against Apple's documentation (fetched 2026-10-11): `RecognizeDocumentsRequest` ships at **26.0** on iOS, iPadOS and Mac Catalyst (matching §24's record); it returns a `DocumentObservation` whose document container exposes the text "grouped by words, lines, or paragraphs" plus tables and lists, and the request has a runtime `supportedRecognitionLanguages` list. Swift converts the line-level text regions to `{ items, width, height }` at image scale (y from the top edge, as `TextItem` expects) and sends one `readRotaBoxes` request per captured source; the core runs the *same* `itemsToGrid` → `parseRotaGrid` pipeline 207 proved, with the same two-month, continuation-page, marker and warning rules for free. **Why not (A) a web OCR library inside the core:** there is no such library to reuse — (A) really means *adding* tesseract.js (Apache-2.0, free) to the core bundle: a multi-MB wasm engine plus per-language traineddata files, every one of which must ride the `evenrota-core://` allowlist (`CoreSchemeHandler.files` is a closed `Set`, and gate l's scheme log would grow them all), with iPhone-SE memory and time unknown; it also contradicts brief §3.1's fixed "use Apple's on-device Vision", so choosing it is an owner decision to reopen the spec, not a builder's option. Vision is the OS's own on-device model: no assets, no network (gate l), nothing leaves the device. **The recorded fallback** is `RecognizeTextRequest` (iOS 18+; plain `RecognizedTextObservation` per line with `boundingRegion`, `transcript` and `topCandidates`) if the smoke test shows `RecognizeDocumentsRequest` cannot yield line-level text with boxes — the planner's decision on that evidence, exactly as 207's R1 held PDFKit.
- **R2 — the pages→rotas loop moves out of `readRotaPdf` into an exported `rotasFromPages(pages, grades?)`.** `readRotaPdf` (`pdf.ts:148–183`) already separates text extraction (steps 1–5 of its body) from the pure loop over pages: segments, continuation layouts, `mergeRotas`, orphan notes. The scan path needs exactly that loop with `PdfPage[]` as its input; extracting it (a move, not a change; `readRotaPdf` becomes `readPdfText` + `rotasFromPages`) keeps the rule in one language and gives the core kind one web function to call. Direct unit tests for `rotasFromPages` (continuation, merge, orphan notes) are added failing-before; every existing `pdf.test.ts` case must pass unchanged. In-plan, not a separate web plan, on 207's precedent: one function, no web plan sits between 207 and 208 (209w's greater scale was what forced its split; the fallback is a step-0 web plan with this whole scope and gates m–n).
- **R3 — a scanned PDF picked in 207's Files stage is offered the Vision path (cut-able).** 207 shows the web's refusal per file (`ScannedPdfError` message). Apple alone can do better: an inline "Read as a scan" action on that error rasterises the PDF's pages with PDFKit (built in; no new dependency) into the same `ScanPage` stream as photos. Cost: page rendering and orientation handling in Swift, and one more path through the smoke test. If you cut it, the refusal stands and photo/camera remain the scan routes; nothing else in the plan moves.

## Steps

### Step 1: smoke test — one invented image, recognised on-device, parsed in the core (R1)

Nothing else in the plan starts before this passes.

1. **The image:** the test target draws an invented one-page June 2026 rota with CoreGraphics/CoreText — the real May geometry the gridifier was built from (`pdfGrid.ts`'s header comment): a Date/Day header with a wrapped "Assitant Consultant" band, centre-aligned slot columns, a NAME/MOBILE contact table right of the main table, a "Units distribution" block, two "Dr" signature lines. Rendered to PNG at photo scale; kept outside tracked paths.
2. **The recognition:** one XCTest on a simulator runs `RecognizeDocumentsRequest` on it (accuracy-first settings as `TextRecognitionOptions` allows), converts the result to `PdfPage` JSON (R1's conversion, in a first `ScanRecognizer.swift`), and asserts structural facts, not bytes — the boxes include a "Date" and "Day" pair; the month is `2026-06`; at least 28 of the 30 drawn dated rows parse; slot columns ≥ 1. Record the diff between recognised and drawn names as counts.
3. **The evidence the plan cannot get any other way:** the same test prints `supportedRecognitionLanguages` to the report. **The documentation publishes no static language list** (the old `(for:revision:)` class method is deprecated; the list is a runtime property) — including whether **Arabic** is recognised — so the device's answer is the record. Write it into the report verbatim; it is input to the Arabic plan (DECISIONS §26), not a gate here.
4. **The measurements:** recognition time and peak memory on the iPhone SE and 17 Pro Max simulators, per page, recorded in the report (ADR 0002's memory discipline).
5. **STOP** if Vision cannot recognise the invented page, or `RecognizeDocumentsRequest` yields no line-level boxes to convert. Do not switch to `RecognizeTextRequest` yourself; report, and the planner decides (R1's fallback; Planner notes 2).

### Step 2: web prep — `rotasFromPages` (R2)

1. Extract `readRotaPdf`'s pages loop (`pdf.ts:150–182`) into `export function rotasFromPages(pages: PdfPage[], grades?): PdfRota[]`; `readRotaPdf` becomes `readPdfText` + one call. No behaviour change: every `pdf.test.ts` case passes untouched, and new direct tests (a two-page continuation, a same-month merge with a repeated date, orphan notes before the first table) fail before the extraction exists.
2. `PdfPage` is already exported (`pdf.ts:18`); `pdfGrid.ts` and `parse.ts` are untouched.

### Step 3: the core kind — `readRotaBoxes` in `apple/core/import.ts`

One new kind beside 207's `readRotaPdf`: `{ pages: PdfPage[], grades }` → `PdfRota[]` (the same reply shape, `pages` filled with page indexes) — a one-line body, `rotasFromPages(pages, grades)`, added to the protocol and Swift's `EngineKind` (extend, never fork). **Images never enter the core**: only box JSON crosses the bridge, which is what keeps the WebContent process out of photo memory and keeps the recognised content auditable at gate l. 207's `rotaFilesInit`, `reviewInit`, `reviewHelpers`, `buildPlan` and `applyRotaImport` are reused unchanged; ids and the clock reach apply through 207's `deps`.

### Step 4: the Swift sources and the conversion

1. **`ScanSource.swift` — capture.** 207's `ImportRotaSheet` Files stage gains two sources beside the file importer: **"Scan with the camera"** (VisionKit's `VNDocumentCameraViewController`, delegate → `VNDocumentCameraScan` pages as images; hidden wherever `isSupported` is false — expected on simulators and unproven on Mac, Planner notes 4–5) and **"Choose photos"** (SwiftUI `PhotosPicker`, ordered multi-select, images only; the out-of-process picker needs **no photo-library permission string** — verified against Apple's PhotosUI guidance). R3's "Read as a scan" action sits on the scanned-PDF refusal in the Files list. Every captured source becomes `[ScanPage]` (image data + pixel size) in sheet state.
2. **`ScanRecognizer.swift` — recognition and the conversion.** An actor runs the Vision request one page at a time (cancellation honoured between pages, per-page progress), then converts line-level text regions to `TextItem`s in image-pixel space — x from the left, **y from the top**, width/height from the region — into one `PdfPage` per image, and calls `readRotaBoxes` once per source with the department's Grades. The y-flip and scale conventions are pinned by step 5's conversion tests, so a wrong flip cannot survive. Per-source failures use the web's words ("{name} could not be read."); a recognition that finishes after the Scheduler moved on is dropped by 206's `sourceGeneration` guard (test-proven, as 207's).
3. **The review.** `ParsedRota[]` + labels ("Scan — 3 pages", "Photo — IMG_0001", "{file} (scan)") go through 207's `rotaFilesInit` (month labels, duplicates, skip reasons) and into `RotaImportReview(parsed:labels:model:)` — **207's screen, unchanged**. Nothing is saved before Confirm; the images live in memory only, are never written to the container or store, and die with the sheet (cancelling at any stage leaves the document byte-identical — one test, mirroring 207's).
4. **Privacy strings:** `INFOPLIST_KEY_NSCameraUsageDescription` (the document camera requires the camera string; the project generates its Info.plist, `project.pbxproj:461`), wording through the String Catalogue. No photo-library string (above); no new entitlement, no network capability — gate l's stance is unchanged.
5. **Entry:** none added — 207's Settings link opens the sheet; the sources are the new first stage inside it.

### Step 5: parity goldens — `make-scan-goldens.mts`, box fixtures from invented images

A new `apple/scripts/make-scan-goldens.mts` in `make-setup-goldens.mts`'s style, writing `apple/EvenrotaTests/Fixtures/scan-{script,goldens}.json`; `ScanParityTests.swift` mirrors it through the core and compares byte-identical. **The fixtures are boxes, not images** — an invented scan *expressed as* `PdfPage[]`, authored by the script with the real May geometry, because byte parity is claimed for boxes→`ParsedRota` (one language), not for image→boxes (the device's model; Planner notes 6). Cover, with invented data:

- a one-page June 2026 scan: the three-line header (wrapped "Assitant"), centre-aligned date/day/slot columns, a side NAME/MOBILE contact table, a "Units distribution" block under a `Team` label with a Grade named "Attending" (206i's shape), and two "Dr" signature lines;
- a two-page month (page 2 headerless — the continuation layout — with a repeated date warning) and a two-month page (the minority-month split fires through `rotasFromPages`);
- marker cells "لا يوجد", "-" and dates in both Arabic digit families in the boxes; one stray unplaced word (its warning pinned); a slash-continuation cell in the side table;
- Swift-side conversion tests beside the goldens: synthetic `DocumentObservation`-shaped values → the exact `PdfPage` JSON (the flip, the scale, the line granularity), so the conversion is pinned deterministically too.

`make-import-goldens.mts --check` and `make-setup-goldens.mts --check` stay green, untouched.

### Step 6: tests and gates

- **Unit:** the smoke test (step 1); `rotasFromPages` direct tests (step 2); the conversion tests and the goldens (step 5).
- **gate a:** a scan whose every slot cell is a marker — nothing is created, the warning says so, the record is unchanged until Confirm; then remove everything removable afterwards and compare the document exactly (207's gate a, re-run through the scan source).
- **gate b:** Arabic names and both Arabic digit families through the box fixtures and the review (207's gate b, scan source); the recognition languages record of step 1 is evidence, not a gate.
- **gate c:** the scan path adds no clock arithmetic of its own (207's review owns dates); still run the whole UI walk under New York and Riyadh with the injected clock, as every Apple plan does.
- **UI:** on simulators (camera unsupported there — the button must be hidden): choose a photo and a scanned PDF (R3) end to end through 207's review — merge one suggested person, replace an existing month, confirm; a recognition cancelled mid-flight; a late recognition arriving after the sheet was dismissed changes nothing; the accessibility audit on the new stages in light, dark and AX5; RTL; iPad landscape geometry, as in 205. The camera path itself is exercised on the owner's real iPhone (§38's session, before 210), and the report says so plainly.
- **Gates g–l** on the four device and OS pairs (206b note 8's list). Gate k adds airplane-mode recognition. Gate l: the scheme log shows **exactly the files 207 left** (`CoreSchemeHandler.files` is unchanged — no OCR asset exists), 0 sockets, and the report states that recognition ran on-device and images never entered the web view.
- **Gate d:** the only web change is step 2's move; record the main-chunk sizes (expected ~0 net; a move, not an add) against DECISIONS §48's baseline. Gates m–n run as every web-touching plan's do.
- **Gate e (real scans, planner-local):** the planner photographs or scans the real April–June documents on the owner's hardware and imports them through the app, following "REAL-FILE STEPS FOR THE PLANNER" in the report. **Expected counts are 207's gate-e numbers as the target** — Slots 5; Calls 455 = 150/155/150; Units per month 5/6/6 — with the explicit caveat that OCR quality decides how close a scan comes: record, as counts only, the deltas (unplaced-text warnings, Check badges, unmatched names, marker tokens). A scan that loses a whole Slot column or a large share of Calls is **evidence for the planner**, not a defect to hide or tune around. **The builder never opens `~/Downloads`**, and the real files are never quoted.
- **Gate f:** as every plan's.

## Records

Add the 208 row to `plans/README.md`; write `plans/reports/208.md` in the prompt's format, including the `supportedRecognitionLanguages` list and the timing/memory table from step 1 (the planner may copy the languages finding into DECISIONS for the Arabic plan, §26). No DECISIONS entry is needed unless a STOP fires.

## Done criteria

- The step 1 smoke test passed on a simulator: invented image → Vision → boxes → core → the right month and structure, offline; the supported languages, times and memory are recorded.
- The goldens are byte-identical, Apple against Node, for every scan fixture, including the two-month and continuation cases; 206's and 207's golden scripts still pass with `--check`, untouched.
- Camera, photos and (if kept) the scanned-PDF offer produce `ParsedRota[]` through the core into 207's review; nothing is saved before Confirm (test-proven for the scan source); gates a–d, f and g–l pass with evidence (e stays planner-local, its steps written in the report).
- `test.sh` passes on all four pairs, 0 warnings; core size before/after recorded (expected ~0: `rotasFromPages` moves code the core already bundles, and the kind is one case).
- Web source changes are exactly step 2's (`pdf.ts` plus its tests), and the web suite is green; engine and design source are unchanged.
- **Mutation:** flip the y conversion in `ScanRecognizer` (one line) → the step 5 conversion tests fail, because the fixtures pin the flip; drop `grades` from Swift's `readRotaBoxes` call → the Units classification changes and a scan parity golden fails.

## STOP conditions

- Step 1 fails: Vision will not recognise the invented page, or `RecognizeDocumentsRequest` exposes no line-level boxes. The `RecognizeTextRequest` fallback is the planner's decision (R1); do not adopt it yourself.
- 207 has not merged, or its review screen's real shape differs from its plan's `RotaImportReview(parsed:labels:model:)` contract.
- The R2 extraction cannot be made without changing web behaviour.
- Byte-identical parity cannot be reached on the box fixtures.
- A gate-e real scan collapses (a lost Slot column, or a large share of Calls missing): evidence to the planner, never a tuning opportunity.
- The camera being unavailable on simulators is **not** a STOP (the photo and file-image sources cover the gates; the real-device camera check rides §38's iPhone session).

## Planner notes

What I was unsure about, with the file each doubt is from.

1. **The brief I was given assumed "the web's own OCR library" exists to mirror — it does not.** MASTER-PLAN.md:59 ("Add no OCR"), `pdf.ts:29–30` (`ScannedPdfError`, "refused, never OCR'd"), and the README's rejected findings close that route on the web by design. Option (A) is therefore "add tesseract.js to the core", costed in R1 — a new dependency class for the app (wasm + per-language data through the scheme allowlist), and against brief §3.1's fixed Vision mandate. I wrote R1 so the planner can still choose (A) with eyes open; it needs the owner, since §3.1 says "do not reopen".
2. **What remains unverified about `RecognizeDocumentsRequest`'s result.** Apple's docs (fetched 2026-10-11) verify 26.0 availability, the `DocumentObservation`/container structure ("grouped by words, lines, or paragraphs", tables and lists), and `TextRecognitionOptions`' existence — but not the members of `Container.Text`, the options' accuracy/languages settings, or the regions' coordinate origin. Step 1 discovers all three on the device, and step 5's fixtures pin the conversion so a wrong assumption fails loudly. `RecognizeTextRequest` (verified: iOS 18+, `RecognizedTextObservation` with `boundingRegion`/`transcript`/`topCandidates`) is the costed fallback.
3. **Arabic recognition is genuinely unverified.** Apple no longer publishes a static supported-languages list (the `(for:revision:)` method is deprecated; the property is runtime-only), and I could not verify from documentation whether `RecognizeDocumentsRequest` or `VNRecognizeTextRequest`'s accurate mode recognises Arabic on iOS 26. Step 1.3 records the device's list verbatim; English-first ships regardless (§26), and the finding sizes the Arabic plan.
4. **The camera on Mac.** `VNDocumentCameraViewController` is verified present on Mac Catalyst 13.1+ and has `isSupported`; whether the Designed-for-iPad build may actually present the camera UI on an Apple-silicon Mac is unverified. The plan hides the button wherever `isSupported` is false and treats photos + Files as the Mac route; if you know the Mac answer, say so and the guard stays anyway.
5. **The camera is untestable on simulators** — `isSupported` is expected false there (unverified until the builder's first run; the 4.1 guard covers either answer). The UI gates therefore run on photo and file-image sources, and the first live-camera evidence is §38's real iPhone before plan 210. If you would rather hold 208 until that session, the plan loses nothing but time.
6. **Why the goldens pin boxes, not images.** Vision is an on-device ML model; its output can differ by device, OS revision or image scale, so byte-goldens over image→boxes would be false comfort. The parity the web can actually check is boxes→`ParsedRota` in one language — that is what `make-scan-goldens.mts` pins — while recognition quality is covered by the smoke test's structural assertions and gate e's real scans. 207's "identical by construction" argument survives because the *parsing rules* never left TypeScript.
7. **R2 in-plan rather than a 208w.** 209 split its web prep (209w) on scale and §28's cloud/Mac split; R2 is one extracted function with tests, the 207 precedent exactly. The fallback (a step-0 web plan) is specified if you disagree.
8. **R3 is deliberately cut-able.** The scanned-PDF offer is the only part of the plan that touches PDFKit, and dropping it removes no other step — the refusal 207 shows simply stays. I included it because a Scheduler handed a scanned PDF will otherwise be told "no" by the one device in the room that can read it.
9. **Images are transient by design.** Capture data lives in the sheet's memory, never in the store, the container or the web view; only box JSON crosses the bridge. This keeps gate l auditable and the privacy story one sentence. If you want scans re-readable after a crash, that is a container-cache decision with a privacy cost — not taken here.
10. **Naming is the builder's.** `ScanSource.swift` and `ScanRecognizer.swift` are this plan's names, matching 206's screen/actor split; the pinned things are the `PdfPage` JSON contract, the one-core-call-per-source rule, and 207's review contract.

## Planner rulings, round 2 (2026-10-12)

- **W1 (review contract, resolves the round-1 STOP):** ruling A. Merged 207's `RotaImportReview(files:departmentId:model:backToFiles:)` is the review contract; `RotaReviewFile { fileName, rota: RotaParsedRota }` is the plan's "parsed + label" pair. Scan and photo results become `RotaReviewFile`s whose `fileName` carries the label ("Scan — 3 pages", "Photo — IMG_0001", "{file} (scan)"), go through `rotaFilesInit` first, and reach 207's screen unchanged. Read every "`RotaImportReview(parsed:labels:model:)`" in this plan as this interface. No adapter type is added.
- **Numbering:** keep your DECISIONS entry where it is; the planner renumbers at merge.

## Planner rulings, round 5 (2026-10-13)

- **V1 (simulator Vision).** Round 4 measured the same invented PNG: the host's `RecognizeDocumentsRequest` returns 1 table (31 rows, 186 cells) and 120 main-body lines; the iPhone SE 26.0 simulator returns 0 tables, 32 main-body lines and no main-table names. First try a realistic capture: render the invented page at phone-photo/scan resolution (about 3000–4000 px on the long side, realistic type size and line weight) and re-measure on the simulator. **If the simulator still cannot read the main table**, the step-1 gate is met by: (a) a host test (the planner runs it on the Mac, no simulator) that runs the same Swift converter on the host's Vision output and parses it with the core, asserting month 2026-06 and at least 28 dated rows; plus (b) a simulator test proving the pipeline's mechanics end to end (recognition returns, conversion produces `PdfPage[]`, the core parses without error, nothing is written to the store, memory stays bounded). Do not weaken (a); (b) must not assert counts the simulator cannot produce. An on-device check on the owner's iPhone is recorded as an open owner item, not a gate.

## Planner rulings, round 6 (2026-10-13)

- **V1 accepted.** The planner re-ran `./apple/scripts/test-scan-host.sh` on the Mac at `66695c0`: exit 0, host Vision 1 table / 186 cells at 1800 × 2050, app-core parse month 2026-06, 30 dated rows, 2 Slots. Step 1's host half is met; its simulator half (mechanics only) is queued under `apple/.build-out/208-r6/`.
- **V2 (image size before recognition).** At 3240 × 3690, which is ordinary phone-photo size, even the Mac's Vision finds no table and the core reads only 13 dates. So in Step 4 the app scales every photo or scan page down before `RecognizeDocumentsRequest`, keeping the aspect ratio, so the long side is at most 2048 px (never scaling up). Downscaling happens in memory; the original image is not stored. Step 6 adds a host check: the retained 3240 × 3690 invented page, put through that same downscale, must parse as 2026-06 with at least 28 dated rows. If no long-side value in 1600–2400 px passes on the host, STOP with the measurements instead of tuning Vision options.
- **V3 (camera button on simulators, 2026-10-13).** Round 7's SE run showed `VNDocumentCameraViewController.isSupported` is true on the iPhone SE 26.0 simulator, so the app correctly shows "import.camera" there; the UI test's assumption that simulators never support it was wrong. The test now asserts the button exists exactly when VisionKit reports support. The product rule is unchanged: the camera entry appears only when the device supports document scanning.

## Planner ruling, round 11 (2026-10-14)

- **V4 (UI walks use recorded Vision output on simulators).** Round 10's SE run got through the picker (the photo was selected and confirmed), but `testPhotoAndScannedPDFReachTheUnchangedReviewInBothTimeZones` then waited for `import.unmatched.junior:…` and failed. The simulator's live Vision still returns no table for the invented page (scan-smoke-parse: 0 dated rows, month null), so the review the walk expects can never appear there. That's V1's limit, not an app bug. Under V1, a simulator test must not depend on output the simulator can't produce. So:
  1. Record the **host** Vision observations for the invented page as an invented, committed fixture. Use the same converter input the app uses, produced by `test-scan-host.sh` on the Mac at the V2 size, and regenerated or checked by a script, like the other goldens.
  2. Add a DEBUG-only launch argument (for example `-EvenrotaScanRecordedObservations <fixture>`) that makes the recognition step return those recorded observations instead of calling Vision. Everything after recognition runs unchanged: conversion, the core parse, the review, matching and Confirm. Release builds must not contain the switch. Add a check or test that proves it is compiled out of Release.
  3. The photo and scanned-PDF UI walks pass that argument, and keep every assertion about the review, unmatched names, time zones and the unchanged store.
  4. Live Vision on the simulator stays covered by ScanSmokeTests mechanics (V1 b). Real reading stays covered by the host test (V1 a). The owner's on-device check stays an open owner item.

- **V5 (invented UI-test raster correction, 2026-10-14).** The planner authorizes correcting the invented April page's table layout to carry the real rota's anchors, including NAME for the side region. Generate it reproducibly with the committed `invented-scan-ui.swift` (or successor), using invented names only. Regenerate the actual host observations and keep `--check` current. Before any native run, the host must decode the recorded observations, convert them with production Swift and parse them with the core, asserting the month, Units and the unmatched juniors named by the unchanged UI walk. Replace the r11 PNG with the corrected image and verify `queue.sh` exports its resolving path; byte identity with the r10 PNG was never a gate. Preserve every UI-walk assertion, run the lock-free build again to exit 0, commit, and leave the queue unstarted. Run no simulators. Record V5 here and in DECISIONS §79.

## Planner ruling, round 14 (2026-10-14)

- **V6 (the iOS 27 simulator photo picker refuses synthetic taps).** Round 13 tapped the first grid cell three times, waiting each time for a visible result: the confirm enabling, or an auto-confirm. Every tap on the iPhone 17 Pro Max iOS 27.0 simulator was swallowed. The same walk passes on the iPhone SE iOS 26.0, with a coordinate tap there. The picker runs in Apple's own process, so more tap variants would only spend hour-long native runs. So:
  1. Add a DEBUG-only launch argument, `-EvenrotaScanPickedPhoto <invented file name>`. With it, the Photos button hands that invented image (the queue's `EVENROTA_SCAN_MEDIA`) to the same code path a real PHPicker result reaches, **without presenting the picker**. Everything after the pick runs unchanged: loading, the V2 downscale, recognition with V4's recorded observations, conversion, review, matching, Confirm and the store checks. Release must not contain the switch; extend V4's Release proof to cover it.
  2. `testPhotoAndScannedPDFReachTheUnchangedReviewInBothTimeZones` uses the real picker when `ProcessInfo.operatingSystemVersion.majorVersion < 27`. On 27 and later it uses the injected pick. Log which path ran, and assert the photo row `import.file.Photo - IMG_0001` exactly as now.
  3. The capture-controls test keeps opening and cancelling the real picker on every OS. It already passes on iOS 27, which proves the picker presents and dismisses there.
  4. The owner's on-device check stays open as an owner item. Real-device PHPicker selection is not a simulator gate.

## Plan 217b contract note (2026-10-15)

A photo or scanned-PDF page whose layout is a person × date codes grid (a person column with date headers, no Slot name columns) feeds the *same* codes review as the file importer: the recognised table becomes a `CodesSource` (grid plus any legend rows) through `rotaFilesInit`, then the unchanged `reviewInit` mapping questions and the shared `applyCodesImport` Confirm. The per-file mode choice and the remembered `codeConventions` behave exactly as plan 207's 217b note records; recognition never proposes a token meaning — the legend proposes, a remembered convention confirms, and the review decides. Schema 8's optional Slot codes and conventions ride the document through the core untouched. This note annotates the contract only; 217b changed no Swift.
