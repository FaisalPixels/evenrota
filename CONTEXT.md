# Rota

Monthly on-call scheduling for hospital departments: who from each grade is on call on each date, respecting operating days, clinics and duty-hour rules.

## Organisation

**Department**:
A clinical department that owns its rotas, people and rules, e.g. General Surgery at Example General Hospital (invented).
_Avoid_: Specialty, service

**Unit**:
A group of consultants within a department and the residents attached to them, e.g. Unit 1 or Breast. Departments may call these Teams or Subspecialties.
_Avoid_: Team, Firm

## People

**Doctor**:
Anyone who can hold a Call, whether or not they have an account.
_Avoid_: Staff, user, member

**Scheduler**:
A person who builds and edits a department's Rotas.
_Avoid_: Admin, chief, coordinator

**Grade**:
A doctor's level for on-call purposes, defined by each department, e.g. Consultant, Assistant Consultant, Senior Resident, Junior Resident.
_Avoid_: Rank, level, role

**Resident**:
A doctor in training, holding a resident Grade such as Junior Resident or Senior Resident.
_Avoid_: Trainee

**Training Level**:
A resident's year of training, e.g. R1 to R5, tracked separately from Grade.
_Avoid_: PGY, year

**Attachment**:
A resident's assignment to one consultant for a period, usually a month or a quarter. The resident inherits that consultant's OR Days and OPD Sessions.
_Avoid_: Rotation

**Exception**:
A per-doctor change to the department's rules, e.g. a lower maximum number of Calls or Slots the doctor never fills.
_Avoid_: Override

**Contracted fraction (FTE)**:
How much of a full-time post a doctor holds, e.g. 0.6. Absent means full-time (1). It scales the doctor's fair share of the work, never the department's demand. Full-time is not a number here: it is the department's Session hours and Call Hours.
_Avoid_: Contracted hours, part-time percentage

## Calendar

**OR Day**:
A date on which a consultant has an operating list.
_Avoid_: OT day, theatre day

**OPD Session**:
A consultant's outpatient clinic on a given date, held either in the morning or in the afternoon.
_Avoid_: OBD, clinic

**Academic Day**:
A weekly session during which residents are released from clinical duties for teaching.
_Avoid_: Teaching day, half-day

**Holiday**:
A named period the department treats as a public holiday when sharing out Calls fairly, e.g. Eid al-Fitr. Its dates change each year but its name stays the same, so it can be compared across years.
_Avoid_: Vacation

**Leave**:
A period a doctor is away and cannot be on call, such as annual, Eid, conference, emergency, sick or maternity leave.
_Avoid_: Vacation, holiday

**Leave Balance**:
How much of each Leave type a resident has left in the Training Year, under the department's Preset.

**Day-off Request**:
A doctor's request not to be on call on a specific date without taking Leave. It binds only once a Scheduler approves it.
_Avoid_: Off request, no-call request

**Request Deadline**:
The date after which Day-off Requests for a Rota are closed.

**Preference**:
A doctor's soft wish about their Calls, e.g. wanting a particular date or preferring weekdays.
_Avoid_: Request, wish

**Due Date**:
The date by which a Rota must be published.

**Rota**:
A department's schedule of On-call Teams for one calendar month.
_Avoid_: Roster, schedule

**Draft**:
A Rota that only Schedulers can see, while it is being built or reviewed.

**Published Rota**:
A Rota that has been shared with its doctors.
_Avoid_: Final rota, released rota

**Revision**:
A numbered, dated change to a Published Rota, e.g. "1st revise", listing what changed and whom it affects.
_Avoid_: Version, amendment

**Opening Balance**:
The Calls a department brings in when it starts using the app partway through the year: the last days of the previous month's Rota and, if known, each doctor's totals so far.
_Avoid_: Carry-in, starting history

**Training Year**:
A twelve-month period chosen by the department, across which fairness may optionally carry over from one Rota to the next.
_Avoid_: Academic year

## On call

**Call**:
One person covering one Slot on one date.
_Avoid_: Shift, duty

**Slot**:
A department-defined part of the On-call Team, e.g. Senior, Junior Ward or Junior ER. Each Slot names the Grades allowed to fill it, in order of preference, and requests a positive number of distinct doctors per running date. The default is one. Weekday, weekend and Holiday staffing counts are independent of Call Hours; a Holiday inherits its Holiday count, then weekend count, then weekday count, even on a weekday. Zero is refused; use the weekdays a Slot runs to turn it off.
_Avoid_: Role, position, column

