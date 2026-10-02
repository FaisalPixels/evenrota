# Plan 203x: correct ADR 0002 after checkpoint 1, and close the font/icon checksum-map gap

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/203x-adr-correction`, from `phase-2`. It runs in the cloud. The planner verifies and merges.
>
> **Drift check:**
> ```
> grep -q "Status: proposed" docs/adr/0002-apple-app-architecture.md && grep -q "recordedFontChecksums" apps/web/scripts/privacy/scan.ts && grep -q "## 6. Reviewer verdict" plans/reports/CHECKPOINT-203.md && echo OK
> ```

## Why

Reviewer checkpoint 1 (`plans/reports/CHECKPOINT-203.md` §6) accepted the spike's A and B evidence, but found three problems:
- **ADR 0002's case against C is wrong:** C *can* be bit-identical (finding 1).
- **The ADR understates memory and time:** it measured unseeded solves only (findings 2 and 3).
- **A small gap in the privacy scan's binary allowance** (finding 6).

The owner has chosen **option A** (DECISIONS §36) and the HiGHS fix-and-report (§37).

## Scope

**In scope:**
- `docs/adr/0002-apple-app-architecture.md`;
- `apps/web/scripts/privacy/scan.ts` and `apps/web/scripts/privacy/binary-policy.test.ts`;
- `plans/reports/203x.md`.

**Out of scope:** everything else. This includes `spikes/` (evidence stays as recorded) and any engine or web app source.

## Steps

### Step 1: ADR 0002, corrected and accepted

Edit the ADR so that it matches the reviewer's evidence. Quote numbers from `CHECKPOINT-203.md` §6; do not re-measure.

1. **Status:** "Accepted (owner, 2026-10-02, DECISIONS §36): option A."
2. **C's evidence column and risks:** the difference is not inherent to HiGHS. It comes from FMA contraction (`-ffp-contract=off` makes the LP relaxations identical) and from the 32-bit `size_t` cut-hash truncation in wasm (§37). With both aligned, all six committed LPs matched. C is therefore *possible*, but requires a patched, flag-pinned HiGHS, a byte-exact port of `writeLP` and the engine (3,246 lines and 52 tests), and a permanent parity test.
3. **A new "Seeded solves" subsection:**
   - the web always seeds;
   - the reviewer's Node table (seed none and 1–5: heap and time);
   - the per-stage 20 s time limit makes a timed-out stage non-reproducible.

   Replace "repeated solves grow in one worker" with the reviewer's finding: reuse does not grow memory; the seeded solve itself does; the cut-hash bug is the main cause. Keep worker-per-solve and crash-restart as hygiene.
4. **The recommendation's rationale** rests on the reviewer's reasons:
   - nothing is ported;
   - the rules exist in one language;
   - identical Calls come for free;
   - B carries the App Store 4.2 risk.
5. **"Consequences for plans 204–214":** add
   - plan 204a (patched HiGHS wasm, §37);
   - the real-iPhone check before 210 (§38);
   - reference JSON in the test target only, never in the app bundle (finding 4).

### Step 2: separate the font and icon checksum maps (finding 6)

In `scan.ts`, icon records (`ICON_CHECKSUM_FILES`, keyed by full path) and font records (keyed by base name) must not share one map. A font `CHECKSUMS.txt` line containing `/` must be ignored, or must fail loudly. Choose one, say which, and test it.

**Test (fails before):** a scratch root where a font checksum file names a full icon path with a PNG's hash. Before the fix the PNG is skipped; after it, the PNG is flagged. Synthetic bytes only.

## Done criteria

- The ADR reads as above, and nothing in it contradicts `CHECKPOINT-203.md` §6.
- The new privacy test fails before the fix and passes after. All other privacy tests pass.
- Standard checks pass. The web e2e is not needed: no app code changes. Run `npm test`, `typecheck`, `lint:rtl` and `tokens:check`.

## Gates

- **a–e:** not applicable (docs, and a privacy script). Say so.
- **f:** planner-local.

## STOP conditions

- The ADR would need a number that is not in the verdict.
- The privacy fix would change behaviour for fonts beyond rejecting `/` names.
