# Web UI/UX pass 2: findings and report

**Branch:** `plan/web-uiux-2`  
**Base:** `phase-2` at `67dde8ab2393bc6fe427a6a336d088197b48aead`  
**Head at gate completion:** `15f9dbfea1cefaf7736292ab4ba01c5f93ec2558` (this report is the following documentation commit)

**Scope:** `apps/web` UI and end-to-end tests only. No engine, schema, backup-format, shared-token, dependency, font, Apple or script changes. Existing labels, roles and test ids remain stable except for the intentional Compare accessible-name addition logged below.

## Audit coverage

- Walked first visit/demo, Home, Setup, every Monthly Inputs tab, ungenerated/generating/Draft/Published Rota, cover and Swap, exports, Fairness, Compare, Extensions, and Settings/backups.
- Covered 390, 820 and 1280 px, light and dark, and `?dir=rtl`, using only the invented sample/demo department.
- The automated visual pass captured **209 states and 203 screenshots**. It found **0 horizontal page overflows, 0 direction failures and 0 console errors**. Phone headers measured **120–136 px**, down from roughly 180 px.
- Coarse-pointer targets were checked against 44 px; checkbox/radio targets were measured by their labels. The final WebKit-only native-select sizing patch is covered by the two-engine Playwright gate below.
- All screenshots and temporary Playwright configs are under `$TMPDIR`. The dev/preview servers used port 4191 only and were stopped.

## Findings

| # | Issue | Where | Severity | Fixed | Result |
|---|---|---|---|---|---|
| 1 | The phone header consumed roughly 180 px and the sideways nav had no overflow hint. | App shell, 390 px | High | Yes | Brand and department share one narrow-screen row; spacing is tighter only below `lg`. An overflow-aware chevron appears at the inline end and disappears at the scroll end in LTR and RTL. |
| 2 | Before first generation, “120 empty Slots” read like a failure before the Scheduler had acted. | Rota, ungenerated | High | Yes | The genuine no-Draft state now shows only the first-Draft explanation, not a validation summary. Status returns after a generation attempt, including a generated-but-empty month. |
| 3 | Setup’s small uppercase accent heading and large department name reversed the page hierarchy; step targets were short. | Setup | Medium | Yes | “Setup” is the display h2 and the department is secondary text. Step buttons meet 44 px on coarse pointers. |
| 4 | Rota’s Monthly Inputs and Fairness links were 36 px high on touch screens. | Rota header | Medium (a11y) | Yes | Both links use the shared 44 px coarse-pointer minimum without changing desktop density. |
| 5 | A bordered table sat inside another bordered, shadowed Grade card. | Fairness month tables | Low | Yes | `Table` supports an unframed presentation inside an existing card. Grade grouping and all table semantics/test ids remain. |
| 6 | Compare’s better metric was distinguished by green/bold text and `data-better` only. | Compare results | Medium (a11y) | Yes | Better cells now include a visible check and an accessible “Better” suffix. Numeric text and `data-better` remain unchanged. |
| 7 | Export controls preceded the grid and pushed the Rota below several phone control rows. | Rota, 390 px | Medium | Yes | Share follows the grid in DOM, visual and focus order. Generation and publication remain near the month status. |
| 8 | Publishing an empty Rota and loss of “Best possible” after reload were left open by pass 1. | Rota | Behaviour/state | **No — out of scope** | These need behaviour/persisted-state decisions, not styling. No engine or stored-state change was made. |
| 9 | The 209-state audit found raw controls, Rota cells, Swap options, action links and checkbox labels below 44 px on coarse pointers. | Global, especially Rota, Setup Rules and Settings | Medium (a11y) | Yes | Buttons/controls and Rota cells have a coarse-pointer floor; checkbox labels are 44 px; action/citation links are enlarged. WebKit native selects use an explicit 44 px height because they ignore `min-height`. Fine-pointer density is unchanged. |

