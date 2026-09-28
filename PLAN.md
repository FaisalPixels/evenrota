# On-Call Rota — Web + iOS App

Local-first on-call rota for a hospital department. One TypeScript scheduling engine shared by a web app and an iOS app. No backend, no accounts: each device stores its own data; rotas move between devices as JSON backups and reach doctors as PDF / CSV / iCal.

**Coverage model:** every date has exactly one **resident on-call (24h)** and exactly one **consultant on-call** (the backup). Two rotations are generated together.

---

## 1. Architecture

npm-workspaces monorepo:

```
Rota app/
├── package.json                # workspaces: packages/*, apps/*
├── PLAN.md
├── README.md
├── packages/core/              # pure TS, zero runtime deps, unit-tested
│   └── src/
│       ├── types.ts            # data model + settings
│       ├── dates.ts            # YYYY-MM-DD string date math, no Date/timezone traps
│       ├── calendar.ts         # OR/OPD/leave/holiday resolution, post-call derivation
│       ├── rules.ts            # THE RULE CATALOGUE (ids, severity, messages)
│       ├── validator.ts        # evaluates rules over a whole month
│       ├── generator.ts        # constrained generator, restarts + backtracking
│       ├── fairness.ts         # per-person stats
│       ├── selectors.ts        # derived UI data shared by both apps
│       ├── exports/            # ical.ts, csv.ts, print.ts, backup.ts
│       └── sampleData.ts
├── apps/web/                   # Vite + React + Tailwind v4 + Zustand + localStorage
└── apps/mobile/                # Expo (SDK 54) + Expo Router + Zustand + AsyncStorage
```

`packages/core` has **no runtime dependencies** (own date helpers on `YYYY-MM-DD` strings) so it can be embedded in both apps and tested in plain Node.

## 2. Data model

```ts
Team       { id, name /* subspecialty */, consultantIds[], residentIds[],
             orDays: Weekday[],        // recurring weekly OR list days
             orExceptions: ISODate[],  // one-off extra OR dates
             opdDays: Weekday[],       // recurring weekly OPD afternoons
             opdExceptions: ISODate[] }
Consultant { id, name, teamId }
Resident   { id, name, teamId, rotationStart?: ISODate, rotationEnd?: ISODate }
Leave      { id, personId, start, end /*inclusive*/, type: 'annual'|'sick'|'conference'|'exam' }
Settings   { weekendDays: Weekday[]  /* default [Fri, Sat] */,
             weekStartDay: Weekday    /* default Sat */,
             minGapDays: number       /* default 2: nights free between calls */,
             callStartHour: number    /* default 8 — 24h call starts 08:00 */,
             preferSameTeamConsultant: boolean /* default true */,
             applyOrRulesToConsultants: boolean /* default true */,
             currentUserId: string | null }
MonthRota  { month: 'YYYY-MM', assignments: Record<ISODate, {residentId?, consultantId?}>,
             publishedAt: string | null, isRevised: boolean }
AppState   { teams, consultants, residents, leaves, holidays: ISODate[],
             settings, history: {date, residentId?, consultantId?}[] /*all months*/,
             editLog: EditLogEntry[], months: Record<'YYYY-MM', MonthRota>, schemaVersion }
```

Key decisions:
- **`history` is first-class, not a setting.** Fairness deficits and the min-gap check run against every call ever recorded, so a resident who took two calls last month starts this month behind.
- **Draft vs published is explicit per month**: `publishedAt` + `isRevised`, with "revert to published".
- **Post-call is always derived**, never stored: `postCallDate = date + 1` for whoever held the call.
- **`schemaVersion`** on every backup; import validates, migrates, and offers replace-or-merge.

## 3. Rule catalogue (single source of truth for both apps)

| id | severity | rule |
|---|---|---|
| `LEAVE` | hard | person is on leave on that date |
| `OR_DAY` | hard | resident's team has an OR list that date |
| `OR_PREV_DAY` | hard | call on D ⇒ post-call on D+1 ⇒ D+1 is an OR day (same rule as "no post-call on OR day") |
| `MIN_GAP` | hard | fewer than `minGapDays` clear nights since the person's previous call |
| `DOUBLE_BOOK` | hard | person already on-call elsewhere in the month (same as MIN_GAP, kept separate for clearer messaging) |
| `UNCOVERED` | hard | date has no resident or no consultant assigned |
| `POSTCALL_OPD` | soft | post-call day collides with the team's OPD afternoon ("try to avoid") |
| `TEAM_MISMATCH` | soft | on-call consultant is not from the on-call resident's team (only when `preferSameTeamConsultant`) |
| `NOT_IN_ROTATION` | hard | resident is outside their rotation window |
| `INACTIVE_PERSON` | soft | assigned person was deleted from setup |

