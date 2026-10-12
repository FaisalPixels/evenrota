# Plan 202c: the owner's symmetric loop mark (replaces the seven-day mark)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. Work on branch `plan/202c-owner-loop-mark`, from `phase-2`, in the worktree `.claude/worktrees/plan-202c`. **Do not push.**
>
> **Where you run:** light checks only, on this Mac: `npm run typecheck`, `npm test`, `npm run icons:check`, `npm run tokens:check`, `npm run build -w @rota/web` and `npm run check:privacy`. No Xcode: the planner runs the Apple build.
>
> **Scope:**
> - `apps/web/scripts/build-icons.mjs` and `build-icons.test.ts`
> - `design/tokens.json`, with its regenerated outputs (`npm run tokens`)
> - everything `npm run icons` regenerates: the same set as plan 202b
> - `apps/web/src/components/Logo.tsx`, `Logo.test.tsx` and `markContrast.test.ts`
> - `design/README.md`, `plans/README.md` and `plans/DECISIONS.md`
>
> Touch nothing else.
>
> **Drift check:**
> ```
> grep -q "seven days of the week" apps/web/scripts/build-icons.mjs && grep -q '"mark-ring"' design/tokens.json && test -f apps/web/src/components/Logo.tsx && echo OK
> ```

## Why

On 2026-10-12 the owner rejected the seven-day mark (§53) and every later exploration round, and supplied their own icon: **a symmetric rounded-square loop of six white pieces around a mint square centre**. The planner rebuilt it as flat geometry and checked the rebuild against the owner's image. Port that geometry exactly.

Reference, outside git (read-only):
- `.claude/worktrees/_icon-explorations/2026-10-12-owner/`
- `owner-original.png`: the owner's image.
- `build.cjs`: the reference geometry.
- `loop-{owner,light,dark,tinted}.svg` and their PNGs at 1024, 180, 64, 32 and 16 px.

Your output must match `loop-light-1024.png`, `loop-dark-1024.png` and `loop-tinted-1024.png` to the eye. The products keep their own tile shapes: the favicon keeps its `rx="9"`, and the Apple icon stays full-bleed.

## The geometry

Use a 32-unit canvas, centred at (16,16). Port `build.cjs`'s `rounded()` and its numbers exactly. The numbers are in source pixels; convert them with K = 32/1254 about the centre.

| Element | Source px | 32 units |
|---|---|---|
| Ring outer half-extent H | 406.5 | 10.373 |
| Ring outer edge | — | 5.627..26.373 |
| Ring thickness T | 143 | 3.649 |
| Ring inner half-extent h (= H − T) | 263.5 | — |
| Gap width g | 28 | 0.715 |
| Outer corner radius R | 210 | 5.359 |
| Inner corner radius r | 78 | 1.990 |
| End radius e, at every gap end | 24 | 0.612 |

**Six ring pieces:**

- **Four corner pieces.** The top-left piece is the polygon below, each vertex given as `[x, y, fillet radius]` relative to the centre:

  `[-H,-H,R] [-g/2,-H,e] [-g/2,-h,e] [-h,-h,r] [-h,-163,e] [-H,-163,e]`

  Mirror it in x, in y, and in both for the other three corners.

- **Two side bars.** Left: `[-H,-135,e] [-h,-135,e] [-h,135,e] [-H,135,e]`. The right bar is its mirror.

So the gaps are:
- one vertical gap at the top centre and one at the bottom centre;
- two horizontal gaps on each side, at y = ±149 px, level with the centre square's edges.

**Centre:** a rounded square with half-size 149 px (7.604 units across) and rx 52 px (1.327).

**No extra margin group:** the 0.84 scale from plan 202b goes. The measured outer edge already carries the owner's margin.

## Colours (planner decision: keep the brand tokens)

Swap the roles from plan 202b: the **ring is white** and the **centre is mint**.

