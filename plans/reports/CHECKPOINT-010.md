# Checkpoint review: plans 017 → 010

**Reviewer:** independent fresh-context checkpoint (owner-approved, `plans/DECISIONS.md` §5).
**Scope:** plans 017, 008, 009, 010 against master §§2, 4–6, in the isolated worktree at
`.claude/worktrees/checkpoint-010`, detached at the phase-1 tip `12a412d`.
**Date:** 2026-09-30. **No tracked file was modified**; every probe ran and was reverted in
place; the only commit is this file on the branch `plan/checkpoint-010`.

## Environment

- Real `npm install` in the worktree (npm 10.9.8, node v22.23.2). A first attempt symlinked the
  main checkout's `node_modules`, which failed typecheck: the main tree's install is stale
  (`pdf-lib`, a plan-008 devDependency, absent). The real install matches the HEAD lockfile.
- Port 4173 free; `reuseExistingServer: false` honoured; one E2E server only.
- The git-ignored fixture mapping was copied in from the main checkout (untracked,
  `git check-ignore` verified) to strengthen the privacy scans, and removed afterwards.

## Gate results (all run fresh at `12a412d`)

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 (engine + web) |
| `npm test` | engine 41/41 (3 files); web 333/333 (51 files); 0 failed |
| `npm run e2e -w @rota/web` | **52 passed** (26 × chromium + 26 × webkit), 1.6 min; 0 failed, 0 flaky |
| `npm run lint:rtl -w @rota/web` | "RTL lint passed" |
| `npm run build -w @rota/web` | exit 0 (see sizes); only >500 kB warning is the pre-existing `exceljs.min` chunk (also present at the 010 BASE, per report 010) |
| `npm run check:privacy` | exit 0 — **0 hits, 245 tracked files**; dictionary: 224 xlsx + 44 pdf names (2 pdf-only), 40 phones, 43 ids, mapping present (43 names); metadata occurrences (exempt): 0 |
| `npm run check:privacy -- --history` | **exit 1 — 34 hits in 3 paths** (FINDING 1); 96,672 history lines; metadata occurrences (exempt): 528 |

Build chunk sizes (raw / gzip): main `index-*.js` 343.30 kB / 96.39 kB; lazy: `RotaScreen`
23.54 / 6.39, `InputsScreen` 25.94 / 6.21, `client` 151.93 / 48.91, `pdfjsBrowser` 431.81 /
129.59, `exceljs.min` 929.56 / 256.44, `jszip.min` 95.96 / 28.50, `lib` (@xmldom) 84.84 /
30.43, `xlsxMerges` 2.60 / 1.32, `papaparse.min` 18.69 / 6.79, `engine.worker` 147.66,
`pdf.worker.min` 1,265.41 (asset), `highs.wasm` 3,531.38. Main chunk identical to report 010.

E2E real-size timing journeys (both browsers): worker-side solve 2,819–6,567 ms across the
cold/warm/after-reload samples — inside the owner-accepted range (2.4–6.8 s, DECISIONS §8);
higher than the recorded warm median ≈ 4.5 s because this run used 5 parallel workers (report
010 notes concurrent runs contaminate timings). The recorded controlled medians remain the
accepted gate-e evidence; this re-run proves the journeys pass and Cancel/recovery works.

## Per-area verdicts

