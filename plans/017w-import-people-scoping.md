# Plan 017w — Scope the import People collection: no phantom Doctors from outside the included Slots

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch `plan/017w-import-people-scoping`
> from `phase-1`. This is a scoped follow-up to plans 007/017, opened by DECISIONS entry 14 after
> plan 014's real-file evidence (27 consultant-grade imports vs the fixture's 12 consultants;
> 15 fixture residents imported as consultant-grade with zero included Calls; plan 014's compare
> solves hit the 20 s stage limit against the inflated department).

## Status

TODO (planner-owned follow-up; blocks plan 014's Step 4 re-run and plan 015's hygiene check).

## Root cause to establish (evidence first)

The wizard's People stage (`apps/web/src/import/rota/identity.ts` `collectPeople`, fed by
`parseRotaGrid`'s side tables) creates a `Person` for names found anywhere in the grid — units
rows, contact blocks, excluded/empty Slot columns — and the section GradeHint attribution can
attach the wrong Grade (fixture residents surfacing as consultant-grade). Establish exactly which
collection path produced the phantom consultant-grade entries on the real April–June import
(evidence: counts + the collection source of each, no names in tracked output) before changing
anything. If the real files' layout makes section attribution ambiguous, prefer **not creating**
people whose names never appear in an included Slot column or a contact-table section of their
own Grade.

## Fix contract (choose by evidence; both acceptable)

- People whose names appear ONLY outside included Slot columns (units/contact tables) are either
  not created as Doctors, or are created with the Grade of the section they actually appear in —
  never the Grade of an unrelated column.
- People in the contact table keep their section's Grade (that table is their authoritative
  source, per plan 007's original design).
- Included-Slot people are unaffected: their collection, Grade hints, merge suggestions, and the
  455-Call import outcome must remain byte-identical.
- The existing import tests (007/017 suites) keep passing, except tests that pinned the
  phantom behaviour — those are deleted or replaced, never re-pinned.
- Re-run evidence: the April–June wizard import produces the real department WITHOUT phantom
  consultant-grade imports — the doctor count and Grade distribution match the files' included
  people (assert counts in a private runner; report counts only). Plan 014's Step 4 is then
  re-run by you: fresh import through the actual wizard, placeholder sessions re-entered for the
  matched included-Call consultants (DECISIONS entry 13 scope), Step 4.3 comparisons re-run,
  `plans/reports/014.md`'s counts table and generation evidence REPLACED, report annotated with
  the re-run reason (DECISIONS entry 14). The 20 s time-limit solves were an artifact of the
  inflated department — record the new times.

## In scope

- `apps/web/src/import/rota/identity.ts` (+ `identity.test.ts`), `parse.ts` GradeHint attribution
  if the evidence points there (+ `parse.test.ts`), `ImportRotaWizard.tsx` People stage if needed.
- `plans/reports/014.md` Step 4 re-run section; `plans/DECISIONS.md` entry 14 disposition note.
- Out of scope: engine, everything else. Any second behavioural change → STOP.

## Gates and done criteria

- [ ] Failing-before test: a grid where a name appears only in a units row (outside included
      Slots) creates no Doctor (or takes its section Grade) — fails before the fix.
- [ ] Included-Slot import outcome unchanged (existing suites green; counts identical on the
      real April–June import — counts only).
- [ ] Plan 014 Step 4 re-run: fresh import → sessions re-entered (matched consultants, entry 13
      scope) → three-row counts table replaced in `plans/reports/014.md` with the new generation
      times/status.
- [ ] Standard checks: typecheck, npm test, E2E both browsers, lint:rtl, build, check:privacy,
      `--ref plan/017w-import-people-scoping`.
- [ ] Gates a–f matrix in `plans/reports/017w.md` (written on the branch); branch clean; not merged.
