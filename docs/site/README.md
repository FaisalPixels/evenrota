# Evenrota privacy & support site — unpublished

This is a standalone, English-language publication draft. No hosting has been
configured and no files have been published. The app is still release NO-GO.

## Preview

Open `index.html` in a browser. Privacy and Support use relative links, so keep
the three HTML files together. Each page embeds its CSS and uses system fonts.
There is no JavaScript, form, analytics, tracker, cookie or external asset.
Apple help links and email links only leave the site when the visitor follows
them. Light/dark appearance follows the visitor's system setting.

## Rebuild from the reviewed copy

From the repository root, using Python 3.10 or later (standard library only):

```sh
python3 scripts/build-public-site.py
python3 scripts/test-public-site.py
```

Sources:
- `docs/research/evenrota-privacy-policy.md`
- `docs/research/evenrota-support.md`
- `scripts/public-site.css` and the read-only `design/tokens.json` palette

The small renderer supports the headings, paragraphs, bullet lists, links,
bold text, inline code and draft notices used by these documents. It is not
a general Markdown engine. Review rendered output after editing the sources.
Do not edit generated HTML directly: rebuilding replaces it.

The output replaces the effective-date placeholder with **Not yet effective —
publication draft** and the public-URL placeholders with working local page
links. This does not assign an effective date or a public address. The source
Markdown deliberately keeps the unresolved owner fields.

## Publication gates — owner approval required

1. Complete the publication checklist in
   `docs/research/apple-subscription-launch.md`. Confirm the copy against the
   final signed iPhone app, including purchase/restore navigation and Pro gates.
   Confirm support-data handling and obtain any needed legal review.
2. Test the approved mailbox, `Faisal1420h@outlook.com`, for delivery and monitoring.
3. Choose a static host and public HTTPS address. Review the host's request logs,
   retention, cookies and injected scripts; no site analytics are included here.
   The app privacy draft does not establish a hosting provider's privacy policy.
4. Approve the privacy effective date and final public privacy/support URLs;
   update the Markdown sources and link handling in the generator together.
5. Remove the draft notices from the source and template only after approval.
   Review the `noindex, nofollow` meta tag and `robots.txt` disallow rule: these
   request no indexing but are **not access control**. Do not upload private data.
6. Rebuild and verify desktop/mobile, keyboard navigation, all local links and
   external Apple help links. Verify any Arabic translation before providing it.
7. With separate permission to publish, upload `index.html`, `privacy.html`,
   `support.html` and `robots.txt` as static files to the chosen host. No build
   service, app deployment, custom domain or backend is required. Do not upload
   the whole repository, source documents, local backups or this README.
8. Verify the actual HTTPS pages without login on an iPhone; then add their
   exact URLs to App Store Connect and the app's approved paywall integration.

This package does not configure hosting, App Store Connect, app links or terms.
Apple's subscription price, trial eligibility and localizations remain StoreKit
values; the website does not invent or hard-code a purchaser's displayed price.
