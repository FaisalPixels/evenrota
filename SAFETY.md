# Safety: what Evenrota does and does not guarantee

## The short version

Evenrota is a planning aid, not a medical device. It is not a compliance
certificate. A named human, the Scheduler, must review and own every Rota
before it is published or worked. The engine explains every rule it had to
bend. An unexplained or unreviewed rota must not be worked.

Read this file before using a generated rota for real cover. The words
below for rules and roles follow `CONTEXT.md` exactly.

## Rule strengths, in plain words

- **Hard:** never broken by generated Calls. A Call that would break a Hard
  rule is not a possible Call.
- **Strict:** broken only when the Slot would otherwise be empty, and then
  as rarely and as cheaply as the solver can manage. Rule weights decide
  which Strict rule gives way first.
- **Soft:** weighed against fairness. Soft rules may be broken to share
  Calls more evenly.
- **Off:** not checked at all.

The solver works in three locked stages: first cover (leave as few
requested places empty as possible), then Strict rules, then Soft rules
and fairness. See `packages/engine/README.md` for the engine's own
description.

## What the solver guarantees

Generated Calls never break the structural Hard rules. In plain terms, the
engine will not generate a Call that:

- puts a doctor on call during their Leave;
- overrides an approved Day-off Request;
- puts a Grade on a Slot that does not allow that Grade;
- uses a Slot a doctor's Exception excludes, or a weekday their Exception
  blocks;
- schedules a doctor outside the dates they are in the department;
- double-books a doctor (one Call per person per date, and a Slot's
  staffing count is respected);
- gives one doctor two Calls whose hours overlap;
- places a Call on a day the Slot does not run.

Every break of a non-Hard rule in the result is listed, with a message
explaining it. Empty or short Slots are reported as empty, with the
candidates and the Hard rule blocking each one.

After solving, a separate validator re-checks the Rota from scratch. If
the validator and the optimiser ever disagree on the Strict cost, the
result carries an "Internal check failed" warning instead of silently
passing a bad rota.

**Pinned Calls are the exception.** A Pinned Call is placed by the
Scheduler and generation never moves it, even when it breaks a rule,
including a Hard rule. The break is reported. Review every Pin by eye.

## What the solver does not guarantee

Evenrota does **not** guarantee:

- that a rota complies with any law, contract, training rule or local
  policy;
- that cover is clinically adequate. The engine fills Slots exactly as
  configured. It does not know whether that configuration is safe;
- that fatigue is controlled, unless the department switches the fatigue
  rules on and sets sensible values (see next section);
- that imported or hand-typed data is correct. Every import ends on a
  human review screen for this reason. Check uncertain cells before you
  confirm;
- that a result marked `time-limit` is the best possible rota. It is
  still checked, but the solver stopped before proving it best;
- anything about work that was never entered: locums, moonlighting, work
  at home, or sessions with no hours set.

An empty Slot is a staffing decision for a human. Never publish past an
empty Slot without deciding who covers it.

## Defaults that matter (check these before first use)

Fatigue limits ship **Off** by default. The table below copies
`defaultRuleSettings()` in `packages/engine/src/rules.ts`. If that
function and this table ever disagree, the function is the truth and this
file needs fixing in the same change.

| Rule | Default | Inert value when switched on |
|---|---|---|
| Maximum consecutive nights | Off | max 4, then 46 hours recovery |
| Maximum consecutive long shifts | Off | max 4 shifts longer than 10 hours |
| Maximum consecutive working days | Off | max 7 |
| No quick return | Off | 16 hours between an overnight Call and a later non-overnight Call |
| Post-call off | Off | Post-call Day free of other Calls |
| Rolling hours | Off | 72 hours in every 168 hours |
| Days off per seven | Off | one free date in each 7 |
| Maximum shift length | Off | uses the continuous-duty number (30 hours by default) |

Also know:

- Average weekly hours defaults to **Soft**, 80 hours averaged over 28
  days, at the lowest weight. It is easily outweighed. Do not rely on it
  as a limit unless you strengthen it.
- Minimum rest between Calls defaults to **Strict** at 8 hours. Strict
  can still be relaxed to avoid an empty Slot.
- Call Gap defaults to **Strict** at 3 days.
- In the Saudi Arabia (SCFHS) Preset, "Post-call on the Academic Day" is
  Soft by the product owner's decision, because whoever covers the night
  before is always Post-call on it. Being on call during the Academic
  Day session itself stays Strict.

Before first real use, open Rules and switch on every fatigue rule your
department intends to enforce. Set **Hard** for anything that must never
happen, and accept that Hard can leave Slots empty. That emptiness is
information: the department as configured cannot cover the month without
breaking that rule.

## Rule packs are starting points, not certifications

The engine ships cited rule packs (EU Working Time Directive, England
terms and conditions, ACGME general and ACGME Emergency Medicine) in
`packages/engine/src/packs.ts`. Each pack states its sources, its
approximations and the provisions the engine cannot model. Applying a
pack sets starting values. It does not certify that any rota complies
with the named rules. There is no universal Saudi pack.

Preset and pack source lines say where each number came from, including
"unconfirmed" where that is the truth. Treat an unconfirmed number as a
prompt to check, never as authority.

## Data safety

Evenrota is local-first. There is no sign-in and no server. On the web,
data lives in one browser on one computer. In the Apple app, it lives in
the app's document on the device. The app makes no network requests at
runtime.

Backups are the only copy. A backup file contains doctors' names and
phone numbers. Store it and send it like the staff list it is. Clearing
browser site data without a backup loses the data for good.

Exports (PDF, Excel, page file) are how a Rota is shared. Check the
phone-number options before you send one. Evenrota stores no patient
data, ever.

## Reporting a safety concern

This is a private repository. Contact the owner directly with any safety
concern. If you use a GitHub issue, include no real names, phone numbers
or rota data, and never attach a real backup file to an issue, a pull
request or a chat message. Describe the rule, the Slot shape and the
counts instead.
