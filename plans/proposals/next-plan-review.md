# Second review: findings and the remaining-work plan

**Reviewer:** independent second reviewer (read-only). **Tree:** `phase-2` at `bdbc4d0`,
plus branches `plan/220b-call-types-app` and `plan/221b-fairness-measures-app`.
**Date:** 2026-10-16. No source was edited, no simulator was run, and no private file
(Downloads, any backup JSON, the local names mapping) was read. Examples below are invented.

Where I disagree with the current framing, I say so. The two sharpest cases: 220b's
"newer inner schema is accepted" failure is a **test bug, not a product bug** (issue 1),
and 221b's report claims a gate passes that **cannot pass on its own tree** (issue 2).
Both are cheap to fix; neither needs a design decision.

---

## 1. Issues found, ranked

### Blockers (fix before the next simulator hour is spent)

**1. 220b's newer-schema test is mis-pinned; the product check looks correct.**
`plan/220b-call-types-app:apple/EvenrotaTests/BackupFileTests.swift:83-96` builds
`innerOnly` with inner `schemaVersion` set to `"10"` and then expects
`.versionTooNew(11)`. At schema 10, inner 10 is the *current* schema, so
`BackupFile.read` correctly accepts it and the test reports "inner 11: accepted".
The next assertion is also inconsistent: it calls `message(for: .versionTooNew(10))`
but compares against the "version 11" string. At `bdbc4d0` (schema 9) the same test
used `"10"`/`versionTooNew(10)` consistently (`BackupFileTests.swift:85-96`); the
220b bump moved the outer value and the expectations but not the inner value or the
message argument. The product code checks outer and inner separately
(`apple/Evenrota/Store/BackupFile.swift`, `read()`), mirroring the web's
`SCHEMA_VERSION + 1` cases (`apps/web/src/state/backup.test.ts:81-93`).
*Fix:* set the inner value to `"11"` and the message argument to `11`; better, derive
both from `DocumentStore.schemaVersion + 1` as the web test does, so this class of
error cannot recur. Do not touch product code until a targeted rerun proves otherwise.

