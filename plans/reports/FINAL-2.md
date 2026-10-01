# FINAL-2: final review, fixes and redesign (2026-10-01)

**Tags:**
- `phase-1.1`: fixes and redesign, fully tested.
- `phase-1.2`: adds the accessibility colour pass (§6) and is the version to use.
- `phase-1-complete` (da62882) is untouched.

**Who:** the reviewer (Claude), with the owner's explicit authority to fix and redesign autonomously (DECISIONS §16).

## 1. Review of `phase-1-complete`

Everything was re-run in an isolated worktree:

| Check | Result |
|---|---|
| typecheck | 0 |
| unit tests | 41 engine + 460 web |
| E2E | 98/98 |
| RTL lint | passes |
| privacy scan | 0 hits on the worktree and on `--history` |

The agent's reports reproduce.

**Independent history scan:** every reachable git object, read with `cat-file`, was checked against the real-name list (git-ignored) and for phone patterns, ignoring case and joining words. 0 hits.

**Leftovers outside the repo:** copies of the pre-sanitisation history remain in `/private/tmp`:
- `pre-cleanup.bundle`, `cleanup-clone/`;
- `rota-anonymise.mjs`, which holds the name map;
- `rota008/`, `rota017w/`, `rota-017-acceptance/`.

They are not in the project and have never left the machine. Deleting them is offered to the owner; the reviewer did not delete them.

**Three parallel code reviews found 45 defects, almost all proven by failing probe tests.** They are listed in `plans/018-final-review-fixes.md`.

## 2. What was built

| Plan | Branch | Findings fixed | Report |
|---|---|---|---|
| 018a | `plan/018a-editor-publish-fixes` | 11/11, plus 2 reviewer adjustments | `018a.md` |
| 018b | `plan/018b-import-export-fixes` | 17/17 | `018b.md` |
| 018c | `plan/018c-review-fixes` | 17/17 | `018c.md` |
| 019 | `plan/019-design` | design system, "On call today", error pages, print, badge text | `plans/019-design-system.md` |

Each branch was merged with `--no-ff` into `phase-1` after the full suite passed on the merged result.

## 3. Fresh outputs on the final `phase-1`

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | engine 52/52; web 585/585 |
| `npm run lint:rtl -w @rota/web` | exit 0 |
| `npm run build -w @rota/web` | exit 0; main chunk 378.14 kB (gzip 106.01 kB); lazy-chunk notice only (DECISIONS §20) |
| `npm run check:privacy` | 0 hits (343 tracked files) |
| `npm run check:privacy -- --history` | see §5 |
| `npm run e2e -w @rota/web` | 104/104, Chromium and WebKit |

## 4. Real files: April xlsx, May and June PDFs, through the actual UI (counts only)

Run in Chromium and WebKit, with identical results:

- **Import:**
  - 30, 31 and 30 days; 150, 155 and 150 Calls;
  - 5 Slots, 43 Doctors, 5 Units, 13 Attachments (was 7), 0 apply warnings.
- **Against the reference `realCalls`:**

  | Month | Identical | Spelling variant | Different person | Missing | Extra |
  |---|---|---|---|---|---|
  | April | 142 | 8 | 0 | 0 | 0 |
  | May | 148 | 7 | 0 | 0 | 0 |
  | June | 141 | 9 | 0 | 0 | 0 |

- **Generate July:** "Best possible", 0 empty Slots, 0 Strict breaks, 15 Soft. 4.1 s in Chromium, 8.7 s in WebKit.
- **Publish:** the backup is 155 Calls, Revision 0, Draft synced, no Pins (G1, both engines). The badge reads "Published · 1 Oct 2026".
- **Exports:**
  - PDF: 1 page, no phone-like strings.
  - Excel: 0 phone cells.
  - Page file: no web addresses, and no phones by default.
- **Excel round trip:** 155 of 155 Calls identical.

## 5. History hygiene

The 018b builder rewrote three of its own commits, b59ebc1, 05a82f0 and 4ab1d30, whose invented test names collided with real ones. The rewritten history is clean, but the discarded commits stayed reachable through git's reflog. So, after merging and confirming every branch was in `phase-1`, the reviewer:
- removed the agent worktrees and merged branches;
- expired the reflogs;
- ran `git gc --prune=now`.

`check:privacy -- --history` is recorded in the tag commit's message.

## 6. Accessibility and right-to-left (after the tag `phase-1.1`)

- **axe-core**, WCAG 2 A and AA, 13 screens × light and dark:
  - The first run flagged 21 elements: low-contrast muted text and links on tinted fills.
  - Three token tweaks (light `accent`, `muted`, `ok`) and one class change took it to **0 violations**.
- **Right-to-left:** with `dir="rtl"` set on the Rota page, the sidebar, the grid, the icons and the month arrows all mirror correctly.
- **Test timing fixes:** a full run after `phase-1.1` showed intermittent failures in the journey and rota-editor E2E tests (WebKit, about 1 run in 3).
  - The cause was a race in the tests: they read the side panel's candidate list before it had loaded. Since 018a, candidate checks queue behind the engine's live validation, so the gap widened.
  - The tests now wait for "Checking rules…" to clear.
  - Repeated runs: journey 6/6, rota-editor 48/48. Two consecutive full suites: 104/104 each.
- Tagged as `phase-1.2`. `phase-1.1` stays where it was.

## 7. Morning follow-up (2026-10-01): the owner's "do all"

The owner asked for all three open items to be done:
- **Clean-up:** the 18 old-history copies in `/private/tmp` (the pre-cleanup bundle, clone, name map, test folders and logs) were moved to the macOS Trash, in "Rota old-history leftovers (2026-10-01)". They were not permanently deleted; emptying the Trash is the owner's call.
- **Tour:** done in the preview pane. It exposed a development-only bug: under React StrictMode, which `npm run dev` uses, the rota editor's live checks never finished, so "Checking rules…" stayed forever and no breaks showed. **Fixed** (e3b3ae6) with a StrictMode test that fails before the fix.
- **Attachments:** importing the real files exposed a real import bug that every earlier check had missed.
  - **The bug:** every Units-table row of a Unit was folded into one entry, keeping only the last consultant, so all of a Unit's residents were attached to one consultant. This, not alias spelling, was the root cause of G4's "7 vs 20".
  - **The fix** (b960094): rows are kept, residents attach to their own row's consultant, a merged consultant cell takes the one above, and date-like or non-name cells are no longer read as people. Both new tests fail before the fix.
  - **The re-import into a department "DMC General Surgery"** (in the preview pane's own browser storage):
    - 17 of 17 proposed Attachments were correct, with 0 wrong.
    - Two spelling variants were pre-mapped correctly.
    - One suggested duplicate (same Grade; one entry with Calls, one with the phone) was merged, keeping the phone.
  - **The two consultants not in the import** (no Calls and no contact entry) were added in their Units. They are excluded from every Slot, matching April–June, in which they took no Calls. Their 3 residents were attached by hand.
  - **Result:** **20 Attachments, 20 of 20 matching the reference, 0 wrong**, and "No problems found" in the set-up checks. July generates as "Best possible" (0 empty Slots, 0 Strict breaks).
- **Checks after both fixes:** typecheck 0; engine 52, web 588; RTL lint clean; build OK; privacy 0 hits; E2E 104/104. Tagged `phase-1.3`.

## 8. Open items for the owner

1. Optional: one manual publish in the Safari app.
2. Empty the macOS Trash when you are happy (§7).
3. Enter each consultant's real OR Days and clinics. They are left to each department (DECISIONS §1), and the real department has none yet.
