# Native privacy declarations

`Evenrota/PrivacyInfo.xcprivacy` is an app resource in Xcode's synchronized
`Evenrota` group. It must appear at the root of both the Debug and Release
app bundles. `ProjectTests.testBundledPrivacyManifest` checks the built
test-host bundle, not just the source file.

## Required-reason APIs

| Category | Reason | Current use |
|---|---|---|
| `NSPrivacyAccessedAPICategoryUserDefaults` | `CA92.1` | `LaunchOptions` reads the app's own `EvenrotaForceRTL` setting. Debug builds also read the app's appearance, reset, engine-check and second-window launch keys; `InputsRequestsTab` reads the app's approval-test key. |

These keys do not read other apps' settings or system preferences. Apple
defines CA92.1 for defaults accessible only to the app itself. This
declaration does not authorize other uses of defaults.

The source audit found no direct native use of the covered file-timestamp,
disk-space, system-boot-time or active-keyboard APIs. Do not add speculative
reasons for unused categories. Recheck the final linked Release binary and
any added dependencies before distribution; a source search alone does not
establish that the archive is complete.

## Data handling

The manifest declares no tracking, no tracking domains and no collected
data types. This describes collection by the developer or integrated
third-party partners, not an absence of sensitive data on the device:

- `DocumentStore` keeps the Department document in the app's Application
  Support container. It is not excluded from the user's device backups.
- Doctor names, phone numbers and scheduling inputs are staff data.
  Do not enter patient data.
- Imports are user-selected files processed on-device. Backup export is
  user-initiated and may place staff data in Files, iCloud Drive or another
  user-selected destination.
- `EngineWebView` uses a nonpersistent WebKit store, bundled engine assets,
  scheme-only navigation, subresource blocking and a content security
  policy. There is no developer-operated sync, analytics or advertising
  service in this native implementation.

Apple's definition of collection concerns transmitting data off-device
so the developer or third-party partners can access it. A user's exports
and device backups still need clear disclosure in the public policy;
“no data collected” is not a promise that backups never leave the phone.

## Release checks still required

- The owner must supply an approved, publicly accessible privacy-policy
  URL and support URL once the static pages are live, set via
  `EVENROTA_PRIVACY_POLICY_URL` and `EVENROTA_SUPPORT_URL` in
  `apple/Config/Signing.xcconfig` (or `Signing.local.xcconfig`) as `host/path`
  without `https://` (xcconfig treats `//` as a comment; `SupportLinks` adds
  `https://`). Settings renders those external links only when valid HTTPS
  URLs are configured (no placeholder URL is shipped) alongside the approved
  support email link. App Store Connect needs the same privacy URL.
- Reconcile the policy and App Store privacy answers with the final
  feature set, dependencies and actual data flows.
- Verify the manifest in the signed archive and review Xcode's privacy
  report. Simulator tests are not App Store validation.
- Run the offline/no-network acceptance checks on the release candidate.
- Run the owner-only `npm run check:privacy` with local dictionaries per
  `CONTRIBUTING.md`; those dictionaries and any real staff data must never
  be committed.

## Apple references

- [Required-reason APIs](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)
- [API categories and approved reasons](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitype)
- [Manifest packaging](https://developer.apple.com/documentation/bundleresources/adding-a-privacy-manifest-to-your-app-or-third-party-sdk)
- [App privacy details and collection definition](https://developer.apple.com/app-store/app-privacy-details/)
