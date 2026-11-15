# Plan 241 — Launch roadmap: from today to the App Store

Refined at the owner's request on 2026-11-15 ("Refine the whole plan till launch
of every single thing") in the
[subscription session](https://app.devin.ai/sessions/143d188eb2ba4e739fde238a574a457d).

This is the single ordered sequence from the current state to public release
and the first weeks after it. It does not replace the documents it points to:

- Native acceptance rules and the blocker register stay in
  [210-iphone-execution.md](210-iphone-execution.md#single-remaining-blocker-register).
- Subscription policy and entitlement design stay in
  [Plan 240](240-apple-subscriptions.md).
- Account, pricing, copy and publication detail stays in
  [apple-subscription-launch.md](../docs/research/apple-subscription-launch.md).

Every step has an owner, what it waits for, and the evidence that closes it.
A step is closed only by that evidence on the named revision. **App Store status
is NO-GO until Phase 8 closes.**

Owners: **Owner** = Faisal (account holder; only he can sign, pay, attest and
authorize). **Design** = the
[design/acceptance session](https://app.devin.ai/sessions/27868aff85a64e2cafff6eeaad669b9e).
**Mac** = the
[Mac verification session](https://app.devin.ai/sessions/515b58c98915484c8347cabba9fc67b9)
on the owner's Mac. **Subs** = this subscription session.

## Where things stand (observed 2026-11-15)

| Area | State | Evidence |
|---|---|---|
| `phase-2` | `41d44ef`; PRs #17 and #18 merged; last hosted run green (2026-11-07) | run 42362366607 |
| Hosted CI | **Blocked for every branch since 2026-11-13**: GitHub refuses to start jobs ("recent account payments have failed or your spending limit needs to be increased") | check annotation on PR #19 |
| Design, [PR #20](https://github.com/FaisalPixels/evenrota/pull/20) at `046cdb4` | Native acceptance **failed**: SE 15/21, Pro Max 16/21; three real product findings | `verify/pr20-acceptance`: `plans/reports/pr20-acceptance.md` |
| Plan 210 staged acceptance | SE @ iOS 26.5 green (51/51 unit, 24/24 UI); Pro Max @ iOS 27.0 21/23 | `verify/210-apple-acceptance`: `plans/reports/210-apple-staged.md` |
| 230c Extensions directory (iPhone) | Built; gates g–l green on the Mac; **no PR open, not in `phase-2`** | `plan/230c-apple-extensions`: `plans/reports/230c.md` |
| Subscriptions, [PR #19](https://github.com/FaisalPixels/evenrota/pull/19) at `288885d` | Isolated package: policy, store, StoreKit adapter, paywall view, local StoreKit configuration. 7 controller + 4 paywall-content tests pass on Linux. **Not linked into the app; iOS-only code never compiled** | `plans/reports/240.md`; Docker `swift test` rerun 2026-11-15 |
| Privacy/support site | Built, browser-tested, **unpublished** | `docs/site/` |
| Apple account, App Store Connect | Nothing configured or evidenced in this repo | — |
| App version | `0.1` build `1`, bundle `com.faisalpixels.evenrota`, minimum iOS 26.0, English only (no Arabic entries in the string catalogue) | `apple/Evenrota.xcodeproj` |

Two facts changed the plan since the last version:

1. The owner's Mac is now the verification host (Xcode 27.0 RC; simulators on
   iOS 26.5 and 27.0 only). The app's minimum is iOS 26.0, which that Mac cannot
   run, and Xcode 26.6 cannot compile the committed `ScanSmokeTests` target.
2. Commits `75f4d85`, `ed0ff61` and `288885d` were pushed to
   `plan/apple-subscriptions` on 2026-11-13 from outside this session. They stay
   inside the isolated package and the two web test files, and are adopted here.
   Two of them duplicate test fixes already on PR #20 (`debeb0e`, `4d19e9f`).

## Owner decisions that gate the sequence

Asked in the order they block work. Recommendations are proposals, not decisions.

| # | Decision | Recommendation | Blocks |
|---|---|---|---|
| D1 | Restore GitHub Actions billing, or formally accept Mac + local gates in place of hosted CI for this release | Restore it. `210-iphone-execution.md` says local passes cannot replace hosted CI; changing that needs a DECISIONS entry | Every merge from Phase 1 on |
| D2 | Is the 230c Extensions directory in version 1.0? | Yes, since it is built and its gates are green; otherwise park the branch until after launch | Feature freeze (1.6) |
| D3 | Fairness summary table does not scale with Dynamic Type | Fix the product; do not exempt it | PR #20 green |
| D4 | A 44 pt control measures 43.99999999999997 on iOS 27 | Allow a sub-pixel tolerance (for example 0.01 pt) in that one comparison, recorded in DECISIONS | PR #20 and stage C green |
| D5 | iOS 26.5 audit reports a label-less element with an infinite frame | Keep it failing until it is classified; exempt only that exact degenerate frame if it is proven to be a system artifact | PR #20 green on SE |
| D6 | Lowest iOS version to support and test | Either install an iOS 26.0 simulator runtime, or raise the minimum to 26.5 so every supported version is tested | Release candidate (5.1) |
| D7 | Which session writes to `plan/apple-subscriptions` from now on | One writer: Subs. Mac verifies and reports; it does not push there | Phase 2 |
| D8 | Apple Billing Grace Period: on or off, duration, renewal scope | On, for all renewals, shortest duration App Store Connect offers | 3.6, sandbox tests |
| D9 | Hosting for the privacy/support pages and their effective date | A free static host on its own public repository; effective date = public release date | Phase 4 |
| D10 | Arabic at launch (app is English only today) | Launch in English; Arabic store listing and app translation as the first post-launch update | 4.3, 6.2 |
| D11 | App Store category and age-rating answers | Primary: Medical or Productivity, decided in App Store Connect with the questionnaire in front of you | 3.2 |
| D12 | TestFlight scope: who tests and for how long | Internal testers only, two weeks, one real monthly Rota cycle on invented data | Phase 7 |

Already decided and recorded: one subscription per Apple purchaser (DECISIONS
§91); SAR 199/year after a three-month free trial (§92); public contact
Faisal Saeed Alqahtani, Faisal1420h@outlook.com (§93); Apple IAP only, no
backend; iPhone only; Saudi Arabia + Gulf first.

## Phase 0 — Unblock (now)

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 0.1 | Owner | D1: fix GitHub billing or record the substitute rule | A hosted run starts and finishes on any branch, or a DECISIONS entry exists |
| 0.2 | Owner | Answer D2–D7 | Answers recorded in `plans/DECISIONS.md` |
| 0.3 | Owner | Start Phase 3 today: agreements, tax and banking have the longest waiting time and need nothing from the code | Phase 3 rows |
| 0.4 | Subs | Re-run PR #19's hosted checks once 0.1 closes | Web & engine gates and Playwright green on the PR head |

## Phase 1 — Accepted iPhone baseline

Nothing from Phase 2 touches shared app files until 1.6 closes.

| Step | Owner | Action | Waits for | Closes when |
|---|---|---|---|---|
| 1.1 | Design | Fix light-mode contrast of the "Export Rota" sheet navigation title, with a regression that fails first | — | Light brand walk passes on both phones |
| 1.2 | Design | Fix contrast of Compare summary rows ("Weekend", "7–8") | — | `testCompareOnlyChangesDraftAfterConfirmation` passes on both phones |
| 1.3 | Design | Make the Fairness summary table scale with Dynamic Type | D3 | `testFairnessMonthlyAndTrainingYearAreReadOnly` passes on Pro Max with rows visible |
| 1.4 | Design | Apply D4 and D5 exactly as decided | D4, D5 | Affected tests pass with no other assertion changed |
| 1.5 | Mac | Re-run the PR #20 acceptance (ProductAcceptance + Shell suites, SE and Pro Max, one invocation) | 1.1–1.4 | 21/21 on both phones, 0 warnings, report on the verify branch |
| 1.6 | Owner | Merge [PR #20](https://github.com/FaisalPixels/evenrota/pull/20) | 1.5, 0.1 | Merged; Design posts the merged SHA as the shared-file handoff |
| 1.7 | Mac | If D2 is yes: open a PR for `plan/230c-apple-extensions`, rebase on the merged design (both change `SetupControls.swift`, `SectionScreen.swift`, `Localizable.xcstrings`, `UITestSupport.swift`), re-run gates g–l | 1.6, D2 | PR merged with gates green on the rebased head |
| 1.8 | Mac | Re-run Plan 210 stage C on Pro Max, then the full staged batch once on the new `phase-2` | 1.6, 1.7 | Stages A–C green in one batch |
| 1.9 | Owner | Declare feature freeze for 1.0: fixes only from here | 1.8 | DECISIONS entry naming the frozen `phase-2` SHA |

## Phase 2 — Subscriptions in the app

All on one branch from the frozen SHA. No engine, bridge protocol, schema,
backup or web change; the Calls parity goldens must stay byte-identical.

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 2.1 | Subs | Rebase `plan/apple-subscriptions` on the frozen SHA; drop the two test commits that PR #20 already merged | Diff against `phase-2` contains only subscription, site and document files |
| 2.2 | Owner | Merge [PR #19](https://github.com/FaisalPixels/evenrota/pull/19) as the unlinked foundation, so the integration PR is small and reviewable | Merged; app behaviour unchanged |
| 2.3 | Subs + Mac | Compile the package for iOS for the first time; fix whatever the Linux build could not see | `xcodebuild` builds the package target with 0 warnings |
| 2.4 | Subs | Link the package into the app target; add `Evenrota.storekit` to the Debug/test scheme only | Release build settings contain no StoreKit configuration file |
| 2.5 | Subs | `EvenrotaApp.swift`: create one `SubscriptionStore`, start it at launch, refresh on foreground | Unit test with an injected client |
| 2.6 | Subs | `DocumentSession.swift`: injectable entitlement source; nothing about the subscription is written to Department data or backups | Backup goldens unchanged |
| 2.7 | Subs | `RotaModel.swift`, `GenerationCoordinator.swift`: check Pro before starting and again immediately before saving, for generate, regenerate, another proposal, publish and append Revision | Tests: lapse before start refuses; lapse during a solve discards the late result and keeps the old Draft |
| 2.8 | Subs | `InsightsModel.swift`: the same two checks for Compare generation and apply | Same tests for Compare; existing Compare audits unchanged |
| 2.9 | Subs | Paywall: replace the local palette copy with the shared asset catalogue; present it from each locked action and from Settings; always dismissible | Paywall passes the accessibility audit in light, dark, largest text and right-to-left |
| 2.10 | Subs | Settings: subscription status, Restore Purchases, Manage Subscription (Apple's page), privacy and terms links opening in the system browser | UI test reaches each control |
| 2.11 | Subs | `Localizable.xcstrings`: every new string, with accessibility labels | Catalogue check passes; no hard-coded price or currency |
| 2.12 | Subs | Free paths stay free: view, export existing Rotas, backup, restore, Setup, Monthly Inputs, manual edits | UI test with no entitlement completes every one of them |
| 2.13 | Subs | Local StoreKit test session: purchase with trial, ineligible customer sees no trial line, pending (Ask to Buy), cancel, failed purchase, expiry mid-session, refund/revocation, billing retry and grace, restore, product unavailable while entitled | Each case is a named test in `test-classes.txt` |
| 2.14 | Subs | Guard against a shipped bypass: no launch argument, environment variable or bundled fake entitlement can grant Pro in Release | Script inspects the Release build and fails on any test hook |
| 2.15 | Subs | Update `apple/PRIVACY.md` and `no-network.sh`: only StoreKit system traffic is permitted; the engine stays network-denied | `no-network.sh` passes with the subscription build |
| 2.16 | Mac | Focused native run of the new tests, then the Plan 210 staged batch again on the integrated head | All green on SE and Pro Max |
| 2.17 | Owner | Merge the integration PR | 2.16, hosted CI |

## Phase 3 — Apple account and App Store Connect (Owner; starts now, runs in parallel)

Financial, tax and identity values go only into Apple's forms, never into this
repository, a report, a screenshot or chat.

| Step | Action | Closes when |
|---|---|---|
| 3.1 | Confirm the individual Apple Developer Program membership is active; put the Team ID in the untracked `apple/Config/Signing.local.xcconfig` | A signed Debug build installs on the owner's iPhone |
| 3.2 | Create the app record: name "Evenrota", bundle `com.faisalpixels.evenrota`, iPhone only, primary language, category (D11), age rating, content rights, export-compliance answer | App record shows "Prepare for Submission" |
| 3.3 | Accept the Paid Apps Agreement; complete the tax forms Apple presents; add the Saudi bank account in the enrolled individual's name | Agreements, Tax and Banking all show Active |
| 3.4 | Enrol in the App Store Small Business Program | Apple's acceptance e-mail saved outside the repo |
| 3.5 | Create subscription group "Evenrota Pro" and product `com.faisalpixels.evenrota.pro.annual`, duration one year | Product exists with that exact ID |
| 3.6 | Price: Saudi Arabia base at the SAR 199 price point; accept Apple's equivalents elsewhere. If SAR 199 is not an available point, stop and decide | Price schedule screenshot kept by the owner |
| 3.7 | Introductory offer: free, three months, new subscribers, in every launch storefront, no end date | Offer listed for all six storefronts |
| 3.8 | Billing Grace Period per D8 | Setting visible in App Store Connect |
| 3.9 | Availability: app **and** subscription in Saudi Arabia, United Arab Emirates, Kuwait, Qatar, Bahrain, Oman only; new territories not added automatically | Both availability screens list exactly six |
| 3.10 | Subscription display name, description and review screenshot (from 6.1); terms = Apple's standard licence agreement unless decided otherwise | Subscription status "Ready to Submit" |
| 3.11 | Create a sandbox tester in the Saudi storefront | Tester can sign in on the owner's iPhone |

## Phase 4 — Public privacy and support pages

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 4.1 | Owner | D9: choose the host | Decision recorded |
| 4.2 | Owner | Send a message to Faisal1420h@outlook.com from another address and reply to it | Round trip confirmed |
| 4.3 | Owner | D10: English only at launch, or Arabic too | Decision recorded |
| 4.4 | Subs | Reconcile every sentence with the integrated app from Phase 2 (button labels, Restore Purchases route, what stays free) | Reviewed against the release candidate, not the plan |
| 4.5 | Owner | Read and approve the privacy policy text; take qualified advice on Saudi privacy law if in doubt | Approval recorded |
| 4.6 | Subs | Set the effective date, remove the draft banner and the no-index tags, rebuild, run the four site tests | Tests pass; diff reviewed |
| 4.7 | Owner + Subs | Publish; check the host's own cookies, logs and analytics | Both URLs load over HTTPS, logged out, on a phone |
| 4.8 | Subs | Put the two URLs into the paywall/Settings configuration and into App Store Connect | Same privacy URL in the app and the store record |

## Phase 5 — Release candidate verification

One frozen commit. Any product change restarts this phase from 5.1.

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 5.1 | Subs | Set version `1.0`, build number, apply D6; tag the candidate | Candidate SHA recorded in the report |
| 5.2 | Mac | `apple/scripts/test.sh` full manifest on SE and Pro Max | All classes pass, 0 warnings |
| 5.3 | Mac | Engine parity: reference and directory goldens, schema check | Byte-identical |
| 5.4 | Mac + Owner | Owner's iPhone: `apple/scripts/test.sh --real-device` plus a hand-run of Setup → Monthly Inputs → Generate → edit → Publish → export → backup → restore | Results and timings recorded |
| 5.5 | Owner | Sandbox on the iPhone, against the real App Store Connect product: buy with trial; kill and relaunch; delete, reinstall, Restore Purchases; let the accelerated subscription renew and expire; cancel; second Apple account sees no entitlement | Each case recorded pass/fail with the date |
| 5.6 | Owner | Airplane mode: every scheduling journey works; with a known-expired subscription the app stays locked for Pro and open for data; with a valid one it stays unlocked until its deadline | Recorded |
| 5.7 | Mac | `no-network.sh` on the candidate; privacy report from the archive matches `PrivacyInfo.xcprivacy` | 0 non-StoreKit sockets; report saved |
| 5.8 | Mac | Recovery and data safety: force-quit during generation and during save; restore a backup from the previous build; refuse a newer schema; low storage | No data loss; old Draft intact |
| 5.9 | Mac | Export content: open the PDF, Excel and read-only page produced by the candidate and check names, dates and Calls against the Rota | Checked files listed in the report |
| 5.10 | Mac + Owner | Signed Release archive with the distribution certificate; validate with Apple without uploading | Validation succeeds; archive hash recorded |
| 5.11 | New read-only session | Independent release review of the candidate against this plan, Plan 240 and the README claims | Written GO or NO-GO with findings |
| 5.12 | Subs | Update `README.md` and `plans/reports/` to the evidenced state | README no longer claims gates that are closed or open incorrectly |

## Phase 6 — Store materials

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 6.1 | Mac | Screenshots from the candidate with the invented Department only, at the iPhone sizes App Store Connect requires on the day: Home, Monthly Inputs, generated Draft, publication review, Fairness, export, paywall | Each file traced to the candidate SHA |
| 6.2 | Subs | Final name, subtitle, description, keywords, promotional text, "What's New", copyright, support and privacy URLs | Every claim maps to a passing check from Phase 5 |
| 6.3 | Owner | Privacy label: "Data Not Collected", confirmed against 5.7 | Saved in App Store Connect |
| 6.4 | Subs | App Review notes: no account, no server, sample Department route, where Restore Purchases is, what stays free, exact button labels from the candidate | Owner approves the text |
| 6.5 | Owner | Read all of it once on the phone | Approval recorded |

## Phase 7 — TestFlight (authorization A)

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 7.1 | Owner | Say "upload to TestFlight" for the named build | Recorded verbatim |
| 7.2 | Mac | Upload the archive from 5.10 | Build shows "Ready to Test" |
| 7.3 | Owner | Add testers per D12; give them the invented Department and a short script | Testers installed |
| 7.4 | Owner | Repeat 5.5 on the TestFlight build | Purchase, restore and expiry pass |
| 7.5 | Subs | Triage feedback: a data-loss, purchase or generation defect means fix, new build and a rerun of the affected Phase 5 steps | No open defect in those three classes |

## Phase 8 — App Review (authorization B)

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 8.1 | Owner | Say "submit for review" for the named build | Recorded verbatim |
| 8.2 | Owner | Attach the subscription to the version (first subscription must be reviewed with a build); choose **manual release** | Status "Waiting for Review" |
| 8.3 | Subs | If rejected: reproduce, answer in Resolution Center or fix and resubmit. Likely topics: subscription terms shown before purchase, working privacy/terms links, Restore Purchases, metadata that overstates clinical value | Status "Pending Developer Release" |

## Phase 9 — Public release (authorization C)

| Step | Owner | Action | Closes when |
|---|---|---|---|
| 9.1 | Owner | Say "release" | Recorded verbatim |
| 9.2 | Owner | Release to the six storefronts | App live in the Saudi App Store |
| 9.3 | Owner | Same day: install from the store on a clean phone, start the trial with a real Apple account, generate and publish one Rota, restore on a second device | Recorded |
| 9.4 | Subs | Merge the release state into `phase-2`; tag `v1.0`; final report | README says released, with the evidence |

## Phase 10 — After launch

| When | Owner | Action |
|---|---|---|
| Daily, first two weeks | Owner | Read the support mailbox; check App Store Connect for crashes and reviews |
| On any data-loss or purchase defect | Subs | Fix on `fix/<slug>` with a failing-first test, rerun the affected Phase 5 steps, expedited review |
| First post-launch update | Subs | Arabic app translation and store listing if D10 deferred it |
| Three months after the first trials | Owner | First renewals convert to paid: review conversion before changing price |
| Worldwide | Owner + Subs | Prerequisites first: EU trader status in App Store Connect, per-region legal check, price review. Then widen the subscription and its introductory offer, then the app's availability; verify one purchase per new region |
| Yearly | Owner | Renew the developer membership and any expiring agreements; rebuild against Apple's then-required Xcode |

## Authorizations that are never implied

Merging a PR, uploading to TestFlight, submitting to App Review and releasing
are four separate owner statements. None follows from another, from a green
test run, or from this plan.

## What can still stop the release

- **Hosted CI stays blocked** (D1): nothing merges under the current rule.
- **Untested minimum iOS** (D6): the store would offer the app to phones on a
  version no test has run on.
- **Toolchain**: the candidate must be built with an Xcode version App Store
  Connect accepts on upload day; confirm at 5.10, not before.
- **First iOS compile of the StoreKit code** (2.3) may find real defects.
- **Bank and tax verification** (3.3) is on Apple's and the bank's clock.
- **Three sessions, shared files**: one writer per branch (D7), handoff by
  merged SHA only.

## Order of work, at a glance

```text
Owner now:   D1–D7 ── Phase 3 (account, bank, product) ───────────────┐
Design/Mac:  1.1–1.5 ─ merge #20 ─ 230c ─ stage C ─ freeze            │
Subs:        (isolated only) ───────────────── Phase 2 ─ Phase 4 ─────┤
All:                                                    Phase 5 ─ 6 ──┴─ 7 ─ 8 ─ 9
```

Rough duration if the owner's items start now and no phase fails twice: three
to five weeks, most of it waiting on Apple, the bank and the TestFlight period
rather than on building. This is an estimate, not a commitment.
