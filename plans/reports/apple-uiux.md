# Apple UI/UX pass: report

**Branch:** `plan/apple-uiux`, cut from phase-2 `67dde8a`. It has one findings commit, 18 fix and copy commits, and this report. It has not been merged or pushed.

**Scope:**
- Changed: the native app's own sources (`apple/Evenrota/**`), plus the `Localizable.xcstrings` entries for new or changed copy (11 keys added, 5 values changed, no keys removed).
- Not changed: the engine, the schema, backups, `apple/EvenrotaUITests`, `apple/EvenrotaTests`, the scripts, the project, `apple/core` and the design tokens.
- No new dependencies, fonts or assets.
- Every accessibility identifier and every label the UI tests query is unchanged.

**How the UI was seen:**
- From the SwiftUI code only. The planner's run `20261028-171934` had exported no screenshots yet, and no simulator was booted.
- The one visual check was the ported brand mark. A throwaway CoreGraphics render of the new path code, made outside the repository, showed the six pieces around the mint centre. Their bounds match `mark.svg`'s outer edge, 5.627–26.373.

## Findings

| # | Issue | Where | Severity | Fixed |
|---|---|---|---|---|
| 1 | The in-app mark was the superseded 3×3 month grid, drawn in `Accent`. The app icon and the web's `Logo` are the owner's loop (DECISIONS §54). | `Shell/BrandMark.swift` | High | **y** `89536fc`: `mark.svg`'s path data, drawn in `MarkTile`, `MarkRing` and `MarkCentre` |
| 2 | Monthly Inputs with no department showed only the wordmark: a blank screen with no way forward. | `Inputs/InputsScreen.swift` | High | **y** `aa51d96`: an empty-state card with one primary "Go to Setup" |
| 3 | Home, the launch screen, was a dead end: "…will appear here. This section arrives in a later update." | `Shell/SectionScreen.swift` | High | **y** `a2e254b`: a next-step card. With no department it offers "Go to Setup"; with one, it shows the department's name, a primary "Go to Monthly Inputs" and "Go to Setup" |
| 4 | Settings said "arrives in a later update" above working Backups and the rota import, and promised "preferences". | `Shell/SectionScreen.swift`, `summarySettings` | Medium | **y** `eea241d` |
| 5 | Setup's first run read "No department selected. Create or choose a department first." There is nothing to choose, and a second heading followed. The sample department came last, with no explanation. | `Setup/SetupScreen.swift` (`NewDepartmentCard`) | Medium | **y** `2512ab7`: with no departments the card opens on "Set up your first department", and the sample has its own group and a one-line explanation. A store whose departments have none active keeps the old wording |
| 6 | The disclosure chevron pointed up when open in right-to-left: the symbol mirrors, but the rotation doesn't. | `Setup/SetupControls.swift` (`SetupDisclosure`) | Medium (RTL) | **y** `c2b4611` |
| 7 | VoiceOver read a Leave row's dates as ISO text ("2026-04-03"). | `Inputs/InputsLeaveTab.swift` | Medium (a11y) | **y** `554f2ec` |
| 8 | The "Saving…" dot used `Soft` blue, a Rule Strength colour. | `Shell/DocumentStatus.swift` | Low | **y** `16a96b1`: now `Muted` |
| 9 | Typed "→" arrows never mirror. In right-to-left, or between Arabic names, they pointed back at the first item. | `Setup/ImportRotaSheet.swift` (attachment rows), `Setup/RulesStepView.swift` (Rule Pack preview) | Low (RTL) | **y** `ac8478c`: the attachment row is a layout-direction stack with `arrow.forward`; the pack preview shows Current and Pack on two lines |
| 10 | The Backups card never said what a backup holds or where to keep it. | `Settings/BackupSettings.swift` | Low | **y** `df63dec`, `e2a38dc`: a footer below the buttons, so Export and Restore keep their place for the backup UI tests |
| 11 | Rota, Fairness and Compare are "later update" placeholders: a risk under App Store Review Guideline 2.1. | Shell | High (release) | n: a product decision (proposal D1) |
| 12 | VoiceOver reads the set-up checks' problem count as a bare "3". | `Setup/SetupChecksCard.swift` | Low (a11y) | n: `SetupUITests` queries `card.staticTexts["1"]` (proposal C1) |
| 13 | The uppercase teal "SETUP" eyebrow repeats the navigation title, and teal marks something that isn't an action. | `Setup/SetupScreen.swift` | Low | n: it mirrors the web's header (the web pass left it too, as its finding 15) and it carries `screen.setup` (proposal D3) |
| 14 | `SetupDisclosure` announces "Selected", not expanded or collapsed. | `Setup/SetupControls.swift` | Low (a11y) | n: it needs new strings and a test check (proposal C2) |
| 15 | Every doctor row has a solid red "Delete", the loudest element in the list. The web's danger button is tinted. | `SetupButtonStyle` (reserved) | Low | n: the file is reserved (proposal A2) |
| 16 | Touch targets under 44 pt: `TokenButtonStyle` (Export backup, Restore, the conflict view's buttons, about 42 pt), the Slot form's Balance-group and burden-class suggestion chips (about 30 pt), and the burden-class Remove (text height only). | `Shell/TokenButtonStyle.swift`, `Setup/SlotsStepView.swift`, `Setup/RulesStepView.swift` | Medium (a11y) | **y** `5fd31df` |
| 17 | Opening Balance showed month keys ("From the 2026-03 rota", "start from zero in 2026-04"). Its skip note said "fill this in later from Settings", but Apple's Settings has no Opening Balance. | `Setup/OpeningBalanceStepView.swift`, `openingSkippedWarning` | Medium | **y** `0e0f2b9`: "March 2026"; "…later in Setup" |
| 18 | The Leave empty list read "No Leave overlaps 2026-04." The Balances heading fell back to the key while loading. | `Inputs/InputsLeaveTab.swift` | Low | **y** `6560382`. The same bug in Day-off Requests is in a reserved file (proposal A1) |

`d267425` aligns the spelling of the new Home and Inputs copy (lower-case "department", straight apostrophes).

## Proposals

### A. Reserved files (not edited)

1. **`Inputs/InputsRequestsTab.swift:146`.** `inputsRequestsNone(model.month)` shows "No Day-off Requests for 2026-04." Change it to `inputsRequestsNone(InputsWords.monthTitle(model.month))`, which is the web pass's finding 7 and matches finding 18 here. No UI test queries this text.
2. **`SetupButtonStyle` `.danger`.** Make it tinted, as the web's is: `Hard` text on `Surface` with a `Hard` border.
   - The pair measures 6.40:1 in light and 6.49:1 in dark, from `design/tokens.json`.
   - Keep the solid `Hard`/`OnHard` fill for final confirmations only. The alerts already use the system's destructive role.
   - Effect: red stops being the loudest thing in the People and Residents lists and on Grade and Unit rows.

### B. Tokens (`design/tokens.json`)

No token is needed for this pass. If A2 is adopted with a tinted fill rather than an outline, add a `hard-soft` pair (light and dark) at 4.5:1 or better under `hard`. The error banners (`DocumentBanners`) could then share it.

### C. UI tests (not edited)

1. **Set-up checks count.** Give the count an accessibility label such as "3 problems" (a new plural string). Then change the count query in `SetupUITests` (`card.staticTexts["1"]`, near line 1810) to that label.
2. **`SetupDisclosure`.** Replace `.isSelected` with an `accessibilityValue` of "Expanded" or "Collapsed" (two new strings). No test queries the disclosures' selected state today, but one RTL assertion of the open chevron would guard finding 6.
3. **New identifiers worth a test:**
   - `home.nextStep`, `home.goToSetup` and `home.goToInputs`: from a reset store, Home → Go to Setup → `screen.setup`;
   - `inputs.noDepartment` and `inputs.goToSetup`: Monthly Inputs on a reset store, with an audit.
4. **Sheet actions.** The doctor, Slot and import sheets put Cancel and Save at the bottom of a long form. iOS puts them in the navigation bar (`.cancellationAction`, `.confirmationAction`). Moving them needs the sheets' UI tests reworked, so it is listed here and not done.

### D. Product and planner

1. **Release (finding 11).** Before App Store submission, either ship after plans 210–214, or hide Rota, Fairness and Compare from the tab bar and sidebar for the first release. Hiding them changes `ShellUITests.sections` and the iPhone More list.
2. **Opening Balance from Settings.** The web's Settings links to `/setup?step=opening` (`opening.settingsLink`). Apple has no such link. Adding it needs a Setup step target on `SectionRouter`. Finding 17 changed the copy so it no longer promises the link.
3. **Setup header (finding 13).** If the web drops its uppercase eyebrow, mirror it here. Keep the `screen.setup` static text, for example as the department-name line's container.

## Build

- `apple/scripts/build-core.sh`, then `xcodebuild build-for-testing … -derivedDataPath apple/.build-out/dd-uiux`.
- Run outside the command sandbox, which refuses `nice`'s `setpriority`. The 1-minute load was ≤ 13 before each build.
- **Build 1** at `e2a38dc` (findings 1–10): **TEST BUILD SUCCEEDED, 0 warnings.**
- **Build 2** at `5322ada`, which holds every code change (findings 1–10 and 16–18): **TEST BUILD SUCCEEDED, 0 warnings** (18:54, load 5). Later commits touch only this report.
- Neither build booted a simulator.

## Screens touched (for the simulator re-run)

- **Every screen with the wordmark** (Home, Setup, Monthly Inputs, Rota, Fairness, Compare, Settings): the new mark, light and dark.
- **Home:** the new next-step card, both with no department and with the sample.
- **Settings:**
  - the card without "later update";
  - the new summary;
  - the Backups footer;
  - Export and Restore at 44 pt.
- **Conflict view** (iPad two-window): its buttons at 44 pt.
- **Monthly Inputs:**
  - with no department, the new empty state;
  - the Leave tab's empty list, the Balances heading and the rows' VoiceOver labels.
- **Setup:**
  - first run (`NewDepartmentCard`): the sample button now sits after a divider and a hint;
  - Rules: the Rule Pack preview sheet's rows and the burden-class Remove;
  - Slots → Slot form: the Balance-group and burden-class suggestions;
  - Opening Balance: month words and the skip note.
- **Every `SetupDisclosure` in RTL** (the doctor form's extra sessions, one-off and Exception, among others).
- **Rota import review:** the attachment rows, in light, dark, AX5 and RTL.
- **iPad sidebar footer:** the Saving dot.

The UI tests most likely to notice:
- `BackupUITests`: Export and Restore are 2 pt taller, and the footer sits below them.
- `SetupUITests` first run: Sample is lower in the card. Every tap on it goes through `tapVisible` or `waitForExistence`.
- `ShellUITests` audits on Home and Monthly Inputs: new cards built only from audited primitives (`SetupCard`, `SetupHeading`, `SetupHint`, `SetupButtonStyle`).
