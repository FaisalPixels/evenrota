# Rota: agreed product specification

This is the design agreed in the grilling session on 2026-09-28. Terms in **bold** are defined in [CONTEXT.md](../CONTEXT.md), and decisions that were hard to reverse are recorded in [docs/adr/](adr/). Where this file disagrees with the code, the question goes to the product owner. Do not guess.

## 1. Product

- **A worldwide, highly customisable on-call rota product.** Example General Hospital: General Surgery (invented) is the worked example. It is **not** a template: nothing is hard-coded to General Surgery or to Saudi Arabia, and every value comes from an editable **Preset**.
- **Phases:**
  1. A web app stored **on this computer only** (no sign-in, no server), built to prove the schedules are good.
  2. Brand name and visual design.
  3. The Apple app for iPhone, iPad and Mac.
  4. Payments. These are deferred; see [research/pricing.md](research/pricing.md).
- **Only free building blocks:** open-source software or features built into the device. No paid APIs or services, so no AI-based PDF reader.
- **English first.** Arabic comes later. Screens should not block adding right-to-left text later.
- **Never any patient data.** The app stores doctors' names, grades, phone numbers and schedules only.
- The old code was deleted. It is recoverable from git tag `legacy-local-first` but must not be reused.

## 2. Setup

- **Departments.** A user can have several **Departments**. Each one's list of **Doctors** is completely separate; a rotating resident is simply added to the department they rotate into.
- **Step-by-step setup:**
  1. Department name and **Preset**.
  2. **Units** and consultants. Each consultant has **OR Days** and morning or afternoon **OPD Sessions**, set as weekly patterns plus one-off dates and cancellations.
  3. Residents. Each has a **Grade**, a **Training Level** (R1–R5), a phone number and an **Attachment** to one consultant for a month or a quarter. Residents inherit the attached consultant's OR Days and OPD Sessions, and extra sessions can be added for one resident.
  4. **Slots** and **Call Hours**.
  5. Rules.
- **Imports.** Every import ends on a **review screen**. Uncertain cells are highlighted, and nothing is saved until the Scheduler confirms.
  - Paste or import a list of doctors (CSV or Excel).
  - Import existing rotas, **several months at once**. On the web this reads **Excel and text PDFs**. Reading photos and scans is **exclusive to the Apple app**, using Apple's free on-device reader (Vision `RecognizeDocumentsRequest` and the VisionKit document camera).
  - The import fills in Slots from the column headers, Doctors with a guessed Grade, Units, consultants and Attachments from the unit table, phone numbers from the contact list, and past Calls (which become the Opening Balance and fairness history).
  - Apple's on-device AI model may help with small tidy-up jobs, but the app must never depend on it.
- **Opening Balance.** This step always appears.
  - The last days of the previous month's Rota are required for the Call Gap and Post-call checks.
  - Year-to-date totals are optional.
  - A "Skip for now" button skips the step and warns that the gap checks and fairness start from zero.
- **Holidays** are named periods, such as "Eid al-Fitr", with dates for each year. The name stays the same every year so holiday equity can compare years. The Saudi preset fills in Founding Day (22 Feb), National Day (23 Sep), and estimated Eid al-Fitr and Eid al-Adha dates from the Umm al-Qura calendar. The Scheduler adjusts the Eid dates when they are announced.
- **Weekend days** are set per department. The Saudi preset uses Friday and Saturday.

## 3. Slots and Calls

- **The On-call Team.** Each department defines its own Slots, e.g. Consultant, Assistant Consultant, Senior, Junior Ward, Junior ER.
- **Staffing per Slot.** A Slot requests positive safe integer counts for weekdays, weekends and Holidays, defaulting to one. Counts are independent of Call Hours. Holiday counts fall back to weekend then weekday even for a weekday Holiday; weekend counts fall back to weekday. Zero is refused; non-running weekdays have no demand. Each place is an individual Call, and one doctor still holds at most one Call per date. This engine capability is not exposed in setup until plan 215b.
- **Grades per Slot.** Each Slot lists the Grades that may fill it, in order of preference. A Grade later in the list is a fallback, used only if the Scheduler has added it, and it costs a Soft penalty.
- **Call Hours** are set per Slot, with separate times for weekdays, weekends and (optionally) holidays: 24 h, 14 h, 10 h or custom.
  - A Call that runs overnight creates a **Post-call Day**. A Call that ends on the day it starts creates none.
