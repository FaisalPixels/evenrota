# Plan 018: Close the final review's findings

**Status:** DONE (2026-10-01).

- **Branches:** `plan/018a-editor-publish-fixes`, `plan/018b-import-export-fixes`, `plan/018c-review-fixes`.
- **Reports:** `plans/reports/018a.md`, `018b.md`, `018c.md`.
- **Owner:** the reviewer (Claude). The product owner authorised it to build, overnight and autonomously, on 2026-10-01.

## Why

The final review of the `phase-1-complete` tag (da62882) confirmed that every claim in `plans/reports/FINAL.md` reproduces. It also found **45 defects** that the builders' own tests did not catch:
- 11 in the rota editor, publishing and data safety;
- 17 in rota import and exports (16 from code review plus 1 from the real-file run);
- 17 in monthly inputs, fairness, compare, the acceptance suite and the privacy gate.

Most were proven with throwaway probe tests that failed. None is cosmetic. Several could lose or corrupt a Scheduler's work.

## How it was run

- Three builders worked in parallel, each in its own git worktree on its own branch, with disjoint scopes.
- Every finding got its own commit and a regression test that was **run and failed before the fix** (the evidence is in each report).
- The reviewer read every diff and adjusted two behaviours before merging (below).
- Each branch was merged with `--no-ff` into `phase-1` only after the full suite passed on the merged result. The design system (plan 019) was merged in the same way.

## The findings and what changed

### 018a: rota editor, publishing, data safety (all 11 fixed)

1. A generate's result could overwrite hand edits made while it ran.
   - While a generate runs, every editing action is now refused and disabled.
   - A result applies only if the Draft, Pins and Revisions are unchanged.
   - Jobs live in `features/rota/generationJobs.ts`, so leaving and coming back shows a running generate.
   - **Reviewer adjustment:** a result now also applies when the Scheduler is on another page, as long as nothing changed. It is discarded only if the department was removed.
2. Publish while a generate ran let a whole-month result land on the Published Rota. Publish is now disabled while generating, and the check is repeated when the result arrives.
3. Two open tabs silently overwrote each other.
   - Each save carries a version, checked and written in one IndexedDB transaction; a BroadcastChannel tells the other tabs.
   - A stale tab blocks itself and asks for a reload.
   - **Reviewer addition:** a "Download this tab's copy" button, so the stale tab's unsaved changes can be kept as a backup.
4. "Discard changes" kept the discarded edits' Pins. Discard now restores the whole working state of the last Revision.
5. Generate never pushed an undo snapshot; every generate now does.
6. A failed generate wiped the Draft down to the Pinned Calls. A failed generate now keeps the Draft and says so.
7. Undo reached back across a publish. Publishing now clears the undo stack.
8. Switching month during a generate left the new month stuck on "Generating". Switching month now resets it.
9. If the backup step threw, the Rota was published with no message, and a second Confirm published an empty revision. The dialog now publishes only once and reports a failed backup, with "Download backup again".
10. The Settings backup button failed silently; it now shows an error.
11. Find cover and Swap could commit a change checked against a Draft that had since changed. They now abort with a message.

### 018b: rota import and exports (all 17 fixed)

1. Slots named "Junior 1" and "Junior 2" merged into one. Slots are now matched by a name that keeps digits.
2. A month that ran onto a second PDF page lost days. Later pages continue the table; anything that can't be placed gets a warning.
3. A sheet with a blank spacer column was dropped silently. One spacer is now skipped, and every skipped sheet is named with its reason.
4. Imported signatures were doubled, or dropped when there was no heading. They are now de-duplicated, and stored even without a heading.
5. The Excel round trip lost signatures and turned the "Specialist" heading into a doctor. Export and import are now symmetric, with one rich round-trip test.
6. The exported revision date used the UTC day. It now uses the local day, the same as the app's badge.
7. Long names pushed the PDF onto two pages. Names now shrink to fit (4 pt floor), so a month stays on one page.
8. Two-word Arabic names printed in reversed word order. A small word-order helper for right-to-left runs fixes this.
9. In the PDF reader, a name that wrapped onto two lines had its first line land on the previous day. Lines now join the nearest date row by vertical centre.
10. The page file's "Find my Calls" highlights never cleared; they now do.
11. Impossible dates such as 31/04 were accepted. They are now rejected with a warning.
12. "11th revise" read as "11st", and revision dates in Arabic-Indic digits were ignored. Both are now read correctly.
13. Unticked existing months locked Confirm, contradicting the note on screen. They are now skipped and the other months import.
14. Units-table names that matched no one were ignored. They are now listed, each with a select to map it to a person.
15. The page file's sticky header stuck to the wrong edge. Header cells now stick to the top, and the date column to the start edge.
16. A smoke test wrote files to `/tmp` on every run. It now writes only when asked.
17. *(Found in the reviewer's real-file run.)* Each month's Units table was treated as covering all the imported months, so only 7 of 20 Attachments formed. Each table now covers its own month; consecutive months with the same pairing merge into one Attachment.

### 018c: inputs, fairness, compare, acceptance, privacy

See `plans/reports/018c.md` for the per-finding table. In short:
1. Compare kept the previous month's result, and "Use as Draft" could write it into the wrong month.
2. Blank dates saved, crashed the Inputs page and corrupted Leave.
3. The `--history` privacy scan missed binary files, merges and stashes.
4. The privacy gate passed when the private mapping file was missing.
5. The privacy gate missed ordinary spellings of names.
6. A doctor promoted to another Grade had their old-Grade Calls charged against the new Grade's fair share.
7. A Weekend Block crossing a month boundary counted as two weekends.
8. Compare's shortest-gap figure disagreed with the engine.
9. Three checklist rows marked Done had no test that would fail if they broke.
10. Opening Balance Calls were counted twice.
11. The "no network" guarantees test could pass while broken.
12. Clearing the request cap saved 0, blocking every approval.
13. Leave entitlements couldn't be edited.
14. "Add Saudi holidays" missed the second Eid in a Gregorian year.
15. Editing a Holiday saved over the wrong one.
16. Two E2E specs hard-coded port 4173.
17. G2: generating offline failed on first use.

Engine changes were allowed for findings 6, 7 and 10 only. The strictCost guard and every engine test still pass.

### Found afterwards, with real data (fixed 2026-10-01 morning)

- In development builds (StrictMode), the rota editor's live checks never finished, showing "Checking rules…" forever (e3b3ae6).
- The Units table attached all of a Unit's residents to the Unit's last consultant (b960094). Each row now pairs its own consultant with its own residents. With real data, 20 of 20 Attachments match the reference.

## Decisions the reviewer took (recorded in `plans/DECISIONS.md` §16–§21)

- G1, the Safari publish backup: verified in Playwright's WebKit engine with the real files. Owner action is optional.
- G2, offline first use: fixed in 018c.
- G3, transitive licences (BlueOak, Unlicense, MIT and Zlib): accepted as permissive.
- Deviation 13, the pdfmake chunk: accepted.
- G4, Attachments: fixed by 018b finding 17, plus the Units-name mapping.
- Allowing engine changes for the fairness fixes.

## Verification

- Every branch's full suite was run again on the merged `phase-1`: typecheck, unit tests, RTL lint, build, privacy (worktree and history), and E2E in Chromium and WebKit.
- The real April, May and June files were run again through the actual UI, with counts only.
- The results are in `plans/reports/FINAL-2.md`.