**Block**:
A run of consecutive dates in one Slot held by the same person or the same set of doctors. Membership changes cost one mismatch per doctor; varying staffing counts can therefore require breaks or shortages.
_Avoid_: Stretch, run

**Balance Group**:
Slots whose Calls are shared evenly within each doctor's own total, e.g. Junior Ward and Junior ER.

**Weekend Block**:
A Block covering every weekend day of one weekend, preferred but never required.

**Night Float**:
A Slot filled in Blocks of consecutive nights, with rest days after each Block and no other Calls during it.
_Avoid_: Night shift rotation

**Call Hours**:
When a Slot's Call starts and how long it lasts, e.g. 24 hours from 07:00 or 10 hours from 21:00.
_Avoid_: Shift pattern, duty hours

**Pinned Call**:
A Call placed by the Scheduler that generation never changes.
_Avoid_: Locked call, fixed call

**Swap**:
Two doctors exchanging Calls after the Rota has been shared.
_Avoid_: Trade, exchange

**On-call Team**:
Everyone holding a Call on a given date, with each Slot requesting its configured number of distinct doctors. Every doctor holds an individual Call; one person still has at most one Call per date.
_Avoid_: Team, crew

**Post-call Day**:
The date on which a person's overnight Call ends. A Call that ends on the day it starts, such as a 10-hour day shift, has none.

**Call Gap**:
The number of days from one Call to the same person's next Call. A gap of 3 means a Call on Sunday allows the next Call on Wednesday.
_Avoid_: Rest gap, spacing

## Rules

**Rule Strength**:
How firmly the engine obeys a rule. A **Hard** rule is never broken. A **Strict** rule is broken only when the Slot would otherwise be empty. A **Soft** rule is weighed against fairness.
_Avoid_: Severity, priority

**Run**:
Consecutive start dates with a Call of the relevant kind, across Slots. A run ends when the doctor has no class-member Call on the next date. Night recovery starts after its last night, even in a run of one. Optional long-shift and working-day recovery starts only after a run reaching the configured maximum; supplied history counts.

**Long Shift**:
A Call strictly longer than the configured long-shift hours threshold. It is derived from Call Hours, not a stored shift code.

**Quick Return**:
Too little rest from an overnight Call to a later non-overnight Call. The directional rule leaves day-to-night and night-to-night pairs to the other rest rules.

**Post-call off**:
A configurable ban on other Calls on the Post-call Day. It is a rule, not Leave or an empty date. A free day for the day-off windows has neither a Call nor recovery from the preceding night.

**Shift-duty settings**:
Eight optional rules default to Off, also when absent in an older stored department. The rule values are the department's to set; they are not a compliance standard. A per-Slot Call Gap uses the looser effective gap of the two counting Slots, and removing the override restores the global.

**Session hours**:
How long each kind of day-work session lasts — the OR Day, the OPD morning and afternoon, the Academic Day — as one number per kind for the whole department. A session kind with no length contributes 0 duty hours; there is no hidden default. Sessions do not accrue on Leave, an approved Day-off Request or a Holiday: hours that were not worked never count.

**Duty hours**:
A doctor's Call hours plus their accrued Session hours on the same dates. The average-hours-per-week rule and the rolling-hours rule both measure this total; the limit arithmetic itself is unchanged.
_Avoid_: Working time, workload units

**Rule Pack**:
A versioned, cited set of settings based on a scoped source. Applying a pack changes only confirmed rule parameters, never weights or other department data. It is explicit and editable, not automatic or a certification. Unconfirmed, conditional and not-modelled provisions remain visible in the preview. Pack-data versions and effective dates are distinct from the source edition. The engine supplies four packs (EU WTD, England TCS, ACGME general and its EM overlay); selection and provenance persistence belong to 222b.
_Avoid_: Compliance pack, legal approval, universal Saudi rules

**Provision**:
One cited source statement in a Rule Pack. It either maps to named rule parameters or explains why it is not modelled. Notes describe approximations; unconfirmed numbers and conditional exceptions are excluded from application.

**Pack Provenance**:
The record of which exact pack version was explicitly applied, including an overlay's base and later manual changes. Plan 222b will persist it after preview and confirmation. Plan 222a only supplies data and pure operations; it writes no provenance or department schema field.

**Fair Share**:
A doctor's portion of their Grade's counted work, proportional to exposure, contracted fraction and any reduced Call limit. The legacy measures keep their established availability denominators; each new measure uses its own eligible exposure.
_Avoid_: Quota, target

**Preset**:
A named starting set of rule values, e.g. Saudi (SCFHS), that a department picks and then edits.
_Avoid_: Template, profile, ruleset