| Variant | Tile (`mark-tile`, unchanged) | Ring (`mark-ring`) | Centre (`mark-centre`) |
|---|---|---|---|
| Light | `#0a6c5d` | `#ffffff` | `#8fe3d1` |
| Dark | `#052520` | `#ffffff` | `#3cc7ae` |
| Tinted (iOS) | transparent, as today | `#ffffff` | `#9a9a9a` |

- Set the `$value`s of `mark-ring` and `mark-centre` in `design/tokens.json` to match.
- Rewrite their `$description`s to describe the loop: "the six white pieces of the loop" and "the mint centre".
- Run `npm run tokens`.

The owner's image samples a slightly bluer teal (`#076d6e`), an off-white ring (`#f3faf7`) and `#86e8c5`. **Do not adopt these.** The planner chose the existing tokens: they look nearly identical, keep the app and the icon one brand, and are already contrast-checked.

## Steps

1. **`build-icons.mjs`.** Replace the seven-day geometry with the loop for every output that plan 202b listed:
   - the app icon, light, dark and tinted;
   - the two Icon Composer layers;
   - `mark.svg`, keeping the favicon's `rx="9"` tile and its `prefers-color-scheme` dark rule;
   - the lockup's mark;
   - the 180 px apple-touch-icon.

   Rewrite the header comment: "the owner's symmetric loop: six white pieces around a mint centre (plan 202c)". Port `rounded()` as a small named helper with a comment.

2. **Tokens.** Change the tokens as above, then run `npm run tokens`, `npm run icons` and `icons:check`. Commit the generator, its test and every regenerated file together.

3. **`Logo.tsx`.** Draw the same loop geometry with the three tokens, as plan 202b's round 2 did. `onDark` keeps using the DARK values. Update `Logo.test.tsx`: key the pieces by position, the 4 corners and 2 sides.

4. **`markContrast.test.ts`.** Pin the new ratios against the tile:

   | | Light | Dark |
   |---|---|---|
   | Ring (white) | 6.33 | 16.25 |
   | Centre (mint) | 4.24 | 7.72 |

   All of them clear 3:1 (WCAG 1.4.11).

5. **Tests in `build-icons.test.ts`.** Replace the three plan-202b mark tests with:
   - exactly 6 ring pieces and 1 centre;
   - the mark is mirror-symmetric about both axes: the set of piece bounding boxes maps onto itself under x → 32−x and under y → 32−y;
   - in every variant, the ring is the brightest fill and the centre is not white;
   - keep `--check fails on a stale file`.

   Each new test must fail on the old generator. Record the evidence.

6. **Legibility.** Render the favicon at 16 and 32 px, light and dark, and the app icon at 1024. Attach the PNG paths in the report.

   At 16 px the 0.7-unit gaps will close up, and the loop reads as a solid ring around the centre. **That is accepted (planner decision).** Do not widen the gaps.

7. **Record.**
   - Append **DECISIONS §54, "The owner's loop mark (owner decision, 2026-10-12)"**. Cover: it supersedes §53's seven-day mark; the geometry source; the colour roles swapped with the tokens kept; the owner's sampled colours not adopted, and why; gaps closing at 16 px accepted.
   - Update `design/README.md` where it describes the mark.
   - Add the 202c row to `plans/README.md`.
   - Write `plans/reports/202c.md` in the P23 format.

## Done when

- `icons:check`, `tokens:check`, typecheck, unit tests, the web build and `check:privacy` all pass. The history policy from §53, decision 2, already accepts the superseded icon PNGs, because their checksums are in committed history.
- Every icon output and the in-app Logo show the loop in their variant's colours.
- The new tests failed on the old generator.
- **Mutation:** shift one side bar's y by +20 px, and the symmetry test fails. Make the centre `#ffffff`, and the "centre is not white" test fails. Restore both.

## STOP conditions

- A rendered output visibly differs from `loop-*-1024.png`.
- Any contrast ratio comes out below 3:1.
- An existing test outside the three replaced mark tests and the Logo/markContrast tests would need changing.
