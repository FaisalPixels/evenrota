# Native Fairness reference redesign

Assigned by the planner as one native iPhone PR against `phase-2`.

- Match the supplied Fairness reference with a branded heading, warm month/filter card, and a two-column distribution overview that stacks at large text sizes.
- Show real Total, Weekend, Holiday and Night values from `FairnessData`. Do not invent the reference's 0–100 score, balanced verdict, or six-month history.
- Grade and Training-Year controls apply to the overview and existing doctor details together. Missing optional values stay missing; never turn unreported values into zero or publish partial totals as complete totals.
- Keep the source Revision, carry-over explanation, Weekend unit, all per-doctor bands/exposures/Slot details, month routing, local-only state and read-only behavior.
- Verify matched before/after captures and monthly/year/filter/read-only behavior on both existing iPhone simulators, including dark, large text and RTL. No audit waivers, Mac cleanup or simulator recreation.
- Native verification is assigned to TASK-14 after TASK-13. Merge only under the planner's exact-head clean-review rule after verification and visual review.