- **Days a Slot runs.** A Slot can run on some weekdays only.
- **Balance groups.** Slots can be grouped so each doctor's Calls are balanced across them, e.g. Ward vs ER. Balance means equal Call counts per Slot, not demand-proportional shares.
- **Blocks:**
  - A **Weekend Block** is a Soft preference: the same person covers every weekend day.
  - **Night Float** means consecutive nights held by one doctor, with rest days before and after the Block and no other Calls during it.
- **Team Blocks.** Membership equality applies to every doctor in a multi-doctor Block. Different day-type counts can require Strict/Soft membership changes or shortages under Hard consistency; they do not exempt a new member from rest rules.
- **Per-doctor Exceptions:** a different maximum number of Calls, Slots the doctor never fills, and blocked weekdays.

Call types (220a): a Slot may record in-house/home Presence and primary/backup/escalation Tier. Defaults are in-house primary. Backup and escalation Slots may name a primary Slot; several backups are allowed, and Grade chains remain the department's choice. Coverage is independent, with the existing one-Call-per-doctor/date rule keeping simultaneous holders different. Setup refuses malformed identity and dangling, self, non-primary-target or primary-tier links. Call-back hours are finite non-negative data bounded by the availability interval, with no rest, hours or fairness effect. Forms, display, editing and the schema bump are 220b.

## 4. Rules

- **Rule Strength** has three levels, and each rule's strength and weight are editable in the Preset:
  - **Hard:** never broken.
  - **Strict:** broken only when a Slot would otherwise be empty.
  - **Soft:** weighed against the other Soft rules.

| Rule | Default strength |
|---|---|
| Leave | Hard |
| Approved Day-off Request | Hard |
| Grade not allowed for the Slot, or Slot excluded by an Exception, or blocked weekday | Hard |
| Doctor not active in the department on that date | Hard |
| One Call per person per day; no overlapping Calls | Hard |
| On call, or Post-call, on the doctor's OR Day (residents only by default) | Strict, highest priority |
| Post-call on the Academic Day, or on call during the Academic Day session | Strict |
| Call Gap below the minimum (default 3) | Strict |
| Maximum Calls per month | Strict |
| Maximum weekends on call per month | Strict |
| Minimum rest between shifts | Strict |
| Night Float Block broken, or rest around a Block broken | Strict |
| Post-call into an afternoon OPD Session | Strict, **lowest** priority |
| Fairness: total, weekend and holiday Calls, and balance-group split | Soft |
| Preferences | Soft |
| Weekend Blocks | Soft |
| Fallback Grade used | Soft |
| Holiday equity across years | Soft |
| Average hours per week (80 over 4 weeks) | Soft |
| Consecutive nights, with optional recovery after the last night | Off |
| Consecutive long shifts (strictly longer than the configured threshold) | Off |
| Consecutive working dates across Slots | Off |
| Directional quick return: overnight to non-overnight | Off |
| Post-call off: no other Call on the Post-call Day | Off |
| Absolute Call hours in rolling whole-day windows | Off |
| Free days: one in every 7 or four in every 28 | Off |
| Maximum shift length, using the continuous-duty hours limit | Off |

- Shift-duty rule values are editable starting values, not compliance requirements. With every new rule Off, generation, validation and LP bytes remain unchanged. Older stored departments and v1/v2 backups omit the eight keys: tolerant reads supply Off defaults without a schema bump or a migration write. The Rules screen displays Off and changes one key through the shared operation.
- A night-run spans consecutive overnight start dates across Slots. Recovery starts after its last night, including a single night; a next-date night continues the run. Occupied dates for free-day windows are the union of duty on that date and overnight duty on the previous date, counted once. Working-day run caps count duty start dates. Sliding windows include history, extending its reach for enabled larger windows.
- Long-shift and working-day rules also accept optional recovery hours, absent by default. Recovery follows only a consecutive start-date run reaching that rule's configured maximum, including history; the next class-member start date continues the run. A department's edited maximum controls the trigger. Nights alone retain recovery after any run. Evaluation, generation, validation and candidate explanations use the same run semantics.
- Plan 222a supplies four cited packs as engine data: EU WTD, England TCS v14, ACGME general and the EM overlay. They provide settings based on scoped sources with explicit approximations and not-modelled provisions; there is no universal Saudi pack. Application is explicit, pure and limited to confirmed, unconditional rule parameters, preserving weights and all other department fields. EM applies its general base and overlay together. Unconfirmed and conditional provisions are preview-only. Nothing applies itself to an existing or new department.
- Pack versions identify data separately from the source's published edition. Once merged into phase-2 and shipped to users, a version is immutable; later corrections append a new version. Exact-version lookup preserves that data. No-pack generation, validation and LP bytes remain unchanged. Pack selection/confirmation UI, provenance persistence and the coordinated web/Apple schema update are deferred to 222b; 222a adds none of them.
- A per-Slot night cap can narrow a run confined to that Slot; cross-Slot runs obey the global cap. Counting Call pairs use the minimum of the two Slots' effective Call Gaps (override or global). No override preserves existing behavior. These engine fields are present in 216a; their form controls and new Presets are 216b.
- **Duty hours (218a).** A department may set one length per session kind — OR Day, OPD morning, OPD afternoon, Academic Day — in hours; an unset kind is 0 h. A doctor's duty hours are their Call hours plus the sessions they actually have on each date (their own or their Attachment consultant's OR Day, own or inherited OPD parts, and the Academic Day release). Sessions never accrue on Leave, an approved Day-off Request or a Holiday. The average-hours rule (still `maxAverage × windowDays / 7`) and the rolling-hours rule both sum Call plus session hours through one per-date helper; with no lengths configured every result, message and LP byte is unchanged. A doctor's **contracted fraction** (FTE), e.g. 0.6 with absent meaning 1, scales their fair share of total, weekend and Holiday Calls — multiplied where a reduced Call limit already scales it — while carry-over, Opening Balance totals, time in Grade and the group's demand stay unscaled. The fairness rows gain this month's duty hours and the doctor's share of the group's hours once session lengths exist; rows without them are legacy rows. Setup refuses negative, non-numeric or over-24 h lengths and fractions outside (0, 1] before solving. Setup controls, the import column, the fairness view and the schema bump are 218b.

