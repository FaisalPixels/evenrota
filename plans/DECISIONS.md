# Owner decisions

Recorded by the planner while executing `plans/MASTER-PLAN.md`. Every entry carries its date, the
question asked, the owner's answer (verbatim qualifications preserved) and the plans it affects.
§8 of the master plan is copied here verbatim as the first four entries. New STOP questions are
appended below with the same fields.

---

## 1. Real OR Days, OPD clinics and Call Hours

- **Date:** 2026-09-29
- **Question:** Should the app ship real OR Days, OPD Sessions and Call Hours (per department), or defaults?
- **Answer:** *"It depends; leave it for consumers."* Each department enters its own.
  - Nothing department-specific goes into Presets, defaults or fixtures.
  - Real-file comparisons (plans 014 and 017) run with the fixture's **placeholder** sessions. Report the counts as observed, and drop any expectation that assumes real OR Days, such as "engine 0 OR-Day breaks once entered".
- **Affected plans:** 017, 009 (Preset handling), 013, 014.

## 2. The engine fixture with real names

- **Date:** 2026-09-29
- **Question:** The committed engine fixture `packages/engine/test/fixtures/dmc-gs.ts` contains real doctor names. Anonymise it, and how?
- **Answer (owner delegated to reviewer; reviewer decided):** **Anonymise it.** It becomes part of plan 017.
  - In the committed fixture, replace every doctor name with an invented one. Keep the ids' *structure*, all Calls, Grades, Units and Attachments, and the naming patterns the tests rely on: a shared first name across Grades, one-letter spelling variants, and initials like "F. X".
  - Put the real-name mapping (id → real name) in a **git-ignored** local file, e.g. `packages/engine/test/fixtures/dmc-gs.names.local.ts`, and add it to `.gitignore`.
  - Only the owner-machine, real-file comparisons use that local file. They must skip cleanly when it is absent.
  - The 38 engine tests must still pass unchanged in behaviour.
- **Affected plans:** 017, 008, 012, 014 (real-file comparisons resolve identities through the ignored mapping).

## 3. Rewrite git history

- **Date:** 2026-09-29
- **Question:** After plan 017 sanitises the tip, rewrite git history to purge the real names/number committed before?
- **Answer:** *"Yes."*
  - Do it once, after plan 017 has removed every real name and the number from the tip, and before anything is ever pushed.
  - Rewrite every branch and tag that contains them. `phase-1` and the `plan/*`, `advisor/*` and `worktree-agent-*` branches do. The legacy snapshot (`main` / `legacy-local-first`) was checked: 0 phone-like numbers, and at most one common first name. Verify it, and leave `main` alone if it is clean.
  - Afterwards, delete the merged `plan/*`, `advisor/*` and `worktree-agent-*` branches.
  - Prove the result: run `npm run check:privacy` over `git log -p --all` (not just the tip) with 0 hits, and report counts only.
  - Do this between plans, never while a builder has a plan branch open.
- **Affected plans:** executed between 017 and 008; invalidates old SHA-drift assertions in 008–015 (refreshed plans reference current symbols, not historical SHAs).

## 4. The stray `rota-backup-2026-09-28-2151.json`

- **Date:** 2026-09-29
- **Question:** The untracked backup file at the repo root — delete or ignore it?
- **Answer:** *"Yes, if it affects the model outputs."* It does not: it is untracked test data ("Test Department") and nothing reads it. **Decision:** leave the file, and have plan 017 add `rota-backup-*.json` to `.gitignore`, so a backup exported during manual testing can never be committed.
- **Affected plans:** 017.

## 5. Reviewer checkpoint after plan 010 (requested by the owner)

- **Date:** 2026-09-29
- **Question:** Should there be an independent review checkpoint partway through the run, in addition to the master's single final review?
- **Answer:** Yes. After plan 010 passes the planner's spot-check and merges, stop dispatching builders and commission a fresh-context reviewer for plans 017→010 against master §§2, 4–6. The reviewer receives the plan reports, the rewritten commit range and counts-only real evidence; it checks F1–F8, PDF offsets/metadata, inputs/removal/zero/Arabic/time zones, worker candidate completeness/Hard safety, cancellation/performance, keyboard access, privacy and engine scope. Findings return via numbered follow-up plan branches with the same gates, and the verdict is recorded in `plans/reports/CHECKPOINT-010.md`. Plan 011 starts only after acceptance. Product decisions and STOPs still go to the product owner, not the reviewer.
- **Affected plans:** checkpoint between 010 and 011; `plans/reports/CHECKPOINT-010.md`.

## 6. Owner-name / roster-name collision: how hits are classified for the rewrite and its proof

- **Date:** 2026-09-29
- **Question:** The product owner's first name equals one roster doctor's name. For the history rewrite (§8.3) and the post-rewrite `--history`/`--ref` proof, when is that name roster personal data (replaced and counted) and when is it the owner's own identity?
- **Answer:** Content is roster data: any occurrence in a tracked file, a history blob or diff, or a commit/tag message is counted and replaced by the rewrite — there is no name-based exclusion in content, in any mode. Author/committer metadata is owner identity: exempt from hits, but counted and reported separately ("metadata occurrences (exempt): N"), never silently dropped. Exactly one tracked-content allowance: the single `| Product owner | … |` attribution row in `plans/MASTER-PLAN.md` is owner attribution and exempt; the same name in any other tracked file is a hit. Grounded in §8.3's own legacy check, which tolerated "at most one common first name" in the legacy snapshot precisely as attribution, not roster content.
- **Affected plans:** the history rewrite (step and its replacement spec / proof), 017 tooling (`check:privacy` classification).

## 7. History sanitisation executed (planner record)

- **Date:** 2026-09-30
- **What:** the §8.3-sanctioned one-time rewrite ran as three filter-repo passes with one replacement specification (identity literals: names in every observed letter-split, key forms, old id slugs, phones across ASCII/Arabic/966/spacing forms). Pass 1 ran unintended-in-place on this repository due to a working-directory slip in the rehearsal harness; the state was bundled, the spec corrected and hardened (bounded byte gaps, Arabic zeros in phone prefixes), and passes 2–3 completed the sanitisation. No work was lost; the pre-rewrite bundle existed before pass 1 and a post-pass bundle was taken after it.
- **Scope decision:** `main` and the `legacy-local-first` tag were included. §8.3 pre-authorised rewriting "every branch and tag that contains them"; the legacy snapshot's two residual content occurrences (one blob line, one commit message, counts from the pre-rewrite classification) made its "leave main alone if it is clean" condition inapplicable. Topology, authorship metadata (exempt, counted) and non-identity content are preserved.
- **Proof:** `npm run check:privacy` → 0 hits (195 tracked files); `npm run check:privacy -- --history` → 0 hits across 86,098 history lines; metadata occurrences (exempt): 414. Coverage was proven by a synthetic corruption test through the real tool (256/256 replacements, bounded-gap and Arabic-text survival) before every pass, plus a `--no-local` clone rehearsal before pass 1; passes 2–3 each ran the synthetic test beforehand and the real gate afterwards on this repository.
- **Old→new evidence:** `.git/filter-repo/` holds pass 3's `commit-map`/`ref-map` and, under `pass-1/`, pass 1's maps plus the final per-reference tips (`final-ref-tips.txt`); pass 2's maps were overwritten by pass 3 — the FINAL report records ref-level old→new tips composed from the pass 1 and pass 3 maps. The sensitive recovery bundles, replacement specification and runtime dictionary were destroyed after the final proof, as planned. Never pushed.
- **Affected plans:** all. Recorded SHAs in tracked text were intentionally left as their authors wrote them (an intermediate attempt to rewrite them produced never-existent intermediates and was reverted); `plans/README.md` carries a provenance note and the maps in `.git/filter-repo/` are the old→new record.

## 8. Plan 010 real-size timing accepted (owner record)

- **Date:** 2026-09-30
- **Question:** plan 010's real-size acceptance measured worker-side solve medians of about 4.5 s warm / 4.0 s cold (range 2.4–6.8 s, both browsers, controlled single-worker runs) against the master's "about 3 s" target; the frozen engine's Node bench is 1.5–1.8 s optimal. Accept the measured medians as the recorded gate-e result?
- **Answer:** Yes — accept the measured medians. Coverage (150/150), optimality, strictCost equality and Cancel recovery all pass; the master's ~3 s stands as the engine-level expectation; the UI-inclusive table is the recorded evidence. Any engine-side tuning is later work outside phase 1's frozen scope.
- **Affected plans:** 010 (gate e), FINAL.md evidence table.

## 9. Checkpoint FINDING 1 cleanup authorised and executed (planner record)