Each violation carries `{ ruleId, severity, date, personId?, message }` so the web and iOS apps render identical badges and explanations. MIN_GAP is **not** enforced past a person's `rotationEnd` or the end of their leave — once they are off the rota there is nothing to protect.

## 4. Generator

Per date, eligible candidates = everyone with no hard violation, then ranked by a weighted score:

`+ call deficit (total) · + weekend-call deficit · + holiday-call deficit · + days since last call (spacing) · − POSTCALL_OPD penalty · − TEAM_MISMATCH penalty (consultants)`

Best candidate wins; dead ends backtrack; N randomized restarts (seeded RNG) and the best-scoring complete schedule is kept. The **infeasibility policy** is explicit:

1. Hard rules are never violated.
2. If a full month cannot be covered, the generator relaxes **soft rules first** (it already does), then reports the shortfall.
3. Dates that genuinely cannot be covered (e.g. everyone on leave) are left **unassigned** and flagged `UNCOVERED` — never silently filled.
4. A **Strict / Relaxed** toggle on the Generate button: Strict keeps every hard rule and reports uncovered days; Relaxed may also bend `MIN_GAP` (the rule most likely to make small pools infeasible) and marks the breakages orange.
5. "Regenerate (new seed)" explores alternatives; each run is undoable.

## 5. Web app

- **Setup** — teams (subspecialty, consultants, residents, OR days, OPD afternoons, one-off exceptions), residents with rotation windows, leaves, holidays, settings. Holidays and leaves support **paste-a-list bulk add** (one date per line / CSV) because entering them one by one is the real tedium.
- **Rota** — month grid; each day shows on-call resident + consultant with chips for post-call / leave / OR / OPD / holiday / uncovered. Auto-generate, click-to-reassign with live rule badges, publish, revert, undo, month navigation, edit log viewer.
- **Fairness** — per-person total / weekend / holiday counts, average gap, and a bar chart; residents and consultants.
- **Export** — print-optimized PDF via `window.print()` (no dependency), CSV (opens in Excel), per-person **.ics**, whole-department .ics, JSON backup, JSON import.
- Zustand store → localStorage, autosave, sample-data loader, clear-all-data.

## 6. iOS app (Expo)

- Same setup / rota / fairness screens, mobile-adapted, plus a **Today** tab: who is on-call, who is post-call, next call per person.
- **Set me as…** picker (`currentUserId`) drives local reminders for your own call days.
- JSON backup via share sheet (export) and document picker (import); PDF via `expo-print`, CSV and .ics via share.
- Notifications are an **optional capability**: requested permission is checked at runtime and the UI degrades gracefully. On iOS, local notifications need a dev build, so **iCal is the primary distribution channel** and notifications are a bonus, not a dependency.
- AsyncStorage persistence.

## 7. Verification

- `vitest` unit tests in core: every rule fires correctly, generator output is violation-free on sample data, fairness balances, infeasible input yields `UNCOVERED` days rather than lying, exports produce well-formed output.
- `tsc --noEmit` across all three packages; `vite build` for web.
- Web UI exercised in a real browser (screenshots, click-through of generate → edit → conflict badge → export).
- Mobile: typecheck + `npx expo export` (bundle build). **A simulator run is not possible on this machine** — only Xcode command-line tools are installed, no Xcode.app.

## 8. Out of scope for v1 (needs a backend)

Doctor logins, self-service swap *requests* with approval (v1 records agreed swaps), server push notifications, cloud sync, multi-department. The JSON backup format and the store shape are designed so a backend can be added without touching `core`'s engine.

## 9. Assumptions made (change in `sampleData.ts` / settings if wrong)

- One resident **and** one consultant on-call per date (not one per team).
- The 24h call starts at 08:00, so the post-call day is the following calendar day.
- OR and OPD patterns are weekly per team; one-off dates are handled by exceptions.
- Weekend is Friday–Saturday (configurable to Sat–Sun).
- The post-call/OPD conflict is about a resident's **own team** OPD afternoon.