**2. 221b ships a stale `golden-migrated.json`, and its report says otherwise.**
On `plan/221b-fairness-measures-app`, `apple/EvenrotaTests/Fixtures/golden-migrated.json`
still carries `"schemaVersion": 10` while `apps/web/src/state/types.ts` is at
`SCHEMA_VERSION = 11`. That file is owned by `apple/scripts/make-reference.mts:95`
(the web's `migrate()` of the golden state), and `apple/scripts/test.sh:56` runs its
`--check` before any build, so every iPhone run refuses at preflight exactly as observed.
DECISIONS §87 (221b branch) nevertheless records "all six golden `--check` scripts …
pass". 221b refreshed the backup/setup/import/inputs/scan goldens and missed the sixth
script's one schema-bearing output. This is the same shape as 218b round 3's migrated-
golden catch (DECISIONS §81), so it is a known trap, not bad luck.
*Fix:* regenerate through `make-reference.mts`, keep the parsed proof (expected: the one
root `schemaVersion` 10→11, nothing else), and correct §87. Then make the preflight a
builder gate (process item P2) so a stale golden costs seconds, not a queued run.

**3. Every schema bump is a hand-edited scavenger hunt, and it now fails about once per bump.**
One bump must move, together: `SCHEMA_VERSION` (`apps/web/src/state/types.ts`),
`DocumentStore.schemaVersion` (`apple/Evenrota/Store/DocumentStore.swift:40`), the
hand-written Swift empty-state literal (`apple/Evenrota/Store/DocumentSession.swift:134`,
which drifted from `emptyState()` at `apps/web/src/state/factory.ts:102-104` and was
repaired only on-device in `c4ef63e`), the future-backup fixture rename, the outer/inner/
message literals in `BackupFileTests.swift`, the envelope pin in `BackupUITests.swift`
(220b missed it; completed later in `d2993b0`), six `make-*.mts` golden families including
`golden-migrated.json`, one new frozen old-reader guard copied into
`apps/web/src/state/backup.test.ts` (schema 4, 5, 6, 7 blocks and counting), and the
README/DECISIONS rows (220b never committed either; reconstructed by 221b, DECISIONS §86).
Even the comment at `apple/Evenrota/Store/BackupFile.swift:4` still says `schemaVersion: 9`
on the schema-10 branch. Two consecutive bumps (10, 11) each missed at least one pin, and
each miss was found by the most expensive available instrument: a phone run or its preflight.
*Fix:* one host script, `npm run check:schema`, run by builders before any queue is written.
It should assert: the two constants agree; the Swift empty-state bytes equal
`JSON.stringify(emptyState())` (this alone would have caught `c4ef63e` for free); the future
fixture is named `backup-v{N+1}.json` with outer and inner `N+1`; no test literal still names
`N-1` as "too new"; all six `make-*.mts --check` pass. Parameterise the frozen old-reader
guards instead of copying a new block per bump. Longer term, generate `DocumentSession.emptyState`
from the core rather than maintaining a second copy of `factory.ts` in a string.

### High

**4. 220b's new Slot-form section is the most likely next phone failure.**
The branch adds `callTypeSection` as a permanent two-picker `HStack`
(`git diff bdbc4d0...plan/220b-call-types-app -- apple/Evenrota/Setup/SlotsStepView.swift`,
`+HStack` in `callTypeSection`), plus a conditional third picker and hint. It does not use
the stacking-at-accessibility-sizes pattern the same form already needed for
`SlotHoursGroup` (219b round 3, DECISIONS §82: an `AnyLayout` that stacks at AX sizes after a
"Text clipped" failure at 123 pt). On the SE at AX5, two side-by-side pickers with labels such
as presence and tier are the obvious source of the reported "potentially inaccessible text"
audit issue. The new `identityText` line in `SlotRow` (Muted, small text style) is the second
candidate, via the measured-contrast path.
*Fix:* stack the two pickers vertically at accessibility sizes, following the existing
`SlotHoursGroup` pattern in the same file; verify with one targeted SE run of the existing AX5
Setup UI test before any full leg.

**5. 220b and 221b add iPhone controls with no new iPhone UI tests.**
Across both branches the only changed test files outside fixtures are
`BackupFileTests.swift`, `DocumentStoreTests.swift`, `SetupCoreTests.swift` (221b) and
`BackupUITests.swift`. The new presence/tier/link pickers, the late-finish toggle and
`DatePicker`, the weekend-unit picker and the burden-weight list
(`RulesStepView.swift` diff on 221b) are exercised only indirectly, when an older walk happens
to pass through the same screen. That is why first runs keep discovering layout and timing
faults: the first *targeted* execution of the new controls is the full run itself.
*Fix:* each app-half plan adds one focused UI test that drives its own new controls at AX5,
dark and RTL on the SE, and that test runs targeted *before* the plan's full legs. Keep the
existing walks as regression coverage, not as the discovery mechanism.

**6. `DepartmentSnapshot` is an unchecked hand mirror of the TypeScript model.**
`apple/Evenrota/Setup/DepartmentSnapshot.swift` (326 lines) re-declares the department, Slot
and rule shapes for display. Nothing checks it against `packages/engine/src/types.ts` or the
web state types. The current proof of drift: the engine `Slot` has carried `code?` since 217a
and `burdenClass?`, `presence?`, `tier?`, `primarySlotId?` since the engine halves merged, yet
at `bdbc4d0` the snapshot's `Slot` has none of `code`, `presence`, `tier` or `primarySlotId`;
220b/221b add the last four (plus `lateFinishAfter`) but `code` is still absent on 221b, so the
iPhone can neither display nor edit a shift code even though 217b is merged. That may be a
deliberate deferral (217b step 6 was contract notes), but today it is *indistinguishable from
an omission*, and every future field has the same silent failure mode: the screen simply never
shows it. Preservation on re-edit currently rests on the omitted-draft convention in the shared
core, which is tested on the web, not per-field on Apple.
*Fix:* a host parity test that lists the TypeScript `Slot`/department keys against the snapshot
keys, with an explicit, reviewed allowlist for Apple-deferred fields (today: `code`, until its
Apple plan). Add one Apple re-edit test asserting that editing any other field preserves a stored
`code` (invented value), and repeat that pattern for each new field instead of rediscovering it.

**7. `plans/README.md` and several report headers no longer describe the tree.**
At `bdbc4d0`: the parent rows 215, 216, 217, 219, 222 and 230 still say TODO/written while
their children are merged; 217a, 220a, 221a and 222a say "DONE on branch, planner merges" but
their merges are in `phase-2` (`170af72`, `14583a1`, `f8850c1`, `150ebd0`); 219a says STOPPED
after `ce3112e` but was merged in `46f27d4` and 219b shipped on it; 207 says "DONE … pending
planner merge — STOPPED at step 6" but was merged in `88db156`; 215b says WIP CHECKPOINT but was
merged in `09720ef` (if its planner-local gates e/f are still open, the row should say "merged;
gates e/f open", not WIP); the 220/220a/220b and 221/221b rows predate the existing branches;
the trailing paragraph at `plans/README.md:143` still reports 216b as a STOP checkpoint and says
"230a owns 5", when 218b owns schema 5 and 230a shipped as 9. Separately, the headers of
`plans/reports/217b.md`, `218b.md` and `219b.md` still read STOPPED from their first rounds
although all three plans are merged; later rounds are appended further down.
*Fix:* one documentation-only commit correcting these rows and adding a one-line "superseded:
merged at …" banner to each stale report header. Make the README row part of the planner's
merge commit every time (already done for 217b/222b in `fbbd460`/`0229f86`; it needs to be a
checklist item, not a habit). This matters because builders and reviewers plan from these rows.

**8. The 216a test-only follow-up is stranded off `phase-2`.**
`2fc1073` (each-seven implies four free dates per twenty-eight) and `87eb6cb` exist only on
`plan/216a-shift-duty-engine`; neither is an ancestor of `bdbc4d0`. The proof is engine-only and
needs no simulator, but if it lands after the four-device matrix, the matrix no longer covers
the final tree.
*Fix:* merge or cherry-pick both commits now, with the two timezone engine suites as the only
evidence required.

### Medium

**9. Audit exemptions are accumulating faster than they are re-examined.**
The iPhone accessibility audit now carries the H1 chrome rules, the H2/H3 measured-contrast
excuse for StaticText (DECISIONS §81), and label-specific expected failures (§52, extended in
§77 to "Balance group" and "Training Level for …"). Each was justified with pixel evidence at
the time, and the measurement code has its own host suite (`apple/scripts/test-audit-contrast.sh`),
which is good. The risk is directional: new muted small text (220b's identity line, 221b's hints)
can now pass through a measurement excuse instead of being fixed, and nobody owns a periodic
re-check that each excused label still measures at least 4.5:1 on current tokens.
*Fix:* freeze the exemption list at 214 acceptance: re-measure every excused label against the
shipped tokens, delete exemptions that no longer reproduce, and require any new exemption to
name its screenshot and measured ratio in the plan report (already the practice; make it a gate).

**10. RTL coverage is strong on the web and thin exactly where the new Apple text is composed.**
The web has `lint:rtl`, the `t()` catalogue and both-browser RTL journeys. The new Swift text is
composed by joining localised fragments and user Slot names with `" · "`
(`SlotsStepView.swift` `identityText` on 220b, e.g. an invented "home · backup for Night Ward"),
and 221b sorts burden-class names for display in Swift while the stored order is core-owned.
With an Arabic primary Slot name, bidi ordering of that composed line is untested; the 221b
golden does include an Arabic burden class, which covers storage, not rendering.
*Fix:* one RTL UI assertion with an invented Arabic-named primary Slot linked from a backup Slot,
checking the row text remains one hittable, unclipped line. No product change is presumed.

**11. A fresh worktree does not typecheck until dependencies are rebuilt, and this is undocumented.**
In this checkout `npm run typecheck` fails with missing engine exports (`PresetId`, `RulePack`)
that plainly exist in `packages/engine/src/index.ts:4-5`; 221a's report records the same class of
failure resolved by `npm ci --ignore-scripts`. I therefore do **not** claim a product type error;
I claim the bootstrap step lives in builders' heads. Every new worktree (the normal working mode
here) pays it once, sometimes mid-run.
*Fix:* one `scripts/bootstrap-worktree.sh` (install, build the deterministic core, run
`check:schema`) named in `plans/EXECUTOR-PROMPT-P23.md` as step zero. Verification for this issue
is a clean-worktree typecheck after running it, which I did not perform under the read-only brief.

**12. Per-plan simulator queues are hand-written and their class lists drift.**
Each plan writes its own `apple/.build-out/<plan>/queue.sh` with a hand-copied `--only` list
(230a: "217b-r2's 19 classes plus DirectoryTests (20)", DECISIONS §85). A copied list silently
omits any class added since it was copied, and the lists live in ignored output directories, so
they are never reviewed as code.
*Fix:* keep one canonical class list in the repo (or generate it from the test targets) and have
each queue reference it, adding only its genuinely new classes. The queue script itself, minus
paths and pins, belongs in `apple/scripts/` under review.

---

## 2. Remaining-work plan

Dependencies are the spine: schema bumps are serial (10 before 11), the simulator is single, and
210 is gated on a real iPhone (DECISIONS §38), not on builder availability. Everything else should
be arranged so the simulator is never the critical path for work that does not need it.

| # | Work | Depends on | Builder | Cheapest sufficient evidence |
|---|---|---|---|---|
| R0 | Fix issues 1, 2, 7, 8; add `check:schema` and a `test.sh` preflight-only mode (issues 3, P2) | nothing | Muse (small, judgement-heavy) | Host only: typecheck after bootstrap, six `make-*.mts --check`, engine suites in both time zones for the 216a pick. No simulator. |
| R1 | 220b: fix the AX5 stacking (issue 4), add its focused UI test (issue 5), merge schema 10 | R0 | Whoever holds 220b now | Targeted SE `--only` (BackupFileTests + the AX5 Setup test) first; then one full SE leg, then one full Pro Max leg. SE first (P1). |
| R2 | 221b: re-merge on merged 220b, refresh `golden-migrated.json` with parsed proof, add its focused UI test, merge schema 11 | R1 merged | GLM-5.3 or Muse | Same shape as R1: targeted SE (Rules UI + backup), then SE full, then Pro Max full. |
| R3 | Owner session: real-iPhone seeded solve/memory measurements (§38/§47), on-device photo import check (208 owner item), real-data import and restore of an older backup into schema 11 (planner-local, counts only) | R2 for the restore; measurements can run during R1/R2 simulator time | Owner + planner | Recorded numbers on hardware; no simulator queue consumed. Book this now: it gates R4. |
| R4 | 210 rota editor, split to fit 100-turn runs: 210a read-only grid, candidates, live checks; 210b edits, Pins, partial regeneration, what-would-it-take. Contract already written in `plans/210-apple-rota-editor.md`; checkpoint 2 after it | R2, R3 | GLM-5.3 in checkpointed slices, planner-verified; Muse for the delayed-result and count-change edge cases | Per slice: targeted SE + Pro Max `--only` for editor tests, plus **one** iPad leg per slice (the editor is the first genuinely two-pane screen; do not defer iPad to the end here). Full phone legs at each slice merge. |
| R5 | 211 publish/Revisions/Swaps/Find cover, then 212 exports, then 213 fairness and Compare on Apple (web halves exist through 221b) | R4 (211, 212); 213 also needs 221b, done at R2 | GLM-5.3 slices; Codex after 20 Oct for export byte-parity proofs | Targeted `--only` per plan; export plans must include the web-verify step already in `test.sh` (Apple backup read by web) and byte comparisons on the host, which are free. |
| R6 | 230b directory import (web; no schema bump expected, owner already skipped Arabic synonyms), 230c Apple directory, 230d photo directory after 208 | 230b: 230a (done). 230c: R2. 230d: 230b + 208 (done) | Muse for 230b while the simulator is busy with R1/R2/R4 | 230b is web-only: unit + both-browser evidence, zero simulator hours. 230c/230d targeted `--only` only. Run 230b in parallel; do not let it jump the schema queue if it turns out to need a bump (then it waits for the next free number after 11). |
| R7 | 214 acceptance (mirrors 015): journey, accessibility incl. issue 9 re-measurement, RTL incl. issue 10, offline, privacy, licences; then the phase-2 four-device matrix on the final tree | R4, R5; R6 optional | Codex (fresh adversarial pass) with planner verification | This is the one place the full four-device matrix is the *sufficient* evidence, not an extravagance. Run it once, on the exact tree to be tagged. |
| R8 | Push (see Q1) | R7, owner answer | Planner | `phase-2` is 496 commits ahead of `origin/phase-2` at `bdbc4d0`; push only after the planner-local privacy scan over the full range is clean. |

Notes on order. First, R0 before R1 is deliberate: spending another two-hour leg to rediscover a
pin that a ten-second script catches is the exact waste of the last two days. Second, I recommend
**against** writing 211–214 plan documents in detail now. 210's file is a consumer contract, and
that is the right altitude until the editor exists; detailed 211+ plans written today will drift
the way 208's named initializer did (DECISIONS §79) and cost a STOP cycle each. Write each one
immediately before its build, against merged symbols. Third, 215b needs no build work in this
sequence: its code is merged (`09720ef`); only its README row (issue 7) and any still-open
planner-local gates e/f remain, and those close inside R3/R7 evidence rather than as a separate run.

## 3. Process improvements

- **P1. SE first, always.** Today's clearest lesson is that the small phone finds what the large
  one cannot (219b cycle reveals, keyboard coverage, sheet geometry). Several queues still run
  Pro Max then SE (230a, DECISIONS §85). Invert the default in `test.sh` and in every queue: SE
  targeted, SE full, Pro Max full. A failure then surfaces on the cheaper, stricter device first.
- **P2. Preflight is a builder gate, not a phone-run discovery.** Add `test.sh --preflight`
  (assets, core build, six golden checks, scan-host check, `check:schema`; no simulator) and
  require its output in every report before a queue may be started. Issue 2 cost a refused run;
  under P2 it costs under a minute on the host.
- **P3. Verify DONE claims mechanically at merge.** 220b reported README and DECISIONS changes
  that were never committed (DECISIONS §86, reconstructed by 221b, which did exactly the right
  check: `git log <head> -- <claimed files>`). Make that the planner's standard merge step for
  every file a report claims to have touched, plus the version-pin and queue-head claims.
  Builders' self-review (EXECUTOR-PROMPT step 8) should include the same command.
- **P4. One full run per merge; targeted reruns for fixes.** This already happened organically
  (the single SE cycle-test failure re-run green on both phones for 217b/222b/219b). Codify it:
  a test-only fix re-runs that test on both phones; a layout fix re-runs its class on the SE,
  then the class on Pro Max; only a source change to shared behaviour earns a new full leg.
  Record which rule justified each rerun in the report, so "targeted" cannot decay into "skipped".
- **P5. Stop hand-copying run configuration.** Canonical `--only` list and queue template in the
  repo (issue 12); expected-head pinning (already used well) kept. A queue that cannot state its
  head and class list from tracked files should not start.
- **P6. Report headers carry live status.** A merged plan whose report still opens with STOPPED
  (issue 7) misleads every later reader, including builders told to read prior reports. The
  planner's merge commit updates the header line and the README row together.
- **P7. Protect the planner-local gates from silent ageing.** Gates e/f (real files, privacy)
  are correctly never self-certified, but several merged plans still list them as outstanding in
  prose scattered across reports. Keep one short planner checklist of open e/f items per merged
  plan, closed in R3/R7, so the four-device matrix is not mistaken for full acceptance.

## 4. Open questions for the owner

Only decisions no builder or planner can make:

- **Q1. Push:** `plans/PHASE-2-BRIEF.md` §4 says "Never push", while the remaining-work list ends
  with a push, and `phase-2` is now 496 commits ahead of `origin/phase-2` on one Mac. Push after
  R7, push sooner as backup only, or keep never-push and accept the single-machine risk?
- **Q2. Real iPhone session:** when, and which device (ideally the oldest to be supported, §38)?
  R4 (plan 210) cannot start its detailed design without the seeded memory/solve numbers, and the
  same session should cover the photo-import and real-data restore items (R3).
- **Q3. Apple Developer Program:** paid membership is required for TestFlight/App Store and for
  installs that outlive free provisioning. Needed before 210 device testing, or only at release?
- **Q4. Order of R6 vs R4/R5:** is the directory import (230b–d) wanted before the Apple editor
  sequence finishes, given 230b can proceed on the web in parallel at no simulator cost?
- **Q5. Arabic UI timing** (brief §3.3 item 5, still unanswered in DECISIONS): Arabic strings
  before or after the first Apple release? The answer changes how much RTL evidence R4–R5 must
  carry (layout safety now, full catalogue later, is the current de facto position).
