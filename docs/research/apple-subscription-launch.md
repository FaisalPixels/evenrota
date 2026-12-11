# Apple subscription launch preparation

Draft only. Nothing in this document establishes an account configuration,
completed enrollment, signed archive, approved privacy label or App Store release.
See [plan 240](../../plans/240-apple-subscriptions.md) for implementation and gates.

## Account and product checklist

- Confirmed billing model: one annual subscription per Apple purchaser, not
  per Doctor in a Department. There is no seat accounting or per-Doctor charge.
- Keep bundle ID `com.faisalpixels.evenrota`; do not create a different app to
  evade signing or lose users' existing on-device data.
- The Account Holder must have active Apple Developer Program membership and
  accept the Paid Apps Agreement in App Store Connect → Business. An individual
  developer's legal identity is used; do not invent an organization identity.
- Create one subscription group, proposed display name **Evenrota Pro**. Create
  one auto-renewable subscription with a **1 Year** duration. Proposed product ID:
  `com.faisalpixels.evenrota.pro.annual`; confirm availability before binding code.
  Do not enable Family Sharing or multiseat purchasing without an owner decision.
- Choose Saudi Arabia under Subscription Prices. The owner-approved target is
  **SAR 199/year after the three-month free trial** (DECISIONS §92). Verify that
  exact price point is available; ask the owner before substituting another price.
  Accept Apple's calculated equivalent prices for the other storefronts unless
  the owner asks for overrides. **The Apple price point is not yet verified or configured.**
- Add a **Free, 3 Months** introductory offer in each intended storefront, with
  an agreed start date and no accidental early end date. Apple permits one
  redeemed intro offer per person per subscription group, not a new trial after
  reinstalling. Product/group localization and subscription review screenshot
  must be completed too.
- Configure optional Billing Grace Period only after deciding duration and
  whether free-to-paid transitions are included; test in sandbox first.
- Attach the first subscription to the app-version submission as required by
  Apple's first-IAP review flow. Inspect the actual ASC status, not just code.

### Pricing clarification

Apple automatically **calculates equivalent starting subscription prices** from
the selected storefront/price. Do not promise continuously automatic currency
rebalancing: Apple's tax/FX update guidance explicitly excludes auto-renewable
subscriptions from those automatic price changes. Future subscription prices
are managed through ASC and may involve subscriber notice or consent.

### Saudi Arabia + Gulf, then worldwide

Initial intended storefronts: **Saudi Arabia, United Arab Emirates, Bahrain,
Kuwait, Oman and Qatar** (GCC). Confirm app availability **and** subscription
availability, pricing and intro-offer coverage in all six.

Worldwide expansion can be a no-new-binary operational change after compliance
review, but it is **not reliably one checkbox**: app availability, subscription
availability and introductory-offer coverage are separate settings. Expand the
subscription/offer coverage first, then App → Pricing and Availability → App
Availability → All Countries or Regions; save/confirm and verify actual statuses.
Check regional legal requirements, including EU trader information, before
expanding. Do not enable future storefronts automatically by accident at GCC launch.

## Small Business Program, tax and banking

