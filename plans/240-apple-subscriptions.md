# Plan 240 — Apple-only annual subscription

## Scope and ownership

Owner direction: annual auto-renewable Apple IAP, one introductory three-month
free trial, no backend or other payment provider, iPhone only. Subscription
work was reopened explicitly in the
[requesting session](https://app.devin.ai/sessions/143d188eb2ba4e739fde238a574a457d).
This supersedes deferred payment scope for this work, not the engine contract.

The owner approved a collision-avoidance split:

- The existing [iPhone session](https://app.devin.ai/sessions/27868aff85a64e2cafff6eeaad669b9e)
  retains Compare/accessibility, app-wide design and existing native acceptance.
- This plan owns subscription services, the paywall and App Store preparation.
- Shared-file integration waits for a confirmed handoff. The other session has
  confirmed the boundary and permitted isolated subscription work; outgoing
  messages from this session remain denied. Its design input is frozen for
  native review, not yet an integration baseline.
- Start from `phase-2` on `plan/apple-subscriptions`; never push to `phase-2`,
  merge another session's branch, redirect its verifier, or replace its evidence.
- New subscription source and this plan/report may be prepared independently.
  Do not change shared screens, models, localization, Xcode configuration,
  generated tokens, test registries, README or existing reports before handoff.

The first implementation is an isolated, dependency-free Swift package at
`apple/Subscriptions`. Its Foundation policy/controller tests can run independently
of the app's existing acceptance registry. The StoreKit adapter is iOS-only.
The package is not linked into the app until the project/model handoff; its
presence alone does not enable billing or enforce a Pro gate. The existing
session coordinates subsequent subscription-native verification too.

## Confirmed billing model

The owner confirmed one annual subscription per Apple purchaser, not per Doctor
recorded in a Department. This plan does not implement seat accounting or charge
according to the number of Doctors. The authoritative owner answer is recorded
in [DECISIONS §91](DECISIONS.md#91-annual-subscription-unit-apple-purchaser-not-doctor-owner-answer-2026-11-06).

## Owner inputs still required

1. Verify the App Store Connect price point for the owner-approved target of
   **SAR 199/year after the three-month trial** ([DECISIONS §92](DECISIONS.md#92-annual-subscription-launch-price-target-owner-answer-2026-11-06)).
   If that exact price is unavailable, obtain owner approval before substituting
   another point. Never hard-code a currency amount in the paywall; use StoreKit's
   localized price. Product identity must match the eventual ASC product.
2. Approved public privacy/support URLs and terms choice (Apple standard EULA
   is the proposed default). Public developer/contact details are confirmed in
   DECISIONS §93: Faisal Saeed Alqahtani, Faisal1420h@outlook.com. Mailbox delivery
   and support-data practices still need verification/approval.
3. Whether to enable Apple's optional Billing Grace Period, and its renewal
   scope/duration. The implementation must honor verified grace if enabled,
   but must not manufacture a local grace period.
4. An authorized Apple-capable verification environment separate from the
   occupied verifier, followed by physical-iPhone and signing/account access.

## Product policy

| Operation | No entitlement / trial ended / revoked | Verified paid period, trial or Apple grace |
| --- | --- | --- |
| View existing Rotas, Revisions, Fairness and saved data | Available | Available |
| Export existing Rotas and create/restore backups | Available | Available |
| Setup, Monthly Inputs and manual edits | Available | Available |
| Generate / regenerate / another proposal | Locked | Available |
| Generate Compare proposal; apply a generated proposal | Locked | Available |
| Publish first Rota or append published Revision | Locked | Available |

Cancellation of auto-renewal is not immediate expiry. Keep access until the
verified paid/trial period ends. Refund/revocation removes Pro when learned
from StoreKit. Expiry must not erase or rewrite any saved data. Unverified
transactions, unknown products and pending purchases never unlock Pro.

Check access both before starting paid work and immediately before committing
its result. Recheck after suspension points and inside `DocumentSession.edit`
`allowApply`; a generation/publication that crosses expiry must not save a
late result. Cancellation must retain the existing solve-lease cleanup rules.
Existing completed Drafts remain viewable/exportable. Do not gate recovery or
autosave behind purchase, product loading, network availability or a paywall.

## Entitlement design

- Native Swift only; no engine, bridge protocol, AppState schema, backup or web
  subscription changes. Keep identical input/seed Calls parity unchanged.
- Inject the expected annual product ID. Fetch `Product.products(for:)`, accept
  only that ID and a one-year auto-renewable subscription. Display StoreKit's
  localized price, not a locally formatted SAR constant.
- Start one long-lived `Transaction.updates` listener at app launch. Verify
  results, refresh entitlement state and finish recognized verified transactions.
  Handle a purchase's returned transaction too; updates is not a replacement
  for handling a purchase on the same device.
- Enumerate `Transaction.currentEntitlements` at launch, foreground entry,
  on demand and after purchase/restore/updates. Never force authentication at
  launch. Only the user's Restore Purchases action calls `AppStore.sync()`.
- Track the verified transaction's expiration/revocation/upgraded state. Use
  verified subscription renewal information for Apple's grace deadline. Apple
  says currentEntitlements includes subscribed and in-grace-period transactions.
- Offline access uses Apple's on-device verified information. No server, receipt
  upload, UserDefaults `isPro` authority, invented three-month install timer,
  or indefinite "last successful check" grace. Known deadlines bound access.
  If no valid verified entitlement can be established, preserve free data access
  and explain that connecting/restoring can recover Pro. Document the unavoidable
  limitation: an offline device cannot instantly learn a remote refund.
- Schedule expiry invalidation for the foreground UI and also evaluate access
  against the current time at every paid operation. Serialize/sequence refreshes
  so a slower old result cannot overwrite a newer revocation or restore.
- Keep product-fetch failure separate from entitlement state: failure to fetch
  a price must not revoke an otherwise valid cached subscription.
- Advertise the three-month free trial only when both the product's actual
  introductory offer is three months free and StoreKit confirms eligibility.
  Eligibility is once per subscription group, not once per installation.
- Handle success, pending/Ask to Buy, cancellation, unverified transactions,
  unavailable product and restore failure without silently granting access.

## Shared integration handoff (released at phase-2 `d9b9fd2`, 2026-11-17)

Integration status (2026-11-17, commits `0579311` and `521ee38`). The Mac
verifier (scratch branch `verify/subscriptions-link`) reports Debug and Release
simulator builds with no warnings, `test.sh --preflight` green, and 59/59 in the
Generation, Compare, Rota, session and project suites on iPhone SE at iOS 26.5,
including the five new Pro tests. That is simulator evidence with a fixed
debug entitlement; StoreKit scenarios, the full acceptance suites and a
physical device are still open:

- `apple/Evenrota/Subscription/ProAccess.swift`: one app-wide entitlement
  (`ProAccess.shared`) over `SubscriptionStore`; injected into each
  `DocumentSession` as `pro`, never stored in the document.
- Guards before the work starts and again around the commit, inside
  `DocumentSession.edit`/`allowApply`: `GenerationCoordinator` (all Generate
  modes and Retry), `InsightsModel` (Compare generation and Use as Draft) and
  `RotaModel.publish` (first publication and Revisions). A subscription that ends
  mid-operation writes nothing. Viewing, Fairness, Compare reading, Revision
  history, exports, backups, restore, Setup, Monthly Inputs, manual edits and
  Explain are not gated.
- Paywall: presented only after a refused paid action (Rota and Compare screens)
  or from the Settings card (plans, Restore Purchases, Apple's manage page). It
  is always dismissible and closes itself for a subscriber.
- Tests use a debug-only `FixedSubscriptionClient` (`#if DEBUG`), also reachable
  through the debug launch option `-EvenrotaSubscription active|none`. Neither
  exists in a Release build; Release always asks StoreKit.
- Done in `521ee38`: package linked to the app target, minimum iOS 26.5 (D6),
  `Evenrota.storekit` on the scheme's Run action only (not a bundle resource).
- Verifier findings that shape the tests: `SKTestSession` fails on the iOS 26.5
  simulator (`SKInternalErrorDomain` 3) and works on iOS 27.0, so StoreKit
  scenarios run on 27.0 only; `xcodebuild test` does not apply the scheme's
  StoreKit configuration or launch arguments to a UI-test-launched app, so UI
  tests pass `-EvenrotaSubscription` per launch.
- Still open: existing UI tests that Generate, publish or use Compare now need
  an entitlement at launch (design session's files, to be coordinated), privacy and
  terms links on the paywall (no URL is shipped until the pages are published),
  paywall colours from the generated asset catalog, StoreKit-configuration and
  sandbox scenarios, physical device.

Original handoff list:


- `EvenrotaApp.swift`: service lifecycle and foreground refresh.
- `DocumentSession.swift`: injectable entitlement source for models; never add
  subscription credentials to stored Department data.
- `RotaModel.swift` / `GenerationCoordinator.swift`: paid start/commit guards,
  including all generation modes and publication/revision paths.
- `InsightsModel.swift`: Compare generation and application guards without
  weakening audit assertions or changing comparison policy.
- `RootView.swift`, Settings and Rota/Compare screens: dismissible paywall route,
  Restore Purchases and subscription management; no automatic modal trapping.
- `Localizable.xcstrings`: accessible customer-facing messages.
- Xcode scheme/configuration and `test-classes.txt`: StoreKit configuration,
  focused tests, no Release launch-argument bypass or bundled fake entitlement.
- Privacy/network documentation: narrowly permit StoreKit services; preserve
  bundled-engine network denial. User-initiated external legal links open in the
  system browser, not the engine WKWebView.

The paywall uses the final shared design tokens, Dynamic Type, VoiceOver labels
and RTL-safe layout. It states the annual localized price, renewal terms,
eligibility-dependent trial terms, Restore Purchases, privacy and terms links,
and that existing data/export/backups remain accessible. Never ship placeholder
URLs or assert a trial to an ineligible customer.

Prepared ahead of handoff (2026-11-13): `PaywallView` and the Linux-testable
`PaywallContent`/`PaywallConfiguration` now live inside the package. The view
mirrors the shared palette values locally (`#if os(iOS)`; palette constants are
marked to swap for the generated asset catalog at integration), shows the
localized price and renewal terms, shows the three-month trial line only when
`eligibleForThreeMonthTrial`, injects privacy/terms URLs with none shipped as
placeholders, and keeps the Restore/manage/close affordances dismissible.
`apple/Subscriptions/Configuration/Evenrota.storekit` prepares the local
StoreKit configuration for the proposed product
`com.faisalpixels.evenrota.pro.annual` (annual, three-month free intro) in the
Saudi storefront; it is unlinked from any Xcode scheme and is not App Store
Connect evidence. Neither file touches shared app files.

## Acceptance and release sequence

The ordered, owner-by-owner sequence from the current state to public release
is now [Plan 241](241-app-store-launch.md) (refined 2026-11-15). The list below
remains the subscription-specific acceptance content it refers to.

1. Policy/service tests: verified versus unverified, expiry boundary, revocation,
   grace deadline, cancellation/pending, restore, product-fetch failure with
   active entitlement, out-of-order refresh and listener updates.
2. Integration tests: active generation/publication succeeds; absent/expired Pro
   cannot start or commit late work; viewing/export/backup still succeeds with
   unchanged Calls and Revisions. Use injected test services, not a Release bypass.
3. Xcode StoreKit configuration: annual product with three-month intro; exercise
   accelerated trial/renewal, expiry mid-session, refund/revoke and billing retry.
   A local configuration is not proof of App Store Connect setup.
4. Sandbox Apple Account: actual configured product, eligibility, Restore,
   restart/reinstall, pending approval and offline before/after known expiry.
   Test grace only against the agreed ASC settings. Do not invent pass evidence.
5. Run `apple/scripts/test.sh --preflight` before native checks; focused native
   selectors first, then coordinated integrated acceptance on the final revision.
   `apple/scripts/test.sh --real-device` is an opt-in physical-device measurement
   route, not a substitute for the whole acceptance matrix.
6. Preserve the other session's bounded Compare/scheduling evidence and rerun
   affected final-candidate journeys after integration. No extrapolation from
   old builds to the subscription build.
7. Independent release review, physical/offline/privacy evidence, signed Release
   archive and matching Xcode privacy report, screenshots and metadata.
8. Verify Paid Apps Agreement, tax/banking, Small Business Program outcome,
   product/group/intro offer, app plus subscription territories and review metadata.
9. Explicit upload authorization → TestFlight beta → resolve failures → explicit
   App Review submission authorization → manual public-release approval.

Status remains **App Store NO-GO** until all relevant gates are evidenced.

## References

### Addendum: unpublished static publication package

The owner approved preparing a standalone privacy/support site without
publishing it or configuring hosting. `docs/site/` contains generated HTML,
relative page links, an indexing-disallow request and publication instructions.
The reviewed Markdown remains the source; a standard-library Python builder
embeds CSS and read-only design-token colors. The site has no JavaScript,
external assets, analytics, forms or app backend. It is separate from `apps/web`
and does not change shared native screens or integration ownership.

Required checks: deterministic rebuild, local/fragment links, draft notices,
unresolved-owner-field handling, no runtime assets and desktop/mobile rendered
review. Effective date, hosting privacy review, mailbox verification, final app
verification and approval to publish remain gates. No live URL is implied.

### Apple references

- [Current entitlements](https://developer.apple.com/documentation/storekit/transaction/currententitlements)
- [Transaction updates](https://developer.apple.com/documentation/storekit/transaction/updates)
- [Restore synchronization](https://developer.apple.com/documentation/storekit/appstore/sync())
- [Intro eligibility](https://developer.apple.com/documentation/storekit/product/subscriptioninfo/iseligibleforintrooffer)
- [Billing Grace Period](https://developer.apple.com/help/app-store-connect/manage-subscriptions/enable-billing-grace-period-for-auto-renewable-subscriptions/)
- [Release preparation](../docs/research/apple-subscription-launch.md)
