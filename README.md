# Evenrota

Evenrota builds the monthly on-call rota for a hospital department. You
enter the department once: its doctors and Grades, its Slots and Call
Hours, its clinics and operating days, and the rules it works to. Each
month you add Leave, approved days off and Preferences, and Evenrota
generates a rota that fills every Slot it can, shares the Calls fairly,
and explains every rule it had to bend and why. Nothing is tied to one
specialty or country: every value starts from an editable Preset.

> Clinical safety: Evenrota is a planning aid, not a medical device. A
> human must review every rota before it is published or worked. Fatigue
> limits ship **Off** by default, and rules set to Strict can still be
> relaxed by the solver to avoid an empty Slot. Read [`SAFETY.md`](SAFETY.md)
> before using a generated rota for real cover.

## What works today

The web app is the complete product today. The Apple app shares the same
scheduling engine and backup files. Active release work targets iPhone only.

**How to read this table:** “Done” and “Built” describe implementation,
not App Store acceptance. A passing check covers only the named journey;
pending or blocked checks remain open. “SE” refers to the iPhone SE
(3rd generation) simulator running iOS 26.0, not a physical-device test.

| Capability | Web | iPhone |
|---|---|---|
| Home: department summary, input/setup shortcuts and backup status | Done | Built; final workflow bindings pending |
| Setup: department, people, Slots, rules, imports | Done | Done |
| Monthly inputs: Leave, requests, Preferences, Holidays | Done | Done |
| Generate, edit, pin, check and explain a Rota | Done | Built locally; generate/edit/save/reopen verified; expanded scheduling acceptance pending |
| Publish, Revisions, Swaps, Find cover | Done | Built; SE Publish/append-only Revisions/backup restore journey passed; expanded scheduling and integrated acceptance pending |
| Exports: PDF, Excel, page file | Done | Built; SE delivery/file checks passed for all three formats with names and codes; full content and integrated acceptance pending |
| Fairness view | Done | Built; SE monthly/Training Year read-only journey passed; broader acceptance pending |
| Compare with an imported or published Rota | Done | Built; SE confirmation/application, proposal diagnostic and strict six-target contrast checks passed together; broader acceptance pending |
| Backups: file export and restore, web and Apple compatible | Done | Built; SE invalid-backup rejection and published-state restore/relaunch passed; broader recovery acceptance pending |
| Import an existing rota (Excel, text PDF) | Done | Done |
| Hospital phone directory (Extensions): add, search, edit | Done | Built; journey, dark AX5 and landscape audits green on both iPhones |
| Import from a photo or scan, on device | Never (by design) | Done, in Setup import |
| Accounts, server sync, sharing links, notifications | Not yet (needs a server) | Not yet |

On Apple, Home shows the active department, Doctor and Slot counts, save
and backup status, and links to Setup, Monthly Inputs and Settings. Rota now
has native generation, review and editing screens, plus Publish review and
Revision history with a backup handoff, and an export sheet using the shared
PDF, Excel and HTML renderers (bounded SE delivery checks passed). Export uses
the latest Published Revision when one exists, otherwise a marked Draft.
Fairness and Compare use the shared core; Compare requires confirmation before
using a proposal as a Draft; all three bounded SE Compare checks passed in one
current-candidate invocation, not an app-wide accessibility sign-off.
Settings holds backup controls and rota import. See the
[candidate verification report](plans/reports/iphone-v19-candidate.md) for
revision-specific evidence and unresolved gates. App Store readiness remains
**NO-GO**; implementation is not acceptance.

## Quick start (web)

You need Node 22. There is no `.nvmrc` file; 22 is the version CI uses.

```sh
npm install                      # once, at the repo root
npm run web                      # Vite dev server
npm run web:build                # production build
npm run typecheck                # all workspaces
npm run check:schema             # schema version pins agree
npm test                         # engine and web unit tests
npm run e2e -w @rota/web         # Playwright, Chromium and WebKit; port 4173 must be free
npm run lint:rtl -w @rota/web    # logical CSS and right-to-left readiness
npm run check:privacy            # owner machine only, see below
```

On a small Mac, run only the test file or spec you touched and let CI run
the full suites. `check:privacy` builds its dictionary from local files
that are never committed. Without them it skips and says so. All test
data in this repo is invented.

## Quick start (Apple)

You need Xcode 27, the iOS 26.0 and 27.0 simulator runtimes, and Node 22
with `npm install` done at the repo root. Full detail:
[`apple/README.md`](apple/README.md).

```sh
npm run apple:core                   # build the engine core bundle
apple/scripts/test.sh --preflight    # host checks only, no simulator
npm run apple:build                  # clean Debug simulator build; warnings must be 0
```