| Area | Verdict | Evidence |
|---|---|---|
| F1 merge repair + per-file errors | PASS | `xlsxMerges.ts`: lazy JSZip/@xmldom only through this path; exact `Uint8Array` view of the buffer; duplicate refs collapse; union-find groups — any multi-member overlap group loses **all** its merges; disjoint merges kept; count fixed; extra/empty containers dropped; parse errors throw a fixed message (no source XML); unchanged → original buffer returned. Wizard: nullable file list, per-file "{name} could not be read.", success retained beside sibling errors. Unit + wizard tests green. |
| F2 sanitisation + privacy gate | PASS at tip / **FINDING 1 in history** | Tip: 0 hits (245 files) with and without the mapping. History: 34 hits (below). Sanitisation commit `d727fff` touches exactly fixture/regressions/README/one explain.ts doc comment; 017x/017y/017z follow-ups merged. |
| F3 resident-wide Attachment overlap | PASS | `apply.ts`: overlap matches `residentId` only, inclusive bounds; overlap warns + skips; original retained. Test green. |
| F4 explicit month replacement | PASS | `apply.ts:197` `if (record.months[month.month] && month.replaceExisting !== true) continue;` — unticked months keep the old object (byte-identical). Mutation probe (a) killed it. |
| F5 spill containment | PASS | `keptRows = rows.filter(monthOf(row.date) === month.month)`; one `{n} rows outside {month}` warning per month choice; only the chosen month key is ever written. Direct-apply and wizard share `spillRows`. |
| F6 Date-header column | PASS | `findHeader` returns `{row, dateCol}`; data dates read from that column; Day required to its right; header-without-dated-rows → `importRota.warning.noDatedRows`. Tests green. |
| F7 required Grade | PASS | Validation before any construction: non-merged persons without a Grade, or with an unknown Grade id, throw the localised diagnostic naming them; no mutation, no partial record; merged sources resolve through targets. |
| F8 nullable month + warning keys | PASS (with FINDING 2) | `ParsedRota.month: MonthKey \| null`, majority or `?? null`; wizard `FileState` narrows to non-null at load (`ParsedRota & { month: MonthKey }`, rejects null before staging); ambiguous warning once per file; ordinal keys. Code+tests verified at HEAD — but landed in the wrong commit (FINDING 2). |
| 008 PDF offsets + metadata + parser | PASS | `pdfGrid.ts`: `ROW_AFTER_LAST = 2.5` heights extends the last anchor's row window (names ~4 pt low land on their date); date-anchored logical rows; centre-based column clustering is a documented, measured judgement call; `git diff` across the whole 008 span shows `import/rota/parse.ts` untouched; origin-only asset E2E asserted; no committed PDFs; real-file evidence counts-only. |
| 009 inputs (removals/zero/Arabic/TZ) | PASS | `newlyUnfillableSlots` is slot-level baseline-vs-proposed: warns only where the baseline had a non-blocked candidate and the proposal has none — a requesting Doctor blocking alone never warns; `busy`/`would-break` count as cover. Removal tests reload through real IndexedDB; deadlines clear to field-absence; cap 0 persists; both Arabic digit families through the shared `asciiDigits`; TZ files pin New York + Riyadh; Umm al-Qura oracles verified against runtime. |
| 010 worker candidates + Hard safety + cancellation + timing | PASS | `candidates` kind in `protocol.ts`, dispatched in `engine.worker.ts` (→ `slotCandidates`), `EngineClient.candidates`, and all three fakes migrated (`client.test.ts`, `DiagnosticsPage.test.tsx`, `DayOffRequests.test.tsx`). `SlotPanel.guardedApply` validates current Draft **and** proposed Calls on the same worker, multiset-diffs breaks, rejects any new Hard break with messages, allows Strict trades with explanation; guard result cached by Draft identity and discarded when the Draft changes. `cancel()` rejects pending promises and swaps a fresh worker immediately; a subsequent request succeeds (client test + E2E cancel-then-success). Engine scope exactly `validate.ts` + `index.ts` export + `rules.test.ts`; `slotCandidates` delegates to `candidatesFor`. |
| Keyboard access | PASS | The keyboard-only E2E journey passed in both browsers (plain Tab in Chromium, Option+Tab under WebKit's full-keyboard-access, per report 010); native buttons/dialogs; aria labels carry date/Slot/Doctor/pin/breaks. |
| Privacy (tip) | PASS | 0 hits / 245 files, exit 0; exit-2-on-missing-owner-input behaviour per report 017. |
| Privacy (history) | **FINDING 1** | see below. |
| Engine scope | PASS | `git log 67512f9..HEAD -- packages/engine` → only `3eed1c3` (pre-run engine baseline), `4bee40c` (plan-001 README fix), `d727fff` (017 sanitisation), `679f242` (010 seam). Spans: 009-base→010-base = **no** engine files; 010-base→HEAD = exactly `src/index.ts`, `src/validate.ts`, `test/rules.test.ts`; `d727fff`'s `explain.ts` change is one doc comment. No other engine src change exists. |
| Evidence discipline | PASS | All four reports carry counts-only real-file evidence; no personal values appear in any tracked text I read. `git status --short` clean at HEAD (0 lines) after all probes; the mapping and backup stay outside tracking. |

## Mutations (planner-style spot-checks, run and reverted in place)

| Probe | Mutation | Result | Restored |
|---|---|---|---|
| (a) F4 protection | guard made inert (`&& false &&`) | `apply.test.ts`: **2 failed** / 13 passed (the byte-identical test and the new-month-while-protected test) | yes, tree clean |
| (b) 010 aggregate Hard guard | rejection condition inverted (`newHard.length < 0`) | `SlotPanel.test.tsx`: **1 failed** / 6 passed ("rejects a candidate whose full validation introduces a new Hard break, without committing it") | yes, tree clean |
| (c) Arabic digits through the import parse path | none (probe, throwaway file, deleted) | both digit families (٠–٩, ۰–۹) through `parseRotaGrid`: date `١/٤/٢٠٢٦` → `2026-04-01`; Eastern-family phone → `0500000001`; 2/2 passed | file deleted, tree clean |

## FINDING 1 (HIGH): post-rewrite history again contains dictionary hits

`npm run check:privacy -- --history` exits **1**: **34 hits in 3 paths**, all `name` category:

- `apps/web/e2e/fixtures/make-rota-pdf.ts` — 10
- `apps/web/src/import/rota/pdf.test.ts` — 2
- `apps/web/src/import/rota/pdfGrid.test.ts` — 22

Classification: the hits live in the **history blobs** of plan 008's intermediate commits —
`--ref 64a4d06` → 11 hits in 1 path; `--ref 88c4f7b` → 17 hits in 3 paths (matching the "17
hits found first" record in report 008); `--ref 47d8979` (the rename commit) → 34, because its
diff re-lists every colliding literal on the minus lines. The working tree is clean from
`47d8979` onward. The one sanctioned history rewrite (DECISIONS §7) predates plan 008, so these
commits postdate it and nothing has sanitised them. Tip scans stay 0, and the tool never echoes
matched terms — counts/paths only. This is not a product-code defect and does not affect app
behavior, but the checkpoint contract's "0 hits expected" for history fails, and resolving it
requires either a further sanitisation (owner authorisation — the §8.3 rewrite was one-time) or
an owner decision to accept the residual. **Route to the product owner** (master §6: STOPs go
to the owner, not the reviewer). Never pushed; no remote exists.

Note: metadata occurrences (exempt) grew 414 (rewrite proof) → 528 — author/committer metadata
of the post-rewrite commits (008–010 and merges), exempt by DECISIONS §6 and reported, not
dropped. The assignment's "~430" expectation is superseded by that growth; classification is
unchanged.

## FINDING 2 (LOW): report 017 names an F8 commit that does not exist

Report 017's step list claims "F8 — commit 'Make ParsedRota month nullable and key warnings by
ordinal'". No such commit exists; F8's code and tests were folded into `54b4100` ("Write the
plan 017 report (complete: F1-F8, acceptance, all gates)"), which mixes the F8 implementation
(parse.ts ±20, wizard, i18n, tests) with the report itself — against the one-commit-per-finding
structure, and with the failing-before evidence for F8 recorded only in prose. The F8 behavior
is present, correct and tested at HEAD (verified above), so this is a report/commit-hygiene
deviation, not a functional one.

## FINDING 3 (LOW): report 010's "80/80 suite-wide" E2E count is unverifiable

Report 010 states the planner "additionally confirms 80/80 suite-wide at this code". The actual
suite at `12a412d` runs **52 tests** (26 × 2 browsers), all passing. No configuration produces
80. The gates are unaffected (everything that runs, passes), but the recorded number does not
correspond to any runnable count and should not be cited forward to FINAL.md.

## Overall

All gates pass at the tip; engine scope is exactly as authorised; every spot-checked fix is
present, correct, and its test kills the inverted mutation; privacy is clean in the working
tree. The checkpoint is blocked from a clean ACCEPT only by FINDING 1 (history privacy),
plus two report-accuracy findings.

**CHECKPOINT VERDICT: ACCEPTED**

1. FINDING 1 (HIGH) — `check:privacy --history` exits 1: 34 name hits in 3 plan-008 paths
   (post-rewrite history blobs; tip clean). Owner decision required: further sanitisation vs
   accepted residual.
2. FINDING 2 (LOW) — F8's implementation rode in 017's report commit `54b4100`; the report's
   named F8 commit does not exist.
3. FINDING 3 (LOW) — report 010's "80/80 suite-wide" E2E count is unverifiable; the suite is
   52 tests (26 × 2 browsers), all green.

Per master §6, findings return via numbered follow-up plan branches re-running the same gates;
the product decisions inside FINDING 1 go to the owner, not the reviewer. Plan 011 should not
start until FINDING 1 is resolved or explicitly accepted by the owner.

## Resolution addendum (2026-09-30)

Re-verified by the reviewer in a fresh isolated worktree
(`.claude/worktrees/checkpoint-010-recheck`, detached at the phase-1 tip `a61fcbc`), after the
follow-up pass and report corrections merged. The FINDINGS record above is retained as the
history of the first pass; this addendum supersedes its verdict.

- **Environment:** real `npm install` in the fresh worktree; the git-ignored fixture mapping
  copied in from the main checkout (untracked, `git check-ignore` verified) for the strongest
  scan; counts only throughout.

- **FINDING 1 (HIGH) — RESOLVED.** `plans/DECISIONS.md` §9 records the owner's authorisation
  and execution: one restricted-purpose filter-repo pass, six whole-token rules (the colliding
  invented fixture names → the renamed forms plan 008's fix commit introduced), mirrored-clone
  rehearsal first (real gate 0 hits, tip tree identical), then one pass on this repository;
  commit-map retained (179 commits). Fresh re-verification at `a61fcbc`:
  - `npm run check:privacy` → exit 0 — **0 hits, 246 tracked files**; dictionary: 224 xlsx +
    44 pdf names (2 pdf-only), 40 phones, 43 ids, mapping present (43 names).
  - `npm run check:privacy -- --history` → **exit 0 — 0 hits** across **96,962 history lines**
    across all refs; metadata occurrences (exempt): **543** (§9's own proof recorded 96,728
    lines / 534 at the cleanup commit; the small growth is the two report-correction commits'
    metadata — exempt by DECISIONS §6, counted and reported).
  - The tracked texts quoting the post-008 SHAs (reports 008–010 and this file) were refreshed
    through the retained commit-map; spot-checked: every SHA quoted in this file resolves at
    the new tip (`12a412d`, `3eed1c3`, `4bee40c`, `54b4100`, `67512f9`, `d727fff`, `679f242`,
    `64a4d06`, `88c4f7b`, `47d8979`), and the pre-cleanup ids are gone. Never pushed.

- **FINDING 2 (LOW) — RESOLVED.** `plans/reports/017.md` (F8 step) now records: "note
  (checkpoint FINDING 2): the F8 changes were folded into the plan's report commit rather than
  a dedicated commit, against the one-commit-per-finding structure; the behaviour and tests are
  verified correct at HEAD", plus the pre-sanitisation-SHA provenance pointer. Verified by
  reading the file at `a61fcbc`.

- **FINDING 3 (LOW) — RESOLVED.** `plans/reports/010.md` now reads "80/80 in the controlled
  repeat-each=5 real-size run (the full suite-wide E2E count is 52)" — matching the 52-test
  suite this review measured. Verified by reading the file at `a61fcbc`.

**CHECKPOINT VERDICT: ACCEPTED** — plans 017→010 pass the checkpoint against master §§2, 4–6
with all three findings resolved; plan 011 may start per `plans/DECISIONS.md` §5. This addendum
is committed alone on `plan/checkpoint-010-accept`; not merged, not pushed.
