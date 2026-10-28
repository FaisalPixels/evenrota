# Apple UI/UX pass: report

**Branch:** `plan/apple-uiux`, cut from phase-2 `67dde8a`.

**Scope:** the native app's own sources (`apple/Evenrota/**`) and the `Localizable.xcstrings` entries for changed copy. Nothing changed in the engine, the schema, backups, the UI tests, the scripts, the project or the design tokens.

**How the UI was seen:** from the SwiftUI code only. The planner's run (`20261028-171934`) had not yet exported any screenshots, and no simulator was booted.

## Findings

| # | Issue | Where | Severity | Fix planned |
|---|---|---|---|---|
| 1 | The in-app mark is the superseded 3×3 month grid, drawn in `Accent`. The app icon and the web's `Logo` are the owner's loop (DECISIONS §54), drawn in the three mark tokens. It is the first brand element after the icon, on every screen. | `Shell/BrandMark.swift` | High | Port `design/brand/mark.svg`'s path data and the `MarkTile`/`MarkRing`/`MarkCentre` colour sets. |
| 2 | Monthly Inputs with no department shows only the wordmark: a blank screen, with no reason given and no way forward. | `Inputs/InputsScreen.swift` | High | Add an empty-state card saying what Monthly Inputs needs, with one primary "Go to Setup". |
| 3 | Home, the first screen on launch, is a dead end: "Your Departments… will appear here. This section arrives in a later update." There is no next step. | `Shell/SectionScreen.swift` | High | Add a "Get started" card to Home with one primary action: Setup when there is no department, otherwise Monthly Inputs. |
| 4 | Settings says "This section arrives in a later update" above working Backups and rota import, and its summary promises "preferences" that don't exist. | `Shell/SectionScreen.swift`, xcstrings `summarySettings` | Medium | Show the "later update" line only on true placeholders, and make the summary name what Settings holds. |
| 5 | On first launch, Setup reads "No department selected. Create or choose a department first." There is nothing to choose. Two headings are stacked ("No department selected", then "New department"). The sample department, the fastest way to look around, comes last with no explanation. | `Setup/SetupScreen.swift` (`NewDepartmentCard`), xcstrings | Medium | Use one heading and one hint, keep the form with Create as its primary action, and give the sample its own group with a one-line explanation. Identifiers stay unchanged. |
| 6 | The disclosure chevron points up when open in right-to-left: `chevron.forward` mirrors, but the 90° rotation does not. | `Setup/SetupControls.swift` (`SetupDisclosure`) | Medium (RTL) | Rotate by −90° in right-to-left. |
| 7 | VoiceOver reads a Leave row's dates as raw ISO text ("2026-04-03"), while the row shows formatted dates. | `Inputs/InputsLeaveTab.swift` | Medium (a11y) | Use the same formatted dates in the label. |
| 8 | The "Saving…" dot is `Soft` blue, a Rule Strength colour (plan 019: Hard, Strict, Soft and OK colours mean nothing else). | `Shell/DocumentStatus.swift` | Low | Use `Muted`. |
| 9 | Text arrows "→" (resident → consultant in the rota import review; current → pack value in the Rule Pack preview) do not mirror, so in right-to-left they point back at the first item. | `Setup/ImportRotaSheet.swift`, `Setup/RulesStepView.swift` | Low (RTL) | Use a direction-aware arrow. |
| 10 | The Backups card never says what a backup holds or why to take one. | `Settings/BackupSettings.swift` | Low | Add one hint line under the heading. |
| 11 | Rota, Fairness and Compare are placeholders that say "This section arrives in a later update". This is a risk under App Store Review Guideline 2.1 (app completeness). | Shell | High (release) | Not fixed here: it is a product decision. See the proposals. |
| 12 | VoiceOver reads the set-up checks' problem count as a bare "3". | `Setup/SetupChecksCard.swift` | Low (a11y) | Not fixed: `SetupUITests` queries `card.staticTexts["1"]`. See the proposals. |
| 13 | The uppercase teal "SETUP" eyebrow repeats the navigation title, and teal marks a non-action. | `Setup/SetupScreen.swift` (header) | Low | Not fixed: it mirrors the web's header, which the web pass also left (its finding 15), and it carries `screen.setup`. See the proposals. |
| 14 | `SetupDisclosure` announces its open state as "Selected", not expanded or collapsed. | `Setup/SetupControls.swift` | Low (a11y) | Not fixed: it needs new strings and a UI-test check. See the proposals. |
| 15 | Every doctor row carries a solid red "Delete" next to "Edit". Red becomes the loudest thing in the People list. The web's danger button is tinted and turns solid only on hover. | `SetupButtonStyle` (reserved) | Low | Not fixed: the file is reserved. See the proposals. |
