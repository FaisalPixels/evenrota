# Rota

Rota is a monthly on-call scheduling tool for hospital departments: the Scheduler enters
the department's people, Slots and rules once, then generates and publishes fair monthly
rotas with the engine explaining every decision. DMC General Surgery is the worked
example, but nothing is hard-coded to it — every value comes from an editable Preset.

**Phase 1 is a local-only web app.** There is no sign-in and no server: all data lives in
this browser (IndexedDB on this computer) and never leaves it. **Backups are the only
copy** — export a backup file from Settings (and one is downloaded automatically on every
publish); if you clear this browser's site data without a backup, the data is gone. The
app makes no network requests at runtime (no CDN, no uploads, no AI services).

## Running it

```sh
npm install                        # once, at the repo root
npm run web                        # dev server (Vite)
npm run build -w @rota/web         # production build (recorded chunk sizes in plans/reports)
npm test                           # engine + web unit tests
npm run e2e -w @rota/web           # Playwright end-to-end (builds, serves on port 4173, Chromium + WebKit)
npm run lint:rtl -w @rota/web      # logical-CSS/right-to-left readiness lint
npm run check:privacy              # privacy gate (see note)
```

All of the above were the commands actually used to finish phase 1; see
`docs/phase1-checklist.md` for what each test proves and `plans/reports/015.md` for the
recorded outputs. E2E needs port 4173 free. `check:privacy` reads the product owner's
local rota files (never committed) to build its dictionary; without them it skips
explicitly — test data in the repo is invented (`05000000xx` numbers), never real.

## Documents

- `CONTEXT.md` — the product's vocabulary; use these words exactly.
- `docs/spec.md` — the agreed product (§10 lists what is deliberately later).
- `docs/adr/` — decision records (start with `0001-optimiser-engine-with-rule-tiers.md`).
- `packages/engine/README.md` — the scheduling engine's API.
- `docs/phase1-checklist.md` — every spec bullet mapped to code and test, with gaps.