## Shift code and per-Slot Preferences (217a)

**Shift code:** an optional, department-defined identity on a Slot, trimmed and 1-4 letters/digits. Case and both Arabic digit families are normalised only when comparing codes. Stored/display spelling is preserved. The code has no scheduling semantics and is absent on old Slots.

**Want-Slot Preference:** a month-wide wish for at least one Call in a Slot; one shortage unit when unmet, scaled by the request weight and Preferences rule weight. History and Calls in another Slot do not meet it. **Avoid-Slot Preference:** prices each Call in that Slot. Off disables both. These add no rule ids or fairness measures.

**Person-grid codes import:** a separate person × date codec which proposes header/person columns and retains every token with source coordinates for Scheduler review. Blank means unknown until the convention is reviewed per file. SL, OFF and all other tokens have no default meaning. Spaced slash/newline transport is shared with the 215b list-codec grammar; plus/comma splitting requires explicit confirmation. Same-person/date multi-Slot Calls remain conflicts, never automatically reconciled.

**Codes export model:** phone-free person rows and date columns, with department-defined code legend, Call Hours, weekly pattern, month title and caller-supplied generated-at. It is a pure data artifact in 217a; wizard controls, apply and renderers are 217b. Remembered conventions belong on DepartmentRecord, outside the engine, and the schema number is allocated when 217b begins (ruling S).

216b exposes the engine's per-Slot Call Gap/night overrides in both apps, adds Emergency 3×8 h and Medicine 2×12 h editable starting Presets (no compliance claim), and coordinates schema 4 with a validation-only 3→4 migration. Apple's Rules editor now covers all eight shift rules, including Free-day window mode. Enforcement and edits remain in TypeScript.

**Cycle**: One Slot's anchored repeating on/off template. It does not restart on the first of a month. Night Float remains a separate option.

**On-segment**: The whole calendar interval during which one line holds the Slot; non-running weekdays contribute no Calls and never move its boundary.

**Line / Start line**: A line is a zero-based position in a cycle. A doctor's configured Start line is a Hard eligibility pin; doctors without one can cover any line. Cycle Block holds membership, Cycle rest forbids all other Calls in the following off days, and Cycle rhythm prefers the same holder set in the next repetition.

**Block fairness**: An optional cycle unit for total fairness only: one unit per doctor per held on-segment, collapsed in history too and counted once across month boundaries. Weekend/holiday, by-Slot counts, hours and monthly limits remain Calls. FTE scales fair shares, not counts. Opening Balances are not converted to blocks.

## Call types (220a)

**Presence:** Whether the Slot requires in-house attendance or home availability. Absent means in-house. It does not change whether a Call occupies a date, creates a Post-call Day or counts toward fairness.

**Tier:** Primary, backup or escalation identity. Absent means primary. A backup or escalation Slot may name its primary Slot; it is independently covered, and Grade chains are chosen by the department.

**Home-call factor:** A department's fraction from 0 to 1 for one of the seven rest/hours rules, including all three run-recovery classes. Absent means full contribution. Either-side home presence reduces the required rest threshold, while each break still counts one unit. Hours factors scale home Call hours only; Session hours stay full.

**Call-back:** Actual work recorded during a Call's availability interval. `callBackHours` is data only in 220; it does not recalculate duty hours, rest or fairness. Its editor and display belong to 220b.


## Fairness measures (221a)

**Night:** A counting Call with a Post-call Day, derived from Call Hours.

**Late finish:** A counting Call ending at or after the department's clock-time threshold, including the end clock of an overnight Call. No threshold means no late-finish count.

**Burden class:** An exact Slot tag used to account for one burden independently, with its own optional Soft price. It changes no eligibility, cover or rest rule; unpriced classes are still counted.

**Eligible exposure:** The dates on which a Doctor could incur a particular new burden through a fillable, running counting Slot. Approved absence and Holidays accrue no exposure. Keep this visible separately from contractual FTE and available days. Equal exposure at FTE 1 / 1 / 0.5 over ten nights gives Doctor A / Doctor B / Doctor C targets 4 / 4 / 2.

**Weekend unit:** Episodes (distinct weekend runs, the default), days (distinct weekend start dates) or hours (full Call Hours on those dates). Only the selected unit is priced; home factors and pay do not change its counts.

The Opening Balance can include each new measure and exact burden class. For every field, history through its cut-off and the entered total reconcile as the larger of the two, then later Calls add. Counts are never scaled by FTE. Named Holiday history adds no new priced credit (Q1).