- **Saudi (SCFHS) Preset.** Every value that is not confirmed shows its source.
  - Call Gap: 3.
  - Maximum Calls per month: R1–R2 7, R3–R5 6. Reported in a 2021 study, not published officially.
  - At most 2 weekends a month.
  - Longest continuous duty: 24 h + 6 h for handover (unconfirmed).
  - Minimum rest between shifts: 8 h.
  - Academic half-day: Thursday 12:00–15:00, releasing all residents. A "Family Medicine style" option also bans any Call on the Academic Day and the day before.
  - Leave entitlements: 4 weeks annual + one Eid, 7 conference days, 4 emergency days.
- **Leave Balances** apply to residents only. Going over the balance shows a warning and never blocks.
- **Day-off Requests** count only once the Scheduler approves them. There is a cap of 2 per doctor per month by default, and a **Request Deadline**.
- **Fairness carry-over across the Training Year** is optional per department. **Holiday equity** carries across years: a doctor who worked Eid al-Fitr last year is preferred off it this year.
- **Preferences** are Soft wishes: wanting a date, avoiding a date, or avoiding a weekday.

Home-call factors (220a, ruling V): `minRest`, `noQuickReturn` and all three run-end recovery classes accept a department-set factor in [0, 1]. When either Call is home, required rest hours are multiplied by that factor; each break remains one integer unit, and Hard remains a prohibition. Zero removes those thresholds, while overlap and Post-call protection stay full. Weekly and rolling hours factors scale only home Call hours through one per-date helper, composing with 218a's full Session hours. Absent factors mean 1 and preserve every default result/LP byte. Call Gap, run caps, occupied dates, maximum shift length, staffing and fairness measures stay unchanged. The five Rules-step fields omit full/cleared defaults and refuse invalid edits. Factors are editable policy, not compliance claims. Under 222a R4, long-shift and working-day recovery follows only a run reaching max; nights still owe recovery after any run. The shared recovery predicate applies either-side home scaling to all three classes (N5). The two new recovery factors are engine fields; the five existing Rules inputs are unchanged.

## 5. Engine ([ADR 0001](adr/0001-optimiser-engine-with-rule-tiers.md))

- An optimiser (HiGHS, running in the browser) with this order of priority:
  1. Fill as many requested places as possible in every running Slot.
  2. Break as few Strict rules as possible.
  3. Do the best it can on the Soft rules.
- **Explanations.** Every broken rule and every empty Slot gets a plain-language reason, including the other candidates and what blocked them. For an empty or partially staffed Slot, the engine can also say "what would it take" to fully staff it, reporting any increased shortfall elsewhere.
- **Pinned Calls** and **regenerating part of the month** are supported.
- The same rule definitions check hand-edited Rotas, so the generator and the validator can never disagree.

## 6. Monthly workflow

1. Day-off Requests close at the Request Deadline.
2. The engine generates a first **Draft**.
3. The Scheduler reviews and edits it in the app, with live rule checks. There is no approval step inside the app.
4. The Scheduler publishes it, making it a **Published Rota**.
5. Later changes become numbered **Revisions** ("1st revise", dated), each listing what changed and whom it affects.

