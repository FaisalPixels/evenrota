# Plan 202b: the seven-day mark (new icon geometry, owner-chosen)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/202b-seven-day-mark`, from `phase-2`, in the worktree `.claude/worktrees/plan-202b`. **Do not push.**
>
> **Where you run:** light checks only, on this Mac: `npm run typecheck`, `npm test`, `npm run icons:check`, `npm run tokens:check`, `npm run build -w @rota/web` and `npm run check:privacy`. No Xcode; the planner runs the Apple build.
>
> **Scope:** `apps/web/scripts/build-icons.mjs`, `build-icons.test.ts`, possibly `design/tokens.json` with its regenerated outputs, and everything `npm run icons` regenerates (`design/brand/*.svg`, `design/generated/apple/AppIcon.appiconset/*`, `apps/web/public/apple-touch-icon.png`, the favicon block in `apps/web/index.html`, the `CHECKSUMS.txt` files). Also `design/README.md`, `plans/README.md` and `plans/DECISIONS.md`. Touch nothing else.
>
> **Drift check:**
> ```
> grep -q "month grid with one cell lit" apps/web/scripts/build-icons.mjs && test -d design/generated/apple/AppIcon.appiconset && echo OK
> ```

## Why

The owner chose a new mark on 2026-10-11: **seven pieces around a square centre, the seven days of the week around "today"**. It replaces plan 202's month grid with one lit cell. They chose:
- the colours of variant B: a mint ring with a white centre;
- **7 pieces, not 8**: the eight ring positions with the **top-right corner left open**.

The planner drew the geometry. Port it exactly.

## The geometry (32-unit canvas)

- **Ring:** the eight positions of a rounded square ring, outer edge 4..28, thickness 4.4, gaps 2.4. Positions run clockwise from the top: 0 top, 1 top-right, 2 right, 3 bottom-right, 4 bottom, 5 bottom-left, 6 left, 7 top-left. **Position 1 (top-right) is omitted.**
  - **Side piece** (position 0; rotate by 90°, 180° and 270° about (16,16) for positions 2, 4 and 6): `<rect x="12.67" y="4" width="6.66" height="4.4" rx="0.6"/>`.
  - **Corner piece** (as drawn, top-left = position 7): `M4.6 10.27Q4 10.27 4 9.67A5.67 5.67 0 0 1 9.67 4Q10.27 4 10.27 4.6L10.27 7.8Q10.27 8.4 9.67 8.4A1.27 1.27 0 0 0 8.4 9.67Q8.4 10.27 7.8 10.27Z`. Positions 3 and 5 are this path rotated (or mirrored, then rotated) about (16,16), matching the reference SVG below.
- **Centre ("today"):** `<rect x="11.2" y="11.2" width="9.6" height="9.6" rx="2"/>`.
- **Margin:** the ring and centre group is drawn inside `translate(16 16) scale(0.84) translate(-16 -16)`.
- **Reference rendering:** `.claude/worktrees/_icon-explorations/2026-10-11/round-4/drop/icon-open1-{light,dark,tinted}.svg`, with PNGs at 16, 32, 64 and 1024 px beside them. Your output must match these renderings to the eye; the reference uses a square background, and the products keep their own tile shapes.

## Colours

| Variant | Background | Ring | Centre |
|---|---|---|---|
| Light | `#0a6c5d` (`accent.light`) | `#8fe3d1` | `#ffffff` |
| Dark | `#052520` (`on-accent.dark`) | `#3cc7ae` (`accent.dark`) | `#ffffff` |
| Tinted (iOS single-colour) | `#000000` | `#9a9a9a` | `#ffffff` |

- `#8fe3d1` is not a token yet. Follow the generator's existing pattern:
  - If icon colours come from `tokens.json`, add one token (for example `identity`/brand `mark-ring`, light `#8fe3d1`, dark `#3cc7ae`) and run `npm run tokens`.
  - Otherwise add a named constant beside the others, with a comment.
- The tinted variant keeps the grey ramp iOS expects.

## Steps

1. **`build-icons.mjs`:** replace the month-grid geometry with the seven-day mark for every output:
   - the app icon (light, dark and tinted);
   - the two Icon Composer layers (background, and the mark);
   - `mark.svg` (the favicon: keep its rounded tile `rx="9"` and its `prefers-color-scheme` dark rule, using the light and dark colours above);
   - the lockup;
   - the 180 px apple-touch-icon.

   Rewrite the header comment, which now says "a month grid with one cell lit", to describe the seven days around today. The wordmark is unchanged.
2. **`npm run icons`**, then commit the generator, its test and every regenerated file together. `icons:check` must be green.
3. **Tests (`build-icons.test.ts`):**
   - the mark has exactly 7 ring pieces and 1 centre;
   - no ring piece occupies the top-right position;
   - the centre is the brightest fill in every variant;
   - `--check` fails on a stale file.

   Each new test must fail on the old generator; record the evidence.
4. **Legibility:** render the favicon at 16 and 32 px, light and dark, and the app icon at 1024. Attach the PNG paths in the report. If at 16 px the gaps close up into a blur, STOP and report the image; do not change the geometry.
5. **Record:**
   - Append a DECISIONS entry at the next free number (§53 if nothing newer has landed): "The seven-day mark (owner decision, 2026-10-11)", covering the meaning, the gap position, the colours, and the fact that it supersedes plan 202's mark.
   - Update `design/README.md` where it describes the mark.
   - Add the 202b row to `plans/README.md`, and write `plans/reports/202b.md` in the P23 format.

## Done when

- `icons:check`, `tokens:check`, typecheck, unit tests, the web build and `check:privacy` all pass.
- Every icon output shows the seven-day mark in its variant's colours.
- The new tests failed on the old generator.
- **Mutation:** add the top-right piece back, and the "no top-right piece" test fails. Restore it.
