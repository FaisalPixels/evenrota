# Phases 2 and 3: brief for the planner

**Written:** 2026-10-01 by the reviewer (Claude). It hands over to the planner (Astra), who owns this document from here on.

**Status (planner, 2026-10-01):** the owner answered §3.3 (DECISIONS §22–§27). The name is **Evenrota**. Phase 2 runs as plans 201–202, and phase 3 starts with 203 once Xcode is ready. Live status is in `plans/README.md`.

**Starting point:** tag `phase-1.3` on branch `phase-1`. `main` holds only the old app's snapshot (`legacy-local-first`); never build on it.

## 0. What the spec says comes next (docs/spec.md §1)

The phases are fixed by the spec:
1. Local web app. **Done.**
2. **Brand name and visual design.**
3. **The Apple app for iPhone, iPad and Mac.**
4. Payments. Deferred; see `docs/research/pricing.md`.

**Your job:**
1. Finish phase 2. It is mostly done already (see §2), so what remains is mainly the owner's brand decision.
2. Then plan phase 3 and drive the builder through it, with the same loop and gates as phase 1.

Do not start phase 4.

## 1. Read first

1. `docs/spec.md` (especially §1, §2 Imports, §7 and §10) and `CONTEXT.md`, the vocabulary.
2. `plans/reports/FINAL-2.md`: phase 1's final state, including what the reviewer verified and fixed.
3. `plans/019-design-system.md`: the design system that already exists. Phase 2 builds on it.
4. `plans/018-final-review-fixes.md`: the 45 defects the builders' own tests missed. They show what to guard against.
5. `plans/DECISIONS.md` (§1–§21), `plans/MASTER-PLAN.md` (§2 constraints, §6 gates) and `plans/EXECUTOR-PROMPT.md` (the builder's loop).
6. `packages/engine/README.md` and `docs/adr/0001-optimiser-engine-with-rule-tiers.md`: the engine, which is TypeScript running the HiGHS solver as WebAssembly.

## 2. Phase 2: brand name and visual design

**Already done (plan 019, overnight 2026-10-01).** A full design system called "theatre calm":
- tokens for light and dark;
- a sidebar shell, a Home page with "On call today", a rota grid with a colour per doctor, and a setup stepper;
- print and error pages;
- WCAG 2 AA (0 axe violations on 13 screens in both themes);
- RTL-ready layout.

The app is still called just "Rota".

**What remains (plan it as one or two small plans):**
1. **Brand name: the owner's decision.**
   - Prepare a shortlist of 5–8 names with the reasoning for each.
   - For each name, record a quick check against obvious clashes: free web searches, App Store search, and whether the .com and .app domains look taken. Record only what you checked; don't buy anything.
   - The owner chooses. Record the choice in `plans/DECISIONS.md`.
2. **Identity in that name:**
   - wordmark and logo (the current mark is a month grid with one lit cell; keep or replace it);
   - app icon source art at every size the Apple app needs;
   - favicon;
   - export headers: PDF, Excel and the page file keep the department's own heading, with the product name only in small print.
3. **Tokens for both platforms.** Export the design tokens once, as `design/tokens.json` (colours light and dark, type scale, radii, spacing), and generate both the web CSS variables and an Apple asset or colour catalog from it, so the two can never drift apart.
4. **Arabic-ready type.**
   - Web keeps the system font stack.
   - The Apple app uses SF and SF Arabic.
   - Note any typeface limits for the PDF exports (the PDF font must carry Arabic glyphs; see plan 018b's word-order helper).

**Done when:** the owner has chosen the name; the brand is applied on the web; `tokens.json` drives the web; no new axe violations; all phase 1 gates are still green.

## 3. Phase 3: the Apple app (iPhone, iPad, and Mac running the iPad app)

### 3.1 Fixed by the spec (do not reopen)

- Local-first, with no account and no server. Online features (calendar links, share links, a swap marketplace, push notifications, doctor sign-in) are **later** (§10).
- Only free building blocks: open source or built into the device. No paid APIs or services.
- **Reading photos and scans is exclusive to the Apple app.** Use Apple's on-device Vision `RecognizeDocumentsRequest` and the VisionKit document camera. They feed the same review-screen import flow as Excel and PDF, and nothing is saved before the Scheduler confirms.
- Apple's on-device AI model may help with small tidy-up jobs only. The app must work fully without it.
- **Mac:** the recommended route is the iPad app running on Apple-silicon Macs (§10).
- No patient data, ever. English first, RTL-ready, Arabic later.
- Everything phase 1 does must work the same way:
  - setup and imports;
  - monthly inputs;
  - generate, edit, live checks, Pins, partial regeneration, "what would it take";
  - publish, Revisions, Swaps, Find cover;
  - the three exports;
  - fairness and compare;
  - backups.
- **Backups are compatible both ways with the web app.** It is the same JSON schema; the web app's `migrate()` is the reference. A department moves between the web and the Apple app by backup file.

### 3.2 Decide first, with a spike, and record it as ADR 0002

The engine is TypeScript plus HiGHS in WebAssembly, and it must give **identical** results on both platforms. Compare the options with a small, real spike, then recommend one to the owner:
- **(A) Native SwiftUI screens, with the TypeScript engine running in a hidden WKWebView** (which supports WebAssembly). Engine logic is reused unchanged; only the UI is native.
- **(B) A WKWebView shell around the whole web app, plus native modules** for the camera and scanning, files, sharing and storage. Fastest to build, but less native.
- **(C) A native port of the engine to Swift, with HiGHS compiled for iOS** (HiGHS is MIT-licensed C++). Most native and most work. Identical results would have to be proven against the TypeScript engine over the same test fixtures.

**The spike must show:**
- the real DMC-sized month (43 doctors, 5 Slots) solved on an iPhone simulator and on an iPad, with solve time and memory;
- the same Calls as the web engine for the same input and seed;
- a backup produced by the web app opened and saved round-trip.

**Recommend one option with the evidence; the owner decides.**

### 3.3 Owner decisions to get early (and record)

1. **Brand name** (§2).
2. **Apple Developer Program.**
   - TestFlight and App Store distribution need a paid membership, so this is a cost decision for the owner. Free provisioning only allows short-lived installs on the owner's own devices.
   - Plan so that everything up to device testing works without it.
3. **Minimum iOS and iPadOS version.** `RecognizeDocumentsRequest` is a recent Vision API. Confirm which OS version first ships it before fixing the minimum, and say what older devices would lose: scan import only, or more.
4. **Data location.**
   - The spec says local only. Confirm whether the Apple app's local store may use the user's own iCloud backup of the device; that is a device-level setting, not a server.
   - Any sync between devices is "online later".
5. Whether Arabic should come before or after the first Apple release.

### 3.4 Plans to write (suggested split; refine freely)

1. ADR 0002 and the spike (§3.2).
2. Project scaffold:
   - an Xcode project for iPhone and iPad (Mac as "Designed for iPad");
   - the design tokens from `design/tokens.json`;
   - an app icon;
   - CI-free local build and test scripts (`xcodebuild test` on simulators).
3. Storage and backups, including web-compatible backup import and export and the schema migrations.
4. Setup wizard, with the doctor import from paste, CSV and Excel.
5. Rota import from Excel and PDF, reusing the web parser's rules and tests where the architecture allows.
6. **Photo and scan import:** VisionKit camera, `RecognizeDocumentsRequest`, then the same review screen.
7. Monthly inputs.
8. Rota editor: generate, live checks, Pins, partial regeneration, candidates, "what would it take".
9. Publish, Revisions, Swaps, Find cover, and a backup on every publish (the Files app or a share sheet).
10. Exports: PDF, Excel and the page file, via the share sheet.
11. Fairness and compare.
12. Acceptance, mirroring plan 015:
    - a journey test;
    - the real-file runs;
    - an accessibility pass (VoiceOver, Dynamic Type, contrast);
    - RTL;
    - offline;
    - a privacy check;
    - licences.

## 4. How to run it: the phase 1 loop, plus Apple gates

- **Branches and plans:**
  - Work on a new branch `phase-2` from the tip of `phase-1` (tag `phase-1.3` plus this brief). Never push.
  - Each plan gets a `plan/2NN-slug` branch, merged `--no-ff` after its gates pass.
  - Number new plans from 201 and record status in `plans/README.md`.
- **The builder:** follows `plans/EXECUTOR-PROMPT.md`, including the pre-merge self-review: removals and zeros, Arabic, time zones, build warnings, real files, privacy.
- **Apple gates for every phase 3 plan:**
  - builds with `xcodebuild` with no new warnings;
  - unit and UI tests pass on an iPhone and an iPad simulator;
  - layout checked at the smallest iPhone, a large iPhone, and an iPad in both orientations;
  - dark mode, Dynamic Type at its largest size, and VoiceOver labels on every control;
  - works in airplane mode;
  - no network calls at runtime (the scanning, Vision and AI features run on-device).
- **Testing lessons from phase 1** (see `plans/018-final-review-fixes.md`):
  - test what happens when a result arrives after the user has moved on;
  - test two copies of the data, a crash mid-save, cancelled work, and imports of real, messy files;
  - never read asynchronous UI state in a test without waiting for it to settle.
- **Real files:** the DMC files in `~/Downloads` are used for the real-file steps on this machine only, with counts only. Never commit them or quote names or numbers from them.
- **STOP conditions** go to the owner and are recorded in `plans/DECISIONS.md`.
- **Reviewer checkpoints**, where the reviewer (Claude) reviews:
  1. after ADR 0002 and the spike;
  2. after the rota editor plan;
  3. a final review before tagging `phase-3-complete`.

  Prepare a short package for each: the diff range, the reports, fresh check outputs and the real-file counts.

## 5. Still open from phase 1 (not blockers)

- The real OR Days and clinics of each DMC consultant are left to each department (DECISIONS §1). The real department in the owner's browser has none yet.
- An optional manual publish in the Safari app (DECISIONS §17).
