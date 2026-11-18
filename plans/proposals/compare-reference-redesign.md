# Native Compare reference redesign

- Match the supplied Compare reference with the branded heading, paired generated/recorded cards and key differences; keep native scrolling and adaptive large-text layout.
- Bind directly to `CompareData` and `CompareReview` for the selected month. Show Unfilled places, Strict cost and optional shortest Call gap; absent gaps stay absent, not zero.
- Do not invent a fairness score, recommendation, calendar preview, clinical verdict or weekend-balance metric. Keep the existing safety caveat, source Revision and solver status.
- Preserve detailed Grade ranges, rule/balance breakdowns, solve cancellation/lease, stale-result protection, proposal auto-reveal, confirmation and Draft-only application. Viewing/generating must not save Calls.
- Update the shared acceptance-fixture route for the existing custom section navigation; preserve audits without exceptions, coordinate taps or altered thresholds.
- Verify the three new `CompareRevealUITests` methods, existing three proposal-reveal methods, `ProductAcceptanceUITests/testCompareOnlyChangesDraftAfterConfirmation`, and focused `InsightsTests` on both existing iPhones. Capture matched light/dark BEFORE and AFTER states from the invented acceptance fixture.
- No simulator recreation or Mac deletion without explicit approval. Require a final-head clean Devin Review and exact-head native verification before merge; no website or subscription work.