The [Small Business Program](https://developer.apple.com/app-store/small-business-program/)
offers a 15% commission for eligible accepted developers. Eligibility includes
the USD 1 million proceeds threshold and associated developer accounts. Enrollment
requires the Account Holder's truthful declarations; approval is not automatic.
Record Apple's confirmation rather than assuming the lower rate from submission.

In ASC → Business:

1. Accept the Paid Apps Agreement using the Account Holder's own legal identity.
2. Complete the tax forms Apple actually presents for that individual and country.
   Apple requires US tax information from developers; a non-US individual's
   applicable form is determined by the questionnaire. Do not guess citizenship,
   treaty benefits, taxpayer numbers, Saudi VAT registration or legal status.
   Obtain professional tax advice for uncertain answers.
3. Add a Saudi bank account belonging to the enrolled individual, using the bank's
   exact account-holder name, account number, currency and IBAN where requested.
   Account number and IBAN are separate fields. Never put financial details in
   this repo, reports, screenshots or chat; use Apple's secure forms.
4. Account Holder completes required 2FA/attestations and approves changes.
   Confirm agreement, tax and banking statuses are active/accepted before launch.

These are owner-attested financial/legal actions, not values an agent can infer.

## Draft App Store copy

**Name:** Evenrota

**Subtitle:** Hospital Rota planning

**Description (review against the final binary before use):**

Plan your Department's hospital Rota on your iPhone. Organize Doctors, Grades,
Slots and Monthly Inputs, then review proposed Calls, workload and rule checks
before publishing a Rota.

Keep your Department data on your device. Evenrota requires no Evenrota account
and has no developer-operated server, advertising or analytics. Import files,
review Revisions and export existing Rotas as PDF, Excel or a read-only page.
Create backups to a destination you choose.

Evenrota Pro unlocks Rota generation and publishing through an annual
auto-renewable Apple subscription. Eligible new subscribers receive a three-month
free trial, followed by the annual price shown before purchase. Manage or cancel
your subscription in your Apple Account settings. If Pro ends, your existing data
remains available to view, export and back up.

Evenrota supports scheduling decisions; it does not establish clinical safety
or replace professional review. Do not enter patient data.

**Before publishing:** append the owner's approved privacy-policy URL and terms
URL. Verify every feature sentence against the actual submitted build. The
localized StoreKit purchase screen is authoritative for price and trial eligibility.

## Draft App Review notes

Evenrota is a local-first iPhone hospital Rota planner. No app account or login
is required. There is no backend to enable and no external payment provider.
Scheduling and file processing run on-device; Apple's StoreKit handles purchases
and verified subscription information. Department data is not sent to us.

Use **Try a sample department** with **Example General Hospital: General Surgery
(invented)**; do not enter data about real Doctors or patients. The annual Evenrota Pro
subscription unlocks generation and publishing. Its introductory offer is three
months free for eligible subscribers. Restore Purchases is available in Settings
and on the paywall. Viewing, existing-Rota exports and backups remain accessible
without an active subscription. We supply no review-only entitlement bypass.

Before submission, replace this draft's navigation descriptions with exact final
button labels and a verified short review journey. Provide a subscription review
screenshot and working legal/support URLs. Do not claim these routes exist until
the integrated binary has been tested.

## Privacy label and public policy draft

**Proposed ASC label: Data Not Collected**, subject to final archive/data-flow
review. This means neither the developer nor integrated partners receive app
data under Apple's disclosure definition; it does not mean no sensitive data
exists on the iPhone or that Apple processes no purchase information.

Public policy must identify the developer/contact and explain:

- Doctor names, phone numbers, scheduling inputs and Rotas stay in app storage.
  No patient data should be entered.
- No developer analytics, advertising, tracking or remote sync is implemented.
- Purchases are processed by Apple. Evenrota reads verified StoreKit information
  locally to determine access; it does not upload receipts to a developer server.
- Files/exports/backups go where the user chooses, potentially including iCloud
  Drive or third-party sharing destinations. App data may enter device backups.
- External privacy, support or terms links open on user action in the system
  browser. Those destinations and Apple services can use the network; the
  scheduling engine remains offline and network-blocked.
- The user controls on-device data and exported copies. Explain actual deletion
  controls only after verifying them in the final app.

Do not replace the current manifest or claim final privacy clearance from this
draft. Inspect the signed archive, required-reason APIs, dependencies, privacy
report and owner-only privacy scan. A network assertion should distinguish the
engine/app's own traffic from StoreKit system traffic and user-directed exports.

## Privacy and support page publication checklist

Prepared page copy:
- [Privacy policy](evenrota-privacy-policy.md)
- [Support](evenrota-support.md)

These are Markdown drafts, not deployed pages or approved legal disclosures.
A [standalone static-site package](../site/README.md) is prepared from this copy,
with draft notices, relative links and no external runtime assets. No hosting is
configured. Do not submit repository-private URLs to Apple.

Before publishing:

1. Public developer/contact details are owner-approved (DECISIONS §93):
   **Faisal Saeed Alqahtani**, **Faisal1420h@outlook.com**. The drafts use these
   details; mailbox delivery is not yet verified. Owner still approves the
   effective date and public HTTPS URLs for both pages. Replace all remaining
   bracketed fields and verify that the contact mailbox is monitored.
2. Confirm the support email provider, access controls, actual retention/deletion
   practice and handling of privacy requests. The proposed support-data wording
   needs owner approval; assess applicable Saudi privacy requirements, including
   provider locations and any cross-border processing, with qualified advice.
3. Choose hosting and inspect its logs/cookies/analytics. Disclose website data
   processing where required; do not assume a static host collects nothing.
   Do not add analytics, external fonts, forms or trackers by default.
4. Verify every feature statement and navigation label against the final app,
   especially Restore Purchases, trial eligibility, entitlement expiry and free
   backup/export access. Reconcile privacy answers with the signed archive and
   any optional Apple diagnostic sharing; source declarations are not clearance.
5. Approve terms separately (Apple standard EULA remains proposed). These two
   pages are not subscription terms or a substitute for the required terms link.
6. Review Arabic localization before GCC publication. Remove draft notices only
   after approval; render the pages on a public, login-free, mobile-readable
   HTTPS site, replace placeholder cross-links and test the contact route.
7. Check live URLs from outside a logged-in session. Use the same privacy URL
   in the app and App Store Connect, and enter the live support URL in ASC.

No publication, hosting configuration, shared app-link integration or legal
approval has been performed by preparing these drafts.

## Screenshot capture brief (not screenshots)

After design and subscription integration pass, capture actual iPhone screens
using invented data only: Home, Monthly Inputs, generated Draft, publication
review, Fairness, existing-Rota export and the eligible/ineligible paywall.
Use the current ASC-required iPhone display sizes; verify accessibility separately
at large text, dark appearance and RTL. No iPad/Mac assets or fabricated purchase
screens. Retain exact build/revision and fixture provenance for each capture.

## Launch evidence still required

Signed Release archive; independent review; final-candidate native/physical,
StoreKit/sandbox, offline/privacy and data-preservation results; final screenshots;
approved live legal/support pages; active account agreements and banking/tax;
confirmed subscription metadata and territories; beta feedback and explicit
TestFlight, App Review and public-release approvals. **App Store NO-GO.**

## Apple sources

- [Subscription starting prices](https://developer.apple.com/help/app-store-connect/manage-subscriptions/manage-pricing-for-auto-renewable-subscriptions)
- [Tax/FX update excludes auto-renewable subscription prices](https://developer.apple.com/news/?id=artln8br)
- [Introductory offers](https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-introductory-offers-for-auto-renewable-subscriptions/)
- [App availability](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/manage-availability-for-your-app-on-the-app-store/)
- [Tax information](https://developer.apple.com/help/app-store-connect/manage-tax-information/provide-tax-information/)
- [Banking information](https://developer.apple.com/help/app-store-connect/manage-banking-information/enter-banking-information/)
- [Privacy definition](https://developer.apple.com/app-store/app-privacy-details/)
- [App Review subscriptions guidance](https://developer.apple.com/app-store/review/guidelines/#subscriptions)
