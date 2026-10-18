# Web UI/UX pass: report

**Branch:** `plan/web-uiux`, cut from `642bcae`, with 8 fix commits plus this report.

**Scope:** the web app only (`apps/web`). Nothing changed in the engine, the schema, the backup format, the solver or the Apple app. No new tokens, dependencies or fonts were added.

## Skills used

- **Anthropic `frontend-design` skill.** It was not offered by the Skill tool, so I read its SKILL.md straight from the plugin marketplace. What I applied from it:
  - one clear primary action per screen;
  - empty states that invite the next step;
  - no all-caps eyebrows that repeat the heading;
  - consistent wording, and numbers set in tabular figures.
- **"Taste" skill:** not installed on this machine, so not used.
- **Accessibility:** no skill was available, so I did a manual review against the repo's own bar:
  - axe-clean landmarks;
  - no meaning carried by colour alone;
  - 44px touch targets on phones;
  - visible focus.

## How the audit was run

- **Server:** one Vite dev server and one incognito preview tab, both closed at the end.
- **Entry points:** `/?demo=1` → "Open the demo department", and "Try a sample department" from a cleared IndexedDB, to see a true first visit.
- **Widths:** 390 (phone), 820 (tablet) and 1280 (desktop), plus dark mode on Rota.
- **Journeys walked:**
  - Home;
  - Setup;
  - Monthly Inputs, all tabs including Leave/Balances;
  - Rota: ungenerated, generating, Draft, Swap dialog;
  - Fairness: month and Training Year;
  - Compare, Extensions and Settings, which I only skimmed.

## Findings

| # | Issue | Where | Severity | Fixed |
|---|---|---|---|---|
| 1 | The demo/sample button sat about two screens down on a phone, and the empty-state copy didn't match demo mode. | Home, first visit | High | y |
| 2 | An all-caps "HOME" eyebrow repeated the page title. | Home | Low | y |
| 3 | Monthly nav links always pointed to the current calendar month (Oct) while the user was viewing April. Leaving Rota lost your place. | App nav | High | y |
| 4 | On a phone the active nav item was scrolled off-screen in the horizontal nav. | App nav, 390 | Medium | y |
| 5 | Buttons, inputs, tabs, nav links and month arrows were 32–36px on touch screens. | Global | Medium (a11y) | y |
| 6 | An ungenerated month showed four equal buttons, Publish as primary, and no explanation. | Rota | High | y |
| 7 | Raw `2026-04` appeared in the Opening Balance banner and in the empty Leave and Day-off Request lists. | Inputs, Rota | Medium | y |
| 8 | The generating stage text was cut off with an ellipsis on a phone. | Rota | Low | y |
| 9 | `<main>` was nested inside `<main>`, and the page header didn't match other pages. | Extensions | Medium (a11y) | y |
| 10 | A `<button>` was nested inside a `<Link>` ("Go to Rota"), which is invalid interactive nesting. | Monthly Inputs | Medium (a11y) | y |
| 11 | The Leaves/Balances switch showed its selected state by colour only. | Monthly Inputs → Leave | Medium (a11y) | y |
| 12 | Swap options did not announce which one was chosen. | Swap dialog | Medium (a11y) | y |
| 13 | Numbers were start-aligned under their headers, cells were not padded to match the headers, Slot columns sat higher than the rest of the row, and the heading touched the table. | Fairness | Medium | y |
| 14 | Publish is allowed on an empty Rota. | Rota | Medium | n (behaviour change; now secondary, not primary) |
| 15 | The Setup page header is an uppercase h2 styled like an eyebrow. | Setup | Low | n |
| 16 | "In use by" mixes doctors and Slots in one list. | Setup | Low | n |
| 17 | Before generation, the status line reads "120 empty Slots…", which is alarming on first view. | Rota | Low | n |
| 18 | The mobile header uses about 180px and the nav has no scroll hint. | App shell, 390 | Medium | n |
| 19 | Share and Publish sit above the grid and push it down on a phone. | Rota | Low | n |
| 20 | "Best possible" status is lost after a reload. | Rota | Low | n (state/engine) |
| 21 | The tables are a card inside a card, a double border. | Fairness | Low | n |

## Before and after: main changes

### Home, first visit (21aa2db)

**Before:** the hero, then a "Your departments" empty state, then a full New department form. The demo/sample button was below all of that.

**After:**
- The hero carries one primary "Try a sample department" (or the demo button in demo mode), a "Set up your own department" link that jumps to the form, and a one-line hint.
- "Your departments" stays hidden until one exists.
- The h2 "Home" is kept as sr-only, for the page outline and the tests.

### Navigation (f5f311e)

- Monthly Inputs, Rota, Fairness and Compare now follow the month you are viewing.
- On a phone, the active item scrolls into view.
- Every control is at least 44px on coarse pointers, via Tailwind `pointer-coarse:`. Desktop density is unchanged.

### Rota, ungenerated month (eafb1e1)

**Before:** Generate, Regenerate from…, Another version, Undo and a primary Publish, all with equal weight.

**After:**
- A "No Draft for April 2026 yet" panel explains what Generate Draft does and that nothing is shared until Publish.
- Generate Draft is the single primary button, and Publish drops to secondary.
- Once a Draft exists, the toolbar is exactly as before.

### Months in words (ca48eb6)

- Banners and empty lists now say "April 2026" instead of `2026-04`.

### Fairness (c4544d5)

- Numeric columns are end-aligned under end-aligned headers.
- Cells use the same inline padding as the headers.
- The Slot columns' top alignment was removed, and there is a gap under the grade heading.
- In RTL, the end alignment mirrors correctly.

### Accessibility (b886228, 8a17360)

- Fixed the nested `<main>` and the button-in-link.
- The Leave switch and the Swap options use `aria-pressed`, and the chosen option also gets a filled (primary) style.

## Tests updated

| File | Why |
|---|---|
| `apps/web/e2e/opening-balance.spec.ts` | The banner text now says "April 2026". |
| `apps/web/src/features/inputs/OpeningBalanceBanner.test.tsx` | Same change: "May 2026". |
| `apps/web/src/features/inputs/InputsPage.test.tsx` | The empty-list text is now "No Day-off Requests for April 2026." |

**Accessible names kept stable on purpose:**
- "Try a sample department" still appears exactly once;
- the h2 "Home";
- the Rota toolbar test ids: `generate`, `regenerate`, `another-version`, `undo`, `publish`, `status-counts`, `generating-indicator`;
- the Extensions h2 inside `main`.

## Gates run

| Gate | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm run lint:rtl -w @rota/web` | Passed |
| `npm run check:schema` | Passed at schema 9 |
| Targeted `npx vitest run` on fairness, rota, pages, InputsPage and OpeningBalanceBanner | 149/149 passed |

**Not run, as instructed:** Playwright and the full test suites.

**Failures that were already there:**
- `src/features/setup/ops.characterisation.test.tsx` has 2 failures and `src/features/inputs/ops.characterisation.test.tsx` has 10.
- Cause: an engine preset string ("First department practice") no longer matches the stored snapshots.
- I confirmed the same failures on the base commit with my changes stashed. I did not touch them, because the engine is off-limits.

**Sandbox note:** Vite and tsx need local port and pipe binding, so both ran outside the sandbox. Setting `sandbox.network.allowLocalBinding: true` would allow them inside it.

## Left for later

- Findings 14–21 above.
- Compare and Settings got only a light pass and deserve a full one.
- Dark mode was checked on Rota only.
- Worth a Playwright run on a cloud agent before merging:
  - mobile nav auto-scroll;
  - the new first-draft panel. Its `data-testid="first-draft"` is ready for a test.