- **Date:** 2026-09-30
- **Question:** the checkpoint review (plans/reports/CHECKPOINT-010.md) found 34 history hits — invented test-fixture names from plan 008's intermediate commits colliding with real dictionary entries; the tip is clean and no real data is involved. The sanctioned sanitisation predated plan 008. Authorise a targeted cleanup of those intermediate blobs?
- **Answer:** Yes — one restricted-purpose filter-repo pass over the whole repo with six whole-token rules (the colliding invented names → the renamed forms plan 008's fix commit introduced). No --path restriction (it would delete unrelated history); the rules cannot match anything outside those contexts, and the tip already uses the renamed forms.
- **Execution:** mirrored-clone rehearsal first (real gate: 0 hits; tip tree identical), then one pass on this repository; commit-map retained at .git/filter-repo/ (179 commits) and the SHAs quoted in reports 008–010 and CHECKPOINT-010 refreshed through it.
- **Proof:** check:privacy → 0 hits; check:privacy -- --history → 0 hits across 96,728 history lines; metadata occurrences (exempt): 534. Never pushed.
- **Affected plans:** 008–010 report SHA references; the FINAL review's --history gate.

## 10. Plan 011 closed with the real-Safari sub-gate deferred (owner record)

- **Date:** 2026-09-30
- **Question:** plan 011's gate e requires a real Safari publish + backup download. Three owner-supervised attempts hit Safari Developer-toggle walls and the manual attempt exposed a real defect: the backup serialised an empty pre-hydration store (207-byte shell). Continue the run without further interactive rounds?
- **Answer:** Yes — the owner directed the run to continue ("continue building everything, I will review the code after you finish"). The defect is root-caused and fixed on plan 011's branch (downloadBackup refuses pre-hydration/department-less stores; publish aborts with a clear alert before any state change; revocation window widened; failing-before unit tests; a cold-boot E2E journey reproduces the Safari condition; 60/60 Chromium+WebKit). The real-Safari sub-gate is recorded BLOCKED with the full evidence trail in plans/reports/011.md and is re-attempted at the final review per master §7. The ?debugBackup=1 readout stays for that review and is removed before it.
- **Affected plans:** 011 (gate e), 015 (final review re-checks Safari), FINAL.md.

## 11. Worktree-scan binary policy refinement (planner record)

- **Date:** 2026-09-30
- **Question:** plan 012 vendored binary font files; the worktree scan's no-exclusions rule would either false-positive on their bytes or, worse, skip ALL binaries by a NUL-byte heuristic (the builder's first attempt) — which would silently skip a later-committed .xlsx/.pdf.
- **Answer (planner, grounded in §6's intent):** binary assets are skipped ONLY when they are vendored font paths whose SHA-256 matches the checksum records those directories ship; ANY other tracked binary fails the scan with exit 2 naming the path (loud, never silent). The --history/--ref scans are unchanged and continue to cover everything. Recorded in plans/reports/012.md and tested in scripts/privacy/binary-policy.test.ts.
- **Affected plans:** 012 (gate f), all later plans' gate f.

## 12. Plan 014 placeholder-session entry STOP: the imported department holds consultant-grade people the fixture does not model as consultants (builder STOP, routed to the owner)

- **Date:** 2026-09-30
- **Question:** plan 014 Step 4.2 requires transferring the fixture's placeholder OR Days and OPD sessions to **every** consultant of the imported department, matched through the git-ignored mapping, with a STOP if any consultant is unmatched. The imported department has consultant-grade doctors the mapping cannot match — proceed how?
- **Observed evidence (counts only, from the actual wizard import and the local development store):**
  - The April–June import through the actual wizard ("Start scheduling in" April 2026) stores 455 Calls across 5 Slots (91 Calls per Slot), all three months as imported Published Rotas.
  - The imported department holds **27 consultant-grade doctors**; the fixture models **12 consultants** (all present in the git-ignored mapping), 3 of whom are excluded from every Slot in the fixture.
  - Exactly **9 consultants hold included Calls** in the imported months (455 Calls live entirely under those 9); **all 9 matched and received their placeholder sessions**. One further consultant identity resolves only through the mapping's recorded alias evidence (**10 updated** in total).
  - **17 unmatched consultants** remain: **15 are fixture NON-consultants** (senior/junior residents in the fixture) who hold **zero** imported Calls — they appear in the files outside the included Call Slots — and **2 names appear nowhere in the mapping** (neither canonical nor recorded alias forms). No consultant was matched twice.
- **Action taken:** the plan's STOP was honoured; **Step 4.3 (the comparisons) was NOT run**, because Step 4.3 is defined "using those placeholder sessions", and a comparison without them would not be the prescribed evidence. Plans/reports/014.md records STATUS STOPPED with Steps 1–3 complete.
- **Question for the owner:** choose one — (a) narrow the Step 4.2 scope to consultants who hold included Calls (already 100% matched) and re-run the Step 4.3 comparisons; (b) extend the git-ignored mapping with the 2 unknown names and a consultant/non-consultant distinction for file-listed people; or (c) narrow the import wizard's People collection so file-listed non-Call people do not become consultant-grade Doctors (touches plans 007/017 scope).
- **Affected plans:** 014 (gate e, Step 4), possibly 007/017 if (c) is chosen.
## 13. Plan 014 placeholder-session scope resolved (planner decision under the owner's standing directive)

- **Date:** 2026-09-30
- **Question:** entry 12's options (a)–(c): how to proceed when 17 of 27 consultant-grade imported doctors cannot be matched to fixture consultants?
- **Answer:** **(a) — narrow Step 4.2 to consultants who hold included Calls.** Grounding: all 455 included Calls sit under the 9 canonical consultants (100% matched, 1 further via recorded alias, 0 double-matches), so OR-Day/clinic break counts on the included Slots are fully determined by those 10. The 17 unmatched hold zero imported Calls (15 are fixture residents listed outside included Slots — a wizard grading observation, not a 014 defect; 2 names have no fixture identity), so their sessions cannot change the comparison. The counts table carries a scope footnote; the wizard-grading observation is forwarded to the final review as an owner-review item (any People-collection change belongs to a later plan, not 014). Chosen under the owner's standing directive to continue without interactive rounds; (b)/(c) remain open options for the owner's code review.
- **Affected plans:** 014 (Step 4.2/4.3 scope), final review observations.

## 14. Phantom consultant-grade imports found via 014; scoped fix ordered (planner record)

- **Date:** 2026-09-30
- **Question:** plan 014's real-file evidence showed the imported department holding 27 consultant-grade doctors against the fixture's 12 consultants — 15 fixture residents imported as consultant-grade with zero included Calls, 2 names without fixture identity. Real-defect or accepted behaviour?
- **Answer:** Real defect in the plan 007/017 People collection: people seen only OUTSIDE the included Call Slots (side tables/units rows) must not be created as Doctors of the wrong Grade — they either are not created, or take their own section's Grade. Scoped follow-up `plans/017w-import-people-scoping.md` orders the fix with a test; afterwards plan 014's Step 4 is re-run (fresh import, sessions re-entered, comparisons re-run, counts table replaced). This also explains plan 014's 20.7/20.8 s time-limit compare-page solves (70 imported "doctors" vs the real ~53).
- **Affected plans:** 017 (People collection), 014 (Step 4 re-run), 015 (phantom-Doctor hygiene check), 013/015 fairness evidence.
- **Disposition (2026-09-30, builder record on `plan/017w-import-people-scoping`):** fixed and re-run. Evidence (real April–June files, counts only): the phantom consultant-grade entries came from the CONTACT table's section attribution — `sectionHint` read only the singular "SPECIALIST" while the files label the section "SPECIALISTS", so that section fell back to the neighbouring "CONSULTANT" label (9 assistant consultants), and the May PDF shifts each label one grid column right, misassigning further residents; the PHC columns are empty and Units rows never reach People collection. Fix (parse.ts, one behavioural change): contact people take their own section's Grade — plural label accepted; one label on a row is a stacked header switching every pair, several labels bind k-th label to k-th pair. Failing-before tests added; included-Slot outcome proven byte-identical (455 Calls, same 38 holder identities; Slots/Units/7 Attachments identical). Post-fix real import: 43 Doctors (11 consultant, 10 assistant-consultant, 6 senior, 16 junior) — no phantom wrong-Grade imports; plan 014 Step 4 re-run, its counts table replaced (OR-Day 4/8/11 as observed; 20 s solves gone, 2.1–3.2 s "Best possible"). The original 014 table's OR-Day zeros were a reporting error — its own Strict-break counts (5/14/17) already included them.

## 15. Licence families outside §2 found in the transitive tree (planner record; owner review pending)

- **Date:** 2026-09-30
- **Question:** plan 015's licence inventory found transitive dependencies outside master §2's approved families: sax@1.6.1 (BlueOak-1.0.0), big-integer@1.6.52 + buffers@0.1.1 (public domain/Unlicense), pako@0.2.9 + pako@1.0.11 (MIT and Zlib) — all via exceljs/pdfmake, none imported by app code directly.
- **Answer:** routed to the product owner; per the standing directive (continue building, owner reviews at completion) the run proceeds with these recorded as PENDING exceptions in the 015 checklist — §2 is not loosened by the planner, and the owner's code review decides accept/replace. All four are permissive; replacing them means replacing exceljs/pdfmake wholesale (both accepted for their own licences), so the practical choice is accept-as-recorded.
- **Affected plans:** 015 (licence inventory), FINAL.md, the owner's completion review.

## 16. The owner hands the final review and the fixes to the reviewer (owner record)

- **Date:** 2026-10-01
- **Answer (owner, verbatim intent):** "If you find anything in the code, fix it by yourself and repair the next plan for it… work on the design more… make everything autonomous. It is your call, your decision."
- **Effect:** the reviewer (Claude) built plans 018 (the final review's 45 findings, in three parallel builder branches 018a/b/c, every diff reviewed before merge) and 019 (the design system), and took the decisions §17–§21 below.

## 17. G1: Safari publish backup (reviewer decision)

- **Evidence:** the reviewer's real-file journey (April xlsx + May/June PDFs → generate July → publish) ran in Playwright WebKit and Chromium. In both, the automatic backup downloaded and parsed to Revision 0, 155 Calls, Draft synced, no Pins. 018a also makes a failed or throwing backup visible and prevents a second publish.
- **Decision:** closed. One manual publish in the Safari app is optional confirmation for the owner, not a gate.

## 18. G2: offline first use (reviewer decision)

- **Decision:** fixed in 018c finding 17. The engine is warmed at app start, and a failed load resets so the next attempt retries. Two cases remain and are recorded in the checklist: going offline before warm-up finishes, and Cancel (which starts a fresh worker). No service worker was added.

## 19. G3: transitive licences outside §2 (reviewer decision)

- **Decision:** accepted: sax (BlueOak-1.0.0), big-integer and buffers (Unlicense / public domain), pako (MIT and Zlib). All are permissive, OSI- or FSF-recognised and free, and arrive only via exceljs and pdfmake, which are themselves approved. Replacing them would mean replacing those libraries. §2's list now reads as "MIT, Apache-2.0, BSD, ISC, MPL, or an equally permissive licence recorded here".
- **New:** lucide-react (ISC) for icons, added by plan 019.

## 20. Deviation 13: pdfmake's lazy chunk (reviewer decision)

- **Decision:** accepted. It loads only when the Scheduler exports a PDF. The app's first load stays small (main chunk about 0.38 MB). The build's >500 kB notice for the exceljs, pdfmake and PDF.js chunks is expected and is not silenced.

## 21. Engine changes for fairness, and G4 Attachments (reviewer decisions)

- **Engine:** allowed for 018c findings 6, 7 and 10 only:
  - Calls taken in an earlier Grade no longer count against the current one;
  - a Weekend Block across a month boundary is one weekend;
  - Opening Balance totals are not double-counted (new optional `MonthInput.openingTotalsThrough`).

  The validator's Strict cost still equals the optimiser's, and the engine tests grew from 41 to 52.
- **G4:** fixed by 018b findings 14 and 17. Each month's Units table covers its own month; same-pairing months merge; Units-table names that match no one can be mapped in the wizard. The real April–June import forms 13 Attachments with defaults (was 7) and 0 skips; the remainder are alias spellings the Scheduler can map.

---

# Phases 2 and 3 (planner: Astra; brief `plans/PHASE-2-BRIEF.md`)

Entries 22–26 are the owner questions of brief §3.3, asked together on 2026-10-01, before any phase 2 or 3 plan started.

## 22. Brand name (owner decision)

- **Date:** 2026-10-01
- **Question:** which product name, chosen from an eight-name shortlist with the planner's checks (brief §2.1)?
- **Answer:** **Evenrota.**
- **What was checked, and nothing else:**
  - **Domains:** DNS NS records for .com and .app. whois was not available on this machine. "Looks free" means no NS record, not that the name is unregistered.
  - **App Store:** Apple's iTunes Search API (`entity=software`).
  - **Web:** one web search per name.
  - **No trademark search was done.** A free search of WIPO's Global Brand Database is recommended before anything is spent on the name.
  - **Nothing was bought.**

| Name | .com | .app | App Store | Web |
|---|---|---|---|---|
| **Evenrota** (chosen) | no NS | no NS | 0 results | no clash found |
| Callsquare | parked | no NS | no exact match | a hobby open-source video-call repository |
| Fairwatch | parked | no NS | no exact match | no clash found |
| Evencall | for sale | no NS | no exact match | a VoIP company, now closed |
| Fairnight | registered | no NS | no exact match | no clash found |
| Wardwatch | for sale | no NS | no exact match | a hospital early-warning repository on GitHub |
| Gridfair | no NS | no NS | no exact match | — |
| Lampwatch | in use | no NS | no exact match | a website-monitoring service |

- **Rejected during the search:**
  - CalmRota: an existing rota product;
  - Rotawise: an existing doctor on-call scheduling application;
  - Nawbah (نوبة): in medical Arabic it reads as "seizure" or "attack";
  - Patchwork, Covera, Mosaiq, Owlet: existing healthcare brands;
  - Nightjar: the App Store match is a cannabis brand;
  - Shiftwell: an existing app for shift workers.
- **Rule for every plan:** "Rota" is also the domain noun (a Department's Rota) and stays. Only product-name uses change.
  - On the web, through one `PRODUCT_NAME` constant.
  - On Apple, through the bundle display name.
  - Internal identifiers never change, so stores and backups keep loading: the IndexedDB key and BroadcastChannel `rota:state`, the backup marker `app: 'rota'`, `rota-backup-*.json`, and the `@rota/*` packages.
- **Affected plans:** 202 and every phase 3 plan.

## 23. Apple Developer Program (owner decision)

- **Date:** 2026-10-01
- **Question:** join the paid programme ($99 a year) now, later, or not at all? TestFlight and the App Store need it; free provisioning only gives short-lived installs on the owner's own devices.
- **Answer:** **Later.** Everything up to simulator and own-device testing is planned to work with free provisioning. The owner joins before TestFlight or the App Store.
- **Affected plans:** 203–214. No plan may require a paid account, push entitlements or App Store Connect.

## 24. Minimum iOS and iPadOS version (owner decision)

- **Date:** 2026-10-01
- **Evidence:** Apple's documentation metadata gives `introducedAt 26.0` for Vision's `RecognizeDocumentsRequest` on iOS, iPadOS and Mac Catalyst. VisionKit's document camera dates from 13.0, and Foundation Models from 26.0.
  - iOS 26 runs on the iPhone 11 and SE (2nd generation) or newer.
  - iPadOS 26 runs on the iPad 8th generation, Air 3rd generation, mini 5th generation or newer.
  - iOS 27 supports the same devices.
- **Answer:** **iOS and iPadOS 26.0.** There is one code path, and scan import works everywhere. Only the iPhone XS/XR and the iPad 7th generation, which cannot run 26, are left out.
- **Affected plans:** 203 (spike targets) and 204 (deployment target), onwards.

## 25. Data location on Apple devices (owner decision)

- **Date:** 2026-10-01
- **Question:** may the app's local store be included in the user's own iCloud device backup? That is a device setting, not a server.
- **Answer:** **Yes, allow it.** The store lives in the app container and is not marked excluded from backup. Sync between devices stays an "online, later" feature (spec §10). The backup file (Files or the share sheet) remains the way to move a department between devices and to and from the web.
- **Affected plans:** 205, 211, 214 (the privacy check documents this).

## 26. Arabic timing (owner decision)

- **Date:** 2026-10-01
- **Answer:** **After the first Apple release.**
  - Every screen stays right-to-left-ready and is tested in a right-to-left layout.
  - Arabic translation and the Arabic PDF checks become their own follow-up plan after phase 3.
- **Affected plans:** 201 (type notes), 214 (the RTL check, not translation).

## 27. Xcode is a prerequisite of the phase 3 spike (STOP, owner action)

- **Date:** 2026-10-01
- **Observed:** this Mac had only the Command Line Tools (`xcode-select -p` gave `/Library/Developer/CommandLineTools`; `xcodebuild` was unavailable), so no simulator could run.
- **Answer:** the owner is installing Xcode from the Mac App Store.
- **Open:** plan 203 starts only when all of these hold:
  - `xcodebuild -version` works;
  - the licence is accepted (`sudo xcodebuild -license accept`, which only the owner can run);
  - an iOS 26 or later simulator runtime is installed.
- **Affected plans:** 203 onwards. Phase 2 (201–202) is not blocked.

## 28. Where builders and tests run (owner decision)

- **Date:** 2026-10-01
- **Owner's instruction:** "Use cloud agents for testing instead of my hardware."
- **Questions:** two steps cannot move to the cloud without breaking the real-data rule (master plan §2) or needing hardware the cloud lacks. How should they run?
  - the real-file gate and the full privacy scan, which need `~/Downloads` and the git-ignored name mapping;
  - the Apple simulators, which need macOS and Xcode.
- **Answers:**
  - **Short local runs.** Cloud builder agents do the building and every other check. Only the gate e real-file counts and the full dictionary `check:privacy` (worktree, `--ref` and `--history`) run on this Mac, briefly, during the planner's spot-check before each merge. Real files, the name mapping and real-derived outputs never leave this Mac.
  - **This Mac for Apple only.** The phase 3 spike and the Apple gates g–l run on this Mac, because only macOS runs Xcode simulators. Web work and web tests go to the cloud.
- **Baseline taken locally on `phase-2` before this instruction:** typecheck 0; engine 52/52, web 588/588; `lint:rtl` 0; build 0 (main chunk 378.40 kB); `check:privacy` 0 hits (347 files); `--history` 0 hits; e2e 104/104.
- **Affected:** `plans/EXECUTOR-PROMPT-P23.md` (gates e and f split between builder and planner), and every plan from 201.

## 29. A private GitHub remote for cloud builders (owner decision; replaces "never push" for `phase-2`)

- **Date:** 2026-10-01
- **Question:** cloud agents need the code on GitHub (the agent tool's "remote" mode ran on this Mac). Should the project change its "never push" rule?
- **Answer:** **Yes. Push to a private repository**, `FaisalPixels/evenrota`.
  - Only `phase-2` and the `plan/2NN-*` branches are pushed.
  - Not pushed: `main` and `legacy-local-first`, `phase-1`, and the tags.
  - Git-ignored files are never pushed: the real files, `dmc-gs.names.local.ts`, and `rota-backup-*.json`.
- **Before the first push:** `check:privacy -- --history` gave 0 hits over 331 commits, and `--ref phase-2` gave 0 hits. Author and committer metadata is the owner's own identity (exempt, DECISIONS §6).
- **Email setting:** GitHub first refused the push under the owner's email-privacy setting. The owner turned off "Block command line pushes that expose my email". History was not rewritten, so every quoted SHA stays valid.
- **Rule from now on:** before every push, the planner runs the full local `check:privacy -- --ref <branch>` and pushes only when it reports 0 hits. Nothing derived from the real files is ever committed.

## 29, update (2026-10-11): everything is on the private repository (owner decision)

- The owner asked for all the code to be on the private repository `FaisalPixels/evenrota` (checked: `PRIVATE`). This widens §29's scope: `main`, `phase-1`, every `plan/*` branch and the six tags (`legacy-local-first`, `phase-1.1`–`1.3`, `phase-1-complete`, `phase-2-complete`) are now pushed too.
- **Before the push:** `check:privacy -- --history` gave 0 hits over 640 commits reachable from every ref, stash and reflog entry.
- **Still never pushed:** the git-ignored files (the real DMC files, `dmc-gs.names.local.ts`, `rota-backup-*.json`, build output and `node_modules`), and the temporary `worktree-agent-*` and `claude/*` helper branches.
- **Rule from now on:** the planner pushes `phase-2` after every merge, so cloud agents test the current code, and pushes a `plan/*` branch when it is created or finished. Before every push, run `check:privacy -- --ref <branch>` and push only on 0 hits, as §29 requires.

## 27, update (2026-10-02): the Xcode prerequisite is met

- Xcode 27.0 (27A266a) is installed and its licence accepted.
- The iOS 27.0 Simulator runtime (24A434) is installed.
- The device types for iPhone SE (3rd generation), iPhone 17 Pro Max and the iPad Air are available.
- **Plan 203 is unblocked.**
- **Open for plan 204:** an iOS 26 runtime, to test at the minimum version (DECISIONS §24), is an extra download of about 8 GB.

## 30. Plan 201's STOP: the light `hard` red fails 4.5:1 on its own tint (planner decision)

- **Date:** 2026-10-02
- **Evidence:** the builder's new axe test (`plan/201-design-tokens`, commit `c2f76ce`), run on untouched code, flagged one `color-contrast` violation in light mode on each of three setup steps (`?step=people`, `residents`, `slots`).
  - It is the same element each time: the `danger` `Button` (`text-hard` on a `bg-hard/10` tint) in a table row. It measures 4.45:1 against the 4.5:1 required.
  - The other 10 screens show 0 violations, and so does dark mode everywhere.
  - Plan 019's "0 violations" came from a one-off run that missed these rows.
- **Decision:** change the light `--color-hard` from `#c1352a` to **`#b02f27`**. It is the same hue, slightly darker. Measured contrast:

  | Background | Before | After |
  |---|---|---|
  | 10% tint over white | 4.75 | 5.45 |
  | 10% tint over canvas | 4.37 | 5.02 |
  | 10% tint over `surface-2` (the worst case) | 4.01 | 4.61 |
  | white text on it (`on-hard`) | 5.51 | 6.40 |

  - It is fixed at the token rather than in the button, because any `hard`-tinted surface hits the same limit, and the token is shared with Apple.
  - The dark `hard` value is unchanged.
- **How:** plan 201 step 1 is amended. The fix lands first, and the token snapshot is taken after it.
- **Affected plans:** 201, and plan 019's token table, which now has a new light `hard` value.

## 31. The print colours in `index.css` (planner decision)

- **Date:** 2026-10-02
- **Question:** the builder noted that `index.css` print rules hold hex literals that plan 201 does not list: `#ffffff` and `#000000` at lines 176–177, `#ffffff` at 194 and `#d4d4d4` at 222.
- **Decision:** they become tokens too: `print.paper`, `print.ink` and `print.rule`, emitted as `--color-print-paper`, `--color-print-ink` and `--color-print-rule`, light only. After that, `index.css` holds no hex colour at all.
- **Affected plans:** 201.

## 32. WebKit in the cloud (owner decision)

- **Date:** 2026-10-02
- **Evidence:** the cloud sandbox's egress policy answers 403 for `cdn.playwright.dev`, so `npx playwright install webkit` fails. Chromium was pre-installed at `/opt/pw-browsers/chromium`.
- **Answer:** **allow the download in the cloud.** The owner adds the Playwright download hosts to the network allowlist of the "Default" cloud environment. Chromium and WebKit then both run in the cloud.
- **Until it works:** a builder that still cannot install WebKit reports it, runs Chromium, and the planner runs the WebKit e2e on this Mac before merging. A plan is never merged without WebKit.
- **Affected plans:** every web plan.

## 33. Plan 201's second STOP: an additive token-snapshot update (planner decision)

- **Date:** 2026-10-02
- **Evidence:** at step 4 (`plan/201-design-tokens`, commit `9bb8557`), `tokens.spec.ts` failed against the step 1 snapshot.
  - The cause is four new keys in each theme: `--color-backdrop` and `--color-print-{paper,ink,rule}`. Plan 201 step 4 and DECISIONS §31 asked for them, and Tailwind emits a theme variable once CSS uses it.
  - **0 existing values changed**, light or dark, `body` included.
  - The export definitions are byte-identical (19,612 bytes), and the main chunk is unchanged (378.40 kB).
- **Decision:** option A. Retake `token-snapshot.json` after step 4. The Done criterion is amended to: "every step 1 key keeps its value, and the only added keys are `--color-backdrop` and `--color-print-paper`, `--color-print-ink` and `--color-print-rule`".
- **Verification:** the planner diffs the old and new snapshots at spot-check, and accepts nothing beyond those four additions.
- **Affected plans:** 201.

## 34. Plan 201's third STOP: randomly coloured badges can fail 4.5:1 (planner decision)

- **Date:** 2026-10-02
- **Evidence:** the full e2e run at `473a5c4` failed axe once in light mode on Home: `color-contrast`, 1 target.
  - The builder reproduced it 1 time in 30. The target is the department card's initials badge (`HomePage.tsx:252-258`): white bold 14 px text on `oklch(0.55 0.11 h)`, where `h` is `doctorHue(dept.id)`, and the sample department gets a random id on every run.
  - A sweep of all 360 hues found 17 below 4.5:1 (hues 181–202, worst 4.47:1).
  - The defect is on `phase-2` today. The earlier axe passes drew safe hues.
- **Decision:** fix it inside plan 201 (option A). The scope is extended to `src/pages/HomePage.tsx`, `src/components/doctorColor.ts`, `src/components/OnCallToday.tsx`, `src/features/rota/RotaGrid.tsx` and their tests.
  1. **Tokens:** the lightness and chroma of every per-doctor or per-department `oklch()` colour move into `design/tokens.json`, under `identity` (for example `identity.badge` `{ l: 0.53, c: 0.11 }` and `identity.chip` `{ l: 0.64, c: 0.13 }`, values as each use requires). They are generated into `tokens.generated.ts`, and into `Tokens.swift` for Apple.
  2. **Badge:** `oklch(0.53 0.11 h)`. The builder's sweep gives a worst case of 4.84:1 for white text.
  3. **Every colour that carries text:** a vitest sweep of all 360 hues asserts at least 4.5:1 against the text colour actually used. This covers the Home badge, plus the rota grid chip and "On call today" if they carry text; if they don't, record why they are exempt. Decorative dots that carry no text and are `aria-hidden` are exempt from text contrast; say so in the test. Their lightness is fixed by the sweep, never by an e2e sample.
  4. **No test narrowing:** the e2e must not be made deterministic by pinning the department id to a safe hue. Its random sampling stays, and the 360-hue unit test is what guarantees the result.
- **Affected plans:** 201. The token snapshot is unaffected unless a CSS variable changes; any change must be additive or explained.

## 35. Phase 2 complete; plan 203 starts on this Mac with cmake (owner decisions)

- **Date:** 2026-10-02
- **Phase 2:** plans 201 and 202 are merged. `phase-2-complete` is tagged locally at the merge commit `1d1e435`; tags are not pushed (§29).
- **Question:** may the planner run `brew install cmake` (BSD-3-Clause, free) so that the spike's option C can compile HiGHS for iOS?
- **Answer:** **yes.** `cmake` 4.4.3 was installed with Homebrew.
- **Question:** start plan 203, which takes roughly 1–2 hours of local simulator work, now?
- **Answer:** **yes, start now.** Plan 203 runs as a local agent on this Mac (§28).
- **Affected plans:** 203.

## 36. ADR 0002: the Apple app architecture (owner decision)

- **Date:** 2026-10-02
- **Evidence:** plan 203's spike, as corrected by reviewer checkpoint 1 (`plans/reports/CHECKPOINT-203.md` §6).
  - A and B gave byte-identical Calls to the web on three simulators, for both seeds and for Arabic input. The reviewer reproduced this and mutation-tested it.
  - C *can* be identical, but only with a patched, flag-pinned HiGHS (`-ffp-contract=off`, plus the 32-bit hash behaviour of §37), a byte-exact Swift port of about 3,200 engine lines, and a permanent parity test.
- **Answer:** **option A.** Native SwiftUI screens, with the unchanged TypeScript engine (and the pure TypeScript modules the spike proved: `migrate()`, `parseRotaGrid`) running in a Web Worker inside a hidden WKWebView, served from `evenrota-core://`.
- **Affected plans:**
  - 203x corrects ADR 0002's text and marks it Accepted;
  - 204–214 are refreshed for A (`plans/README.md`).

## 37. The HiGHS duplicate-cut hash bug in WebAssembly (owner decision)

- **Date:** 2026-10-02
- **Evidence (reviewer, checkpoint 1, finding 1):**
  - `HighsCutPool::isDuplicate(size_t hash, …)` (HiGHS 1.15.1, `HighsCutPool.cpp:47`, `.h:103`) receives a 64-bit hash. On wasm32, `size_t` is 32 bits, so the hash is cut short and duplicate cuts are almost never detected.
  - Effect: the cut pool swells. In finding 2's Node measurements, seeded solves take 0.5–1.3 GB of wasm heap and 5–8.5 s, against 261 MB and 2.9 s unseeded. The native seed-1 soft stage peaks at 402 MB with the correct hash and 1,024 MB with the 32-bit cut emulated.
  - This affects the web app today, as well as the Apple app.
- **Answer:** **fix it, and report it.**
  1. **Plan 204a** builds our own HiGHS WebAssembly from the same tagged source with the one-line fix, and measures memory and time before and after (seeded and unseeded).
  2. The planner drafts an upstream bug report. **The owner approves the exact text before anything is posted.** Nothing has been sent.
- **Accepted effect:** for a given seed, the patched solver may return a different, equally good Rota, once. Stored Rotas, Revisions and backups are untouched. The engine's own tests (52) and the real-file gates must still pass, with Strict and Soft costs reported.
- **Affected plans:** 204a, then 204 onwards (the Apple core bundles the patched wasm), and the web app.

## 38. A real iPhone before plan 210 (owner decision)

- **Date:** 2026-10-02
- **Answer:** **yes.** The owner will connect a real iPhone, ideally the oldest model to be supported, to this Mac under free provisioning. Seeded memory and solve time are measured on hardware before plan 210 starts. The planner asks when it is needed.
- **Affected plans:** 204a (optional early measurement), 210 (gate).

## 39. Bundle identifier and the iOS 26 simulator (owner decisions)

- **Date:** 2026-10-02
- **Bundle identifier:** **`com.faisalpixels.evenrota`**. It is permanent: changing it later loses on-device data and App Store continuity. The display name is "Evenrota" (§22).
- **The iOS 26 simulator runtime:** **download it.** Every Apple test suite runs on iOS 26 (the minimum, §24) and on iOS 27. The planner started `xcodebuild -downloadPlatform iOS -buildVersion 26.0`.
- **Affected plans:** 204 onwards.

## 40. Plan 204a's STOP cleared on the owner's Mac (planner decision)

- **Date:** 2026-10-02
- **Evidence:** the cloud run hit `time-limit` on seed 6, on both builds alike. On the M4, every stage of seeds none and 1–10 is optimal on both builds; the worst stage takes 8.1 s against the 20 s limit.
- **The patch's effect:**
  - seeded peak heap: mean 910 → 727 MB, worst 1,299 → 892 MB;
  - unseeded 261 → 105 MB;
  - seeded time: mean 6.97 → 6.67 s;
  - unseeded time: 2.78 → 3.05 s;
  - Strict 0 and Soft 6000 everywhere.
- **Decision:** adopt (merged). This hardware's results are the reference for the merge gate. Slow-hardware timeouts are checkpoint 1's finding 3: plan 204 measures the worst seed on the simulators, and the real iPhone measures it before 210 (§38).
- **Open:** the upstream issue text waits for the owner's approval (§37).

## 41. The upstream HiGHS issue posted (owner approval)

- **Date:** 2026-10-02
- **Question:** post `plans/drafts/highs-cutpool-hash-issue.md` as a public issue on `ERGO-Code/HiGHS` from the owner's account?
- **Answer:** **post as written.** Posted with `gh issue create` (the title, and the body from "Version" to the end, without the draft banner): https://github.com/ERGO-Code/HiGHS/issues/3345.
- **Before posting:** a search of the repository's issues found no existing report. The body has no project data (`grep` for project terms found 0).
- **Affected:** none. A future HiGHS or highs-js release with the fix lets `@rota/highs-wasm` return to the upstream package (a later plan, after its own reproduction check).

## 42. Plan 204 merged; iPad on iOS 26.0; a landscape check carried into 205 (planner decisions)

- **Date:** 2026-10-02
- **The iPad Air 11-inch (M3)** is accepted for iOS 26.0 test runs. The M4 needs 26.3+, and 26.0 is the minimum (§24). There is no further runtime download.
- **Gate k** (airplane mode) is accepted as the no-network substitute on simulators (0 Internet sockets, scheme-only log), as for 203.
- **iPad landscape is not yet proven:** 204's landscape screenshots show about 720 px of black columns. Plan 205's first step must prove the landscape geometry with assertions (window wider than tall, cards inside the window) and fix the layout if needed. Recorded in `plans/reports/204.md`.

## 43. Plan 205 merged: two accepted simulator limits (planner decision)

- **Date:** 2026-10-02
- **The two-window UI test on the iPad Air (M4), iOS 27.0 simulator is skipped.** The simulator's `backboardd` aborts in Metal texture validation when a second scene opens (9 of 11 runs). It passes on the iPad Air (M3), iOS 26.0, and the store's conflict logic has unit tests on every device. **Recheck:** on a real iPad, or a later iOS 27 simulator, before the final checkpoint.
- **An intermittent accessibility audit on the debug engine-check screen** (iOS 27; it named an element that had vanished) stopped after the screen began sharing the app's single engine. The audit re-runs only when an element has vanished, and excuses nothing on its last run. Watched at checkpoint 2.
- **Step 0 (§42) is resolved:** iPad landscape is correct (window 1180×820 points; every card inside it). The black columns came from `app.screenshot()`. UI tests now use `XCUIScreen.main.screenshot()`.

## 44. Setup edits become shared pure operations (planner decision, following ADR 0002)

- **Date:** 2026-10-02
- **Evidence:** a survey of `apps/web/src/features/setup` and `import-doctors` (counts only).
  - The pure helpers (`departmentWithoutDoctor`, `callHours`, `dates`, `labels`, `openingBalance`, `import-doctors/model.ts`, `import/table.ts`, `names.ts`, `xlsxMerges.ts`, `state/factory.ts`, `engine/sample.ts`) already have no DOM dependency.
  - Most edit rules live inline in React components: `DoctorForm.save`, `SlotForm.save`, the opening-balance reducers, the import dialog's `confirm()`, unit removal, and Slot removal clearing `excludedSlotIds`.
  - New ids use `crypto.randomUUID()`. Key order follows each object spread.
- **Decision:** ADR 0002 chose A so that "the rules exist in one language". So:
  - **Plan 206w (web, cloud)** extracts every setup and doctor-import edit into pure TypeScript operations (`apps/web/src/features/setup/ops.ts`, `import-doctors/apply.ts`), taking an injectable id generator. The web components call them. Behaviour is unchanged, which the existing unit, component and e2e tests prove, plus new unit tests per operation.
  - **The Apple plans** (206 setup part 1 with doctor import; 206b setup part 2) call those operations through the core. Swift collects input and never rebuilds department JSON itself.
  - **Table reading:** `import/table.ts`'s readers run in the core from bytes plus a file name, after a smoke test that ExcelJS loads in the core worker.
- **Affected plans:** 206w (new), 206 and 206b (Apple), 207 onwards follow the same pattern.

## 45. Plan 206w's STOP: the bundle budget (planner decision)

- **Date:** 2026-10-02
- **Evidence:** the main chunk is 379.13 → 382.39 kB (+3.26 kB raw, +0.67 kB gzip); the selectors chunk +1.11 kB (the sample department moved there). By source map: `ops.ts` +9.9 kB, `apply.ts` +0.6 kB, components −6.4 kB, `sample.ts` moved.
- **Decision:** **accept.** The ±2 kB budget in plan 206w was the planner's own estimate. The growth is the structural cost of operations that both the web and the Apple core call (§44), and it is small at gzip. No lazy-route change: that would change behaviour.
- **Follow-up:** plan 206x fixes the two pre-existing defects 206w found (the UTC "today" for the current Attachment; case-variant duplicate Units on import).

## 46. Plan 206x's STOP: the Unit-name key (planner decision; the planner's plan was wrong)

- **Date:** 2026-10-02
- **Evidence (builder):** plan 206x step 2 told the builder to group new Unit names by `nameKey`. `nameKey` keeps letters only: "Unit 1" and "Unit 2" both become `unit`, and so do "وحدة ١" and "وحدة ٢". An import listing both would make one Unit and merge their doctors, which is silent data loss. The repository already rejects `nameKey` for Slots for this reason (`import/rota/apply.ts:149`).
- **Decision:** use the builder's validated key:

  `unitNameKey(name) = asciiDigits(name).trim().replace(/\s+/g, ' ').toLowerCase()`

  It ignores spacing, case and digit form, and keeps digits and punctuation.
  1. New Units in `applyDoctorImport` group by `unitNameKey`.
  2. **Widened on purpose:** the doctor import's matching of *existing* Units (`buildRows`, today `toLowerCase()`) uses the same key, so "UNIT  old" matches "Unit Old". Both paths then agree.
  3. **Not widened:** Unit matching in rota import (`import/rota/apply.ts:174`). It is left for plan 207, where real files gate it.

  Tests: the plan's three "Unit New" spellings make one Unit; "Unit 1"/"Unit 2" stay two; "وحدة ١"/"وحدة ۱" make one and "وحدة ٢" stays separate; "UNIT  old" matches the existing "Unit Old"; and the 206w pinned test is replaced.
- **Affected plans:** 206x (resumed), 206 (the Apple parity goldens follow), 207 (R2 implementation recorded in §74).

## 47. Time-limit parity risk is a checkpoint-2 gate (plan 206e; owner gate, no code change now)

- **Date:** 2026-10-11
- **Risk:** the engine's seeded `generate` must reach `optimal` in every stage for the DMC-sized fixture on a real iPhone, or the stage time limit (default 20 s per stage) or the solving approach must be revisited before plan 210. A seeded generate on a real iPhone that falls back to `time-limit` (or worse, `failed`) would break web/Apple parity of Calls (ADR 0002).
- **Gate:** at checkpoint 2, run a seeded generate on a real iPhone over the DMC-sized fixture and require `optimal` in all three stages. If it is not optimal, revisit the time limit or the approach before plan 210.
- **Affected plans:** 206e (records it), 210, checkpoint 2.

## 48. Plan 206d: the empty-Slot badge's text colour, and gate d's replacement bundle budget (planner plan)

- **Date:** 2026-10-11
- **Step 1 — the empty-Slot badge.** `OnCallToday`'s empty badge drew its "?" with the identity avatar's text colour (white) on `--color-hard`: 6.40:1 in light but 2.72:1 in dark, below WCAG 2.1 AA's 4.5:1. axe never saw it from two directions: no e2e rota covered "today", and — found while closing that gap — axe's color-contrast rule runs with `ignoreUnicode: true`, so text whose only content is "?" is reported as unreviewable (incomplete), never a violation.
- **Decision (step 1):** the badge uses the existing `on-hard` token pair, the one the destructive Buttons already use for text on a hard ground: 6.40:1 light, 6.78:1 dark. No token change. The coverage blind spot is closed by `apps/web/e2e/today.spec.ts`: the clock is fixed to a date inside the seeded rota (Playwright `clock.setFixedTime`, timers running), the sample month is generated, one Slot is cleared, and Home is axe-scanned in light and dark in Chromium; because axe cannot judge the "?" itself, the spec also asserts the badge's rendered pair in each scheme (pinned 6.40 / 6.78). The 360-hue identity sweep (`identityContrast.test.ts`) is untouched.
- **Decision (step 4):** plan 206w's ±2 kB budget was accepted as broken (§45) and no limit replaced it. Gate d of `plans/EXECUTOR-PROMPT-P23.md` now reads: main chunk growth over 5 kB gzip, or any new chunk over 50 kB gzip, is a STOP to the planner; record raw and gzip sizes. **Baseline (2026-10-11, `plan/206d-docs-contrast`):** main chunk 382.47 kB raw / 107.12 kB gzip; `selectors` 175.75 / 56.24; CSS 46.38 / 9.20. The other large chunks are the pre-existing lazy vendor chunks (pdfmake 971.35 / 346.20, exceljs 929.56 / 256.44, pdfjsBrowser 431.81 / 129.59, the two Droid Naskh faces 284.78 / 149.49 and 292.43 / 155.42, jszip 95.96 / 28.50), loaded only on their features.
- **Affected plans:** 206 (its status row), and every plan that grows the main chunk or adds one.

## 49. Rota import reading rules fixed after the 2026-10-11 review (planner record, from plan 206i)

- **Date:** 2026-10-11
- The review found nine defects in the rota import and export; the fixes are recorded here where they settle a reading rule the app now guarantees.
- **Marker cells (finding 1).** A cell under a Slot column is read as **empty**, never as a Doctor, when — after `cleanName` and `asciiDigits` — it is:
  - empty, or only punctuation or dashes (`-`, `–`, `—`, `/`, `?`, `.`, `x`, `X`);
  - one of `off`, `n/a`, `na`, `nil`, `none`, `tbd`, `tba`, `vacant`, `empty`, `leave`, `holiday`, `standby` (case-insensitive), or the Arabic **"لا يوجد"**;
  - fewer than two letters (`\p{L}`), which covers digit runs in either Arabic digit family.
  Every such cell is counted in one warning per file, naming up to five distinct tokens. A cell that is neither a marker nor a name (a stray note) is kept for review and flagged with the Check badge — nothing is silently dropped.
- **Units header (finding 2).** The Units table is found in either of two ways: the plan 007 shape (a "Unit(s)" column with "Consultant" after it) or — new — the **"Units distribution" label in any column**, whose next non-blank row is the header *whatever its words*. The header's columns are mapped to roles by `nameKey` against the importing department's Grade names first (non-resident Grades take the consultant role, the second one the assistant role; resident Grades take the senior/junior roles), falling back to plan 007's regex vocabulary. A label with no readable header after it warns: "A Units table was found but its columns could not be matched; Units and Attachments were not imported." Our own Excel export therefore round-trips whatever the department calls its Units ("Team") and its consultant Grade ("Attending").
- **Two-month sheets (finding 4).** When every row outside a sheet's majority month falls in **one other month with at least seven dated rows**, that minority month is split into a second parsed month that goes through the same per-month review and duplicate-month check. Anything less stays spill, and the spill warning now names the months and counts ("3 rows outside 2026-04 were ignored (2026-05: 3).").
- **Note for the owner (not changed by 206i):** fairness `balanceGaps` reports **1-vs-0 across a two-Slot group as even**, because a group only counts as uneven when a Slot is *more than 0.5 from the mean* (`apps/web/src/features/fairness/bands.ts`, the `uneven` line). A doctor with one Junior Ward Call and no Junior ER Call therefore shows no balance gap. Plan 013 is the reference for any change; 206i leaves it as designed.
- **Affected plans:** 206i (implemented), 207 (implemented: §74 records R2 adopting §46's key for rota import, and the Apple parity goldens prove the reading rules through the core), the Apple parity plans (207+) inherit the same reading rules through the core.

## 50. Web review fixes: settled policies and two deferrals (planner record, from plan 206y)

- **Date:** 2026-10-11
- The 2026-10-11 read-only review of every web file found the defects plan 206y fixes. Three fixes settle a rule the app now guarantees; two findings are deferred on purpose and recorded here so they are not lost.
- **(i) Removing a Slot (206y step 4).** Removing a Slot strips its Calls from every month's **Draft and Pins**, and never rewrites published **Revisions or history** — they are the record. Every reader of a Call whose `slotId` no longer exists tolerates it: the engine input (month input and history) and fairness ignore such Calls, and read-only history views show them as "Removed Slot" (`publish.removedSlot`). A dangling Call is therefore never a crash and never silently edits a published Revision.
- **(ii) One generation job at a time, across all months (206y step 11).** The engine runs one solve at a time, and `cancel()` stops every pending request, so cancelling in one month killed another month's Generate. The web now allows **one generation job at a time across all months**: while any job runs, Generate, "Another version" and partial regeneration in other months are disabled, with a short note naming the month being generated (a link to it). Cancel then only ever cancels that one job.
- **(iii) `pendingKinds` on `MonthRecord` (206y step 13).** Swap and Cover labels are session change kinds that were lost on reload. They persist as an optional `pendingKinds?: Record<string, 'swap' | 'cover'>` keyed `${date}|${slotId}`, cleared by `publish()` and "Discard changes". `migrate()` keeps the field only when it is a valid object and omits it when empty, so a record without changes serialises exactly as before. It is an optional field with **no schema version bump**: an older reader simply drops it.
- **(iv) Deferred — template Slot names come from `t()` inside `ops.ts`.** The shared pure operations build template Slots with names from the i18n `t()`. They are data, and must become locale-free constants before the Arabic plan (§26). Not changed by 206y.
- **(v) Deferred — restoring a backup can be refused by a two-tab race (`SettingsPage.tsx` ~115).** The restore path re-checks the storage conflict flag in a narrow window, so a second tab saving at that instant can refuse an otherwise valid restore. The window is narrow; not changed by 206y.
- **Affected plans:** 206y (implemented), 207+ (the Arabic plan must do (iv) first), the Apple parity plans inherit (i)–(iii) through the shared state and core.

## 51. The inputs operations: the injected validator, `now` in deps, and two approval/Holiday rules (planner record, from plan 209w)

- **Date:** 2026-10-11
- Plan 209w extracted every monthly-inputs edit into pure operations (`apps/web/src/features/inputs/ops.ts`, the 206w pattern applied to the inputs), as plan 209's R1 contract. Three of its outcomes settle rules both apps now guarantee.
- **(i) The unfillable check takes its validator as a parameter.** `dayOffUnfillable(record, month, request, validate)` builds the two `calls: []` inputs (`buildDayOffValidateInputs`), awaits `validate` on each, and compares the results with `newlyUnfillableSlots`. The web passes the engine client's `validate`; the Apple core and Node pass `validateRota`. One definition of "would approving this leave a Slot unfillable?", three callers; `monthInput`'s construction rules are never rebuilt client-side (§44).
- **(ii) `deps` grows a `now` member.** The inputs' `InputsOpDeps` is `{ newId(), now(), today() }`: `newId` for record ids, `now` for the ISO instant a Day-off Request stores as `createdAt` (an instant by design — never a local date), `today` for the local calendar date (countdowns, deadline gates). Nothing in the operations reads a clock itself; callers and tests inject all three. The Apple core's `Deps` mirrors this shape (plan 209 step 2).
- **(iii) A Day-off approval re-checks the cap at the moment it writes.** The cap was checked only before the asynchronous unfillable check, so a second approval landing while the check ran could take a doctor over the cap. The final approval update — straight save and "Approve anyway" alike — re-runs `canApprove` against the record it is writing, and aborts with the cap message, changing nothing (209w's first named edge case, from the 206y spot-check).
- **(iv) A deleted Holiday is never edited through an identical twin.** A Holiday edit resolves by its list index while that index still holds the row as it was when Edit was pressed; when the index moved, the edit falls back to the row's identity (name and start) only if the rows *before* the index changed — the list really shifted. When they did not, the edited row was deleted, and it stays deleted; the fallback no longer lands the edit on an identical twin that remains (209w's second named edge case). The form therefore carries the rows before the index, as they were when Edit was pressed.
- **Affected plans:** 209w (implemented), 209 (its step 2 kinds and step 3 screens call these operations; `now` joins the core's `Deps`), the Arabic plan inherits (§26) the same operations.

## 52. Plan 206 merged: iPad-simulator audit sampling and one pixel-verified false positive (planner decision)

- **Date:** 2026-10-11
- **iPad simulators (iPad Air M3, iOS 26.0; M4, iOS 27.0).** The accessibility audit reports contrast, clipping and "potentially inaccessible text" issues on content that passes on both iPhones, with every colour pair measured at 5.6–16:1. The failures follow sampling positions (glass and blur bands, sheet edges, the home-indicator band), not content. **Decision:** on iPad *simulators only*, `auditScreen` runs the audit inside a non-strict `XCTExpectFailure`, so the issues are still printed and the walk continues to its last assertion. iPhones and real iPads stay strict.
- **Planner finding that shaped this:** the UI tests set `continueAfterFailure = false`, so in round 1 every iPad walk stopped at its first audit and the rest of the walk never ran on iPad. Round 2 proved every walk now reaches its final assertion on both iPads.
- **One false positive on iPhone:** a contrast issue on the static text labelled exactly "Grade" (the import columns stage, dark mode, AX5, iPhone 17 Pro Max). The planner checked the failure screenshot: near-white on dark, and in the scrolled view the label sits under the navigation bar's blur. It is matched by that label **and** the contrast type only, outside the measured-chrome excuses, as a non-strict expected failure. Every other issue stays strict. It applies wherever a label reads "Grade"; if that ever hides a real issue, narrow it to the screen.
- **A real bug found the same way:** at AX5 a column picker's "— not read —" wrapped to three lines and overran its label. Fixed in the shared `SetupPicker`, which grows with its wrapped value; a geometry assertion, which failed before the fix, now guards every column picker.
- **Off-viewport excuse** narrowed to elements that do not intersect the window at all.
- **Recheck:** on a real iPad and a later simulator runtime at checkpoint 2, together with §43's two-window check.
- **Affected plans:** 206 (merged), every later Apple plan's gate j.

## 53. The seven-day mark (owner decision, 2026-10-11)

- **The mark.** The Evenrota mark is **the seven days of the week around "today"**: seven pieces of a rounded square ring around a square centre, with the **top-right position left open**. It supersedes plan 202's month grid with one lit cell everywhere the generator draws it: the favicon and `design/brand/mark.svg`, the three app-icon variants, the two Icon Composer layers, the lockup's mark and the 180 px apple-touch-icon. The owner chose the geometry from round 4 of the icon explorations (`icon-open1-*`) and variant B's colours.
- **The gap.** The ring has the eight positions of a rounded square (outer edge 4..28, thickness 4.4, gaps 2.4), numbered clockwise from the top; **position 1, the top-right, is the open one** — the empty place is part of the mark.
- **The colours.** Light: `accent` background, `mark-ring` light (`#8fe3d1`, a new token) and a white centre. Dark: `on-accent`'s dark value (`#052520`) background, `mark-ring`'s dark value (`#3cc7ae`, = `accent.dark`) and the same white centre. Tinted: the greyscale ramp iOS expects — `#9a9a9a` ring, white centre, on transparent. The centre is white in every appearance: "today" is the lit square.
- **Left open by plan 202b round 1 (see `plans/reports/202b.md`):** the in-app `Logo.tsx` still draws the month grid — bringing it to the seven-day geometry needs an owner-visible colour mapping the plan did not specify — and the privacy scan's `--ref`/`--history` binary policy assumes committed icon bytes never change, so the superseded month-grid icon blobs fail it; both need a planner decision. **Both were decided the same day, in round 2 — the two bullets below.**
- **Round 2 decision 1 — the in-app mark.** `Logo.tsx` draws the seven-day mark, same geometry as `design/brand/mark.svg`, its colours through three brand tokens: `mark-tile` (light `#0a6c5d`, dark `#052520`), `mark-ring` (light `#8fe3d1`, dark `#3cc7ae`) and `mark-centre` (white in both). The favicon and the Logo use the same values per scheme; `onDark` (the sidebar, dark in both schemes) always uses the DARK values. Every piece meets WCAG 1.4.11's 3:1 against the tile in both schemes (pinned by `markContrast.test.ts`).
- **Round 2 decision 2 — the privacy scan's history policy.** A PNG blob found by `--ref`/`--history` is skippable when its sha256 appears in **any committed version** of the icon checksum records (`ICON_CHECKSUM_FILES`), not only the current one: generated icon bytes legitimately change when the mark changes, and the CHECKSUMS.txt is rewritten with them. PNGs only; the font and HiGHS WebAssembly policies are unchanged (their bytes must never change), and a PNG recorded in no version still fails closed.
- **Affected plans:** 202b (implemented), plan 204 (consumes the new appiconset, layers and colour sets).

## 54. The owner's loop mark (owner decision, 2026-10-12)

- **The mark.** The Evenrota mark is the owner's own image, supplied 2026-10-12 after they rejected the seven-day mark (§53) and every later exploration round: **a symmetric rounded-square loop of six white pieces around a mint square centre**. It supersedes §53's mark everywhere the generator draws it: the favicon and `design/brand/mark.svg`, the three app-icon variants, the two Icon Composer layers, the lockup's mark, the 180 px apple-touch-icon, and the in-app `Logo.tsx`. The 202b pattern was followed exactly (same outputs, same tests, same gates).
- **The geometry.** Measured from the owner's 1254 px image by the planner and rebuilt as flat geometry (`.claude/worktrees/_icon-explorations/2026-10-12-owner/build.cjs`, outside git); the generator ports `rounded()` and its source-pixel numbers exactly, converting with K = 32/1254 about the centre. Four corner pieces and two side bars, with a vertical gap at the top and bottom centres and a horizontal gap on each side level with the centre's edges; the mint centre is a rounded square. Plan 202b's 0.84 margin group is gone: the measured outer edge (5.627..26.373 of the 32-unit canvas) already carries the owner's margin. The generated mark groups are byte-identical to the reference SVGs, and the renders match `loop-{light,dark,tinted}-1024.png` byte for byte on the reference framing (the products keep their own tile framing, as in 202b).
- **The colours: roles swapped, tokens kept.** Light: `#0a6c5d` tile, **white ring** (`mark-ring`), **mint centre** (`mark-centre`, `#8fe3d1`). Dark: `#052520` tile, white ring, `#3cc7ae` centre. Tinted: transparent tile, white ring, iOS's `#9a9a9a` centre. The three tokens keep their names and the app/icon agreement from §53 round 2; only their roles changed — `mark-ring` is now white in both schemes, `mark-centre` the mint. Every piece still clears WCAG 1.4.11's 3:1 against the tile in both schemes (ring 6.33 / 16.25, centre 4.24 / 7.72, pinned by `markContrast.test.ts`).
- **The owner's sampled colours were not adopted.** The owner's image samples `#076d6e` (tile), `#f3faf7` (ring) and `#86e8c5` (centre) — a slightly bluer teal, an off-white ring and a brighter mint. The planner kept the existing brand tokens instead: they look nearly identical, keep the app and the icon one brand, and are already contrast-checked.
- **The gaps at 16 px.** At favicon size the 0.7-unit gaps close up and the loop reads as a solid ring around the mint centre. **Accepted**: the geometry is not widened at any size; the three-tone value separation (teal / white / mint) carries legibility.

## 55. Slot staffing counts: engine checkpoint and coordinated app rollout (binding planner decisions, 2026-10-12)

- **Source:** plan 215's binding planner decisions of 2026-10-12; builder record, no new owner choice.
- **215a:** engine only. Positive day-type counts default to one, zero is refused, and Holiday fallback mirrors hours even on a weekday. Each doctor retains an individual Call and one Call per date. Partial Pins leave residual places; Grade order is alternatives, not quotas.
- **Fairness and Blocks:** retain equal Calls per Slot in Balance Groups; demand-proportional balance belongs to plan 221. Membership equality and each holder's rest rules remain; variable team sizes can require membership breaks or shortages. Count-one complete-result/validation/LP bytes and Apple canonical references are frozen.
- **215b:** separate builder run after 215a merges, with refreshed scope against merged 206b. All app list consumers and both schema readers move together to schema 3. Apple Slot forms preserve count and get count-save parity; Opening Balance uses shared list operations. Plans 207/209/210 remain unbuilt.
- **Settled app policies for that later run:** multi-holder PDF pagination accepted, count-one layout unchanged; spaced slash/newline lists with explicit single-name/list review for ambiguity. No app consumer or schema changed in 215a.
- **Affected plans:** 215a, refreshed 215b, 207, 209, 210; no branding change or overwrite of sections 53/54.

## 56. Plan 216a formulation STOP resolved by rulings E and F (planner, 2026-10-12)

- **Checkpoint:** assigned `plan/216a-shift-duty-engine`, BASE `9ea8548fb57070d69c8d3964f8a0e15cc1963047`. Step 1 freezes complete default-off output/validation/LP bytes; no production rule or UI changed.
- **Original night-recovery evidence (resolved below):** Contract 1 says rest after the end of every night run; Contract 4 prescribes a pure pair predicate exempting only next-date nights, with no change to `addPairRules`. Four 20:00+12 h nights on 1–4 March produce 36 h rest for pairs 1→3 and 2→4. That predicate charges recovery inside the continuing run. Whether night 2 is assigned changes whether night 1 is a run end; a predicate receiving only nights 1 and 3 cannot distinguish the two schedules. Planner must authorise run-end-conditioned model/validator/explanation scope or revise the intended semantics.
- **Original free-date evidence (resolved below):** binding ruling A excludes Post-call dates from days off. Four consecutive nights occupy the union of 1–5 March, leaving 6 and 7 free. Adding duty-date and Post-call-date contributions counts eight rather than five, falsely overflowing the each-7 cap by two. Keeping only duty-date membership instead misses the ruling's protected dates. Contract 4's prescribed additive class-window row cannot represent this union; planner must authorise occupied-date indicators (or another exact union formulation) and their validator/parity proof.
- **Round-1 disposition:** both issues were routed to the planner without inventing owner semantics. Rulings E and F below resolve them; 216b has not started.

- **Resolved by E (planner, 2026-10-12):** only a run-ending night starts recovery. For each conflicting candidate pair use `x_a + x_b - N_{d+1} <= 1 + s`, one unit per pair, no run-end indicators. Fixed/history next-date nights fold into constants. Validator checks absence of a next-date overnight Call and names the run's last night. This replaces Contract 4's pure-pair requirement for recovery only.
- **Resolved by F (planner, 2026-10-12):** when dayOffPer7 is on, continuous occupied-date variables in [0,1] separately dominate Calls on d and overnight Calls on d-1. Sliding sums use caps 6/7 and 24/28, with priced overflow. Validator counts the union; other run caps keep additive Call windows. Tests prove optimum-cost parity and both original counterexamples. No formulation question remains open.


## 57. Plan 216a Step-2 snapshot scope STOP resolved by ruling H (planner, 2026-10-12)

- **Round-2 checkpoint:** resumed at `6f9afd0` on `plan/216a-shift-duty-engine`. Section 56 is resolved by the supplied planner rulings E and F. Step 2 adds the eight catalogue/types/default-off objects and Slot classification/gap helpers; enforcement has not started.
- **Named gate conflict:** Step 2 says the only expected web failure is RulesStep's row-maintenance test. Actual full run: engine 82/82, web 886/909; 1 expected RulesStep failure plus 22 JSON-snapshot test failures in setup and inputs characterisation. These snapshots pin the complete record; adding the required eight off-default objects changes their bytes. Independently parsed every failing expected/received record: removing just those eight entries makes all 22 records exactly equal. No existing field changed.
- **Affected fixtures:** `apps/web/src/features/setup/__snapshots__/ops.characterisation.test.tsx.snap` and `apps/web/src/features/inputs/__snapshots__/ops.characterisation.test.tsx.snap` are outside the exact 216a test/fixture scope. Node Apple checks also name `setup-goldens.json` (covered by ruling B) and 10 backup goldens (not covered by B; backup regeneration is allocated to 216b). No fixture was regenerated.
- **Round-2 requested resolution (historical, now resolved by H):** authorise narrow snapshot/backup-golden refreshes reflecting only the required eight off-default entries, retaining all original assertions and existing data, or prescribe an alternative representation consistent with the defaultRuleSettings contract. Do not hide fields, strip them in production, skip tests or regenerate either frozen engine golden. At the round-2 handoff the asynchronous scope question was pending; ruling H now supplies the authorization.
- **Default path remains intact:** both frozen complete-result/validation/LP goldens replay with `--check`, all solver stages optimal; the three Apple engine reference checks inside each replay pass. Typecheck passes. This is a scope/named-gate STOP, not an E/F formulation objection or solver overrun.

- **Resolved by ruling H (binding, 2026-10-12):** regenerate exactly the two web characterisation `.snap` files, the one stale setup golden with `npx tsx apple/scripts/make-setup-goldens.mts`, and the ten stale backup goldens with normal regeneration. Removing the eight added off-default rule keys from every parsed regenerated record must reproduce its old content exactly. Commit the proof in the report and regeneration separately. Frozen engine goldens and three Apple engine references are replay-only.
- **Compatibility ruling H:** no schema bump. Every engine/UI read of the eight rules and optional Slot overrides is tolerant; absent means the off default. Prove missing-key frozen-byte generation/validation, old v1/v2 web parse/migrate generation, Off rows and a single-key shared `patchRule` write. A direct-read mutation must fail the missing-key byte test. Mechanical fixture blocker resolved; only a new semantic conflict warrants STOP.


## 58. Plan 216a reverse day-off acceptance resolved (planner, 2026-10-12; user confirmation, 2026-10-13)

- Rulings E/F/H and the mechanical fixture blocker are resolved and implemented. Steps 2–6 and the feasible Step-7 scenarios are built. The original required-case sentence still asks for “a rota with no 7-day run but 25 worked days in 28” that breaks `average-28` but not `each-7`.
- Under the binding each-7 contract, every sliding 7-date window has a free date. Partition any 28-date window into four disjoint 7-date windows: there must be at least four distinct free dates, so at most 24 occupied dates. Twenty-five worked dates alone already occupy at least 25 dates; Post-call recovery can only increase occupancy. The requested case is impossible.
- Independent enumeration of all `C(28,3) = 3276` placements of three free dates (25 worked) found **0** satisfying all 22 sliding each-7 windows. The valid reverse direction (average-28 passes, each-7 fails) is implemented and passing. No rule semantics or expected values were weakened.
- A narrow asynchronous planner question requested replacing only this impossible case with the implication proof (`each-7` implies `average-28`) while retaining the valid distinguishing example. At the round-3 handoff no answer had arrived; no authorization was inferred from the preselected option or elapsed time.
- **Historical requested ruling (now resolved below):** authorize that acceptance correction, or prescribe a different meaning for one mode. This is a genuine semantic acceptance conflict outside ruling H, not a mechanical snapshot STOP. Keep existing Hard/Strict/Soft semantics and the occupied-date union. The round-3 report recorded completed engine/UI work but stayed STOPPED until the planner resolved the acceptance contract.

**Resolved (planner, 2026-10-12).** The builder is right: `each-7` implies `average-28`. Four disjoint 7-date windows inside any 28 dates each need a free date, so at most 24 dates are occupied. The "25 worked dates passes each-7" case is struck from the plan. The required distinction is the valid direction alone, already tested: a rota with 7 consecutive worked days inside 24-in-28 breaks `each-7` but not `average-28`. 216a is accepted as COMPLETE.


**User confirmation (2026-10-13):** “Use implication proof”. An executable proof in `runs.test.ts` inspects the shared engine windows at all four sliding 28-date offsets within March: each is covered exactly once by four disjoint 7-date occupied-union windows, and their upper bounds sum to `4 × 6 = 24`, the average-28 bound. The argument holds for any occupied-date union, not just an enumerated assignment. The valid average-28-passes/each-7-fails example remains unchanged. No active STOP remains.

## 59. Shift codes and month-wide Slot Preferences (217a builder record)

- **Date:** 2026-10-12
- **Question:** How does the 217a engine/codec checkpoint implement the planner's settled 217 rulings?
- **Answer:** Implement Planner decisions 1-5 and S/T/U exactly. Codes are optional department identity, never duty semantics; want/avoid Slot requests are month-wide under Preferences. Conventions are file-scoped in the pure codec, with blanks unknown on every new file. Remembered conventions will live on app DepartmentRecord in 217b. Spaced slash/newline split by default; plus/comma require an explicit reviewed opt-in; unspaced D/N stays intact. 215b's list module is not yet present at this BASE, so the sibling code splitter implements precisely that authorised transport grammar; 217b can reuse the merged list module without changing these semantics.
- 217a starts after merged 216a, changes no schema and exposes no new app controls. The builder uses the owner-assigned branch plan/217a-shift-codes-engine at 3fec6f0. 217b requires 215b and 216b, takes the next free schema at its start (S), adds the reviewed Preset codes and coordinated Apple/web migration.
- **Affected plans:** 217a, 217b. No new product choice or STOP.

## 60. Plan 218 duty hours: contracted fraction, department session lengths and the session-accrual ruling (binding on 218a/218b, 2026-10-12)

- **`contractedFraction`, not contracted hours.** One optional field on `Doctor`, a fraction in (0, 1]; absent means 1.0 (full-time) and an explicit 1 takes the identical numerical path. Full-time hours already live in the department's session lengths and Call Hours; a second absolute-hours field per doctor would let two "full-time" numbers disagree. The fraction scales fair shares (workload), never demand and never pay (capability items 7 and 23).
- **Session lengths are department-level.** `Department.sessionHours?: { orDay?, opdAm?, opdPm?, academicDay? }`, hours, decimals allowed. An absent kind is 0 h — no hidden default. Presets stay silent (planner note 1 accepted as recommended, ruling G4); no low-FTE warning, no Academic-length derivation, no leave-proof flag, no hours in compare or export.
- **Sessions do not accrue on Leave, an approved Day-off Request or a Holiday** (planner ruling G1, 2026-10-12, overruling the draft's leave-proof default). Hours that were not worked must never create a `weeklyHours` break; OR and OPD do not run on a Holiday.
- **One per-date duty-hours helper** feeds `weeklyHours` and 216a's `rollingHours` in both the optimiser and the validator (ruling G3), with Strict parity and unchanged limit arithmetic. With no session lengths configured and every fraction absent, complete results, validation and LP bytes are unchanged.
- **FTE multiplies the availability weights** where the reduced-limit factor already applies, for all three measures; prior counts, the Opening Balance "larger of the two, never their sum", earlier weekends, time in Grade and `expectedCalls`/`expectedWeekends` demand are untouched. Fairness rows gain `hours`/`targetHours` only once a department configures session lengths; rows without them are legacy.
- **Schema number is taken at build time** in 218b, as one incremental `migrate()` step, per ruling G5 (following plan 217's ruling S); the draft's fixed "schema 5" is superseded.

## 61. Plan 215b builder STOP: multi-holder PDF edge attribution (2026-10-12)

- **Status:** historical round-1 builder finding; resolved by authorised P1 in the round-2 ruling below. Not a new owner policy or permission to merge.
- **Evidence:** `apps/web/src/features/export/pdf-layout.test.ts` generates an eight-Slot May table with full wrapped names, alternating three/single holders, repeated headers and uniform date-row heights, then reads the bytes through real pdf.js and the existing parser. It retains 31 date rows but creates a fragment Doctor `Featherstone` and drops name lines at page edges. The failure remains committed.
- **Cause:** `apps/web/src/import/rota/pdfGrid.ts:258` caps the first/last date-row reach to `ROW_REACH * h` (2.5 times median glyph height). Uniform row centres fix interior attribution; they cannot expand this edge cap for tall teams. Several pages report three unplaced text items; one reports fourteen. Shortening/truncating names or loosening the test is refused.
- **Proposed refreshed scope:** authorise `apps/web/src/import/rota/pdfGrid.ts` plus its existing tests to derive edge reach from actual date-row spacing/table geometry, with regression proofs that off-table notes remain excluded, legacy wrapped-name reconstruction/count-one outputs stay unchanged, and all-holder PDF round trips are exact across continuation pages. This file is absent from 215b's allowed source-edit table, so the builder stops instead of silently broadening scope.
- **Next run:** resume WIP step 5 only after the planner settles that scope; then finish Apple staffing/reference/preservation tests, text-only 207/209/210 contracts, locked Apple matrix, browser journey/axe, TZ checks, mutations and final audit. No 209 code was touched.


### Section 61, round 2 planner rulings (2026-10-12)

P1 authorises `pdfGrid.ts` and its tests in 215b. Edge reach follows actual date-row spacing/table geometry, with an immutable BASE count-one export/pdf.js/parser comparison, off-table-note exclusion and old wrapped-name tests unchanged. The full-team continuation-page round trip passes after the fix (41/41 PDF tests). The round-1 STOP was correct and is resolved by this scope ruling.

P2 records the planner's re-run of round-1 HEAD at load average 16: engine 82/82, web 935/936, only the PDF round trip failed. Earlier time-limit/sample-snapshot failures occurred under heavy shared CPU load. Do not change timeouts, solvers or goldens; on recurrence, re-run only failing files once and report both runs.

215b adds full-identity Apple count form parity, a failure-sensitive re-edit test, Opening Balance list operations and an invented staffing reference. 207/209 text contracts and the unbuilt 210 editor contract are updated; 211–214 inherit lists, per-Call Pins/transitions and schema 3. No 209 source or existing worktree is changed. Final gates and planner e/f still determine merge readiness.

Round-2 WIP budget checkpoint: source/PDF scope and all web/engine/mutation checks are complete (root units 82 engine + 940 web; PDF41; required mutations12 caught/restored). The locked full native matrix completed SE3 (79 pass/6 existing skips, 6/6 export equality), then Pro Max units (64 pass/1 existing skip) and part of UI (5 pass/2 existing skips). Both iPads are unexecuted. The normal matrix exceeded the approximately 60-minute active Step7 budget after lock waits; it was cancelled at checkpoint, all owned commands ended and the -k lock file kept. No timing extension was received. This is a WIP administrative checkpoint, not a renewed semantic PDF STOP; native h/i/j/k/l and planner e/f still prevent COMPLETE/merge. Exact actual counts and continuation needs are in report215b.



## 62. Plan 222a candidate-recovery explanation scope (round-2 builder STOP)

- **Date:** 2026-10-12. R1/R2 resolved the original citation/contention blockers; all three original frozen variants passed sequentially before engine edits. Steps 1–3 are committed, Step 4 is WIP.
- **Conflict:** plan 222 marks `explain.ts` verify-only and requires new recovery candidate reasons with zero edits. Its actual candidate loop invokes only `nightRecoveryCost`, a single night-cost result, so generalized long/day model and validation do not reach that surface.
- **Invented counterexample:** one Doctor, 07:00 + 11 h Monday–Saturday Slot, Hard long-run max 4 / threshold 10 / rest 48; fixed Calls 1–4 April 2026; next Call 6 April after Sunday's gap has 37 h rest. The model leaves it empty, and hypothetical validation reports Hard long-run recovery; slotCandidates instead reports free with zero reasons. The new acceptance test fails on that named explanation, while 12 focused recovery tests pass.
- **Requested ruling:** allow only `explain.ts`'s candidate pair loop to enumerate shared recovery classes through `runRecoveryCost`, retaining strength filtering and night ordering; test that a Hard class cannot be masked by another Soft/Strict class. No rule/schema/UI/weight or solver-limit change. This is a scope request, not an approved change.
- **Round-2 state (historical):** STOPPED; final post-recovery frozen proofs, mutations and full gates were open in `plans/reports/222a.md`. No frozen expected value or verify-only source changed at that checkpoint.

**Resolved by R3 (binding planner ruling, 2026-10-12).** Permit only the candidate-pair loop and necessary imports in `explain.ts` to enumerate shared `RECOVERY_RULES` through `runRecoveryCost(ctx, a, b, [...own, candidate], id)`, alongside existing pair costs. Retain strength filtering and night ordering, with byte-identical night output. Require mixed Soft/Strict/Hard overlap coverage so no Hard class is suppressed. All other verify-only files stay unchanged. The scope objection is closed; final acceptance, mutations and frozen gates remain required before 222a completion.

**R3 verification:** the original named recovery-explanation test is byte-identical to the round-2 test block and passes every assertion. Both new mixed-strength overlap cases pass, all 15 focused recovery tests pass, and 288 night-only candidate/message byte comparisons against BASE pass. All four required frozen CLI replays passed sequentially on their first attempts. Section 59 is closed; the independent privacy gate below prevents overall completion.

## 63. Plan 222a inherited privacy-gate STOP (round 3, 2026-10-12)

- **Checkpoint:** R3 implemented and Step 4 committed as `5ffe6a9`. Seven deliberate mutations caught and restored; full engine suites 141/141 in each required time zone; full serial web suite 915/915; web build passes. No engine acceptance, frozen fixture or solver-limit blocker remains.
- **Counts-only counterexample:** `npm run check:privacy` exits 1: one name hit in `plans/219-cycles-and-blocks.md`, 640 tracked files scanned. `npm run check:privacy -- --ref plan/222a-rule-packs-engine` exits 1: two name hits in that same path across the current tree/reachable history (640 tracked files, 2063 blobs, 619 commits; 1142 exempt metadata occurrences). No matched value, excerpt or dictionary contents are recorded.
- **Inherited evidence:** the flagged file is byte-identical to both BASE `748a905` and entry HEAD `66a2b30`, SHA-256 `2d4d7273087b41ac2eb77d6a16c31a54d55e62187c00a2f486d003855abdbd5b`. It has no 222a edit and is outside the exact edit scope. A current-tree-only wording change would not clear the reachable-history hit.
- **Proposed planner fix:** adjudicate both occurrences locally without exposing the matched term. If sensitive, sanitise the plan and implicated historical blob through the approved privacy workflow; if a verified false positive, authorise a narrow, audited exemption for the exact occurrence/path. Keep the dictionary, generic matching and zero-hit gates intact. The 222a builder has no permission to edit plan 219, change the privacy scanner or rewrite shared history.
- **State:** STOPPED. Scope/counterexample routed to the planner. Do not label the branch COMPLETE or merge it until worktree and branch/ref scans exit 0, then resume Step 6 docs/registration/report. The full all-ref `--history` scan remains planner-local and was not started after STOP. No frozen fixture was regenerated; no privacy result was suppressed.


**Section 60 closed (planner, 2026-10-12):** The planner scrubbed this branch's unpushed history using the phase-2 privacy procedure. The plan-219 sample names are gone; both worktree and `--ref plan/222a-rule-packs-engine` privacy gates report zero hits. Round-3 commits were rebased by the filter; round-4 entry HEAD is `1a8cff7`. The builder does not rewrite history or merge phase-2.

## 64. Plan 222a R4 reached-max recovery correction (planner, 2026-10-12)

- **Binding R4:** recovery for `maxConsecutiveLongShifts` and `maxConsecutiveDays` follows only runs that reached their configured `max`. The preceding max−1 dates must each contain a class-member Call for that doctor; supplied history counts. Nights remain recovery-after-any-run, byte-identically under E. Research line 20's “even after a single night” applies only to nights.
- **Formulation:** `x_a + x_b + Σ C_(d−k) − N_(d+1) ≤ max + s`, k=1…max−1. Reuse consecutive-cap class membership; prove plain sums exact under one Call per doctor per date. Fixed/history terms fold into constants. Evaluation, validation and R3 explanations share a reached-max predicate.
- **Acceptance:** single Monday/Wednesday day Calls and isolated long shifts are free; full 7-day/4-long runs, previous-month history, strengths and edited 8-day/5-long exceptions are tested. Dropping preceding-date terms must fail. Frozen fixtures remain replay-only; changed pre-R4 England packs golden means STOP, never regeneration.


## 65. Plan 222a R4 pinned-pack wording STOP (round 4, 2026-10-12)

- **Counterexample:** `packages/engine/src/packs.ts:77–78`, `eng-tcs@1`, pins the notes “Recovery begins after the last long shift of a consecutive start-date run, including a run of one.” and “Recovery begins after the last Call of a consecutive start-date run, including a run of one.” Both contradict binding R4: recovery follows a run reaching max, with nights the sole any-run exception. The full released-version snapshot pins both strings.
- **Scope conflict:** plan 222 Contract 7 says “a released entry is never edited”; Step 5 requires released-entry mutation rejection. R4 explicitly corrects Contract 6's formulation but does not expressly authorize a released-data/snapshot exception. No pack data, snapshot or frozen replay fixture was changed.
- **Proposed fix:** authorize exactly those two note replacements and their pinned snapshot strings: long → “Recovery begins after the last long shift of a consecutive start-date run that reached the configured maximum.”; days → “Recovery begins after the last Call of a consecutive start-date run that reached the configured maximum.” All parameters, ids, version, dates, citations and other snapshot data stay unchanged. Alternatively prescribe a new corrected version and its release date policy. Neither route regenerates frozen replay fixtures.
- **Checkpoint:** R4 model/shared predicates, catalogue descriptions and revised/additional tests are implemented. The initial 6 selected new R4 cases fail before the fix; final focused recovery/explanation check passes 30 selected cases across 3 files. Full engine/TZ suites, mutation reruns, build, four CLI replays and Step-6 completion are not claimed in round 4. §63 is closed by the planner's scrub; current worktree and branch/ref privacy scans both exit 0. Builder STOPs with the concrete fix above rather than silently editing pinned released data.


**Section 62 closed by R5 (binding planner ruling, 2026-10-12).** Released means merged into phase-2 and shipped to users. These branch-local v1 entries are not released. Exactly the two England recovery notes and matching snapshot strings may be corrected to reached-max wording, preserving version 1, every parameter, date and citation. Parsed snapshot comparison is required and recorded in the round-5 report. R5b separately permits one re-capture of the branch-local packs golden only if R4 affects that case, with prior no-pack byte proof and a parsed R4-only diff; older goldens and Apple references remain replay-only.


## 66. Plan 222a engine completion under R3, R4 and R5 (2026-10-12)

- **Checkpoint:** engine half COMPLETE on `plan/222a-rule-packs-engine`, pending planner review/merge. Four cited version-1 packs and 31 provisions supply pure exact/latest lookup, combined EM layering, diff and idempotent application. Only confirmed unconditional rule parameters apply; weights, unrelated fields and all no-pack bytes are preserved. Appendix A's cited numbers are pinned by the four complete-data snapshots; no universal Saudi pack is invented.
- **R4:** long/day recovery follows only a run reaching configured max, including history and edited 5-long/8-day exceptions. Model, validation and R3 candidate explanations share the predicate. Hard doctor/date rows make preceding class sums exact. Nights retain E's any-run recovery and byte-identical output. The original fifth-long/whatWouldItTake test block is byte-identical to its pre-R3 checkpoint and passes.
- **R5 / §65 CLOSED:** parsed comparison against `9ccaf0a` changes exactly `eng-tcs@1.provisions[6].note` and `[7].note`, identifying `eng-long-4` and `eng-days-7`; every other value and all versions stay unchanged. Contract 7 now names the merged-and-shipped release boundary. R5b unused: the existing one-day packs case passes unchanged, so no fixture was re-captured. Older engine/Apple fixtures remain byte-identical.
- **Verification:** nine mutation probes rejected by 11 commands and restored byte-for-byte. R4 shared any-run mutation fails 8 tests; model-only term removal fails 2. Guard removal initially survived the old two-date fixture after R4; added two full-potential-run LP cases that fail mutated and pass restored. No test, timeout, solver limit or expected frozen output was weakened.
- **Final gates:** 156 engine tests pass in each required time zone; workspace typecheck, 915 web tests, token/icon checks and web build pass. All four standalone frozen replays pass alone, sequentially, on their first attempts. Worktree and branch/ref privacy scans report zero hits; owner-local full history and real import checks remain planner merge gates. Full evidence and actual commands are in `plans/reports/222a.md`.
- **Boundary:** no app UI, persisted provenance, schema, Apple/core, dependency or lockfile change. 222b is registered as TODO and waits for 216b/222a merged prerequisites. No push, merge, PR, other-worktree mutation, stash or simulator work in this round. The planner resolves phase-2 merge conflicts and the 220a/222a interplay; the builder does not merge phase-2.


## 67. Call types and home factors (220a builder record)

- Source: plan 220's binding ruling V and accepted questions 1-8; no new product choice.
- Presence defaults to in-house and tier to primary. Reads tolerate unknown identity without modifying storage; setup reports malformed values. Backup/escalation links are optional explicit primary Slot ids, permit several backups and impose no covering constraint or seniority judgement.
- Either-side home presence scales **required rest hours**, never priced units, for minRest, noQuickReturn and all three run-end recovery classes. Zero disables those home thresholds, not overlap. Hard, Strict and Soft retain one-unit rest breaks. Home hours factors scale availability Call hours only, composing with 218a's full session hours. All factors default to 1; no preset or default rule object changes.
- Post-call off, Call Gap, run caps, occupancy, maximum shift length and fairness stay full. Call-back hours are shape-validated data only, with no rest/hours/fairness/LP effect. Escalation is an ordinary Slot.
- 220a exposes only the five Rules factor inputs. 220b owns Slot forms, display, call-back editing and a coordinated web/Apple schema bump taken at build time under ruling S.
- 222a interplay follows binding N5: Round 2 merges phase-2 at 150ebd0 and extends the shared recovery predicate to long-shift and working-day home factors. R4's reached-max trigger stays intact; nights retain recovery after any run. The two new factors are engine fields; the five existing Rules inputs are unchanged.
- BASE 027a92b already contains 217a and 218a. The builder re-anchored by symbols; the helper and rule contracts retain their meanings. Round 1 took section 61; Round 2 renumbers it to 67 after merging phase-2 through section 66.


## 68. Plan 219a engine checkpoint, ruling L and Rules-row scope STOP (builder record, 2026-10-12)

- **BASE / branch:** `027a92b94318cf2c74eedbbac6ecddc1cbce1266`, `plan/219a-cycles-engine`. BASE drift verified by symbol; 217a/218a contracts retain meaning.
- **Observed:** all five existing frozen variants passed on BASE. After freezing the new cycle-removal variant in `134cfc2` and adding step-2 types/setup/pure helpers, the full New York suite returned 176 passed / 1 failed: legacy `july-1` non-optimal. The one authorised isolated legacy CLI retry failed at `april-1`, also non-optimal. No fixture, solver or time limit changed. Per the user's second-failure rule, execution stopped at `ca5d4cd`; model/validator/continuity/fairness enforcement is unbuilt.
- **Proposed fix, pending planner ruling:** reserve a quiet shared-machine window and explicitly resume with the unchanged legacy gate first. If it remains non-optimal, inspect BASE/current stage and LP evidence before further implementation. Shared load was observed but is not a proven cause. No third attempt or fixture regeneration authorised by this record.
- **Additional pending scope question:** 219a adds non-structural catalogue entries while its no-UI boundary conflicts with the existing all-configurable-rule row-maintenance test. The planner must explicitly allocate the cycle Rules rows/coverage to 219b (with a narrow temporary test exception) or revise 219a's minimal Rules-row scope. No answer was inferred and no test was weakened; this was not the observed STOP.
- **Current affected plans:** the historical load STOP is closed by L. Round 2 engine verification is green: 212 tests in each timezone, all six frozen variants at recorded loads at most 20, three required mutations, web build and performance. Overall 219a remains STOPPED only on the unresolved Rules-row coverage/no-UI scope conflict. 219b/221a need the planner disposition before treating the whole checkpoint as complete. Full evidence: `plans/reports/219a.md`.

- **Round 2 closure, ruling L (binding):** The planner verified legacy at d903259 at 1-minute load 14, passing in 17 s with complete results/validation/LP SHA-256 equality. Earlier failures at load 40–80 were machine load. This STOP entry is closed by L: before every frozen replay read `uptime`; above 20, poll every 60 s for up to 20 min until load ≤20; one non-optimal/time-limit failure at ≤20 may be retried once after the same wait; a second at ≤20 means commit/report/STOP. Record each replay load, never change limits or regenerate fixtures. Resume 219a in its existing branch; the post-merge continuation renumbers this historical entry to §68 after phase-2 §67. The existing Rules-row scope observation remains recorded for verification.

- **Final Round 2 disposition:** core implementation, partial-history self-review repair, Strict parity, history/FTE block fairness, docs and every requested engine gate are verified. The unchanged web maintenance test still fails on Cycle Block. Plan 219a explicitly says no UI; no RulesStep row or test exception is authorised yet. Two concrete proposed diffs are prepared in ignored QA scratch space; neither is applied. STOP = commit/report/end. This is a scope/acceptance STOP, not a reopened load or solver STOP. All processes have finished; no limit or fixture changed.


**Post-merge ruling closure (2026-10-12):** Z1 added the minimal cycle Rules rows in 2746eec. Z2 permits only metadata regeneration with parsed equality after removing the three cycle rules. Both historical scope blockers above are closed; the merge continuation re-proves every gate before completion.


## 69. Plan 219a post-merge reference-input regeneration STOP (2026-10-12)

- **Merged checkpoint:** user-authorised `git merge --no-ff phase-2` on `plan/219a-cycles-engine` only, target `14583a1`, merge `ce3112e`. Both cycle and recovery/home-factor semantics retained, root typecheck passes after the missing `existsSync` import fix under C2. Z1's Rules-row STOP is closed.
- **Counterexample:** phase-2's `fixture-july.json`, `fixture-july-arabic.json` and `fixture-staffing.json` omit the eight 216a off-default rules. The normal reference generator emits those eight plus the three cycles. Eleven additions pass its unmodified `--check` but fail the user's required only-three-object parsed diff. Preserving the eight omissions yields parsed equality across 19 changed generated files (561 cycle objects), but the unmodified reference `--check` exits 1 and names exactly these three inputs. All four reference outputs still match their frozen bytes; all solve stages are optimal. Final check load 3.43, 11.21 s.
- **Proposed narrow ruling:** explicitly permit the eight missing off-default rule objects in exactly these three reference inputs (24 additional objects), retaining three-object-only equality elsewhere. This follows 216 H / the older Z2 input exception but exceeds the new user instruction's explicit phase-2 diff boundary, so no permission is inferred. No assertion, schema, solver, reference or frozen engine fixture change is proposed.
- **Checkpoint 9b2f151:** authorised generated cycle-only metadata and the detailed parsed proof/counterexample are committed. Setup check (2 files), backup check (16 files), targeted characterisation (25 tests), token/icon checks and both privacy scans pass. Full engine timezones/web/build/RTL, all eight frozen CLI variants and parity mutations are pending; prior report evidence is archived and not substituted. No push, other-branch merge, bare stash, simulator or test.sh work. **STATUS STOPPED.**


## 70. Plan 221a catalogue migration outside the exact test scope (builder STOP, 2026-10-12)

- **Assigned BASE / branch:** `46f27d45f2e5e50d5e9888e92eefb8c9a9cc7338`, `plan/221a-fairness-measures-engine`. 218a/219a/220a shapes match the user's required merged contracts.
- **Counterexample:** 221a step 2 adds `night`, `lateFinish`, `home` and `backup` to `MEASURES`. The full engine suite's unchanged `packages/engine/test/calltypes.test.ts:91` asserts exact equality with `['total', 'weekend', 'holiday']`; line 92 also asserts that `measuresOf` returns only the old three fields. The suite reports 308 passed / 1 failed at start load 4.80. The named test is `220a backup Calls count once, bySlot separates them, and FTE one stays equivalent to absent`. BASE had 305/305 passed.
- **Conflict:** the required catalogue/type change and the required green full suite cannot both hold while this test stays unchanged. The file is outside 221a's explicitly enumerated exact test scope. P23's general caller/test cutover instruction points toward migrating it, but its exact-scope rule and this plan's exact test list do not allocate that edit. C2 permits type/compile/warning fixes with no assertion changes, so C2 cannot resolve this case.
- **Requested narrow planner ruling:** allocate this test to 221a and authorize replacing only the obsolete catalogue/complete-object assertions with the new seven static measures and new derived counts (including the backup contribution). Preserve its existing total/bySlot/FTE equivalence assertions and all frozen fixtures. No skip, deletion, solver-limit change or golden regeneration is proposed.
- **Disposition:** no assertion was edited. Step 1 is committed; step 2's types, predicates and setup checks are retained as WIP, with counting/share/carry-over fields still inert. All nine sequential frozen variants pass, as do full web tests (978), root typecheck and every existing Apple generated-file check. Steps 3–5 and mutations are unbuilt. This is a deterministic assertion/scope STOP, not a solver failure; no retry is used to obscure it. **Answer pending; STATUS STOPPED.**


## 71. Plan 221a F3 zero-count contradiction with the accounting contract (Round 2 builder STOP, 2026-10-12)

- **Assigned resume / branch:** `957212bc525208ea7e5e1e094b35f851d930207e`, `plan/221a-fairness-measures-engine`; original BASE `46f27d45f2e5e50d5e9888e92eefb8c9a9cc7338`.
- **Completed independent work:** F3/F4's narrow step-2 catalogue migration in `packages/engine/test/calltypes.test.ts`, preserving total/bySlot/FTE assertions. Root typecheck, full engine suites in both time zones (309 each), full web suite (978), build/RTL/tokens and three restored exposure mutations pass. Further checkpoint gate evidence is in `plans/reports/221a.md`.
- **Contradiction:** F3 at the end of `plans/221-fairness-measures.md` requires new counts 0 for the existing backup fixture. That exact fixture has a counting 24-hour overnight Slot with `presence: 'home'` and `tier: 'backup'`. Contract items 1 and 4 require night/home/backup counts 1, regardless of their absent price; F2 requires using 220's helpers. Section 70's accepted proposal also explicitly says "new derived counts (including the backup contribution)". Neither identity helpers nor weights can be changed to hide this conflict.
- **Concrete red evidence:** the named synthetic test `counts an overnight home backup Call once in each qualifying new measure` proves all three existing `qualifiesFor` predicates true, then fails because the inert `measuresOf` scaffold returns night/home/backup = 0 instead of 1. Log `/tmp/221a-r2-step3-red.log`, draft `/tmp/221a-r2-step3-red.test.ts`. The new uncommitted draft was removed from the suite after evidence capture; no existing test was removed or weakened.
- **Requested resolution:** allow that complete-result assertion to use night/home/backup = 1 and lateFinish = 0 without a threshold when step 3 implements accounting, preserving the original total/bySlot/FTE behaviour. Alternatively, explicitly revise the accounting contract. No implicit weight-dependent counting or fixture change is proposed.
- **Disposition:** step 3 production counting is not implemented; steps 4-5 remain unbuilt. This is the contract contradiction/product-choice STOP permitted by the user's resume instruction and the plan's STOP list. No answer is inferred from the pending asynchronous clarification. No merge, push, simulator, private input access, solver-limit change or frozen regeneration occurred. **STATUS: STOPPED pending planner ruling.**


## 72. Plan 221a step-3 frozen call-types byte STOP (Round 3 builder, 2026-10-12)

- **Closed previous STOP:** planner `dbca862` corrects F3: the overnight home backup Call counts night/home/backup = 1. The existing complete-result assertion now follows that Contract; total/bySlot/FTE-one behaviour remains unchanged.
- **WIP checkpoint:** `fb4745f` on `plan/221a-fairness-measures-engine`, original BASE `46f27d4`. Step 3's identity/count/exposure/FTE-limit and pure weekend-unit cases pass, 28 focused tests in 3 files. Both workspaces typecheck. Steps 3-5 are not complete.
- **New STOP:** `make-staffing-default-golden.mts --calls --check` exits 1 at first-attempt startup load 4.95: `STOP: frozen call-types complete-result/validation/LP bytes differ`. Plan 221 line 249 requires STOP. No solver non-optimality occurred, so ruling L does not authorize a retry. No frozen fixture/reference changed.
- **Implementation defect:** `fairness.ts:342-345` emits six new row keys when a Slot has existing 220 home/backup identity, even with every new fairness key absent. The frozen home-backup/factors-off cases already have those identities and require legacy row bytes. A no-solver Doctor A/Doctor B counterexample confirms the six added keys; exact full solver/LP delta was not rerun.
- **Proposed next repair:** preserve identity-derived counts but only activate new row serialization for actual 221 configuration, never existing 220 identities alone. Add a synthetic legacy-row regression, retain corrected F3, then replay the unchanged call-types gate before completing demand/bands/parity/carry-over. No applied repair or inferred permission after this STOP. Full evidence and resume checklist: `plans/reports/221a.md`, Round 3.
- **Boundary:** expected privacy exit 2; dictionary/ref/history scans remain planner-local from phase-2. No private input, Downloads, simulator, `test.sh`, push, merge, PR, stash or generated refresh. Axe/e2e is N/A by the explicit user instruction; other final gates remain pending at STOP.


## 73. Plan 221a F5 continuation implementation record (2026-10-12)

- F5 at planner commit `bbb7b32` closes §72: row activation is presence of a 221 configuration key, including zero, never 220 identity alone. Synthetic red/green and the required caught identity mutation verify it; all nine frozen variants replay without regeneration.
- Steps 3-5 extend weekend days/hours coefficients and filled demand, independent burden-class floor/ceil bands, per-measure/class history and per-field larger-of-two Opening Balance reconciliation. F1 preserves the old denominators, F2 uses 220 helpers, and 219's total-only block collapse is retained. Q1 adds no priced Holiday-history credit.
- This is an implementation record, not a new product ruling. Engine-only scope: no schema/UI/Swift, solver settings, stage order, dependency or Call identity change. Final acceptance and exact loads/counts are in Round 4 of `plans/reports/221a.md`; planner merges, builder never pushes or merges. Privacy dictionary/ref/history scans remain planner-local from phase-2; the missing mapping is not opened or copied.


- **§73 final disposition:** 221a is DONE on its assigned plan branch, source `03d92e8`. Final engines 354/354 in each timezone, web 978/978, both-browser E2E 122 passed/4 existing skips, axe 0 violations, all nine frozen variants and Apple make checks pass. Fresh priced bench 4.722 s versus 4.811 s BASE; four new arithmetic mutations plus F5 caught/restored. Self-review fixed distinct-day counting of retained invalid Pins. Full loads/sizes/proof are in Round 4's final acceptance section. Privacy exit 2 and raw-file checks remain planner-local. No merge/push or 221b work.

## 74. Plan 207 rota-import Unit matching (R2 implementation record)

- **Resolved by plan 207 (R2, 2026-10-12):** rota import adopts the same key. `unitNameKey` moved to `import/names.ts` (re-exported from `import-doctors/apply.ts`, so its importers are untouched); `import/rota/apply.ts` keys the existing-Unit map and the new-Unit dedupe by it instead of `toLowerCase()`. The planner's real-file gate holds: the 206i expected counts (Slots 5; Calls 455 = 150/155/150; Units per month 5/6/6; Attachments 7) must come out unchanged — the real months' Unit spellings match exactly today, so nothing should move (planner-local gate e). The import parity goldens pin the R2 proof on invented data ("UNIT  old" → "Unit Old", "وحدة ۱" → "وحدة ١", one Unit each).
- **Affected plans:** 206x, 206, 207. This moves the existing 207 record after merged §73; no new product ruling.

## 75. Plan 207 Excel grid parity repair (C2 implementation record)

- Actual is the Swift test XLSX writer read through SetupCore; expected is the Node shared-core golden. Parsed real workbook bytes prove the unchanged web/core reader agrees on both inputs. Swift omitted explicit blank cells, reducing April width from 10 to 8. Preserving those cells restores exact golden equality without changing production code, comparison or oracle.
- The merge of phase-2 f8850c1 is local to plan/207-apple-rota-import. Existing decisions through §73 remain intact; no engine semantics or source changed by 207. Detailed evidence and verification are in plans/reports/207.md, implementation round 3.

## 76. Plan 216b builder: Slot overrides, shift starting Presets and schema assignment

- BASE `09720ef`, branch `plan/216b-shift-duty-app`. The planner assigns schema 4 to 216b and schema 5 to parallel 230a. Both constants advance together; the one 3→4 step validates optional shift fields without inserting defaults. Current schema-4 input also validates. Unknown fields survive. Older readers refuse v4 before migration/write.
- Slot override drafts omitted by old callers retain existing overrides. Disabled overrides disappear; enabled blank/zero/fractional/nonfinite values refuse before any id. Both Arabic digit families normalize in the shared core. Explicit inherited values omit the key. Stored Slot codes survive re-edit. Parent rule Off remains authoritative.
- Both starting Presets copy Generic's weekend, seed their documented Slots/hours, and keep all eight shift rules Off. The picker and notes say editable starting point, not a compliance standard or certification. Reapply keeps its existing rules/Grades/weekend/Academic Day scope and does not replace Slots or history.
- Ruling B is implemented on Apple's built Rules/Slots screens through existing shared operations. Coverage compares the actual row groups with the core catalogue, including every new rule; no Swift enforcement logic. New numeric controls refuse invalid values and restore their displayed stored value after blur.


### Section 76, builder STOP checkpoint

The isolated Riyadh full engine rerun passes 154/155 but the newly authored Emergency Preset generation proof times out at its unchanged 5000 ms budget (reported 5617 ms). New York 155/155 and all four preset browser journeys pass. The one permitted rerun is exhausted; no timeout/solver/golden was changed. Planner resolution must determine how the async proof meets the test contract without silently loosening it. The Apple lock wait was cancelled before acquisition; no native build/test started. Remaining gates and source-review risks are explicit in reports/216b.md. This is not COMPLETE or merge-ready.

### Section 76, round 2 planner rulings T1, L and A1 (binding, 2026-10-12)

- **T1:** the new 216b Preset generation proofs call the real solver and therefore use the repository's existing real-solver timeout constant `T` (60,000 ms), shared with the generate tests. This corrects new tests that silently inherited Vitest's 5 s default; it does not loosen an existing test. Planner evidence: at 09:06, load 114, `TZ=Asia/Riyadh npx vitest run packages/engine/test/presets.test.ts` passed both tests on the commit `82186a3`.
- **L:** read `uptime` before every frozen replay. If 1-minute load exceeds 20, poll every 60 s for at most 20 min until it is at most 20. Record the load beside every result. At load at most 20, a non-optimal/time-limit failure may be rerun once; a second such failure is STOP. Never regenerate frozen artifacts.
- **A1:** only targeted Apple classes touched by 216b (Rules rows and B coverage, Slots/form, schema-4 backup/migration/DocumentStore, and other changed behavior) on `iPhone SE (3rd generation)@26.0` and `iPhone 17 Pro Max@27.0`, using `lockf -k "/Users/faisal/Rota app/.claude/worktrees/.simulator.lock" ./apple/scripts/test.sh --device "<Name@OS>" --only <Target/Class>` with repeated `--only`. The planner runs the full four-device matrix on phase-2 after merging. Do not cancel a queued run. Finish the report while waiting and poll until completion. If nearing the budget, leave it queued under `nohup` with a done-marker, commit WIP with exact log/marker paths and remaining commands, then end. No unrecorded run may remain in flight.


### Section 76, round-2 STOP checkpoint

Round 2 preserves/commits the inherited WIP and applies T1 through shared `T`. Both complete engine time zones pass 155/155; web passes 985/985 before a new migration counterexample; all five L-gated frozen CLI checks pass at loads 9.43–13.81. A1 SE acquires the lock but exits 1 in `make-reference --check`: three frozen input fixtures plus `golden-migrated.json` are stale, while every solve is optimal and canonical references are not stale. Those four files remain BASE bytes and outside the authorised refresh; no Xcode build/native test or Pro Max run starts. Planner must resolve this preflight contract; no regeneration was performed. A newly committed red web regression also proves the validator rejects an omitted legacy `department.rules` container accepted by BASE and used by the existing native round-trip test. Runtime fix is not yet applied. Report `reports/216b.md` carries exact logs, terminal markers and remaining commands. No owned run remains active; no queued Apple run was cancelled. Global all-ref history privacy has 21 count-only hits outside the clean current branch graph and remains planner-local review.

### Section 76, round 3 implementation M1 and B1

M1 merges local phase-2 `150ebd0` with `--no-ff`, preserving both sides of the additive export/test/decision conflicts and assigning the 216b record §70 after phase-2 §66. All nine reference, two setup and nineteen backup generated files check current without regeneration. B1 permits an absent legacy rules container while refusing malformed present containers and malformed keys, without inserting defaults. Actual storage/backup round trips across schemas 1–4 preserve absence; restoring the required-container guard fails the new test. A2 input refresh was supplied by the planner; all reference outputs stay unchanged. P1 makes this branch's zero-hit ref scan the applicable privacy gate. Final merged-tree web/engine/native and L-gated frozen replays remain required.

### Section 76, round-3 final Apple build STOP

M1 and B1 are committed as 595b50d/f2d06d0. Both merged engine TZ suites pass 197/197; full web passes 988/988. Qualifying reference/default/rules replays pass at loads 12.35–14.18; remaining variants wait under L. A1 SE acquires the lock at 10:06:42 after 6m43s, passes deterministic core and all generated checks, then Xcode build-for-testing fails at SetupCore.swift:305–306: the nonisolated SlotFormFields.members calls main-actor-isolated SetupNumber.json for both inherited override values. Two compile errors, zero xcresult warnings, zero native tests; SE exit 1, Pro Max not started. Proposed continuation: mark the pure stateless SetupNumber enum nonisolated, preserving existing number bytes/range handling, then repeat A1; no fix or retry performed after final-gate STOP. Complete E2E interrupted on this STOP (43 passed/1 interrupted/86 not run); L runner ended before launching legacy. No queue cancelled or run remains active. P1 branch scan has zero hits. Full report/log/marker paths and remaining commands are in reports/216b.md; not DONE or merge-ready.


### Section 76, round 5 continuation checkpoint

- S1 was read and retained at cb3fafa. Authorised no-ff phase-2 merge 46f27d4 is bf1c379; all additive source/test/doc conflicts retain both sides, and this record followed phase-2 §69 as §70 and is renumbered §76 after phase-2 §75. Generated fixtures/snapshots have an ordered parsed proof against both parents: additive defaults versus cb3fafa, and only the already-authorised schema 3→4 bump versus phase-2; no frozen output changed.
- Six Apple failures are traced to stale emptyState schema (DocumentStore and SetupParity), stale envelope/count fixtures, minus-sign stripping in numeric validation, and a two-line toggle-label cap. Separate fix commits 91a27b0, 2a95ef1, 3e7f228 and 5cf067a preserve exact assertions, audit and timeouts. The incoming three cycle rows are retained; 20b945a fixes the independently reproduced legacy sparse-cycle render failure and aligns Apple display fallbacks, with exact no-write/single-key regression coverage.
- Latest engines pass 308/308 each timezone; web passes 1011/1011, typecheck/RTL/generic Apple build pass, Apple xcresult warnings 0. All eight standalone frozen variants pass at loads ≤20, first attempts, without regeneration. P1 ref privacy is 0 hits. Full browser final and two native A1 runs remain pending under recorded durable runners, not DONE. Exact ignored worktree-local logs, markers/PIDs and latest gate accounting are in reports/216b.md. No push, other-branch merge, simulator action outside the shared-lock wrapper, private file inspection or test relaxation.


### Section 76, round 5 durable time-box handoff

At the approximately 30-minute native queue budget, keep STATUS IN PROGRESS: SE has not acquired the shared lock and Pro Max has not started. Both exact A1 commands remain owned by nohup runner 61039; the latest-source final browser/ref-privacy stage remains owned by nohup runner 15060. Reports/216b.md records every absolute script/log/PID/done-marker path, terminal semantics, completed gates and exact remaining evidence. No queue or test is cancelled. Whole design-law source review is recorded, while fresh native rendered/audit verification is explicitly pending. Do not duplicate a live runner or claim DONE from compilation/absent markers.

## 77. Plan 216b round 7: two more pixel-verified contrast false positives, and menus opened over their own picker (planner decision, 2026-10-12)

- **Contrast (extends §52).** On iPhone 17 Pro Max iOS 27.0 the strict audit reports a contrast issue on two static texts, at the same frames in two separate runs (17:12 and 18:31): "Training Level for Test Doctor J" (import-doctors review, dark, AX5; frame 32,534 334×116) and "Balance group" (Edit Slot, light; frame 32,569 89×18). The planner checked both failure screenshots: near-white (230,238,236) on the dark card (18,26,28), about 15:1, and near-black (26,31,30) on white, about 16.7:1; neither label is covered, clipped or under chrome. Clean phase-2 `f8850c1` already re-raises the same picker family's "Grade" label under §52 in `testImportDoctorsFromPaste`. **Decision:** the §52 expected-failure match also covers a contrast issue on a static text whose label is exactly "Balance group" or starts with "Training Level for ", with the same guards (contrast type only; not offscreen, under chrome or in either glass band); it is re-raised as a non-strict expected failure. Every other issue stays strict.
- **Menus opened over their own picker.** Low on a tall phone, a rule's strength menu opens upwards and its last action overlaps the picker: the menu actions Hard/Strict/Soft/Off sit at y 575–743 over the picker at 731–753. A synthesized tap on Strict (617–659) selects it; a tap on Off (701–743) does not, in both Pro Max runs, while the SE passes. After two builder attempts on this cause the planner made the test fix: `chooseMenuOption` first lifts its picker into the upper part of the screen, so the menu opens below it, clear of the picker. The assertions (each picker reads Strict then Off; the Strict caption under that row) are unchanged. **Round 8 correction:** the first lift called `settle()`, which swipes back to the top (undoing the lift) and closed the Edit Slot sheet in `testNewControlsKeepLabelsClearAtAX5`; and a Strict tap at y 617–659 that does not overlap the picker was also dropped while the menu reported a full-screen container. The helper now lifts with slow margin drags and never swipes down from the top, and waits for the action's frame to stop moving. **Round 9 correction:** with the picker lifted (menu at y 294–462, Off clear of the picker at 284) Off was still not applied twice in a row, while it had been in round 8: the drop is intermittent and follows reopening the same menu seconds after choosing from it, not placement. A one-time re-selection did not help and misread action pickers whose label resets (Opening Balance's Add doctor), so it was removed. `testShiftRulesRowsAndParametersAreLive` now sets every shift rule to Strict (asserting each picker and caption), then every one back to Off (asserting each picker); every assertion is kept. **Round 10 correction:** the drop was not the tap. In round 10 (two passes) the Pro Max still showed maxConsecutiveNights as Off after Strict was chosen, with no "Not saved" banner: the edit was accepted but the pushed phone step did not redraw. That is the stale pushed-step rendering plan 206b found and fixed in its commit 4f2898d (the step read the department inside `navigationDestination`'s builder). The planner ported that change into 216b unchanged (`SetupPhoneStepView` observes the document itself); when both plans reach phase-2, `SetupScreen.swift` takes 206b's version. **Round 11:** with that port every rule passed both Strict and Off on the Pro Max. The next failure was typing: the noQuickReturn weight field had scrolled under the navigation bar (y 13.6) where XCUITest still calls it hittable, the tap focused nothing, and the open keyboard from the field below let `tapUntilKeyboard` return early. `tapVisible` now treats an element under (or above) a navigation bar as covered and scrolls it into view first; controls inside a bar are unaffected. **Round 12:** shift rules passed on the Pro Max; the next audit flagged the Weekend Block caption at a frame 45pt below where the screenshot shows it (6.2:1 where it is drawn; the reported frame samples the card edge), i.e. sampled while the sheet was still gliding after one of the new scrolls. `tapVisible` now waits for the element's frame to settle after every swipe. **Round 13:** Pro Max showed only the inherited Setup failures. On the SE one override drag in `tapOverride` started on the Weekday doctors field, focused it, and the keyboard covered the switch; the helper now closes an open keyboard and drags from the sheet's left margin.
- **Affected plans:** 216b; any later Apple plan's audit and menu helpers.

## 78. Plan 209 phase-2 integration and staffing-aware Inputs (implementation record, 2026-10-12)

- Merged local phase-2 `f8850c1` with `--no-ff`; only the catalogue conflicted. A parsed union preserves every catalogue entry from both parents unchanged (506 / 412 entries -> 519).
- Inputs delegates to shared `monthInput`, `buildDayOffValidateInputs` and `newlyUnfillableSlots`; it has no single-Call lookup in Swift or its core module. Calls stay flat lists, and the shared approval check compares distinct candidate capacity against `required`, including increased deficits for multi-person Slots. Both validation inputs deliberately retain `calls: []` to measure the approval's candidate effect. The merged Opening Balance retains every holder. No new engine rule or product decision.
- Parsed regeneration proof: all 76 Inputs golden states differ only by schemaVersion 2 -> 3 and eleven additive defaults from merged 216a / 218a / 219a rules. The script bytes, IDs, old values and all derived results are unchanged. Proof artifacts: `apple/.build-out/plan-209-repair/inputs-{parsed-diff.json,proof.txt}`.
- Gates: typecheck passed; engine 354/354; full web 978/978 with one worker; browser suite 122 passed / 4 existing skips across Chromium and WebKit; RTL, tokens and icons passed; all four `make-*.mts --check` passed. The first concurrent web unit run had four failures and the affected-file rerun differed; the full serial run passed without editing assertions, snapshots or timeouts.
- **Renumbered at the planner's second phase-2 merge (2026-10-13):** this record was §74 on the plan branch; phase-2 took §74–75 for plan 207 and plan 216b holds §76–77, so it is §78. The merge of phase-2 `88db156` (207 + 221a) needed only unions: the core kind lists, the golden checks in `test.sh`, and 62 added rota-import strings.

## 79. Plan 208 review input contract drift (builder STOP, 2026-10-12)

- **Assigned branch/base:** `plan/208-apple-photo-scan-import`, `88db1567e7c231aa50d955892a55671c616602fb`. The planner's symbol drift check passed, but the review's actual initializer is `RotaImportReview(files:departmentId:model:backToFiles:)`, not the plan's named `RotaImportReview(parsed:labels:model:)` contract.
- **Evidence:** `apple/Evenrota/Setup/ImportRotaSheet.swift:214` takes `[RotaReviewFile]`, the department id, SetupModel and a back-to-Files closure. Its call at line 30 uses that actual interface. Accepted files already carry `rota` (the complete parsed rota) and `fileName` (the source label); the screen is source-agnostic. No missing review behavior was demonstrated.
- **Rule requiring STOP:** plan 208's STOP conditions explicitly include when the review's real shape differs from its named initializer contract; its drift instructions require reporting differently named merged 207 behavior rather than silently adapting it. The builder found this after preparing a Step-1 prototype; no later step, UI change or simulator run began.
- **Proposed ruling A (recommended):** accept the merged files-based interface as the intended contract. Scan sources feed `rotaFilesInit`, then reuse the current initializer unchanged, retaining `departmentId` and `backToFiles`. Amend plan 208's references to the actual initializer.
- **Alternative B:** require a parsed/labels adapter. The planner must define its ownership, department context and navigation behavior, since replacing the existing review input is outside the plan's unchanged-screen requirement.
- **Answer (W1, round 2, 2026-10-12):** ruling A accepted by planner commit `9824afb`. Reuse `RotaImportReview(files:departmentId:model:backToFiles:)` unchanged; scan/photo results become `RotaReviewFile`s with the source label in `fileName`, through `rotaFilesInit` first. No adapter. Renumbered to §79 under the round-7 planner instruction; §76–77 belong to plan 216b. The fresh smoke build passed; the runtime gate is queued, not passed. See `plans/reports/208.md`.

- **Round 11 V4 implementation / new fixture STOP (2026-10-14):** `3021131` records the Mac host's actual Codable `DocumentObservation[]` for the existing invented April UI page at 1800 x 1600, adds the DEBUG-only launch argument, preserves the whole converter/core/review pipeline and every UI assertion, and proves actual Release exclusion without booting a simulator. W1/V1/V2/V3 remain unchanged. The regenerated fixture is current and yields the exact same converter items/counts; the live June host gate still gives 2026-06 / 30 rows / 2 Slots.
- **New blocker evidence:** `apple/scripts/invented-scan-ui.swift:24` draws only the main Date/Day/Slots headers and lines 30-33 place the Units block underneath. `apps/web/src/import/rota/pdfGrid.ts:163-168` requires a NAME header to anchor side tables, otherwise its boundary is the full page width. Host Vision reads Talal, but the unchanged app-core parse yields April / 4 dated rows / 3 Slots / `units: []`, with 8 unplaced items. Thus `import.unmatched.junior:talal` remains unreachable even with V4. The additional host UI assertion fails honestly; nothing is removed or relaxed.
- **Requested ruling:** authorize correcting the invented April raster to the supported side-table geometry and regenerating its host observations, including replacing the r11 queue image instead of retaining the required byte-identical r10 copy. No shared-parser, review, matching, assertion or audit change is proposed. Until then the infrastructure is retained, the required build exits 0, Release proof passes, and `apple/.build-out/208-r11/queue.sh` is written but unstarted. **STATUS STOP.** See Round 11 of `plans/reports/208.md`; no simulator tests ran.

- **Answer V5 (planner, 2026-10-14):** yes, correct the invented UI-test raster. Commit its reproducible generator with real-layout anchors (NAME for side tables), invented names only; regenerate the host observations and retain a current `--check`. Add a pre-native host proof over the recorded observations through production conversion and the actual core, asserting the UI walk's month, Units and unmatched juniors. Replace the r11 PNG and verify the queue's exported path; r10 byte identity was never a gate. Keep every UI assertion, rebuild lock-free to exit 0, commit, and start no queue or simulator. This closes the Round 11 fixture-scope STOP; it does not change W1/V1/V2/V3/V4 or grant native acceptance.
- **V5 implementation:** the 1800 x 1600 April raster now has a separate NAME/MOBILE side region with aligned Contacts and Units columns. The committed host observations parse April / 4 dated rows / 3 Slots / Unit 1 with Fawwaz and Talal, with no warnings. Actual core `rotaFilesInit` → `reviewInit` → `reviewHelpers` proves the Fawaz merge and exact unmatched `junior:talal`, with mapping target Fawwaz, for photo and scanned-PDF labels in both Riyadh and New York. The June host gate remains 30 rows / 2 Slots; freshness, required build and host gates pass. Round 11 V5 evidence and the unstarted queue are recorded in `plans/reports/208.md`.

- **V6 implementation (2026-10-14, commit `934e392`):** after round 13 proved iOS 27's remote PHPicker host swallows every synthetic grid tap (while the same walk passes on the iOS 26 SE), the Photos button gained a DEBUG-only launch argument `-EvenrotaScanPickedPhoto <file name>` that skips presenting the picker and hands the named image — staged by the UI test from the queue's `EVENROTA_SCAN_MEDIA` PNG into the app's own tmp — to `readPhoto`, the single function the picker's own result handler funnels into (transferable load → `ScanSource().photo` V2 downscale → `parseScan`). No parallel path; the injected pick's `IMG_0001` label is the row the unchanged walk asserts. The review walk uses the real picker below iOS 27 (round 13's retry logic intact) and the injected pick on 27+, printing which path ran; every downstream assertion, the scanned-PDF half and the capture-controls test (real picker, opened and cancelled on every OS) are unchanged. `check-scan-release.sh` now proves both `EvenrotaScanRecordedObservations` and `EvenrotaScanPickedPhoto` absent from the actual Release binary and all dylibs; lock-free build exit 0. The Pro Max-first 208-r14 queue is staged unstarted. See Round 14 of `plans/reports/208.md`.

## 81. Plan 218b round 1: shared doctor-import source scope STOP (2026-10-13)

- Builder base: `plan/218b-duty-hours-app`, `1b3e619` (final 216b app code, schema 4). Schema 5 remains assigned to 218b by the planner's serial-schema ruling.
- Step 1 has a web implementation checkpoint: department session lengths and Doctor FTE drafts validate through shared setup ops, preserve omitted defaults, and consume no id on refusal. G1 controls the hint: no session accrual on Leave, approved Day-off Requests or Holidays.
- Step 2's exact source table names only `ImportDoctorsDialog.tsx` for the optional FTE import column. Inspection finds the shared row type, header detection and `buildRows` in `apps/web/src/features/import-doctors/model.ts`, and the sole Confirm writer in `apps/web/src/features/import-doctors/apply.ts`. Neither file is in the table. The Apple core already calls those same functions. A dialog-only field would be discarded by Confirm; duplicating the writer in the dialog would defeat the shared web/Apple implementation required by §44.
- Question sent during independent Step 1 work; unanswered at this checkpoint. No import source edits, schema bump, Apple edits, generated refreshes or native test runs have been made.
- **Planner question:** may 218b add `model.ts`, `apply.ts`, `model.test.ts` and `apply.test.ts` to the Step 2 source/test scope, implement optional `fte`/`contractedFraction` detection and row refusal there, and carry the valid fraction through the shared Confirm writer?


### §81 continuation: 218b round 2 schema-dependent golden STOP (2026-10-13)

F1 authorizes the shared optional-FTE importer and requires unchanged no-column bytes; a changed core import golden may differ only by the new optional field. Steps 2–4 are implemented in commits `6d57568`, `1eb494c`, `d18b519`. Both readers are schema 5. Required `make-import-goldens.mts --check` and `make-inputs-goldens.mts --check` now refuse their schema-4 embedded states. Isolated candidate generation outside tracked fixtures proves exactly 13 import state schemaVersion changes and 76 monthly-input state schemaVersion changes, each 4→5, with no other parsed difference. No optional FTE column appears in the existing import script. Those tracked goldens remain unchanged; neither byte comparisons nor migration were weakened to conceal the mismatch.

**Planner question:** does Step 3's coordinated schema signal authorize these 89 schemaVersion-only golden changes as an explicit exception to F1, with the parsed proof retained and every non-schema field unchanged? The inputs golden also needs its 76 schema signals refreshed for the required check. No source or script change is needed to generate these candidates.

The full gates and planner-started native queue must follow the ruling. `apple/.build-out/218b-r1/queue.sh` is written, syntax-valid and unstarted; its make-* preflight currently refuses the two stale goldens. No simulator was started. Catalogue/schema pins were mechanically migrated under C2 in the staffing/shift migration tests, future-backup tests, `persistence.spec.ts`, and `shift-presets.spec.ts`; historical migration guards remain frozen.


### §81 continuation: 218b round 3 F2 proof (2026-10-13)

Planner ruling F2, committed `a49941b` in `plans/218-duty-hours-fte.md`, resolves the round-2 schema-only golden STOP. The original generator scripts refreshed only `apple/EvenrotaTests/Fixtures/import-goldens.json` and `inputs-goldens.json`. Recursive parsed comparison against `a49941b`, including each embedded state JSON string, proves:

| File | States before/after | Exact parsed difference set |
|---|---:|---|
| `import-goldens.json` | 13 / 13 | 13 `steps[i].state.schemaVersion` changes, each 4→5; optional FTE differences: none; all other differences: none. |
| `inputs-goldens.json` | 76 / 76 | 76 `steps[i].state.schemaVersion` changes, each 4→5; all other differences: none. |

Scripts, IDs, existing imports, derived values and non-schema state fields are unchanged. Full path/value proof is retained in ignored `apple/.build-out/218b-r3/f2-parsed-proof.json`; every index 0–12 and 0–75 has exactly the stated change. No engine/frozen/reference golden was refreshed. Full gates and the unstarted simulator queue are reported in the round-3 report.


### §81 additional F2 proof: migrated backup golden (round 3)

The full `make-reference.mts --check` reached optimal reference stages but found `golden-migrated.json` stale. It holds **one** migrated state; recursive parsed comparison proves its exact difference set is **one root `schemaVersion` 4→5**, with no other difference. The existing generator logic was executed in an ignored copy with only import/root/output paths redirected; all nine generated candidates were checked. The other **eight** files are byte-identical, including every engine reference/input and `golden-backup.json`. Only the generated `golden-migrated.json` candidate was installed, so engine references were never rewritten. Proof: `apple/.build-out/218b-r3/reference-schema-only-proof.json`. This is the same schema step authorized by F2, not a frozen engine refresh.


### §81 round-3 builder handoff

F2 follow-up commits: `17c262c` (13 import + 76 inputs states) and `2fa96f1` (one migrated-backup state), all exact schemaVersion 4→5 changes only. Full host gates pass: typecheck, engine 357/357 in each TZ, web 1063/1063, browser 134 passed + 4 unchanged skips, all five make checks, all nine frozen variants at load ≤5.21 on attempt 1, exact lock-free Apple build EXIT 0 with no new warning category. Step-5 self-review corrected the exact OR Day label pin under C2 and the Apple session refusal's stale error on correction; added native assertions compile but remain unrun. Report round 3 records every gate, failed/interrupted attempt and per-file parsed proof.

The ignored `218b-r1/queue.sh` is syntax-valid and **unstarted**; it includes the required InputsCoreTests/InputsParityTests plus all duty/setup/backup/reference classes, SE@26.0 before Pro Max@27.0, and completion markers. Native runtime and protected owner-file/privacy acceptance remain planner-local under the builder's explicit no-simulator/no-protected-read instruction. No push or merge.


### §81 continuation: 218b round 4 native failure repair (2026-10-13)

Planner-started r1 SE finished 50 passed / 4 failed / 2 skipped; its nonzero result correctly prevented Pro Max. Four separate builder fixes against `204a301`: `7201e0c` attaches the existing native KeyboardDoneBar once to the Doctor sheet (captured focused FTE decimal pad had no Done); `61ff53b` mechanically changes only the Files export envelope's expected schema 4→5 under C2; `b14055c` resigns name focus before department creation and adds the proven Return-before-Create path/keyboard assertion to the checks test (failure was before its checks assertions, with keyboard open and creation busy); `cd8a124` retains the strict session audit while shrinking its invented fixture and waiting for keyboard dismissal/autosave/stable geometry. The cold-creation cause and audit mitigation require planner runtime confirmation; no post-fix device pass is claimed.

Every original assertion and audit call remains; Setup assertion lines 154→161, Backup 20→20, audit calls 29/3; UITestSupport/audit rules are byte-identical. Schema remains 5, engine/core/web/generator/frozen/generated/design files unchanged. No F2 refresh occurred. Fresh host gates all EXIT 0: typecheck, full web 1063/1063 (116 files), every five make check, exact lock-free build-for-testing. Ruling L reference launcher load 14.49 after one 60-second wait from 27.75, all stages optimal, no retry or regeneration. Build has only the same three AppIntents metadata warnings.

Round-4 report records exact source evidence, diagnosis limits, per-fix commits, design-law inventory and gate logs in ignored `apple/.build-out/218b-r2/`. `218b-r2/queue.sh` is syntax-valid and **unstarted**, identical to r1 except its round comment/output directory: shared-lock SE@26.0 → Pro Max@27.0, same eleven classes and markers. Builder scope DONE; native acceptance WIP, planner starts queue. No private reads, simulator execution, push or merge.

### §81: H2, planner ruling 2026-10-14

The iOS 26 SE audit can flag high-contrast AX5 dark-mode StaticText inconsistently; the planner measured Calls and Weekends worked at 14.96:1 (foreground 230,238,236; background 18,26,28). The shared audit helper may excuse a **contrast** issue only when the reported element is **StaticText**, its frame is finite, non-empty and fully inside the measured window, and **that element's own screenshot** measures at least **4.5:1**. WCAG 2.x relative luminance is computed from sRGB pixels; background is the 10th-percentile luminance, foreground the 98th percentile, and the ratio is `(foreground + 0.05) / (background + 0.05)`. The unrounded ratio determines the outcome. Each H2 excuse prints `AUDIT-ISSUE measured <ratio>:1 (H2): <issue>` and attaches that element screenshot.

A ratio below 4.5, a non-StaticText element, another issue type, invalid/partly out-of-window geometry, or an unmeasurable image receives no H2 exemption. H1, all existing chrome/off-viewport rules, label-specific expected failures, audit retries and strict stopping remain unchanged. `apple/scripts/test-audit-contrast.sh` runs the same image measurer on the macOS host with synthetic images, without a simulator. It covers 15:1 passing; 4.4:1 and 3:1 failing; a single-colour image, missing/transparent images, percentile outliers, the exact unrounded threshold, issue/type eligibility and frame boundaries.

### §81: H3, planner ruling 2026-10-14 (amends H2's percentiles)

Round 9 showed H2's fixed percentiles misreading thin light-mode text. The Weekend Block hint is solid Muted `#5c6360` on Surface `#ffffff`, which is 6.1607:1 from the tokens and from the screenshot's own solid pixels. But its glyphs cover only 7.615% of the element screenshot, so the 10th percentile landed on an antialiased edge pixel (RGB 125,131,128) and H2 computed 3.8672:1. The same happens in dark mode whenever bright text covers less than 2% of the crop. H3 replaces only how the two ends are chosen:

- **Low end:** the luminance of the darkest **exact sRGB colour** that covers **at least 1%** of the element screenshot's pixels.
- **High end:** the luminance of the brightest exact sRGB colour that covers at least 1%.
- Ratio: `(high + 0.05) / (low + 0.05)`, unrounded, against **4.5**.
- If fewer than two distinct colours each reach 1%, the image is **unmeasurable** and receives no exemption.

The rest of H2 stands: StaticText only, contrast issues only, finite in-window frames, the log line (now `AUDIT-ISSUE measured <ratio>:1 (H2/H3)`), the attached element screenshot, H1, the chrome rules, retries and strict stopping.

The host suite must add:
1. A synthetic replica of the round 9 element: about 7.6% solid `#5c6360` glyph pixels with an antialiased ramp, on `#ffffff`. It qualifies at about 6.16:1.
2. The same geometry with a solid 3:1 foreground. It stays strict.
3. The dark-mode mirror: about 1.5% solid `#e6eeec` on `#121a1c`. It qualifies.
4. An antialias-only or gradient image with no second colour reaching 1%. It is unmeasurable.
5. The exact 4.5 boundary.

All existing H2 host cases stay. Expected results may change only where H3 deliberately changes the outcome, and each such change must be named in the report.

Round 5 merged phase-2 `e458d7c` separately as `62b4f5f` without conflicts and passed the complete requested host gates and lock-free build. The two retained r2 SE failures are repaired in `2a22c17`: save.status is targeted in Settings on iPhone, and step navigation targets/stabilizes BackButton, waits for the stepper and clears the next step button of chrome. Every original assertion and audit remains. Runtime acceptance is reserved for the planner's unstarted `218b-r3` SE then Pro Max queue; no builder simulator run is authorized.


### §81 continuation: 218b Round 6 SE repairs (2026-10-14)

Clean local phase-2 merge `25270e1` brings planner `7516dae`; Apple-core tsc passes. The r3 SE result is 63 passed / 2 failed / 2 skipped. DoctorFormSheet had two KeyboardDoneBar modifiers and the captured keyboard Toolbar had two Done Buttons; the duplicate modifier is removed, and both focused-FTE stages now assert exactly one Done. All original assertions remain.

Session audit -56 occurs after keyboard-down, saved-status and stable-frame assertions, before any issue callback: H2 screenshot measurement was never entered. The captured Generic Department remains five pages / 2,300 pt with three unused Grade editors; the saved Academic Day field enters tab-bar glass. The session test removes only its invented unused Grades through the existing product/core controls, returns through a fresh Department entry, and requires all four fields/labels to settle in a measured clear content band before the unchanged strict audit. Original refusal/correction/default-removal assertions remain. This is a screen-cardinality/placement repair whose timeout effect needs the planner's r4 native result. No -56 retry, catch/ignore or audit-policy change is introduced; existing retries only apply after reported unlocatable issues.

Fresh serial proof: all 22 records EXIT 0, including workspace/Apple-core typechecks, web 1063, engines 357 each TZ, web build, H2 host 8/8, all five make checks, nine frozen variants on attempt 1 at load ≤20, and the exact lock-free build. No generator/frozen refresh occurred. Assertion/audit preservation is 221→229 and 30→30, no originals missing; H1/H2/shared helper are byte-identical. Complete report and all 149 design-law dispositions are recorded. The clean final HEAD is pinned in ignored `218b-r4/expected-head.txt`; guarded r4 queue is written/syntax-valid and unstarted, SE@26.0 then Pro Max@27.0. Builder scope DONE; native acceptance WIP. No protected file read, simulator test, push or merge into main/phase-1/phase-2.

### §81 continuation: 218b Round 7 Pro Max repairs (2026-10-14)

Planner r4 evidence at `f19d106`: SE 65/65 passed, Pro Max 62 passed / 3 failed. Compared Apple sources against `fd4f289` and inspected the three failing tests' screenshots, recordings, synthesized events and accessibility trees in `results/20261014-141323`. Backup refusal never reaches parsing: iOS 27 exposes an icon tile as a Cell, whose center falls on its wrapped filename. The picker now targets the real thumbnail and asserts dismissal. Round-5 `goToStep` placement regressed the AX5 Residents walk: a final 10 pt right-gutter drag activates Residents before the helper's intended tap. Placement now uses the outer left gutter and at least 44 pt pan travel. The settled BackButton path is retained.

Academic Day remains off after a parent-row coordinate tap near the viewport bottom. Its product view/toggle/operation are unchanged against `fd4f289`; no duty-hours/FTE/Done product regression is demonstrated. The test now places and settles the actual native Switch with 80 pt chrome clearance and requires the 0→1 value change, while preserving the original weekday-opening assertion and complete subsequent audit/journey. The precise iOS reason for the ignored coordinate tap remains a native verification limit. No product or TypeScript change, schema bump or golden refresh is made; F1/F2 remain binding.

No original assertion is removed; Setup/Backup audits remain 30/3, and the complete shared audit implementation, H1/H2, thresholds, retries, measurer/tests and DoctorFormSheet are byte-identical to `f19d106`. All nine fresh host gates pass: workspace/Apple-core typechecks, H2 host 8/8, all five make checks (reference all-optimal at load 7.54), and the exact lock-free build-for-testing EXIT 0. Full report, gate logs, preservation proof and all 149 design-law dispositions are under the round-7 report / ignored `218b-r5` evidence.

The guarded `218b-r5/queue.sh` is written, syntax-valid and unstarted, with final clean HEAD pinned. Same shared lock and twelve classes; **Pro Max@27.0 → SE@26.0**, both test legs run even when the first fails. A synthetic host-only aggregate-tail check covers all four result combinations without invoking the queue or simulator. Builder scope DONE; repaired native acceptance WIP for the planner. No protected read, question tool, simulator test, push or merge into main/phase-1/phase-2.

### §81 continuation: 218b Round 8 Pro Max target repairs (2026-10-14)

Comparison of the actual named Pro Max@27.0 tests: both Backup tests last pass in the requested set at 216b planner r11 `21a7eac`; r12–r14 do not run them. Presets passes r11, fails Contrast in r12, passes r13/r14, and last passes in 206b-r8 `fd4f289`. Full hashes/results/durations are in `218b-r6/comparison.json` and report Round 8. BackupSettings is unchanged from r11; 218b's round-7 thumbnail selector causes the current pre-open failure. The presets test/helper and SlotsStepView/SetupControls at `e1d1bd6` are unchanged from the latest green `fd4f289`.

At `e1d1bd6`, planner r5 Pro Max has 62 passed / 3 failed. Both Backup failures select a non-hittable thumbnail Image. Using the retained original Files failure tree's real File View/More/Cell selectors, iOS 27 now switches through Files' own More > List action, asserts List Mode, and opens the enabled, stable, hittable file Cell. Current Backup artifacts have recordings/events but no new textual tree; the report names that evidence limit. Exact opening/dismissal/refusal/restore/export assertions remain.

The full presets failure is the Medicine gap **Switch** staying 1 after a one-tap 1→0 request, not a stepper/minimum or identifier mismatch. Before/after trees show native frame `(347,649,63,28)` and value 1; its snapshot says enabled=true, and the event records a center-track touch `(378.5,663)` with no state change. iOS 27 now stabilizes the native frame, checks enabled/unchanged value, and taps within the current thumb (x=.75 on / .25 off). The precise UIKit reason for the ignored center tap remains unproved, and fresh pointer confirmation belongs to the planner queue. There is one tap and the original ten-second value assertion remains.

Both edits are guarded by iOS-27 availability: SE@26.0 retains the original picker body, native tap and all placement/keyboard/value waits. Setup outside tapOverride and shared support outside pick are byte-identical; all round-5–7 SE work and H1/H2 remain. Original assertion preservation: Setup 242→244, Backup 20→20, shared support 9→16, none missing; audits 30/3 unchanged. No product/core/web/schema/generated/frozen/design refresh. F1/F2/H2 stay binding.

All nine fresh host/build records exit 0, including Apple-core tsc, H2 host 8/8, all five make checks and the exact lock-free core/build-for-testing command. Reference stages are optimal at launcher load 18.83 after one wait, no retry; build has only the same three AppIntents notices. All 149 design-law dispositions are rechecked. The clean committed HEAD is pinned in ignored `218b-r6/expected-head.txt`; guarded syntax-valid queue is written and **unstarted**, Pro Max first then SE, both legs retained after first-leg failure. All four aggregate outcomes pass a host-only mock check. Builder scope DONE; native acceptance WIP. No r5 write, protected read, question tool, simulator test, stash, push or merge into main/phase-1/phase-2.

### §81 continuation: 218b Round 9 contrast-measurement STOP (2026-10-14)

Planner r6 Pro Max@27.0 has 64 passed / 1 failed / 2 skipped. The Weekend Block hint fails Contrast with `AUDIT-H2 stays strict: 3.8672`. Exported all 222 attachments for the failing presets test from `results/20261014-194233/iPhone_17_Pro_Max-27.0.xcresult` into ignored `218b-r7/evidence/attachments`, inside this worktree. The actual Element Screenshot `A708C7DF-E5AE-4AB8-811A-9C52768C7B60.png` proves solid Muted RGB (92,99,96) on white Surface, **6.160699276909439:1**. Source-token dark Muted/Surface is **6.7703726664:1**; the generated Apple catalogue passes both appearances too. No disabled/dimmed parent, opacity/foreground override or different hint-card background exists.

The 1086×113 PNG has 9,345 solid Muted pixels out of 122,718, only **7.615%**. H2's mandated 10th percentile selects antialiased RGB (125,131,128), luminance 0.22151086019922722, instead of the solid text. Its 98th percentile is white. The unchanged exact shared Swift measurer and independent pixel calculation both reproduce **3.8672486221344475**, so H2 correctly rejects according to its existing rule, but its percentile estimate is false-low for this light-mode image. No timing fix or app darkening is justified by the captured solid pair. Apple's independent selection of this hint is not explained beyond this evidence.

**STATUS STOP, not a new ruling:** What measurement correction, if any, is authorized for fixed-percentile handling of this captured high-contrast light-mode StaticText with less than 10% solid foreground occupancy? H1, H2, all thresholds, percentiles, eligibility, expected-issue lists, retries and assertions are unchanged. No product/test change is made pending planner resolution. Full reproduction commands, exact image checksum, source/asset ratios and evidence limits are in report Round 9.

The requested lock-free core + build-for-testing exits 0 with TEST BUILD SUCCEEDED and the same three AppIntents notices; unchanged H2 host tests pass 8/8. All 149 design-law points are rechecked. The r7 queue is copied/prepared, syntax-valid, clean-HEAD-pinned and **unstarted**, Pro Max first then SE, both legs always retained and host-mock checked. Its paths resolve. The planner must resolve the measurement STOP before starting it. All r6 artifacts and the planner's already-built SE run remain untouched. No simulator test, private input read, question tool, stash, push or merge.

### §81 continuation: 218b Round 10 H3 implementation (2026-10-14)

Implemented planner ruling H3 from base `69f084a`. The shared measurer counts exact converted sRGB RGB triplets, requires an integer-ceiling minimum of 1% of all pixels per colour, and chooses the darkest/brightest qualifying colours by WCAG luminance. Fewer than two qualifying colours is unmeasurable. The unrounded ratio and 4.5 threshold are unchanged. Shared audit support differs only in its required `AUDIT-ISSUE measured <ratio>:1 (H2/H3)` marker; the screenshot attachment, eligibility/frames, H1, chrome/offscreen rules, existing expected failures, retries and strict stopping remain byte-identical.

All eight H2 host methods remain; the deliberate expectation change is named in report Round 10: `testPercentilesDoNotUseExtremeOutliers` now measures the existing exactly-1%-white-on-black image at 21:1 instead of nil. Sub-1% stays unmeasurable. Added all five required H3 cases: 7.6% solid light text plus ramp at 6.1607:1, matching approximately 3:1 strict text, 1.5% bright dark-mode text, no-second-1%-colour unmeasurable image, and the exact unrounded 4.5 boundary. Host suite **13/13, EXIT 0**. The round-9 exact exported element PNG and shared Swift reproduction now yield **6.160699276909439:1**, qualifies, EXIT 0; image checksum unchanged.

The exact lock-free core + build-for-testing command exits **0**, TEST BUILD SUCCEEDED, with deterministic core/WASM/font checks and the same three inherited AppIntents notices. Evidence, preservation proof and all 149 design-law dispositions are under ignored `218b-r7/round10/`. The syntax-valid r7 queue is pinned to the clean committed round-10 HEAD and remains **unstarted**: Pro Max first, then SE, both always executed, same twelve classes and shared lock. All four aggregate outcomes pass a host-only mock. No r6 artifact write, simulator test, protected-owner read, question tool, stash, push or merge. Builder scope **STATUS DONE**; native acceptance remains WIP for the planner.

## 82. Plan 219b round-1 schema checkpoint (builder, 2026-10-13)

- User-assigned branch `plan/219b-cycles-app`, BASE `1b3e619`, inherited final 216b app/schema 4. Step 1 is `19d1305`; schema-independent Apple Step 3 is `9b0bd4a`.
- The 2026-10-13 serial schema ruling overrides older draft numbering: schema 5 belongs to 218b. 219b takes an explicitly assigned free number only after the preceding schema plan has merged into local phase-2. No number is taken now; no schema or migrate source changed.
- Checkpoint: web cycle drafts/forms and Apple through-core controls are implemented; all native tests remain unstarted. The planner starts the shared-lock SE/Pro queue at `apple/.build-out/219b-r1/queue.sh`. `plans/reports/219b.md` gives current evidence and pending gates; this is not whole-plan acceptance.
- Planner question: after 218b/schema 5 and the preceding schema plan merge, what schema number and phase-2 target are assigned to 219b? Await that notification before the required `--no-ff` merge into this plan branch and Step 2. Do not merge into phase-2.
- Both privacy commands exit 2 because this worktree lacks the protected local mapping. It was not read or copied; the planner's applicable local scan remains required. No push, PR, other-worktree mutation or simulator run.

### §82 continuation: 219b round 2 schema 6 implementation record (2026-10-15)

- Planner assignment received: schema 6, phase-2 target 77ab303. Merged with `--no-ff` as `78b6cce`; only `ops.test.ts` (219b cycle tests vs 218b duty tests, both kept) and `plans/DECISIONS.md` (§81 then §82, both kept) conflicted.
- Coordinated 5→6 on both readers (`types.ts`, `DocumentStore.swift`), mirroring 218b's `1eb494c` exactly: one validating pass-through `migrate5To6` using the engine's `cycleProblem` plus the Night-Float mutual exclusion, no repair or insert, and no write on refusal; old/new/future tests on both platforms; the future-reader fixture moved one above (`backup-v6.json` → `backup-v7.json`, outer/inner 7) and a new `backup-v6-cycles` golden carries a real cycle Slot through parse/migrate/export.
- Ruling-H parsed proofs (ignored `apple/.build-out/219b-r2/`): 17 refreshed backup fixtures, 13 import + 76 inputs + 121 setup golden states and the migrated-backup state each differ **only** by `schemaVersion` 5→6; the only new keys anywhere are the three new `backup-*-v6-cycles.json` files. No frozen engine golden or `reference-*.json` was regenerated; `make-reference.mts --check` passes over all nine.

### §82 continuation: 219b round 3 fix record (2026-10-15)

- The r2 iPhone 17 Pro Max leg failed `SetupParityTests.testCycleSlotUsesSharedDraftsPreviewAndRefusalBeforeIds` with 3874 vs 3851 bytes. Root cause, reproduced in Node against the shared sources: `sampleDepartmentRecord` wrote its record department-first and without `leaveEntitlements`, while `migrate()` (the same `persistence.ts` pass the web's `parseBackup` runs in `BackupFile.read`) rebuilds every record defaults-first and fills the missing key — `"leaveEntitlements":[],` is exactly the 23 bytes. The product fix is in the factory: the sample record is born complete, in migrate's canonical order, with the generic Preset's (empty) entitlements from the start. Verified: the full cycle-journey state now survives export/read/migrate byte-identically; nothing in `migrate` or the schema ladder changed.
- The same test's four `wrong refusal: nameTaken` and `cycle("conflict")` failures were a round-1 test-input bug, never run before r2: the refusal attempts saved a **new** Slot reusing the edited Slot's name, and the shared core judges the name before the cycle draft (pinned by the web's own "slotFromForm validates name, uniqueness, Grades and hours in that order"). The test now uses a free name for those attempts and restores the Slot's own name for the removal; every assertion stands unchanged, including refusal-consumes-no-id.
- The `SetupUITests` "Text clipped" on the duty-hours field (`setup.slot.hours.weekday.hours`, 123 pt wide at AX5) is fixed in the layout only: `SlotHoursGroup`'s start/hours row is an `AnyLayout` that stacks vertically at accessibility sizes, the pattern the app's other Setup rows already use. Regular sizes are unchanged, no audit exception was added and H1–H3 stand; 218b's assertions on that field (typing at regular size, AX5 label-clear geometry) hold by construction.
- One characterization snapshot (`Try a sample department`) was refreshed to pin the new record bytes; the diff is exactly the key order plus `"leaveEntitlements":[]`. No engine fixture, `reference-*.json`, backup/import/inputs/setup golden, schema file or audit rule changed; `make-{backup,setup,import,inputs}-goldens.mts --check` and `make-reference.mts --check` pass at the r3 head.
- Host gates, the lock-free build and the unstarted `219b-r2` queue are recorded in `plans/reports/219b.md` Round 2. Native execution and the planner-local real-file/privacy acceptance remain outstanding.

### §82 continuation: 219b round 4 fix record (2026-10-15)

- The r3 iPhone 17 Pro Max leg (results `20261015-061524`, 90/2/2 of 94) failed `ScanImportUITests.testCaptureControlsLightDarkAX5RTLAndLandscape` in its RTL leg: `import.photos` was tapped and the picker's own Cancel matched nothing for the full 15 s (twelve empty query polls; the picker host never presented). iOS 27 now gets `pick()`'s 30 s open budget plus one guarded re-tap — `import.photos` still hittable after the first 15 s proves no sheet presented (a presented picker covers it), so it is tapped again and the miss is screenshotted. iOS 26 keeps its exact 15 s path; the Cancel-appears, Cancel-tapped and dismissal assertions are unchanged.
- The same run failed `SetupUITests.testWalkSteps456`'s "the Academic Day switch turns on": the tap was synthesized to (378.5, 762), the dead centre of the settled, hittable native switch, and the value never moved. The row's geometry matches 218b's passing runs — round 3's `SlotHoursGroup` AnyLayout (AX sizes, Slot form sheet only) and the cycle controls moved nothing — so this is 2dd35a1's documented iOS 27 center-track swallow, not a layout regression. `tapSwitchThumb()` targets the current thumb's quarter of the native track on iOS 27 (Academic Day switch and the same walk's two senior-Grade taps); iOS 26 keeps the centre tap; every assertion stands.
- The run's eight "Invalid frame dimension" runtime warnings are inherited (the r2 run records the same eight before round 3's layout change); no audit rule, excuse or H1–H3 handling changed, and no product source changed at all this round.
- Gates: typecheck, core tsc, web 1089/1089, and the lock-free build (`build-core.sh` && `build-for-testing` into `dd-219b`, deleted afterwards) all EXIT 0. The `219b-r4` queue (r3's classes, bin and scan media, Pro Max then SE, both legs always run) is written and unstarted; the head is pinned in its `expected-head.txt`.

## 83. Plan 217b app checkpoint: serial schema and bundle STOP (round 4, 2026-10-13)

- The owner assigns 217b rounds 1-2 to GLM and rounds 3-4 to Sol. This run starts at cc5f035, the planner's carrier of round 3's Step 4 WIP. Steps 1-4 are implemented; implementation commits and actual gate evidence are in reports/217b.md. No push, merge, PR or simulator test.
- Binding serial-schema instruction: 216b is schema 4; schema 5 belongs to 218b. 217b's number is assigned after 218b merges. Both current constants stay 4. Step 5 is not started; remembered department conventions, the incremental 217b migration, coordinated Apple bump, new backup/refusal tests and Step 6 contract notes remain pending. This supersedes the draft's fixed schema 5 and its build-time assignment text for this run; the builder never invents 218b's migrate step.
- Gate d also STOPs: BASE 1b3e619 main chunk 418.25 kB raw / 117.28 kB gzip; Step 4 checkpoint 450.45 / 125.37, +8.09 kB gzip. P23 / section 48 permits at most +5 kB. The builder retains the full feature/validation and existing library loading rather than adding a lazy split to evade the gate. No budget exception is inferred.
- Round-4 regression fixes: uncoded Slot names survive Excel/PDF export-review round trips; empty PDF legend is valid; repeated PDF headers join all date bands; wrapped multi-code conflicts remain refusals; mobile HTML legend is keyboard accessible and readable; published revision zero without importedFrom is preserved as history. Existing imported revision zero remains replaceable. No assertion/audit weakening or frozen regeneration.
- STOP: awaiting schema number, and bundle growth needs planner resolution before merge. Full gate diagnostics are recorded even though these STOPs prevent final acceptance.
- **B1 recorded (planner ruling, 2026-10-13) and round 2 outcome (2026-10-15).** B1 accepts the +8.09 kB gzip main-chunk growth (450.45/125.37 over BASE 1b3e619) as the structural cost of the four planned features; no lazy split to evade the budget, and Step 5 must stay within +1 kB of it. Schema 8 was then assigned to 217b after the 222b line (218b 5, 219b 6, 222b 7) merged in at 91f25c4. Round 2 (resumed run) implemented remembered code conventions on DepartmentRecord and the validating pass-through migrate7To8 (Slot codes + conventions), bumped web and Apple together, added the backup-v8-codes golden with the Arabic code round trip, moved the future fixture to v9, refreshed every schema-dependent golden with parsed 7→8-only proofs, appended the 207/208 contract notes, and held the budget: the merge commit alone builds 464.70/128.72 and the final head 464.22/128.65, i.e. Step 5-6 adds -0.07 kB gzip. All round-2 gates green; the 217b-r2 queue is written and unstarted. See reports/217b.md Round 2.

## 84. Plan 230a phase-1 record: directory without the schema step (builder, 2026-10-12)

- **Status:** PHASE-1 COMPLETE per the round-2 ruling (X1/X2, 2026-10-12). Report at `plans/reports/230a.md`. **Renumbered from §62 in the 2026-10-15 phase-2 merge** (d611c7b already carried a §62; this becomes the next free number).
- **What phase 1 built:** the directory model and strict validation (extension/direct/switchboard/pager, never mobile; exact digits with leading zeros and `+` kept; bilingual labels with EN-first order; RTL-safe `<bdi>` digits), locale-free pure ops with injectable ids/today, bilingual search over both Arabic digit families, the `extensions` web screen with `t()` strings throughout, 57 new unit/component tests, browser e2e (journey + RTL digit-order) and axe light/dark on chromium and webkit, and the web build.
- **Persistence gating (binding on phase 2):** `SCHEMA_VERSION` stays 3 on both platforms and `migrate()` is untouched, so no new field reaches saved documents. The screen runs on a phase-1-only in-memory store (`apps/web/src/features/directory/directoryStore.ts`) that says so on screen ("not included in backups yet"); the strict validators it will need (`validateHospitalRecord`, `validateDirectoryEntry`) are written and tested but unwired. `AppState.hospitals`, `DepartmentRecord.hospitalId`, the 4→5 `migrate()` step on the merged phase-2 base, the Apple schema/golden edits, and the old-reader harness are all phase-2 work, enumerated file by file in the report.
- **Gates observed:** full web suite 116 files / 1029 tests pass (incl. tokens/icons checks); new suites pass under America/New_York and Asia/Riyadh; typecheck, `lint:rtl`, and build clean (main gzip unchanged at 118.19 kB); staffing-default golden agrees; privacy scan 0 hits; all three assigned mutations (mobile type, dropped leading zero, swapped AR/EN labels) failed tests before restore.
- **No product choice or STOP:** no engine change, no new dependency, no Apple edit, invented data only; the round-1 STOP (commit `eb8597f`) stands resolved by the X1/X2 split, not by touching the schema.

## 85. Plan 230a phase-2 record: schema 9 hospital directory shipped (builder, 2026-10-15)

- **Schema 9 belongs to 230a** (planner assignment, 2026-10-15), after 218b 5, 219b 6, 222b 7 and 217b 8 merged through `d611c7b` (merged here as `a07b26e`, one DECISIONS conflict resolved by renumbering phase 1's record from §62 to §84). `SCHEMA_VERSION` is 9 on web and Apple together.
- **Migration:** one appended validating step, `migrate8To9` — absent `hospitals` loads as `[]`; a present one must be an array of strict `validateHospitalRecord`s (missing id/name/entries, unknown contactType/status/provenance, empty-digit or non-normalised numbers, bad dates all refuse with nothing written); `DepartmentRecord.hospitalId` must be a non-empty string when present. No earlier step renumbered; documents 1–8 load with department JSON unchanged.
- **State:** `AppState.hospitals: HospitalRecord[]` (required, always written); `emptyState()` carries `hospitals: []`; store actions `addHospital`/`updateHospital`/`deleteHospital` (delete unlinks departments, never deletes them); the Extensions screen runs on persisted state and `directoryStore.ts` is deleted. The directory rides every backup; old readers refuse schema-9 documents/backups before migration (frozen schema-8 guards, web and Apple) and future 10 is refused outer/inner.
- **Goldens:** future fixture `backup-v10.json` (was v9); new `backup-v9-directory` original+parsed+export golden (invented "Ward A Hospital"/"مستشفى التجربة", Kitchen/المطبخ, 0123/+96611234567/059/9207, confirmed switchboard, retired entry, `hospitalId` link); every schema-dependent golden refreshed with a parsed diff proving only `schemaVersion` 8→9 plus the added `hospitals: []`, each named; `scan-script.json` refreshed via `make-scan-goldens.mts`; setup/import/inputs/reference goldens regenerated, all six `--check` green; nine frozen staffing replays pass at attempt 1.
- **Gates (actual):** web typecheck, `tsc -p apple/core`, web 123 files/1225 tests and engine 17 files/357 tests each pass under America/New_York and Asia/Riyadh; `lint:rtl` clean; build main 476.27 kB raw/131.06 kB gzip vs d611c7b's 464.22/128.65 (+2.41 kB gzip, within the 5 kB budget); extensions+persistence+guarantees e2e 40 pass on chromium and webkit (axe light/dark, `?dir=rtl`, reload proves persisted state, IndexedDB schema 9); privacy 0 hits; lock-free `build-core.sh` + `xcodebuild build-for-testing` (dd-230a) exit 0 with the 3 pre-existing warnings only. New `DirectoryTests.swift` + `fixture-directory.json`; `BackupFileTests`/`DocumentStoreTests`/`BackupUITests` version cases moved to future-10/"up to version 9".
- **Queue:** `apple/.build-out/230a-p2/queue.sh` written and NOT started — 217b-r2's 19 classes plus `DirectoryTests` (20), the same `bin/` load-gated npx and scan-media PNG, HEAD-pinned via `expected-head.txt`, Pro Max@27.0 then SE@26.0, both always run.
- **No product choice or STOP:** owner answers stand (hospitals user-created and optional; no X3b server — directories stay on the device; synonym review skipped for 230b). No engine change (`git diff a07b26e..HEAD -- packages/` touches no engine source), no new dependency, invented data only.

## 86. Plan 220b record: call types, app half, schema 10 (builder, 2026-10-15; reconstructed)

- **Reconstruction note (221b, 2026-10-15):** 220b's report (`plans/reports/220b.md`, branch head `9be3af1`) says its registration included "README 220/220b rows, DECISIONS §86", but no 220b commit ever touched `plans/DECISIONS.md` or `plans/README.md` (verified: `git log 412a106 -- plans/DECISIONS.md plans/README.md` is empty), and its `BackupUITests` envelope pin still read schema 9. This entry is reconstructed from 220b's own report and the merged source; the README rows and the envelope pin were completed by 221b's round-2 merge.
- **Schema 10 belongs to 220b**, after 230a's 9. `SCHEMA_VERSION`/`DocumentStore.schemaVersion` 10 together; one appended validating `migrate9To10` (Slot `presence`/`tier`/`primarySlotId`, `homeFactor` on the seven rest/hours rules, `callBackHours` on stored Calls; a dangling primary link loads and the engine's setup checks report it), nothing inserted, earlier steps never renumbered. Future fixture `backup-v11.json`; `backup-v10-calltypes` golden (Arabic-named home backup linked to its primary, 0.5 home factor, 3.5 h call-back); every schema-dependent golden refreshed with schemaVersion-only parsed diffs; `scan-script.json` via `make-scan-goldens.mts`.
- **App half:** Slot-form presence/tier/backup-link drafts in `slotFromForm` with omit-at-default and link refusals; plain-text identity in the grid/legend/panel and exports through shared builders; `setCallBackHours` as data only; Apple controls through the unchanged core kinds; 17 xcstrings keys added only. Queue `apple/.build-out/220b-r1/queue.sh` written unstarted. Details, gates and 8 mutations: `plans/reports/220b.md`.

## 87. Plan 221b record: fairness measures, app half, schema 11 (builder, 2026-10-15)

- **Schema 11 belongs to 221b**, stacked on 220b's 10 (merged as `a9306da`). `SCHEMA_VERSION`/`DocumentStore.schemaVersion` 11 together; one appended validating `migrate10To11` — the four static weights and per-class burden weights finite and not negative, `weekendUnit` one of episodes/days/hours, `lateFinishAfter` a 24-hour HH:MM clock, Slot `burdenClass` text, and the extended Opening Balance counts finite and not negative; nothing inserted, earlier steps never renumbered. Per F5, an empty `burdenWeights` map, weights at 0 and unknown class keys all load (presence, not positivity); malformed shapes refuse with nothing written. `repairOpeningTotals` now carries the 221 counts through (the round-trip test caught it dropping them) while an all-zero legacy row still goes.
- **Goldens:** future fixture renamed `backup-v11.json` → `backup-v12.json`; new `backup-v11-fairness` original+parsed+export golden (every 221 field configured, burden class `حار` priced at 5 with an unpriced `take`, weekend unit days, threshold 18:30, extended Opening Balance); every schema-dependent golden refreshed with a parsed diff proving only `schemaVersion` 10→11 changed (21 backup files, setup/import/inputs goldens' embedded states, `scan-script.json` via `make-scan-goldens.mts`); the three engine references byte-identical; the frozen `--fairness` golden never regenerated.
- **App half (build rounds 1–2):** Rules-step measure weights (optional, explicit zero keeps presence), department late-finish threshold, weekend-unit select and burden-class weight list through the shared `setBurdenWeight` op (one stored key order everywhere, §44); Slot-form burden-class tag; plain-text fairness columns (bands only where priced, per-measure eligible exposure as an inline second number) with YTD parity; compare ranges per Grade and per class; Apple parity controls through the core, xcstrings keys added only. Q5: 220b's plain-text words for home/backup are the bare `home`/`backup` — the columns use the same words with header-case capitalisation, no change needed.
- **Gates (build round 2 — corrected):** this entry originally claimed "all six golden `--check` scripts pass", which was false: the round-2 gate table ran only five (backup, setup, import, inputs, scan) and never `make-reference`, leaving `golden-migrated.json` stale at schema 10 while everything else moved to 11. The table's other rows (web 125 files/1269 tests; engine 357 tests in both zones; build budget; both schema mutations caught; frozen replays) were real host runs. Full evidence: `plans/reports/221b.md` §Round 2.
- **iPhone round 1 (`221b-r1`, at `e45d2e2`) was refused at preflight:** `make-reference --check` reported `apple/EvenrotaTests/Fixtures/golden-migrated.json` stale, so no simulator test ever ran and the r1 queue never started. **iPhone round 2 (`221b-r2`)** fixed that and re-prepared the run: merged 220b's round-2 fixes (`f5a1418`: `BackupFileTests` derives the future version from `DocumentStore.schemaVersion + 1`, so this schema-11 branch expects 12; AnyLayout AX stacking in `SlotsStepView.callTypeSection`) and phase-2's host gates (`d58dcdb`: `npm run check:schema`, `test.sh --preflight`, the canonical test-class list); regenerated `golden-migrated.json` with a parsed proof that only the root `schemaVersion` 10→11 differs (migration inserts nothing, per F5); added one burden-class UI journey (`SetupUITests.testFairnessBurdenClassSavesAndReopens`, invented Arabic class name, save-and-reopen persistence, the Rules screen's accessibility audit) with the burden rows stacked at accessibility sizes (§82); re-ran every gate including the two new host gates; queue `apple/.build-out/221b-r2/queue.sh` written unstarted (SE leg first, then Pro Max). Evidence: `plans/reports/221b.md` §Round 3.

## 88. UI-test hardening: one more pixel-verified contrast false positive, and List rows at a window edge (planner decision, 2026-10-28)

- **Contrast (extends §52/§77).** On iPhone SE iOS 26.0 (run `20261028-171934`, `InputsUITests.testWalkTheFiveTabs`, light, default size) the strict audit's first attempt reported a contrast issue on the "Add request" button (`inputs.requests.add`, frame 16,382.5 129.5×44). The planner measured the pre-audit screenshot of the same screen: the button's text is exactly AccentStrong `#095c50` on Surface `#ffffff`, 7.90:1 by the H3 method (white 75.7 %, text 5.9 %, border `#e2e0d8` 3.5 %). The audit itself had scrolled the content 23.5 pt (frame 359 in the tree 2 s before, 382.5 in the issue), and attempt 2 of the same audit, 1.8 s later, did not report it. The same button is flagged only under the tab bar elsewhere (excused as glass). **Decision:** the §52 expected-failure match also covers a contrast issue on the Button whose label is exactly "Add request" and whose identifier is `inputs.requests.add`, with the same guards (contrast type only; not offscreen, under chrome or in either glass band); it is re-raised as a non-strict expected failure. Every other issue stays strict, and located failures are still carried across attempts.
- **List rows at a window edge (`ListEdge`).** In the same run `ShellUITests.testLargestTextSizeInDarkModePassesTheAccessibilityAudit` failed on two contrast issues with no element on all three attempts, at the dark AX5 Engine check with the calls row placed in the clear band. The tree shows the warmup cell crossing the window's top edge (-116…124) with both of its texts in the window; the two phantoms match those two texts. The warmup audit in the same run had the calls cell crossing the bottom edge with no text in the window, and passed; r9's phantom was the warmup value across the Pro Max's bottom edge. This audit position is new in this branch (`71f71db`); the 12 Oct runs audited only the top of the screen at AX5. **Decision:** before an Engine check result audit, the row is also placed, from measured frames, so that no List cell crossing a window edge shows text in the window, trying the nearest such move each way (a direction that does not move is treated as blocked). The audit always runs. Where no reachable place avoids such texts, the caller passes their count, and on the last attempt at most that many *unlocatable contrast* issues are re-raised as a non-strict expected failure (`AUDIT-ISSUE expected (List edge cell, DECISIONS §88)`). Located issues, every other issue type, and any further phantoms stay strict. Astra's review (2026-10-28) replaced a first version that skipped the whole audit there; it also narrowed the "Add request" match to that label, identifier `inputs.requests.add` and Button type, and asked `test.sh` to refuse an `EVENROTA_SCAN_MEDIA` that is not a readable file.

## 89. UI-test hardening and the Apple UI pass merged on iPhone evidence; the iPad simulator failures are pre-existing (planner decision, 2026-10-29)

- **Merged:** `claude/dreamy-shtern-57df0a` (UI-test hardening, §88, plus the pan retry `1a90e14`) and `plan/apple-uiux` (`7aa169f`, Opus). The merged tree equals `integration/20261028` at `74be057`.
- **Matrix** `20261028-210831` on `71fe00c`, with the invented scan image:
  - iPhone SE 26.0: 147 passed, 1 failed, 7 skipped;
  - iPhone 17 Pro Max 27.0: 149, 0, 7;
  - iPad Air M3 26.0: 127, 19, 2;
  - iPad Air M4 27.0: 122, 20, 3.
- **The SE failure was a dropped drag.** In `testStaffingCountsAndOpeningLists` a −136 pt Slot-form leg moved 0 pt. The same leg from the same state moved 136 pt in run `20261028-171934`.
  - Fix: `panContent` tries a leg that moved nothing once more, further inside the band (`ContentPan.starts`, geometry-tested), before calling it a scroll boundary.
  - SE rerun `20261029-065342`: that test, the geometry test and the dark AX5 Shell test passed.
  - The cycle test lost keystrokes once: only "2" of "2026-03-29" arrived, and no pan came before it. It passed alone in `20261029-082825`.
- **The iPad failures are pre-existing.** Muse Wonder reran the M3 failures at phase-2 `98b2cf7` (`20261029-071739`): 15 fail with the same errors. The other 3 pass alone at both `98b2cf7` and `71fe00c` (`20261029-085440`). The causes:
  - tests tap a tab bar that the iPad's sidebar does not have;
  - earlier suites leave the window at 820×486;
  - drags start at x=8, on the sidebar;
  - keyboard focus and switch placement fail in form sheets;
  - the landscape test expects `section.card`, but Monthly Inputs has `inputs.card`;
  - the M4 adds the iOS 27 Files picker's "View options" step.

  Merges since 208 were checked on the two iPhones only, which is how these went unseen.
- **Decision:** the merge proceeds on the iPhone legs. iPad UI legs are recorded, not gating, until plan 223 merges. Plan 223 must merge before 210b's native gate, and new 210 UI tests must still pass on both iPads. The real-iPad rechecks (§43, §52) are unchanged.
- **Affected plans:** 210, 223.

## 90. Plan 210 adopted; building waits for the gates (planner decision on the owner's direction, 2026-10-28/29)

- **Owner direction (2026-10-28):** write plan 210 now. The real-iPhone test comes first, and building waits for it (§38, §47).
- **Plan:** `plans/210-apple-rota-editor.md`.
  - Drafted by Astra (xhigh) and reviewed independently by Muse Wonder (xhigh) and the planner. The planner's 15 rulings were applied in `6c21d29`, and the plan was adopted at `47325f2`.
  - Split:
    - 210w: shared ops and generation policy;
    - 210a: bridge and generation lifetime;
    - 210b: Draft month;
    - 210c: Call editing, Find cover, Swap, Undo and discard;
    - 210d: What would it take, integrated evidence and checkpoint 2.
- **Roadmap changes:**
  - Find cover moves from 211 into 210c. 211 keeps first Publish, Publish Revision, automatic backup and history.
  - What would it take stays unpublished-only, as on the web.
  - Web-first behaviour corrections (C1–C3) are separate, reviewed commits.
- **Gates:** 210a onward needs the real-iPhone pass. The planner compares each seed's `callsSha256` with the Node baseline. It also needs this merge (§89).
- **Open owner question:** may 210w, which is pure shared TypeScript, start before the real-iPhone pass? Recommended: yes. Until the owner answers, 210w waits too.
- **Affected plans:** 210, 211 (the Find cover handoff), 223.

## 91. Annual subscription unit: Apple purchaser, not Doctor (owner answer, 2026-11-06)

- **Question:** Does "per member" mean one subscription per Apple purchaser or a charge for each Doctor recorded in a Department?
- **Owner answer:** "One subscription per Apple purchaser."
- **Decision:** One annual Apple subscription per purchaser; no seat accounting or per-Doctor charge. The annual SAR price remains an open owner input. This answer does not authorize Family Sharing, app integration, an upload or a release.
- **Affected plan:** [240 — Apple-only annual subscription](240-apple-subscriptions.md); related [launch preparation](../docs/research/apple-subscription-launch.md).
- **Source:** [Owner confirmation in the subscription session](https://app.devin.ai/sessions/143d188eb2ba4e739fde238a574a457d).

## 92. Annual subscription launch price target (owner answer, 2026-11-06)

- **Question:** Use SAR 199/year as the target launch price after the three-month free trial?
- **Owner answer:** "Yes, target SAR 199/year."
- **Decision:** Target SAR 199/year per Apple purchaser after the three-month trial. This resolves the open price input recorded in §91; the purchaser-based billing model is unchanged. Verify the exact available App Store Connect price point before configuration, and obtain owner approval if a different point is needed. Display StoreKit's localized price, not a hard-coded SAR amount.
- **Boundary:** This records a target price, not completed Apple configuration, submission or release authorization.
- **Affected plan:** [240 — Apple-only annual subscription](240-apple-subscriptions.md); related [launch preparation](../docs/research/apple-subscription-launch.md).
- **Source:** [Owner confirmation in the subscription session](https://app.devin.ai/sessions/143d188eb2ba4e739fde238a574a457d).

## 93. Public developer and support contact (owner answer, 2026-11-06)

- **Question:** What legal developer name and public support email should the privacy and support pages use?
- **Owner answer:** Faisal Saeed Alqahtani; Faisal1420h@outlook.com.
- **Decision:** Use this name and email publicly in the privacy-policy and support-page drafts. These details were supplied for publication, not inferred from Git metadata.
- **Boundary:** Mailbox delivery, support-data practices, public URLs, effective date and final policy approval remain unverified or pending. This does not authorize publishing the pages or submitting the app.
- **Affected plan:** [240 — Apple-only annual subscription](240-apple-subscriptions.md); related [privacy](../docs/research/evenrota-privacy-policy.md) and [support](../docs/research/evenrota-support.md) drafts.
- **Source:** [Owner confirmation in the subscription session](https://app.devin.ai/sessions/143d188eb2ba4e739fde238a574a457d).

## 94. Launch-plan decisions D1–D3, D6, D7 (owner answers, 2026-11-17)

- **Question:** The five blocking decisions of [Plan 241](241-app-store-launch.md): hosted CI, the Extensions directory in version 1.0, the Fairness table at large text, the lowest iOS version, and who writes to the subscription branch.
- **Owner answers:** "Get hub billing has been fixed. Regarding the extension directory in version one, yes, do it. Regarding fairness table, that doesn't scale with large six, fix it. Regarding lowest iOS version, okay, no problem with me. Regarding subscription branch, yes, confirming it, and it will be through iOS. So the payment will be through Apple itself, and it will be by my name."
- **Decisions:**
  - **D1:** Hosted CI stays a required gate; no substitute rule. The owner reports the GitHub billing problem fixed. It counts as restored only when a hosted run starts and finishes.
  - **D2:** The 230c Extensions directory is in version 1.0.
  - **D3:** The Fairness summary table is fixed to scale with Dynamic Type. No audit exemption.
  - **D6:** Raise the minimum iOS version from 26.0 to 26.5, so that every supported version is one the verification Mac can test. The owner's answer accepted the recommendation put to him ("I recommend raising it to 26.5"); it did not name the number.
  - **D7:** The subscription session is the only writer to `plan/apple-subscriptions`. The Mac session verifies and reports.
- **Restated, unchanged:** payment only through Apple in-app purchase on iPhone, under the owner's own name on his individual developer account (§91–93).
- **Boundary:** D6 changes the Xcode project, which is a shared file; it is applied by the design owner or after the shared-file handoff, not from this branch. D4, D5 and D8–D12 remain open. None of this authorizes a merge, TestFlight upload, App Review submission or release.
- **Affected plans:** [241](241-app-store-launch.md), [210](210-iphone-execution.md), [230c](230c-apple-extensions.md).
- **Source:** [Owner answer in the subscription session](https://app.devin.ai/sessions/143d188eb2ba4e739fde238a574a457d).
