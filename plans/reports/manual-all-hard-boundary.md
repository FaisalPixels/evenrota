# Immediate next-month Hard boundary audit

This change extends manual-edit refusal checks to newly introduced Hard breaks in the immediate next calendar month. It reuses the authoritative next-month Calls (latest published Revision, otherwise Draft), builds before/after inputs by virtually replacing only the current month's Draft, and leaves raw history and the stored record untouched. The comparison retains full dates, Slot IDs, message identity, and duplicate multiplicity. When next-month Calls exist, the proposal performs two additional validation calls; no solve, migration, load-policy, Generate, or Publish behavior is added here.

The regression fixtures use the canonical invented Department name `Example General Hospital: General Surgery (invented)`. The seven covered rule IDs are `weeklyHours`, `rollingHours`, `maxConsecutiveNights`, `maxConsecutiveDays`, `maxConsecutiveLongShifts`, `callGap`, and `dayOffPer7`. This is the scope of these tests, not an inventory or claim about the total number of Hard rules. The fixtures are hand-constructed; no golden files were changed.

For Hard `weeklyHours`, the boundary inputs opt into `ValidateInput.allHardWindows`. This prevents an existing worse late-May window totaling 24 hours (16 over an 8-hour limit) from hiding a newly introduced Apr 30/May 1 window totaling 16 hours (8 over the limit). The opt-in is implemented by the engine's `weeklyHours` and `runsAndWindows` validators; ordinary validation remains on its prior aggregation path by default.

## Verification

- Focused web suite: 5 files passed, 125 tests passed.
- `npm run typecheck`: engine and web TypeScript checks passed.
- `npm run check:schema`: passed at schema 11.
- `npm run lint:rtl -w @rota/web`: passed.
- `npm run web:build`: 2,146 modules transformed; build completed. Vite emitted non-fatal `node:module` externalization notices and the existing large-chunk advisory.
- `TZ=UTC npm test`: engine 20 files / 368 tests passed; web 140 files / 1,591 tests passed.

The frozen pre-fix seven-case baseline was run against the pre-boundary implementation with `npm run test -w @rota/web -- --run src/features/rota/broader-manual-boundary.test.ts`. All seven cases reached their intended refusal assertions after clean baseline checks. Its full log is `/Users/devin/broader-manual-boundary-pr27-fff753c6.log` (SHA-256 `f3a05942348790894ec735198c79640702bc41f52f01e44060fd59b10b7f269b`); the baseline was not rerun.

The rendered SlotPanel and SwapDialog refusal paths are covered by component tests; no visual screenshot check was performed. The generalized comparator now considers every newly introduced Hard break, but these new fixtures individually exercise only the seven rule IDs listed above; other rule families are not individually exercised by these tests.
