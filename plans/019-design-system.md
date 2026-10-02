# Plan 019: The Rota design system ("theatre calm")

**Status:** DONE (built 2026-10-01 on `plan/019-design`).

**Read this before you build or change any screen.** Phase 2 (iPhone, iPad and Mac) should mirror the same tokens.

## Why

Phase 1 shipped with default developer styling. Schedulers judge a product by its first screen. Every screen needs to:
- read calmly in a busy clinical day;
- make the month's rota scannable at a glance;
- look trustworthy enough to hand to a Head of Department.

## Principles

1. **Calm by default, colour only for meaning.**
   - Neutral paper and ink carry the layout.
   - The teal accent marks the one primary action per area.
   - Red, amber, blue and green mean Hard, Strict, Soft and OK, and nothing else.
2. **The rota is the hero.** Every doctor has a stable colour chip (`components/doctorColor.ts`), so one person can be followed down a month. Weekends, today and empty Slots are visible without reading.
3. **Same names, same places.**
   - The month header (`components/MonthNav.tsx`), toolbars, cards and status pills look the same on every monthly screen.
   - Labels, roles and test ids never change for styling reasons.
4. **Right-to-left ready.**
   - Logical utilities only (`ms-`, `pe-`, `start-`, `border-s`), enforced by `npm run lint:rtl`.
   - Direction icons (chevrons, arrows, undo) carry `rtl:-scale-x-100`.
5. **Offline and private.**
   - System fonts only, so there are no web fonts to fetch.
   - Icons come from `lucide-react` (ISC licence) and are bundled.
   - The favicon is an inline data URI.

## Tokens (`design/tokens.json`, generated into `apps/web/src/styles/tokens.generated.css` since plan 201)

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | #f6f5f1 | #0b1012 | page background |
| `surface` / `surface-2` | #ffffff / #ecebe5 | #121a1c / #1b2629 | cards / quiet fills, weekend rows |
| `line` | #e2e0d8 | #243236 | borders and dividers |
| `text` / `muted` | #1a1f1e / #5c6360 | #e6eeec / #93a4a0 | ink / secondary text |
| `accent`, `accent-strong`, `accent-soft`, `on-accent` | teal #0a6c5d… | #3cc7ae… | primary actions, focus, selection |
| `hard`, `strict`, `soft`, `ok` | status colours (light `hard` is #b02f27 since DECISIONS §30) | brighter in dark | Rule Strength meaning only |
| `sidebar`, `sidebar-text`, `sidebar-muted`, `sidebar-accent`, `sidebar-warn` | dark teal shell | darker shell | the app frame only |

Fonts:
- `--font-sans` is the system UI stack, including Arabic-capable fallbacks.
- `--font-display` is the rounded system face, used for page and month titles.

Shadows:
- `--shadow-card` for resting surfaces;
- `--shadow-raised` for dialogs, hover and floating panels.

Motion:
- `animate-rise` for page and dialog entrances;
- `.shimmer` for the "generating" bar;
- all motion is disabled under `prefers-reduced-motion`.

## Components (`apps/web/src/ui`, `apps/web/src/components`)

- **Button:**
  - variants: `primary` (teal), `secondary` (outlined), `ghost`, and `danger` (tinted red, solid on hover);
  - sizes `sm` and `md`; optional `icon`;
  - long text wraps.
- **Field / Select:** share `CONTROL_CLASSES` and `LABEL_CLASSES` (`ui/styles.ts`). Use them for any raw `<input>` or `<select>` too.
- **Card, Table, Dialog, Tabs (segmented control), EmptyState (optional `icon`), Badge (variants plus `accent`; optional `dot`).**
- **Logo:** the month-grid mark; pass `onDark` on the sidebar.
- **MonthArrow, MONTH_TITLE_CLASSES:** the shared month header.
- **doctorColor(id) / doctorHue(id):** stable per-doctor colour (oklch), used in the rota grid, Fairness, Home and "On call today".
- **OnCallToday:** today's On-call Team for the active department, with `tel:` links.

## Screens

- **Shell (`App.tsx`):**
  - a sidebar on wide screens and a top bar on narrow ones, from one DOM (so test ids stay unique);
  - department switcher, icon navigation, save status (`data-testid="save-status"`), backup status, "Stored on this device only".
- **Home:** a hero with a decorative mini-rota, "On call today", department cards with stats, a new-department card, and the sample-department card.
- **Setup:** a numbered stepper (done steps show a check), "Step n of 6", a progress bar, and the set-up checks card with a status icon.
- **Rota:**
  - month header with arrow buttons and the department name;
  - toolbar card with icons;
  - the generating indicator with a shimmer and elapsed time;
  - status pills;
  - the grid: sticky header and date column, weekend tint, today marker, doctor chips, dashed red empty cells, break count badges, pin icon;
  - a sticky side panel;
  - the breaks list as a card.
- **Inputs, Fairness, Compare, Settings:** inherit the primitives. Fairness shows doctor colour dots.

## Rules for future work

- New colours go into the token block first, light and dark together. Never use hex values in components, except the per-doctor oklch chips.
- Don't rename text, roles or test ids to restyle; tests depend on them.
- Status colours carry meaning; never use them for decoration.
- Every new screen is checked in light mode, dark mode and at phone width (375 px) before merging.

## Accessibility

An axe-core run (WCAG 2 A and AA) over 13 screens (Home, Rota, all six setup steps, Inputs, Fairness, Compare, Settings, not-found), in light and dark, reports **0 violations**. The light accent, muted and ok tokens were darkened slightly to get there: muted text on `surface-2` and teal links on tinted banners now pass 4.5:1. Keep any new token pair at 4.5:1 or above for body text.

## Verification at build time

- typecheck clean; 460 web unit tests and 2 new `OnCallToday` tests;
- RTL lint clean;
- 98/98 e2e (the colour-token regression test was updated to the new canvas colours).
