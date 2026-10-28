# Web UI/UX pass 2: findings and report

**Branch:** `plan/web-uiux-2`, based on `phase-2` at `67dde8ab2393bc6fe427a6a336d088197b48aead`.

**Scope:** `apps/web` UI and end-to-end tests only. No engine, schema, backup-format, shared-token, dependency, font, Apple or script changes. Existing labels, roles and test ids remain stable unless explicitly logged below.

## Audit plan

Walk the first visit/demo, Home, Setup, all Monthly Inputs tabs, Rota states and editing, exports, Fairness, Compare, Extensions, and Settings/backups at 390, 820 and 1280 px, in light and dark, and with `?dir=rtl`. Check phone ergonomics, hierarchy, empty states, focus, touch targets, non-colour cues and logical layout. Use only the invented sample/demo department. Screenshots and temporary Playwright configuration live under `$TMPDIR`; the server and tests use port 4191 only.

## Findings

| # | Issue | Where | Severity | Fix planned |
|---|---|---|---|---|
| 1 | The phone header stacks brand, department, navigation and save status into roughly 180 px, leaving little room for the task; the sideways nav also has no visual overflow hint. | App shell, 390 px | High | Combine brand and department on one phone row, tighten only narrow-screen spacing, and add a non-interactive inline-end overflow fade. Keep the desktop sidebar and all names/test ids unchanged. |
| 2 | Before the first generation, validation reports every uncovered cell as “120 empty Slots”, which reads like a failure before the Scheduler has asked for a Draft. | Rota, ungenerated | High | Suppress the validation summary only in the genuine no-Draft state; the first-Draft panel already explains the next step. Preserve `rota-status` and `status-counts` once generation has been attempted. |
| 3 | Setup’s page heading is a small uppercase accent label while the department name looks like the page title; step buttons also miss the 44 px coarse-pointer target. | Setup | Medium | Make “Setup” the display heading, the department name secondary text, and step buttons at least 44 px high on coarse pointers. Keep heading level and accessible text stable. |
| 4 | Rota’s “Monthly Inputs” and “Fairness” links remain 36 px high on touch screens, unlike the shared month arrows and buttons. | Rota header | Medium (a11y) | Apply the shared coarse-pointer minimum target without changing desktop density or link names. |
| 5 | Fairness places a bordered, shadowed table directly inside another bordered, shadowed card, adding visual noise and reducing usable width. | Fairness month tables | Low | Support an unframed Table presentation and use it inside the existing Grade card; preserve the table element, headers and test ids. |
| 6 | Compare marks the better metric only with green text, bold weight and a `data-better` attribute, so the distinction is not announced and is weak without colour. | Compare results | Medium (a11y) | Add a visible check plus an accessible “Better” label while retaining the numeric cell text and `data-better` contract. |
| 7 | Publish and export controls precede the Rota grid on phones, pushing the month’s primary content below several control rows. | Rota, Draft and Published, 390 px | Medium | Keep generation and publication close to the status, but move Share below the grid in reading and focus order so the Rota remains the hero. |
| 8 | The previous pass left behaviour/state items open: publishing an empty Rota and loss of “Best possible” after reload. | Rota | Not UI-only | Do not change behaviour or persisted/engine state in this pass; record them for their owning plans. |
| 9 | The 209-state visual audit found raw inputs, Rota cells, Swap options and several action links below 44 px on coarse pointers; small checkbox boxes did have labels, but those labels were also too short. | Global, especially Rota, Setup Rules and Settings | Medium (a11y) | Add a global coarse-pointer floor for buttons and form controls, make checkbox/radio labels 44 px high, and give action links inline-flex 44 px targets. Preserve the denser fine-pointer layout. |

## Accessible-name/test-id changes

None planned or made at findings commit.

## Fix log

Pending.

## Token proposals

Pending audit. Shared token files have not been edited.

## Gate results

Pending.

## Screenshots

Pending; all captures will be outside tracked paths under `$TMPDIR`.