- **Swaps and Find cover** are available after publishing. Fairness counts the Calls actually worked.
- A **Due Date** banner counts down to publishing.

## 7. Outputs and data

- **Outputs:**
  - A PDF in the department's own layout, with a contact list, the unit table, a customisable signature section (names and titles) and the revision label.
  - An editable Excel file. It is export only; changes are made in the app.
  - A read-only rota page file to send on WhatsApp.
  - Calendar links and online share links wait for the online version.
- **Data:**
  - Stored on this computer only.
  - Autosave.
  - An automatic backup file on every publish.
  - Manual export and import of backups.
  - The header shows when the last backup was taken.

## 8. How we will know it works

- **Comparison with real rotas.** Import the first department's real April to June 2026 rotas (owner's machine only; names only, no phone numbers in test data; counts only in reports), generate those months, and compare them side by side with the real rotas. Compare:
  - OR and Post-call breaks.
  - Call Gaps.
  - Calls per doctor, weekend Calls and the Ward/ER split.
- **Missing data:** the product owner will supply each consultant's OR and OPD days. Placeholders are used until then.

## 9. Engine behaviour settled during the build

These came up while testing against the first department's real rotas. The first item needs a decision from the product owner. The rest are the engine's defaults, and each can be changed in the Preset or the Slot settings.

- **Post-call on the Academic Day cannot be avoided.** Whoever covers the night before is Post-call on the Academic Day, and every resident is released for it, so as a Strict rule it would be broken every week. It is a separate rule ("Post-call on the Academic Day") from "on call during the Academic Day session". **Decided 2026-09-28: Soft by default in the Saudi Preset.** Being on call during the session stays Strict. With this, the engine's April to June Rotas for the first department have no Strict breaks at all.
- **A Weekend Block is one stretch.** Its back-to-back days are not checked against each other for the Call Gap, minimum rest or spacing. Without this, a Weekend Block could never happen under a 3-day Call Gap.
- **Night Float nights** are not held to OR Days or clinic rules, because night floaters do no day work (Slot option `releasedFromDayWork`, on by default). They do not count toward the Call Gap, the monthly Call limits or fairness totals (Slot option `countsAsCall`, off by default for Night Float). The Academic Day rules still apply to them.
- **Weekend fairness counts weekends worked**, not weekend days.
- **Fair shares are bands.** A share of 7.5 Calls means 7 or 8 are equally fair. A doctor's share follows the days they can work and shrinks with a lower personal Call limit. Doctors who can fill no Slot are left out.
- **Each Grade's fair total comes from the Slots it is first choice for.** A Grade filling in as a fallback therefore does not raise the "fair" load for its own members.
- **Spreading Calls out** is a Soft preference added by the engine: Calls 4 or more days apart are preferred over the 3-day minimum. It was not discussed and can be switched off.
- **There is no Academic Day session on a Holiday.**
- **Nights outside the month with no record count as unknown, not empty.** If March's rota was never entered, a Night Float Block running from March into April is not reported as split.
- **Performance** (Node on an Apple M4):
  - A real first-department month is generated and proven best in about 2.5 s.
  - A 60-doctor, 8-Slot department takes about 4 s.
  - Each stage stops at 20 s and returns the best Rota found so far, marked `time-limit`.

## 10. Decided later, not now

- **The Apple app on Mac.** The recommended approach is to run the iPad app on Apple-silicon Macs.
- **Doctor sign-in.** Optional and read-only; it comes with the online version.
- **Online features:** calendar links, online share links, a swap marketplace and push notifications.
- **Arabic.**
- **Payments.**

## Shift codes and person-major rotas (217a core contract)

A Slot may carry a department-defined, trimmed code of 1-4 letters or digits. Codes are unique within the department after case-folding and conversion of both Arabic digit families. They carry no duty, cover, rest, limits or fairness meaning. A missing code stays absent; there is no built-in D/E/N convention.

`want-slot` is a month-wide wish for at least one Call in a particular Slot, priced once when unmet. `avoid-slot` prices every Call in that Slot. Both use the existing Preferences strength and weight; Off or absent requests are inert. Date-specific Slot requests remain deferred.

The pure second import codec reads person × date grids, retaining tokens, coordinates, Grade hints, merged names, totals warnings and spill data for review. Meaning is never inferred, including SL and OFF. Blank meaning is unknown until reviewed for that file. Spaced ` / ` and newlines split tokens; plus and comma delimiters need explicit review confirmation, and `D/N` remains one token (ruling T). Remembered mappings belong on DepartmentRecord, never engine Department; that app field and persistence migration land in 217b.

