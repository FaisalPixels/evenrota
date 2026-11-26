# Native Inputs reference redesign

Scope assigned by the planner: one Inputs PR against `phase-2`; native verification is TASK-13.

- Match the supplied Inputs reference with a teal heading, warm month selector, apricot category icons and separate summary cards.
- Use the existing core view only: Leave and Day-off Requests are month-scoped; Preferences and Holidays retain their all-record scope and say so explicitly.
- Open the existing five editors from the overview, with a native category menu and a return-to-overview action. Preserve editing, autosave, deadlines, routing and accessibility identifiers.
- Keep Dynamic Type, RTL, empty/loading/error states, and strict accessibility audits. No decorative calendar or invented counts.
- Verify on existing SE 26.5 and Pro Max 27.0 simulators, with matched before/after light/dark captures and focused Inputs regressions. Do not delete Mac data or recreate simulators.
- Merge only after exact-head Devin Review has zero findings and native verification is complete. Subscription PR remains separate and unmerged.