The full Apple test run (`npm run apple:test`) boots simulators one at a
time. Run it deliberately, not as a casual check.

## Try it without typing real data

Open the web app and choose **Try a sample department**, then choose
Generate on the Rota screen. The sample is fully set up with invented
doctors, so you can see a generated month, its explanations and its
exports without entering anyone real. A hosted demo for doctors uses the
same shape with invented full names: open the demo link with `?demo=1`
and choose **Open the demo department**. Never enter real staff details
into a hosted demo.

## Repository map

- [`apps/web`](apps/web): the web app. The complete product today.
- [`packages/engine`](packages/engine): the TypeScript scheduling engine
  (HiGHS solver via WebAssembly). Start at its README before changing it.
- [`packages/highs-wasm`](packages/highs-wasm): the patched solver build.
- [`apple/`](apple): the native SwiftUI app hosting the same engine.
- [`design/`](design): design tokens and brand sources. Generated files
  under `design/generated/` are committed on purpose; both apps consume
  them and checks keep them current.
- [`docs/`](docs): the product spec, decision records and checklists.
  Start at [`docs/README.md`](docs/README.md).
- [`plans/`](plans): build plans, reports and owner decisions. This is
  history and the agent pipeline's paperwork. Start at
  [`plans/README.md`](plans/README.md).
- [`spikes/`](spikes): throwaway experiments behind the Apple
  architecture decision. Not product code; do not maintain it.
- [`scripts/`](scripts): the schema check and the worktree bootstrap.
- [`CONTEXT.md`](CONTEXT.md): the product's vocabulary. Use these words
  exactly in the interface, in code and in docs.

Internal package names (`rota`, `@rota/web`, `@rota/engine`) predate the
Evenrota name. They are never user-visible. Do not rename them casually;
see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Privacy model: local-first, no server

There is no sign-in and no server. The app makes no network requests at
runtime: no uploads, no content delivery network, no AI services.

On the web, all data lives in one browser on one computer (IndexedDB).
In the Apple app, it lives in the app's document on the device. **Backups
are the only copy.** Export a backup file from Settings; one is also
downloaded on every publish. If browser site data is cleared without a
backup, the data is gone. A backup file holds doctors' names and phone
numbers, so handle it like a staff list.

Evenrota stores doctors' names, Grades, phone numbers and schedules only.
It never stores patient data.

## Safety and limits

[`SAFETY.md`](SAFETY.md) is the full statement. The points that matter
most:

- Hard rules are never broken by generated Calls. **Pinned Calls are the
  exception:** a Scheduler's Pin is kept even when it breaks a rule, and
  the break is reported.
- Strict rules are broken only to avoid an empty Slot. Soft rules trade
  against fairness. Off rules are not checked.
- Eight fatigue rules default to Off, including consecutive nights,
  quick returns and post-call rest. Switch on the limits your department
  enforces before real use.
- The engine does not certify legal or contractual compliance, and it
  cannot judge whether your Slot configuration is clinically adequate.

## Status and roadmap

Phase 1 (the local web app) is complete. Phase 2 (the Evenrota brand and
design system) is applied. Phase 3 (the native iPhone app) is in progress.
The [capability table above](#what-works-today) is this README's single
feature-status summary; implemented features are not future roadmap items.

**Release acceptance remains NO-GO.** The
[five passing simulator journeys](plans/reports/iphone-v19-candidate.md#integrated-checkpoint-addendum--five-passed-release-gates-remain-open)
are bounded evidence, not full iPhone acceptance. The
[consolidated Compare checkpoint](plans/reports/iphone-v19-candidate.md#consolidated-compare-checkpoint--three-passed-together)
passed all three selectors together on the current code-equivalent frozen build;
historical failures and separate checkpoints remain recorded below that addendum.
Broader scheduling, recovery and export-content acceptance, physical-device
and offline/privacy validation, a signed Release archive, independent release
review and Store materials remain open. TestFlight upload and App Store
submission require explicit authorization.

**Deferred scope, not current release work:** accounts, online sharing,
Arabic interface text and payments.

The agreed product lives in [`docs/spec.md`](docs/spec.md). Settled
decisions are in its section 9; deferred scope is in section 10. The
[candidate verification report](plans/reports/iphone-v19-candidate.md)
records iPhone checkpoint evidence and remaining gates. The plan index is
[`plans/README.md`](plans/README.md); owner decisions are in
[`plans/DECISIONS.md`](plans/DECISIONS.md).

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before changing anything. In
short: branch from `phase-2`, never push to it directly, never touch
`main` or `phase-1`, use invented data only, and pass the gates listed
there before opening a pull request.

## Licence

Evenrota is not open source. See [`LICENSE`](LICENSE).