The pure codes export model is phone-free, person-major and uses latest published Calls or the Draft. It carries calendar columns, department codes (or the Slot's own name when absent), a code-to-Slot legend with hours and weekly pattern, title, an injected generated-at instant, and explicit same-person/date conflicts. The existing date-major name-grid import and exports stay unchanged. The reviewed wizard, staged apply, re-import diff surface, three codes renderers, Preset codes and coordinated next-free schema bump are 217b, not shipped by 217a. No write happens in these codecs or model builders.

## Shift setup and compatibility (216b)

Web and Apple expose optional Call Gap and night-run-cap overrides through the shared Slot form. The looser of the two Slots' effective gaps governs a counting pair; the night override narrows only runs confined to that Slot. Parent Off disables the override. Clearing an override restores inheritance; long-shift and working-day caps remain global.

Emergency (three 8-hour shifts) and Medicine (two 12-hour shifts) are editable starting Presets, not compliance standards or certifications. They seed Slots with the documented hours, Generic's weekend and eight Off shift rules; the department sets its values. Reapplying a Preset never replaces Slots/history.

Schema 4 is coordinated across web and Apple. Migration 3→4 validates present shift-rule objects and Slot overrides, inserts no defaults, preserves unknown data, and refuses malformed values without writing. Missing shift rules retain their tolerant Off semantics. Schema-3 readers reject schema-4 documents/backups; the future fixture is schema 5, reserved for the parallel 230a builder.

### Repeating cycles (219a engine contract; 219b configuration)

A Slot may use an anchored on/off cycle instead of Night Float. Whole positive day counts must tile into whole lines: 7-on/7-off and Q3/Q4/Q6 work; a 4-on/3-off single-Slot template is refused. Weekday gaps omit shifts without moving the calendar grid. A cycle does not restart on the first of a month. Configured doctor Start lines are Hard pins; unlined doctors can cover any line.

Cycle Block and Cycle rest default to Strict; Cycle rhythm defaults to Soft. Block membership applies per doctor in staffing-count teams. Every doctor who worked a segment gets its following off days free of Calls anywhere; same-line holder sets are compared across repetitions. A replacement changes two membership units. Cover can demand Strict breaks; Hard rules can leave places empty. Supplied history preserves boundary membership, rest and rhythm, with a guarded lookback of at least the period length or 42 days. Missing history is unknown. Enabled run caps, hours and recovery continue to apply, and setup names conflicts instead of adding exemptions.

Optional block fairness collapses total only, including history and boundary-crossing blocks; FTE still scales availability shares. Weekend, holiday, by-Slot counts, Call limits and hours keep their existing meaning. Opening Balances are not reinterpreted as blocks. With no cycle configured, results, validation and LP bytes retain the frozen pre-219 path. This engine checkpoint adds no UI or schema migration.


### Fairness measures (221a engine; 221b configuration and display)

Departments can price nights, late finishes, home Calls, backup/escalation Calls and exact Slot burden classes separately. All new prices default to absent/zero. Counts derive from existing Call Hours and 220 identities; a class tag is accounting only. Late finishes require a department `HH:MM` threshold and compare the end clock inclusively. Each positive price uses a floor/ceil band around its own nonnegative fair share; unpriced classes still record counts.

The new measures use eligible exposure: active dates with an eligible running counting Slot, excluding Leave, approved Day-off Requests, Holidays, blocked weekdays and incompatible cycle phases. Exposure composes with the established Call-limit reduction and FTE factor. Equal exposure at fractions 1 / 1 / 0.5 across ten nights gives Doctor A / Doctor B / Doctor C targets 4 / 4 / 2. Legacy total/holiday/default weekend denominators stay unchanged. Available days, contractual FTE and per-measure exposure are distinct values for the later display.

Weekend fairness selects episodes (default), distinct weekend days or full Call Hours on weekend dates. Episode counting retains the first-worked-month invariant. Days/hours count in their actual month; hours exclude home/pay factors and handover additions. Only one weekend unit is priced at a time. Cycle block fairness collapses total alone.

Carry-over extends to every new measure/class in the current Training Year and Grade. Optional Opening Balance fields tolerate absence and reconcile per field as the larger of entered totals and history through the cut-off, then add later Calls. Named Holiday history adds no priced credit (Q1); existing year-on-year Holiday equity stays intact.

Legacy outputs remain byte-identical when 221 keys are absent. F5 defines configuration by key presence, including explicit zero, an explicit weekend unit, threshold, Slot class or extended Opening Balance field; 220 identities alone do not activate extended rows. This engine checkpoint changes no schema or interface. The coordinated schema/configuration/display rollout belongs to 221b.
