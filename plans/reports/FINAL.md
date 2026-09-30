# FINAL — Phase 1 completion report and review package

**Tag:** `phase-1-complete` at `phase-1` commit `da62882` (immutable; never moved). This file is
written on `plan/final-report` and merged to `phase-1` afterwards — the tested tag and this
report commit stay distinct.

**Rewritten baseline:** pre-sanitisation `phase-1` tip `dc76daaf` → post-sanitisation lineage;
current tip `da62882`. Never pushed; no remote exists.

## Run summary

Plans 017(+x/y/z/w), 008–015 executed strictly sequentially by supervised builders, one
`plan/NNN-slug` branch each, planner-verified (done criteria re-run + one regression mutation per
plan) and `--no-ff` merged. Merge commits on `phase-1` (chronological):

| Plan | Merge commit |
|---|---|
| 017 (F1–F5 of 8) | `7086755` planner-contract merge; builder commits `a9b09f8`…`12352b5` |
| 017 (F6–F8, acceptance) | `2f90fe0` "Merge plan 017" |
| 017x (history classification) | `dc76daa` |
| 017y (alias-spelling gate fix) | `13642f6` |
| 017z (metadata classification) | merged pre-`7b3d6b4`; tip commit `9ed888f` |
| 008 | `f477a7f` |
| 009 (+spec fix) | `5b44b9c`; fix merge `8599bfc` |
| 010 | `c74dba4` |
| Checkpoint review + follow-ups | `10ba3d9`, `a61fcbc`, `7600338`, `cc44ce3` |
| 011 | `833b40d` |
| 012 | `700ab1c` |
| 013 | `b3ef6c7` |
| 014 (+spec fix) | `67c2893`; spec merge `d122dbd`, entry-13 merge `13e1c86` |
| 017w (phantom-import fix, 014 re-run) | `e88c655` |
| 015 (+offline/hygiene gate fix) | `3811b18`; fix merge `e58f42f` |

## Fresh command outputs at the tag (this machine, 2026-10-01)

```
npm run typecheck                  → exit 0
npm test                           → exit 0; engine 41/41; web 460/460
npm run e2e -w @rota/web           → exit 0; 98 passed (Chromium + WebKit, 2.9 min;
                                     real-size phases cold 3.8 s / warm 4.8 s / after-reload 5.3 s)
npm run lint:rtl -w @rota/web      → exit 0 ("RTL lint passed")
npm run build -w @rota/web         → exit 0; main 347.33 kB (gzip 97.12 kB);
                                     lazy: RotaScreen 54.79/15.46, InputsScreen 25.96/6.21,
                                     FairnessScreen 11.68/3.19, CompareScreen 10.63/3.67,
                                     pdfjsBrowser 431.81/129.59, pdfmake 971.35/346.20,
                                     exceljs 929.56/256.44, jszip 95.96/28.50, xmldom lib 84.84/30.43,
                                     Droid fonts 284.78+292.43, pdf.worker asset 1265.41,
                                     highs.wasm 3531.38; >500 kB warning: pdfmake (NEW, deviation 13)
                                     and pre-existing exceljs
npm run check:privacy              → exit 0; 0 hits (306 tracked files); metadata exempt 0
npm run check:privacy -- --history → exit 0; 0 hits across 109,942 history lines;
                                     metadata occurrences (exempt): 756
```
(exit codes re-captured unpiped; outputs archived under /tmp/final-*.txt for this session only)

## Real-file evidence (counts only; per-plan reports hold the details)

- **April xlsx (017):** wizard import, defaults — 5 included Slots (both PHC excluded), 150 April
  Calls, 5 Units, 47 Doctors; vs `realCalls['2026-04']`: identical 142, spelling-variant 8 (alias
  evidence in the ignored mapping), different-person 0, missing 0.
- **May/June PDFs (008):** 31 dates/155 Calls and 30 dates/150 Calls through the actual wizard;
  revision `1st revise` + dates; 2 signature pairs each; vs `realCalls`: May 144+11v, June 137+13v,
  0 different-person/missing/extra; 31 May explicitly inspected.