## Fix commits

| Commit | Finding |
|---|---|
| `28d47c4` | 1 — compact phone shell and overflow-aware nav hint |
| `768f7e1` | 2 — calm ungenerated Rota |
| `cc70f68` | 3 — Setup hierarchy and step targets |
| `b16ffb0` | 4 — Rota header touch targets |
| `eea2ef5` | 5 — single Fairness frames |
| `771221e` | 6 — non-colour Compare distinction |
| `dd9a0e6` | 7 — Rota grid before Share |
| `68dbeed` | 9 — global coarse-pointer target floor |
| `916088a` | 9 — Rule Pack citation targets |
| `15f9dbf` | 9 — WebKit native-select sizing |

## Accessible-name/test-id log

- **Compare:** a better metric cell’s accessible name changed from just its value (for example `0`) to value plus ` — Better`. `ComparePage.test.tsx` pins the new name and visible check in the same commit. This is required by finding 6; no role or test id changed.
- **Rota:** `rota-status` / `status-counts` are intentionally absent only in the genuine no-Draft state. Their names and test ids are unchanged once status is relevant. `a11y.spec.ts` now audits the no-Draft state without expecting that summary.
- Added `data-testid="mobile-nav-hint"` for the new decorative, `aria-hidden` overflow cue.
- No existing navigation label, button label, heading level, role or test id was renamed.

## Token proposals

No colour, type, radius, shadow or spacing token change is needed; the existing “theatre calm” tokens were sufficient and shared token files were not edited.

Optional cross-platform follow-up: expose the established **44 px / 44 pt** coarse-pointer target as a shared `control.touchTarget` token. This would document the existing web and Apple convention rather than introduce a new visual value. It is not required for this UI-only pass.

## Gate results

| Gate | Result |
|---|---|
| `npm run typecheck` | Passed — engine and web |
| `npm run check:schema` | Passed at schema **11** |
| `npm run lint:rtl -w @rota/web` | Passed — no physical-direction classes/properties |
| `TZ=UTC npm test -- -- --maxWorkers=2` | **18/18 engine files, 359/359 tests; 128/128 web files, 1,339/1,339 tests** (1,698 total) |
| `TZ=Asia/Riyadh npm test -- -- --maxWorkers=2` | **18/18 engine files, 359/359 tests; 128/128 web files, 1,339/1,339 tests** (1,698 total) |
| Affected Playwright specs, production build, port 4191, `--workers=2` | **90 passed, 4 intentionally skipped, 0 failed** across Chromium and WebKit |
| Axe | **0 violations**: 13 screens in light and dark on Chromium, plus Extensions and Rule Pack accessibility journeys. The 4 skips are the existing Chromium-only axe tests skipped on WebKit. |

The final Playwright run covered the five new `uiux-*` specs plus `a11y`, `today`, `opening-balance`, `rota-editor`, `publish`, `exports`, `fairness`, `compare`, `extensions`, `persistence`, `setup-slots-rules` and `rule-packs`.

## Screenshots

All captures are outside tracked paths in:

`/private/var/folders/jq/xcfjf1wn53lgwvrqthb6f2vh0000gn/T/opencode/uiux2/`

Representative images:

- `first-visit-demo-390-light-ltr.png`
- `home-820-dark-rtl.png`
- `setup-rules-390-light-rtl.png`
- `inputs-leave-820-dark-ltr.png`
- `rota-ungenerated-390-dark-rtl.png`
- `rota-generating-390-light-ltr.png`
- `rota-draft-1280-dark-rtl.png`
- `rota-published-390-light-ltr.png`
- `rota-swap-dialog-390-light-ltr.png`
- `fairness-1280-light-ltr.png`
- `compare-published-820-dark-rtl.png`
- `extensions-390-dark-rtl.png`
- `settings-backups-390-light-ltr.png`

The audit measurements and full state list are in `results.json` beside them.
