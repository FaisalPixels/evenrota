# Phase 1 checklist — spec §§1–10, mapped to code and tests

One row per bullet of `docs/spec.md` §§1–9 (§10 is phase-2-and-later scope, listed as
**Later** at the end). **Done** requires a test that would fail if the item broke;
code with no such test is **Partial**; nothing shipped is **Gap**. Every Partial/Gap
is explained, with the follow-up that must close it, in [Gaps](#gaps).

Companion documents: the licence inventory lives under
[Free building blocks](#free-building-blocks); the run's evidence is
`plans/reports/015.md`.

> Sharing note (2026-10-16): department names in this historical checklist
> were neutralised to "the first department" for repo sharing. Statuses
> and verdicts are unchanged. See `plans/share-ready.md` item 6.

## 1. Product

| Spec item (short quote) | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "A worldwide, highly customisable on-call rota product … nothing is hard-coded … every value comes from an editable Preset" | Done | `packages/engine/src/presets.ts`; `features/setup/DepartmentStep.tsx` | e2e `setup-slots-rules.spec.ts` (Saudi vs Generic values); engine preset tests; e2e `journey.spec.ts` (values flow into generation) |
| "Phases: 1. A web app … 2. Brand … 3. The Apple app … 4. Payments" | Phase 2 done; phase 3 in progress | [plans/README.md](../plans/README.md) | Phase 1 (the web app) is proven by this checklist; phase 2 (the Evenrota identity, plans 201–202) shipped on `phase-2`; phase 3 (the Apple app, from plan 203) is under way — per-plan status in [plans/README.md](../plans/README.md) |
| "Only free building blocks … No paid APIs or services, so no AI-based PDF reader" | Done (accepted, DECISIONS §19) | package.json trees; `import/rota/pdf*` | Licence inventory below (all runtime+transitive deps checked against installed licence text; the four transitive families recorded as exceptions were accepted by the owner, DECISIONS §19); e2e `guarantees.spec.ts` (no external requests across load/generate/import/export); reports 008/012 (no OCR anywhere) |
| "English first … Screens should not block adding right-to-left text later" | Done | `apps/web/src/main.tsx` (`?dir=rtl` hook); `scripts/check-rtl.mjs` | e2e `guarantees.spec.ts` RTL smoke over every route; `npm run lint:rtl -w @rota/web` |
| "Never any patient data … doctors' names, grades, phone numbers and schedules only" | Done | the whole persisted model (`state/types.ts`) | `npm run check:privacy` (017's gate over all tracked files); e2e `guarantees.spec.ts` field-aware check over stored/backup field names |
| "The old code was deleted … recoverable from git tag `legacy-local-first` but must not be reused" | Done | repository state | `npm run check:privacy -- --ref` gates every branch; no imports from the legacy tag (nothing references it but the tag itself) |

## 2. Setup

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "A user can have several Departments. Each one's list of Doctors is completely separate" | Done | `state/store.ts` (`departments[]`, active id) | e2e `persistence.spec.ts` (two independent departments; deleting one keeps the other) |
| "Step-by-step setup" (wizard) | Done | `features/setup/SetupWizard.tsx` | e2e `setup-people.spec.ts`, `setup-slots-rules.spec.ts`, `opening-balance.spec.ts`, `journey.spec.ts` walk every step |
| — "Department name and Preset" | Done | `features/setup/DepartmentStep.tsx` | e2e `persistence.spec.ts` (create), `import-rota.spec.ts` (Preset select) |
| — "Units and consultants. Each consultant has OR Days and … OPD Sessions, set as weekly patterns plus one-off dates and cancellations" | Done | `features/setup/PeopleStep.tsx`, `DoctorForm.tsx` (OR weekdays, clinics, one-off OR/clinic dates and cancellations) | e2e `setup-people.spec.ts`; unit `DoctorForm.test.tsx` |
| — "Residents. Each has a Grade, a Training Level (R1–R5), a phone number and an Attachment … inherit … OR Days and OPD Sessions, and extra sessions" | Done | `features/setup/ResidentsStep.tsx`, `DoctorForm.tsx` (Attachments with This month/This quarter quick-fill, extra sessions) | e2e `setup-people.spec.ts` (inherited OR/clinics shown); unit `DoctorForm.test.tsx`; e2e `journey.spec.ts` (quarter attachments) |
| — "Slots and Call Hours" | Done | `features/setup/SlotsStep.tsx`, `SlotForm.tsx` | e2e `setup-slots-rules.spec.ts`; unit `SlotForm.test.tsx` |
| — "Rules" | Done | `features/setup/RulesStep.tsx` | e2e `setup-slots-rules.spec.ts`; unit `RulesStep.test.tsx` (maintenance test over all engine rules) |
| "Every import ends on a review screen … nothing is saved until the Scheduler confirms" | Done | `features/import-rota/ImportRotaWizard.tsx`, `features/import-doctors/ImportDoctorsDialog.tsx` | e2e `import-rota.spec.ts` (Confirm applies once and disappears); unit `ImportRotaWizard.test.tsx` |
| — "Paste or import a list of doctors (CSV or Excel)" | Done | `features/import-doctors/ImportDoctorsDialog.tsx` | e2e `import-doctors.spec.ts` (paste) |
| — "Import existing rotas, several months at once. On the web this reads Excel and text PDFs. Reading photos and scans is exclusive to the Apple app" | Done | `import/rota/{table,xlsxMerges,parse,apply,pdf,pdfGrid,pdfjsBrowser}.ts` | e2e `import-rota.spec.ts` (xlsx) + `import-rota-pdf.spec.ts` (text PDF; textless PDF rejected — no OCR); multi-file listing is unit-tested in `ImportRotaWizard.test.tsx` (one file per month) |
| — "The import fills in Slots … Doctors with a guessed Grade, Units, consultants and Attachments from the unit table, phone numbers … past Calls (Opening Balance and fairness history)" | Done | `import/rota/{parse,identity,apply}.ts` | e2e `import-rota.spec.ts` (slots in header order, opening-balance row, attachments); unit `apply.test.ts`, `parse.test.ts`, `identity.test.ts` |
| — "Apple's on-device AI model may help … but the app must never depend on it" | Done | n/a on the web (no AI anywhere) | e2e `guarantees.spec.ts` (no external/AI endpoints across the recorded flows) |
| "Opening Balance. This step always appears." | Done | `features/setup/OpeningBalanceStep.tsx` | e2e `opening-balance.spec.ts`, `journey.spec.ts` |
| — "The last days of the previous month's Rota are required for the Call Gap and Post-call checks" | Done | `features/setup/openingBalance.ts` | e2e `opening-balance.spec.ts` (required state; cell drives the engine) |
| — "Year-to-date totals are optional" | Done | `OpeningBalanceStep.tsx` (Totals card) | e2e `opening-balance.spec.ts` (finish without totals) |
| — "A 'Skip for now' button skips the step and warns that the gap checks and fairness start from zero" | Done | `OpeningBalanceStep.tsx` (skip + banner) | e2e `opening-balance.spec.ts` (skip journey asserts the warning) |
| "Holidays are named periods … The name stays the same every year … Saudi preset fills in Founding Day … National Day … estimated Eid al-Fitr and Eid al-Adha" | Done | `features/inputs/{HolidaysTab,holidays}.ts`; engine preset holidays | e2e `inputs.spec.ts` (Eid rows marked Estimated; duplicate add adds nothing); unit `holidays.test.ts`; engine holiday-equity tests |
| "Weekend days are set per department. The Saudi preset uses Friday and Saturday" | Done | `DepartmentStep.tsx` (WeekdayPicker); `presets.ts` | unit `DepartmentStep.test.tsx` ("changing the weekend days changes which days count as weekends": ticking days in the picker changes `monthInput(…).department.weekendDays` and the validator's weekends worked; plan 018c); engine preset tests; e2e `journey.spec.ts` (Friday preference respected) |

## 3. Slots and Calls

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "Each department defines its own Slots" | Done | `features/setup/SlotsStep.tsx` | e2e `setup-slots-rules.spec.ts`; e2e `import-rota.spec.ts` (imported slots) |
| "Grades per Slot … in order of preference. A Grade later in the list is a fallback … costs a Soft penalty" | Done | `SlotForm.tsx` (ordered Allowed Grades); engine `fallbackGrade` Soft | unit `SlotForm.test.tsx`; engine fallback tests; e2e `import-rota.spec.ts` (per-column Grade review) |
| "Call Hours are set per Slot, with separate times for weekdays, weekends and (optionally) holidays: 24 h, 14 h, 10 h or custom" | Done | `SlotForm.tsx`, `features/setup/callHours.ts` | e2e `setup-slots-rules.spec.ts` (weekday 17:00/14 h edit persisted); unit `callHours.test.ts` |
| — "A Call that runs overnight creates a Post-call Day. A Call that ends on the day it starts creates none" | Done | engine call/post-call derivation | engine rule tests (post-call chains); e2e `rota-editor.spec.ts` break explanations |
| "Days a Slot runs. A Slot can run on some weekdays only" | Done | `SlotForm.tsx` (Runs on) | unit `SlotForm.test.tsx` |
| "Balance groups. Slots can be grouped so each doctor's Calls are balanced" | Done | `SlotForm.tsx` (`balanceGroup`); engine balance rule | unit `SlotForm.test.tsx`; engine balance tests; e2e `fairness.spec.ts` (band split) |
| "A Weekend Block is a Soft preference: the same person covers every weekend day" | Done | `SlotForm.tsx` weekend block; engine weekend-block rule | engine tests (block = one stretch); e2e `journey.spec.ts` (Consultant template with Weekend Block) |
| "Night Float means consecutive nights … with rest days before and after … no other Calls during it" | Done | `SlotForm.tsx` night float; engine `nightFloatBlock`/`nightFloatRest` | engine tests; unit `SlotForm.test.tsx`; `setup.template.nightFloat` template |
| "Per-doctor Exceptions: a different maximum number of Calls, Slots the doctor never fills, and blocked weekdays" | Done | `DoctorForm.tsx` (Exception card) | unit `DoctorForm.test.tsx`; engine exception tests |

## 4. Rules

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "Rule Strength has three levels, and each rule's strength and weight are editable in the Preset" | Done | `features/setup/RulesStep.tsx` (strength+weight per rule); engine `RULES`/presets | unit `RulesStep.test.tsx` (fails when a rule is missing); e2e `setup-slots-rules.spec.ts` |
| — "Hard: never broken" | Done | engine validator | engine tests; e2e `inputs.spec.ts` (Leave Hard), `rota-editor.spec.ts` (guard rejects new Hard breaks) |
| — "Strict: broken only when a Slot would otherwise be empty" | Done | engine optimiser/validator | engine tests; e2e `rota-editor.spec.ts` ("Would break" + empty-Slot precedence), `journey.spec.ts` |
| — "Soft: weighed against the other Soft rules" | Done | engine optimiser soft stage | engine tests; e2e `journey.spec.ts` (Preferences ship as Soft inputs) |
| Default rule-strength table (Leave Hard … Average hours Soft — 18 rows) | Done | `packages/engine/src/rules.ts` (+ Saudi overrides in `presets.ts`) | engine rule tests per rule; unit `RulesStep.test.tsx` (every engine rule has a row with the preset strength) |
| "Saudi (SCFHS) Preset. Every value that is not confirmed shows its source." (Call Gap 3; Max Calls R1–R2 7, R3–R5 6; ≤2 weekends; 24 h + 6 h unconfirmed; min rest 8 h; Academic half-day Thu 12:00–15:00; leave entitlements) | Done | `packages/engine/src/presets.ts` (`saudiScfhsPreset` with per-value sources) | engine preset tests; e2e `setup-slots-rules.spec.ts` (Unconfirmed note shown); e2e `journey.spec.ts` (Soft academic post-call + Call Gap 3) |
| "Leave Balances apply to residents only. Going over the balance shows a warning and never blocks" | Done | `features/inputs/leaveBalance.ts`, `LeaveTab.tsx` | unit `leaveBalance.test.ts`; e2e `inputs.spec.ts` (balances table) |
| "Day-off Requests count only once the Scheduler approves them. There is a cap of 2 per doctor per month by default, and a Request Deadline" | Done | `features/inputs/{DayOffRequests,requests}.ts`, `DeadlinesPanel.tsx` | unit `DayOffRequests.test.ts`, `requests.test.ts`; e2e `inputs.spec.ts` (cap + deadline journeys); e2e `journey.spec.ts` (approval respected by generation) |
| "Fairness carry-over across the Training Year is optional … Holiday equity carries across years" | Done | engine fairness/holiday equity; `OpeningBalanceStep.tsx` totals; `rules.fairness.carryOver` | engine tests; e2e `fairness.spec.ts` (Training Year tab, YTD columns); e2e `opening-balance.spec.ts` |
| "Preferences are Soft wishes: wanting a date, avoiding a date, or avoiding a weekday" | Done | `features/inputs/PreferencesTab.tsx`; engine preferences rule | unit `InputsPage.test.tsx` ("\"avoid a weekday\" saves the chosen weekday, not Sunday…": Friday saved as weekday 5 and passed by `monthInput`); unit `preferences-generate.test.ts` (real solver: the doctor who had a Friday gets none once the Preference is added); e2e `journey.spec.ts` (avoid-Friday preference saved) |

## 5. Engine

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "An optimiser (HiGHS, running in the browser) with this order of priority: 1. Fill every Slot. 2. Break as few Strict rules as possible. 3. Do the best it can on the Soft rules" | Done | `packages/engine/src/` (generate, HiGHS solver); `apps/web/src/engine/` (worker) | engine generate tests (stage ordering); e2e `engine.spec.ts` (worker self-test); e2e `journey.spec.ts` (0 empty Slots) |
| "Every broken rule and every empty Slot gets a plain-language reason, including the other candidates and what blocked them. For an empty Slot, the engine can also say 'what would it take'" | Done | engine `candidatesFor`/`whatWouldItTake`; `features/rota/SlotPanel.tsx` | unit `SlotPanel.test.tsx`; e2e `rota-editor.spec.ts` (breaks list, candidates, what-would-it-take) |
| "Pinned Calls and regenerating part of the month are supported" | Done | `features/rota/useRotaMonth.ts`; engine pin handling | e2e `rota-editor.spec.ts` (pin, partial regeneration, pins survive) |
| "The same rule definitions check hand-edited Rotas, so the generator and the validator can never disagree" | Done | engine `validateRota` used by both | engine tests (validator/optimiser strictCost equality); e2e `rota-editor.spec.ts`, `compare.spec.ts` |

## 6. Monthly workflow

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "Day-off Requests close at the Request Deadline" | Done | `features/inputs/requests.ts`, `DeadlinesPanel.tsx` | unit `requests.test.ts` (late request flagged); e2e `inputs.spec.ts` countdown in two zones |
| "The engine generates a first Draft" | Done | `features/rota/useRotaMonth.ts` | e2e `rota-editor.spec.ts`; e2e `journey.spec.ts` |
| "The Scheduler reviews and edits it in the app, with live rule checks. There is no approval step inside the app" | Done | `features/rota/` (debounced live validation) | e2e `rota-editor.spec.ts` (live status counts on edit) |
| "The Scheduler publishes it, making it a Published Rota" | Done | `features/publish/` | e2e `publish.spec.ts`; e2e `journey.spec.ts` (read-only publication) |
| "Later changes become numbered Revisions ('1st revise', dated), each listing what changed and whom it affects" | Done | `features/publish/revisions.ts` | unit `revisions.test.ts`; e2e `publish.spec.ts` (backup payload holds Revision 1 with kinds) |
| "Swaps and Find cover are available after publishing. Fairness counts the Calls actually worked" | Done | `features/publish/SwapDialog.tsx`; Find cover lives in `features/rota/SlotPanel.tsx` + `useRotaMonth.ts`; fairness reads official Calls | e2e `publish.spec.ts` (cover+swap recorded); e2e `fairness.spec.ts` |
| "A Due Date banner counts down to publishing" | Done | `features/inputs/DeadlineCountdown.tsx`, `components/DueDateBanner.tsx` | e2e `inputs.spec.ts` (today/in-1-days under Asia/Riyadh and America/New_York) |

## 7. Outputs and data

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "A PDF in the department's own layout, with a contact list, the unit table, a customisable signature section and the revision label" | Done | `features/export/pdf.ts`, `model.ts` (Droid Naskh+Serif embedded) | unit `pdf.test.ts`; e2e `exports.spec.ts` (real one-page PDF; layout/signature editing persists) |
| "An editable Excel file. It is export only; changes are made in the app" | Done | `features/export/excel.ts` | e2e `exports.spec.ts` (workbook opens; true date cells); report 012's round trip (re-import → identical Calls, counts only) |
| "A read-only rota page file to send on WhatsApp" | Done | `features/export/html.ts` | e2e `exports.spec.ts` (self-contained file opened with network blocked) |
| "Calendar links and online share links wait for the online version" | Later | — | Deliberately absent in phase 1 (no network at runtime — `guarantees.spec.ts`) |
| "Stored on this computer only" | Done | `state/persistence.ts` (IndexedDB, no server) | e2e `guarantees.spec.ts` (only the app's own assets requested across every flow) |
| "Autosave" | Done | `state/store.ts` (debounced whole-state save) | e2e `waitForSaved` gate used by every spec; e2e `persistence.spec.ts` |
| "An automatic backup file on every publish" | Done | `features/publish/PublishDialog.tsx` → `state/backup.ts` | e2e `publish.spec.ts` (backup payload parsed, contains the new Revision); e2e `journey.spec.ts` (both publishes) |
| "Manual export and import of backups" | Done | `pages/SettingsPage.tsx`, `state/backup.ts` | e2e `persistence.spec.ts`; e2e `journey.spec.ts` (delete → restore returns Calls + "1st revise") |
| "The header shows when the last backup was taken" | Done | `App.tsx` (header text from `lastBackupAt`) | unit `App.test.tsx` ("the header says when the last backup was taken…": the banner reads "No backup taken yet", then "Last backup: <time>" after `markBackup`, found by text; plan 018c); unit `store.test.ts` / `backup-download.test.ts` (markBackup persisted) |

## 8. How we will know it works

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "Import the first department's April to June 2026 rotas, compare them side by side with the real rotas: OR and Post-call breaks, Call Gaps, Calls per doctor, weekend Calls and the Ward/ER split" | Done | `features/compare/`; plan 014's owner-machine runs | e2e `compare.spec.ts` (engine column, cell differences, counts table); `plans/reports/014.md` (counts-only real-file comparison with the fixture's placeholder sessions, per owner decisions 1 and 13) |
| "Missing data: the product owner will supply each consultant's OR and OPD days. Placeholders are used until then" | Done | department sessions/placeholder handling; compare caveat text | e2e `compare.spec.ts` (`compare-caveat`); owner decisions 1/13 recorded in `plans/DECISIONS.md` |

## 9. Engine behaviour settled during the build

| Spec item | Status | Where (file) | Proven by (test) |
|---|---|---|---|
| "Post-call on the Academic Day … Decided 2026-09-28: Soft by default in the Saudi Preset. Being on call during the session stays Strict" | Done | `presets.ts`; `RulesStep.tsx` | engine preset tests; e2e `setup-slots-rules.spec.ts`; e2e `journey.spec.ts` (the strength select reads Soft) |
| "A Weekend Block is one stretch" (no gap/rest checks inside the block) | Done | engine gap/rest exemptions | engine tests |
| "Night Float nights are not held to OR Days or clinic rules … do not count toward the Call Gap, the monthly Call limits or fairness totals … Academic Day rules still apply" | Done | engine rules; Slot options `releasedFromDayWork`/`countsAsCall` | engine tests; unit `SlotForm.test.tsx` (option toggles) |
| "Weekend fairness counts weekends worked, not weekend days" | Done | engine fairness (weekends) | engine tests; e2e `fairness.spec.ts` |
| "Fair shares are bands. A share of 7.5 means 7 or 8 are equally fair … Doctors who can fill no Slot are left out" | Done | `features/fairness/bands.ts`; engine bands | unit `bands`/engine tests (fractional/negative boundaries); e2e `fairness.spec.ts` (band notation, no hard marks) |
| "Each Grade's fair total comes from the Slots it is first choice for" | Done | engine fair-share computation | engine tests |
| "Spreading Calls out is a Soft preference … can be switched off" | Done | engine `spacing`; `RulesStep.tsx` (Preferred days between Calls) | engine tests; unit `RulesStep.test.tsx` |
| "There is no Academic Day session on a Holiday" | Done | engine academic-day + holidays | engine tests |
| "Nights outside the month with no record count as unknown, not empty" | Done | engine night-float context | engine tests |
| "Performance: A real first-department month about 2.5 s. A 60-doctor, 8-Slot department about 4 s. Each stage stops at 20 s, marked time-limit" | Done | engine generate (stage time limit); worker path | engine bench (`npm run bench -w @rota/engine`); plan 010's recorded real-size UI timings (medians ~4.0–4.5 s warm/cold, owner-accepted in decision 8); e2e `journey.spec.ts` (generate within 90 s) |

## 10. Decided later, not now — **Later** (explicitly out of phase 1)

- The Apple app on Mac — Later (phase 3).
- Doctor sign-in — Later (online version).
- Online features (calendar links, share links, swap marketplace, push) — Later.
- Arabic localisation — Later; phase 1 ships the `?dir=rtl` test hook, logical CSS and `lint:rtl` so nothing blocks it.
- Payments — Later.

## Free building blocks

Recorded 2026-09-30 on `plan/015-acceptance`, from the **installed** packages (`npm ls
--omit=dev --all` over the workspace tree, licence read from each installed
`package.json` plus its licence file where present).

**Runtime + transitive (122 packages incl. the two first-party workspace packages):**
MIT 96 (incl. `MIT/X11` ×2 as MIT, `png-js` whose installed `LICENSE` file is MIT despite
an empty licence field, and the MIT branch of `jszip`'s `(MIT OR GPL-3.0-or-later)` dual
licence) · ISC 14 · Apache-2.0 7 (`pdfjs-dist`, `idb-keyval`, …) · BSD-3-Clause 2 ·
0BSD 1 (`tslib` — the zero-clause BSD, counted as the BSD family) ·
`(MIT AND Zlib)` 2 (`pako` 0.2.9 via pdfmake, `pako` 1.0.11 via jszip) ·
BlueOak-1.0.0 1 (`sax` 1.6.1 via pdfmake → xmldoc) · public domain/Unlicense 2
(`big-integer`, `buffers`, both via exceljs → unzipper) · no licence field 2 (the
first-party `@rota/web`, `@rota/engine`, private).

**Accepted (DECISIONS §19; first recorded as exceptions in entry 15) — §2 not loosened:** all
transitive, never imported directly by app code: `sax@1.6.1` (BlueOak-1.0.0, via pdfmake →
xmldoc), `big-integer@1.6.52` + `buffers@0.1.1` (public domain/Unlicense, via exceljs →
unzipper; buffers has no licence FIELD, its README grants public domain), `pako@0.2.9` +
`pako@1.0.11` ((MIT **and** Zlib — the Zlib component; via pdfmake and jszip). Accepted by
the owner's completion review: permissive, OSI- or FSF-recognised, and replacing any of
them would mean replacing exceljs or pdfmake wholesale.

**Bundled assets (worker/fonts/wasm) and their notices:**
- `highs` 1.15.3 (MIT) — HiGHS solver WASM, loaded from the app's own origin only.
- `pdfjs-dist` 6.3.289 (Apache-2.0) — worker bundled locally; **fonts audited, not
  assumed**: the GPL Liberation standard-font set is NOT vendored. `public/pdf-fonts/`
  carries the four BSD FoxitSans faces + `LICENSE_FOXIT` + `checksums.txt`; the 017
  privacy extractor's `scripts/privacy/standard_fonts/` carries the same four BSD faces
  recorded under the four `LiberationSans-*.ttf` filenames pdf.js requests (bytes =
  FoxitSans, checksums in `checksums.txt` — never GPL Liberation bytes).
- `features/export/fonts/` — Droid Naskh+Serif regular/bold, Apache-2.0, vendored at the
  pinned commit with `LICENSE.txt` and `CHECKSUMS.txt` (sha256 recorded).

**Test-only tooling (never shipped):** Playwright/@playwright/test (Apache-2.0), pdf-lib
(MIT, generated test PDFs), tsx, vitest, ExcelJS (MIT — also a runtime dep of the
import/export features), license-checker-rseidelsohn, eslint/typescript toolchain.

## Gaps

Every Partial/Gap above is listed here with what is missing and the follow-up that must
close it before the phase-1 final review signs off.

| # | Item | What is missing | Follow-up |
|---|---|---|---|
| G1 | Real-Safari publish backup download (§7 automatic backup on publish) | The on-owner-machine Safari download could not be exercised by plan 011 (Safari Developer-toggle walls); the underlying empty-shell defect is fixed and regression-tested. | Owner-directed re-attempt at the final review per `plans/DECISIONS.md` entry 10; no code follow-up open. |
| G2 | First-use offline generation (§1/§7 local-only guarantee) | **Closed for the app loaded online (plan 018c finding 17):** the app pre-warms the engine soon after it starts (`engine/prewarm.ts`: spawns the worker and loads the HiGHS WebAssembly, marking `<html data-engine="ready">`), and a failed load is retried by the next use instead of sticking until a reload (`engine/warmSolver.ts`). Proven by e2e `guarantees.spec.ts` ("offline generation on first use, once the app has loaded online" and "a failed engine load is retried by the next Generate, with no reload", Chromium + WebKit) and unit `warmSolver.test.ts` (real HiGHS: a failed load is not kept). **Still open:** offline before the warm-up has finished (or a page first opened offline), and offline after Cancel (Cancel starts a fresh worker, whose script and WebAssembly must be fetched again) — both need a service worker or bundled worker, not planned in phase 1. | Owner decides whether the remaining cases need a service-worker plan. |
| G3 | Licence families pending owner review (§1 free building blocks) | **Accepted (DECISIONS §19):** `sax` (BlueOak-1.0.0), `big-integer`/`buffers` (Unlicense / public domain), `pako` ×2 (MIT AND Zlib) — all transitive deps of exceljs/pdfmake, permissive and OSI/FSF-recognised, never imported directly by app code. | None — closed by the owner's decision (§19). |
| G4 | Attachments under-count on real import (§3 Attachments) | **Fixed, 20/20** (DECISIONS §21; `plans/reports/FINAL-2.md` §7). The real cause was not alias spelling: every Units-table row of a Unit was folded into one entry, keeping only the last consultant, so a Unit's residents all attached to one consultant. Fixed by 018b findings 14 and 17 (each month's Units table covers its own month; same-pairing months merge; unknown Units-table names are mappable in the wizard) and FINAL-2 §7 (rows are kept; residents attach to their own row's consultant; merged consultant cells take the one above). The real re-import forms 20 Attachments, 20 of 20 matching the reference, 0 wrong. | None — closed at the phase-1 final review. |

(No other spec §§1–9 item is Partial or Gap: every other row above is Done or Later with a
named test that would fail if the item broke — the licence families are accepted, DECISIONS §19.)