- **Real department exports + round trip (012):** all three exports for April–June; Excel round
  trip through the wizard (explicit replace tick): identical 150, missing 0, extra 0;
  duplicate-merge variant through the F1 repair: identical 150, missing 0, extra 0; real-department
  PDFs render on ONE page.
- **Compare with the engine (014, re-run by 017w):** sessions entered for the 10 included-Call
  consultants (DECISIONS §13 scope); table — real empty 0/0/0, engine empty 0/0/0, real OR-Day
  breaks 4/8/11, engine OR-Day breaks 0/0/0; generation 2.1/3.2/2.2 s, all "Best possible"; the
  earlier all-zero OR-Day row was a reporting error, corrected by the 017w re-run.
- **Real-department solves** run 2.1–3.2 s after the 017w de-inflation (70→43 doctors); the 20.7/20.8 s
  time-limit artifacts were caused by the phantom imports and are gone.

## Deviations, judgement calls and open doubts (consolidated)

1. **017 run split (interim report commit `f54473c`):** the first builder run stopped at F5 of F8
   on its own budget; the continuation finished F6–F8 on the same branch. Interim report commit
   remains in history, superseded by the final report.
2. **Privacy gate hardening during 017x/y/z (owner-approved checkpoint findings):** stream
   metadata classification (content = hits; author/committer metadata exempt-but-counted);
   the single `| Product owner |` row exemption; alias-spelling dictionary upgrade; the
   binary-asset allow-list (012) replacing a blanket NUL-byte skip that would have silently
   ignored committed .xlsx/.pdf (caught by planner review, fixed, tested).
3. **History sanitisation ran as three passes** (DECISIONS §7): pass 1 executed unintended-in-place
   on the real repo (working-directory slip in the rehearsal harness); recovery bundle existed;
   spec corrected and passes 2–3 completed the sanitisation. Final proof: 0 hits across all refs.
4. **`main` + `legacy-local-first` rewritten** despite §8.3's "leave main alone if it is clean":
   the legacy snapshot held 2 content hits (one blob line, one commit message), so the
   leave-alone condition was inapplicable under the all-affected-refs authorisation (DECISIONS §7).
5. **Plan 010 timing:** real-size browser medians (warm ≈ 4.5 s, cold ≈ 4.0 s, range 2.4–6.8 s)
   miss the master's ~3 s; engine bench 1.5–1.8 s optimal. Owner accepted the measured medians
   (DECISIONS §8). Later observed: real-department compares run 2.1–3.2 s after 017w's
   de-inflation.
6. **Plan 011 Safari sub-gate BLOCKED (deferred to this review):** three evidenced attempts hit
   Safari Developer-toggle walls; the owner's manual attempt exposed a real defect —
   `downloadBackup` serialised a pre-hydration store into a 207-byte empty-shell backup. Fixed on
   011 (guards + abort-with-alert + failing-before tests + cold-boot E2E; 60/60). Re-attempt
   procedure in `plans/reports/011.md`: one manual publish on `http://localhost:4173` (or scripted
   with the Developer toggles); the backup must parse to Revision 0 / 120 Calls / draft synced /
   pins empty. **The ?debugBackup=1 readout was removed in plan 015** (grep `debugBackup` → 0 in
   `apps/web/src`), so re-verification is the plain manual/scripted flow.
7. **Plan 012 scanner policy:** binary assets skipped only under checksum-verified font
   allow-lists; any other tracked binary fails the scan with exit 2 (DECISIONS §11) — a planner
   decision replacing a blanket NUL-byte skip that would have silently ignored committed
   .xlsx/.pdf.
8. **Plan 014 STOP → scoped resolution (DECISIONS §§12–13):** 17 of 27 consultant-grade imports
   unmatched to fixture consultants → root-caused by 017w as a real People-collection defect
   (contact-section Grade misattribution: plural `SPECIALISTS` unmatched; May PDF label shift);
   fixed; included-Slot import proven byte-identical; Step 4 re-run replaces the counts table
   (OR-Day real 4/8/11 — the original all-zero row was a reporting error). 17 unmatched held zero
   imported Calls.
