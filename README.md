# On-call rota

A hospital department on-call rota, as a **web app and an iOS app that share one scheduling engine**.

You enter your teams (a consultant and their subspecialty), the residents on each rotation, their leave
and your public holidays. The app builds the month: one resident covering 24 hours and one consultant on
call for every date, respecting operating lists, clinic afternoons, rest gaps and leave. You can then fix
individual days by hand, and every change is checked against the same rules.

**No backend.** Data lives on the device you typed it on (browser storage on web, AsyncStorage on iOS).
You move it between devices with a JSON backup, and you hand the rota to doctors as PDF, CSV or a
calendar file.

## What it does

**Auto-generates the month.** A depth-first search fills each date with the best-scoring legal candidate
and backtracks when a later date turns out to be impossible. Several attempts are made and the best one
wins. A month that cannot be filled legally is reported honestly — dates are left empty and listed,
rather than quietly filled with a breach.

**Knows the rules you care about.**
- A resident is never on call, or post-call, on their team's operating day.
- A resident is never on call on their team's clinic afternoon, and is discouraged from being post-call
  into it.
- Nobody works while on leave, outside their rotation, or inside the minimum rest gap.
- Weekend and public-holiday calls are tracked separately from total calls.

**Tells you when it is being unfair.** The Fairness tab shows calls, weekend calls, holiday calls and
average gap per person. Weekend and holiday calls are weighted heavily during generation, because those
are the ones people argue about.

**Lets you fix things by hand.** Tap a date to see every resident and consultant with their conflicts
listed — "✕ Dr. Noura's team has an operating list on this date" — so you can see why someone is blocked
before you try to assign them.

**Sends it out.** PDF, CSV, a whole-department calendar file, or a personal one with reminders that a
doctor subscribes to from their phone.

## Getting started

Requires Node 20 or newer.

```bash
npm install
npm run web          # http://localhost:5173
```

Click **Try a sample department** on the welcome screen to load a worked example (three teams, nine
residents, six consultants, leave and holidays) and press **Generate rota**.

### Checks

```bash
npm test           # 74 unit tests over the scheduling engine and shared store
npm run typecheck  # all four workspaces
npm run check      # typecheck + tests + production web build
```

### iOS app

Runs on your iPhone through the free **Expo Go** app — no Apple Developer account, no Xcode needed
for a real-device check:

1. Install **Expo Go** from the App Store on the iPhone.
2. On the computer: `npm run mobile`, then scan the QR code with the Camera app (phone and computer
   on the same Wi-Fi).
3. The app opens in Expo Go with the real rota.

To verify the bundle compiles without running it:

```bash
npm run mobile:export
```

Backups written by the iOS app appear in the Files app under **On My iPhone → On-call rota →
backups**.

## How it is put together

```
packages/core     the scheduling engine — pure TypeScript, no UI, no dependencies
packages/store    the shared state (one store, used by both apps)
apps/web          Vite + React + Tailwind
apps/mobile       Expo / React Native
```

`packages/core` has **zero runtime dependencies** and holds the whole domain: the rule catalogue, the
validator, the generator, the fairness maths and every export format. Both apps compile the same source
files, so the rota a doctor sees on their phone is produced by the same code as the one on the office
screen. There is no second implementation to drift.

**One rule catalogue, used three times.** `evaluatePersonOnDate` is called by the generator when choosing
someone, by the validator when checking a finished month, and by the editor when showing why a person is
blocked. They cannot disagree, because there is only one of them.

**Post-call days are derived, never stored.** The day after a call is computed from the call date, so the
two can never fall out of sync.

**`history` is rebuilt, not maintained.** What a person has been called is read back out of the month
records after every edit. Storing it twice would eventually let the two disagree and quietly corrupt the
fairness maths.

**Legality dominates, fairness breaks ties.** When the generator compares two finished months, hard
conflicts and uncovered dates count far more heavily than balance — but among months that are equally
legal, the more evenly shared one wins. A final balancing pass then moves single calls from the busiest
person to the quietest, only when the validator confirms the move is legal.

## Configuration

| Setting | Default | Notes |
| --- | --- | --- |
| Weekend days | Fri, Sat | Gulf default; change to Sat–Sun in Settings |
| Minimum rest gap | **3 clear nights** | q4 call — two nights off between calls; the Relax toggle bends it when a month cannot otherwise fill |
| Call start hour | 08:00 | Used in reminders and calendar files |
| Prefer same-team consultant | on | Soft preference, never a hard rule |
| OR rules apply to consultants | on | Switch off to let consultants work their operating day |
| Current user | — | Set on iOS to get local call reminders |

## The staffing plan

Setup asks for the department's usual headcount — teams, junior residents, senior residents,
consultants. It is saved with the data and applied to every month: **Save plan & create slots** adds
placeholder people ("Junior resident 3") until the counts are reached, for you to rename as real
people arrive. The plan never deletes or renames anyone, so turnover is handled by editing people,
not by the plan silently shrinking. Residents carry a junior/senior grade that shows on the rota,
the fairness table, the CSV and the PDF.

## Backups

Publishing is the moment the rota becomes official, and it is also when the app saves a full JSON
backup without asking — dated to the minute, so repeated publishes never overwrite:

- **Web:** a `rota-backup-YYYY-MM-DD-HHmm.json` download.
- **iOS:** written into the Files app (see above); the newest 12 are kept.

The header shows when the last backup was taken. If you maintain the rota on two devices, import
the other device's backup *before* editing on this one — an import replaces conflicting months, so
the habit is: import, edit, publish (which backs up).

Public holidays are entered as explicit dates, so they are correct whatever the year.

## Data and moving between devices

Everything is on the device. **Export a JSON backup before switching phones or clearing browser data**,
then import it on the other device — from the Share tab on iOS, or the Share tab on the web.

The backup carries a `schemaVersion`. Older files are upgraded on import, and anything unrecognised is
reported as a warning rather than dropped silently.

## Not in this version

Deliberately out of scope, and all of them want a backend: doctor logins, self-service swap requests with
approval, push notifications, and multi-department sync. The backup format is designed so a backend can be
added later without changing the engine.

See [PLAN.md](./PLAN.md) for the design decisions and the reasoning behind them.