9. **Plan 015 gaps (owner-directed continuation, evidence in `plans/reports/015.md` +
   `docs/phase1-checklist.md`):**
   - **G1** real-Safari publish backup re-attempt (this review; see 6).
   - **G2** first-use offline generation FAILS cold (HiGHS WASM loads on first solve; a failed
     cold attempt also leaves the worker's cached loader rejected until reload/cancel); warmed
     offline PASSES. Owner-directed documented gap; no service worker was added. A pre-warm/
     inline-wasm follow-up plan is the candidate fix.
   - **G3** licence families outside §2 pending owner review (DECISIONS §15): sax@1.6.1
     (BlueOak-1.0.0), big-integer@1.6.52 + buffers@0.1.1 (public domain/Unlicense),
     pako@0.2.9/pako@1.0.11 (MIT and Zlib) — transitive via exceljs/pdfmake; all permissive;
     checklist marks them "Pending owner review", not Done.
10. **Plan 015 flakes, recorded honestly:** one full E2E run had 4 load-flakes + 1 worker casualty;
    all re-run serially green at the same commit; 017w's first full run had one transient failure,
    two consecutive clean runs followed. The final tag run above was clean (98/98).
11. **Reports quote pre-sanitisation SHAs** (an intermediate attempt to rewrite them produced
    never-existent intermediates and was reverted); `plans/README.md` carries the provenance note;
    `.git/filter-repo/` holds the maps (`pass-1/` + current) and the FINAL ref-level old→new table
    below.
12. **017w forwarded observations (out of scope, unchanged pre/post):** the files' Units table
    names Unit 2's consultant by an alias spelling, so no attachments form for Unit 2 (all 7 point
    at Unit 1's consultant); Units 3/Breast name consultants the files never list elsewhere.
13. **pdfmake's lazy chunk (971 kB) exceeds the 500 kB build-warning limit** — new since plan 012 (the plan's own gate-d evidence shows it loading lazily on export only, and the build limit was untouched). Recorded as a deviation from master §5's "no new chunk warnings": the warning is informational for a lazy, action-triggered chunk; splitting it further would delay the export's first paint. The owner may order a size-focused follow-up (e.g. trimmed pdfmake build) at review.

## Sanitisation ref-level old→new

Per-commit maps for pass 2 were lost (overwritten by pass 3), so per-commit old→new chains are
not available. What is recorded and verified:

| Ref | Pre-sanitisation | Post-sanitisation |
|---|---|---|
| main | `a82ea11b` | `67512f95` (current; verified) |
| legacy-local-first (tag) | `a82ea11b` | `67512f95` (moves with main; verified) |
| phase-1 | `dc76daaf` | `phase-1-complete` = `da62882` (current tip; lineage advanced by plans 008–015 after the sanitisation) |

The 16 merged plan/advisor/worktree-agent branches were deleted after merge proof (all proven
merged into the rewritten `phase-1`); they have no current tips. Raw maps: `.git/filter-repo/pass-1/`
(pass 1) and `.git/filter-repo/commit-map` + `ref-map` (pass 3); pass 2's map was overwritten.

## Checkpoint verdict

`plans/reports/CHECKPOINT-010.md` — `CHECKPOINT VERDICT: ACCEPTED` (2026-09-30): three findings
(1 HIGH history hits from invented-name collisions → owner-authorised cleanup, DECISIONS §9;
2 LOW report-hygiene) all resolved and re-verified.

## Spec checklist

`docs/phase1-checklist.md` (plan 015) — every spec §§1–9 bullet rowed with implementation/evidence;
§10 Later. **Open gaps for this review:** G1 (Safari publish backup re-attempt — procedure above),
G2 (offline cold first-use — documented gap, owner decides on a pre-warm/inlined-wasm follow-up),
G3 (licence exceptions pending your review — DECISIONS §15). Everything else Done with
would-fail-if-broken tests, or explained per row.

## Reviewer instructions (summary)

Isolated worktree + your own install; run the seven commands; exercise real files through the
actual UI in a real browser (counts only); probe removals/zero/Arabic/time zones/re-import/
duplicates; re-attempt the Safari publish per item 6; check offline (G2 context), RTL, backups/
restore, bundle contents; read every report against its diff. Findings return to
`plan/NNNx-slug` follow-up branches with the same gates; a new completion tag would be explicit,
never a moved tag.
