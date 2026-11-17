/**
 * Setup edits as pure operations (plan 206w, DECISIONS §44). Every rule that
 * changes a department during setup lives here, so the web screens and the
 * Apple core run one implementation and write identical records: the same
 * values, the same omitted fields and the same key order.
 *
 * Each record operation takes `(record, input, deps)` and returns a new
 * DepartmentRecord; nothing is mutated. `deps` supplies new ids and today's
 * date, so callers (and tests) decide where those come from.
 */
import { applyRulePackSettings, presetById, rulePack, ruleSetting, callsForSlotDate, slotStaffingCount, contractedFractionProblem, sessionHoursProblem, weekendDaysProblem } from '@rota/engine';
import type { AcademicDay, Attachment, Call, Department, Doctor, Grade, HolidayWorked, ISODate, Id, MonthKey, OpeningTotals, Preset, RulePack, RuleSettings, SessionPattern, Slot, Weekday } from '@rota/engine';
import { cycleGrid, cycleProblem } from '../../../../../packages/engine/src/cycles';
import { monthDates } from '@rota/engine';
import { asciiDigits } from '../../import/names';
import { t } from '../../i18n';
import type { DepartmentRecord, UnitLabel } from '../../state/types';
import { departmentWithoutDoctor } from './departmentWithoutDoctor';
import { ALL_WEEKDAYS, unitLabel } from './labels';
import { lastDaysBefore, setHistoryForDates } from './openingBalance';
// apply.ts imports only types from this module, so this is no runtime cycle.
import { unitNameKey } from '../import-doctors/apply';

export interface OpDeps {
  /** A new, unique id (the web passes crypto.randomUUID). */
  newId(): string;
  /** Today on the Scheduler's own clock, as YYYY-MM-DD. */
  today(): ISODate;
}

/** Rewrites the department inside a record, keeping every other field. */
function withDepartment(record: DepartmentRecord, fn: (d: Department) => Department): DepartmentRecord {
  return { ...record, department: fn(record.department) };
}

// ── Department step ──────────────────────────────────────────────────────

export function presetFor(presetId: string): Preset {
  return presetById(presetId);
}

/** A new Grade's id is a slug of its name, unless that clashes, when a new id is used. */
export function newGradeId(name: string, existing: Grade[], deps: OpDeps): string {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!slug) return deps.newId();
  return existing.some((g) => g.id === slug) ? deps.newId() : slug;
}

/** The doctors, then the Slots, that use a Grade: a Grade in use cannot be removed. */
export function gradeUsers(dept: Department, gradeId: Id): string[] {
  const users = dept.doctors.filter((doc) => doc.gradeId === gradeId).map((doc) => doc.name);
  const slots = dept.slots.filter((slot) => slot.gradeIds.includes(gradeId)).map((slot) => slot.name);
  return [...users, ...slots];
}

export function setDepartmentName(record: DepartmentRecord, input: { name: string }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({ ...d, name: input.name }));
}

export function setWeekendDays(record: DepartmentRecord, input: { weekendDays: Weekday[] }, _deps: OpDeps): DepartmentRecord {
  if (weekendDaysProblem(input.weekendDays)) throw new Error(t('setup.department.weekendDays.error'));
  return withDepartment(record, (d) => ({ ...d, weekendDays: input.weekendDays }));
}

/**
 * The department's late-finish clock threshold (plan 221). Empty removes
 * the key (the late-finish weight then prices nothing); anything else must
 * be a real HH:MM time, and a malformed draft is refused with no write.
 */
export function setLateFinishAfter(record: DepartmentRecord, input: { value: string | undefined }, _deps: OpDeps): DepartmentRecord {
  const value = input.value?.trim();
  if (value === undefined || value === '') {
    const { lateFinishAfter, ...rest } = record.department;
    return lateFinishAfter === undefined ? record : withDepartment(record, () => rest);
  }
  if (!validTime(value)) return record;
  return withDepartment(record, (d) => ({ ...d, lateFinishAfter: value }));
}

/**
 * One burden-class weight (plan 221, Q3): the class's Soft-stage price. A
 * blank name is refused; `value: undefined` removes the class, and an emptied
 * map removes the key, so a default department's JSON stays byte-identical.
 * Both platforms edit through this one operation, so the stored key order is
 * the same everywhere: stored order first, a new class appended.
 */
export function setBurdenWeight(record: DepartmentRecord, input: { name: string; value: number | undefined }, _deps: OpDeps): DepartmentRecord {
  const name = input.name.trim();
  if (!name) return record;
  const weights = record.department.rules.fairness.burdenWeights;
  if (input.value === undefined) {
    if (weights === undefined || !(name in weights)) return record;
    const rest = Object.fromEntries(Object.entries(weights).filter(([key]) => key !== name));
    return setRule(record, { id: 'fairness', value: fairnessWithBurden(record, rest) }, _deps);
  }
  if (!Number.isFinite(input.value) || input.value < 0) return record;
  return setRule(record, { id: 'fairness', value: fairnessWithBurden(record, { ...(weights ?? {}), [name]: input.value }) }, _deps);
}

/** The fairness settings with `burdenWeights` replaced; an empty map omits the key. */
function fairnessWithBurden(record: DepartmentRecord, weights: Record<string, number>): RuleSettings['fairness'] {
  const fairness = ruleSetting(record.department.rules, 'fairness');
  const next: RuleSettings['fairness'] = { ...fairness, burdenWeights: Object.keys(weights).length ? weights : undefined };
  if (next.burdenWeights === undefined) delete next.burdenWeights;
  return next;
}

/** Accepts either Arabic digit family and decimal separator. */
export function dutyNumber(raw: string): number {
  const decimal = asciiDigits(raw.trim()).replace(/\u066b/g, '.');
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(decimal) ? Number(decimal) : NaN;
}

export type SessionHoursKey = keyof NonNullable<Department['sessionHours']>;

export function sessionHoursInputProblem(raw: string): string | undefined {
  return raw.trim() === '' ? undefined : sessionHoursProblem(dutyNumber(raw));
}

/** Invalid drafts leave the whole record untouched. Zero/blank removes the optional key. */
export function setSessionHours(record: DepartmentRecord, input: { key: SessionHoursKey; raw: string }, _deps: OpDeps): DepartmentRecord {
  if (sessionHoursInputProblem(input.raw)) return record;
  const value = input.raw.trim() === '' ? 0 : dutyNumber(input.raw);
  const sessionHours = { ...record.department.sessionHours };
  if (value === 0) delete sessionHours[input.key];
  else sessionHours[input.key] = value;
  return withDepartment(record, (d) => {
    const next = { ...d };
    if (Object.keys(sessionHours).length) next.sessionHours = sessionHours;
    else delete next.sessionHours;
    return next;
  });
}

export function setTrainingYearStartMonth(record: DepartmentRecord, input: { month: number }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({ ...d, trainingYearStartMonth: input.month }));
}

export function setUnitLabel(record: DepartmentRecord, input: { unitLabel: UnitLabel }, _deps: OpDeps): DepartmentRecord {
  return { ...record, unitLabel: input.unitLabel };
}

/** Adds a non-resident Grade named `name` (trimmed); a blank name changes nothing. */
export function addGrade(record: DepartmentRecord, input: { name: string }, deps: OpDeps): DepartmentRecord {
  const name = input.name.trim();
  if (!name) return record;
  return withDepartment(record, (d) => ({ ...d, grades: [...d.grades, { id: newGradeId(name, d.grades, deps), name, isResident: false }] }));
}

export function renameGrade(record: DepartmentRecord, input: { gradeId: Id; name: string }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({
    ...d,
    grades: d.grades.map((g) => (g.id === input.gradeId ? { ...g, name: input.name } : g)),
  }));
}

export function setGradeResident(record: DepartmentRecord, input: { gradeId: Id; isResident: boolean }, _deps: OpDeps): DepartmentRecord {
  const { isResident } = input;
  return withDepartment(record, (d) => ({
    ...d,
    grades: d.grades.map((g) => (g.id === input.gradeId ? { ...g, isResident } : g)),
  }));
}

/** Removes a Grade nobody uses; a Grade still used by a doctor or Slot stays. */
export function removeGrade(record: DepartmentRecord, input: { gradeId: Id }, _deps: OpDeps): DepartmentRecord {
  if (gradeUsers(record.department, input.gradeId).length > 0) return record;
  return withDepartment(record, (d) => ({ ...d, grades: d.grades.filter((g) => g.id !== input.gradeId) }));
}

/** Re-apply Preset: Grades, rules, weekend and Academic Day go back to the Preset's. */
export function reapplyPreset(record: DepartmentRecord, _input: Record<string, never>, _deps: OpDeps): DepartmentRecord {
  const preset = presetFor(record.presetId);
  const next = withDepartment(record, (d) => ({
    ...d,
    grades: preset.grades,
    rules: preset.rules,
    weekendDays: preset.weekendDays,
    academicDay: preset.academicDay,
  }));
  // The rules are the Preset's again, no longer the pack's.
  return withoutRulePack(next);
}

/** Drops pack provenance: the department's values are no longer the pack's. A pack-free record is returned as is. */
function withoutRulePack(record: DepartmentRecord): DepartmentRecord {
  if (record.rulePack === undefined) return record;
  const cleared = { ...record };
  delete cleared.rulePack;
  return cleared;
}

// ── Units, consultants and residents ─────────────────────────────────────

/** Adds a Unit named after the department's unit word, with the lowest free number: "Unit 3". */
export function addUnit(record: DepartmentRecord, _input: Record<string, never>, deps: OpDeps): DepartmentRecord {
  const unitWord = unitLabel(record);
  // The lowest "Unit N" not taken, by the §46 name key, so a deletion's
  // number is reused instead of repeated (plan 206y step 7).
  const taken = new Set(record.department.units.map((u) => unitNameKey(u.name)));
  let n = 1;
  while (taken.has(unitNameKey(`${unitWord} ${n}`))) n++;
  return withDepartment(record, (d) => ({ ...d, units: [...d.units, { id: deps.newId(), name: `${unitWord} ${n}` }] }));
}

export function renameUnit(record: DepartmentRecord, input: { unitId: Id; name: string }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => ({ ...d, units: d.units.map((u) => (u.id === input.unitId ? { ...u, name: input.name } : u)) }));
}

/** Removes a Unit; its doctors keep their place but lose the Unit. */
export function removeUnit(record: DepartmentRecord, input: { unitId: Id }, _deps: OpDeps): DepartmentRecord {
  const { unitId } = input;
  return withDepartment(record, (d) => ({
    ...d,
    units: d.units.filter((u) => u.id !== unitId),
    doctors: d.doctors.map((doc) => (doc.unitId === unitId ? { ...doc, unitId: undefined } : doc)),
  }));
}

/** Replaces the doctor with the same id, or appends a new one. */
export function upsertDoctor(record: DepartmentRecord, input: { doctor: Doctor }, _deps: OpDeps): DepartmentRecord {
  const { doctor } = input;
  return withDepartment(record, (d) => ({
    ...d,
    doctors: d.doctors.some((doc) => doc.id === doctor.id) ? d.doctors.map((doc) => (doc.id === doctor.id ? doctor : doc)) : [...d.doctors, doctor],
  }));
}

/** upsertDoctor for a resident, whose Attachments are replaced by `attachments`. */
export function upsertResident(record: DepartmentRecord, input: { doctor: Doctor; attachments: Attachment[] }, _deps: OpDeps): DepartmentRecord {
  const { doctor, attachments } = input;
  return withDepartment(record, (d) => ({
    ...d,
    doctors: d.doctors.some((doc) => doc.id === doctor.id) ? d.doctors.map((doc) => (doc.id === doctor.id ? doctor : doc)) : [...d.doctors, doctor],
    attachments: [...d.attachments.filter((a) => a.residentId !== doctor.id), ...attachments],
  }));
}

/** Deletes a doctor with their Attachments and Academic Day list entries (departmentWithoutDoctor). */
export function deleteDoctor(record: DepartmentRecord, input: { doctorId: Id }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => departmentWithoutDoctor(d, input.doctorId));
}

/** The resident's Attachment covering `today`, else their earliest, else nothing. */
export function currentAttachment(dept: Department, residentId: Id, today: ISODate): Attachment | undefined {
  const own = dept.attachments.filter((a) => a.residentId === residentId);
  return own.find((a) => a.from <= today && today <= a.to) ?? [...own].sort((a, b) => (a.from < b.from ? -1 : 1))[0];
}

/** Every session list the doctor form edits, empty lists included. */
export type SessionDraft = Required<Pick<SessionPattern, 'orWeekdays' | 'orDates' | 'orCancelled' | 'clinics' | 'clinicDates' | 'clinicCancelled'>>;

/** The doctor form's fields as typed: strings for inputs, '' for blank. */
export interface DoctorFormInput {
  /** The doctor being edited, or null for a new one. */
  initial: Doctor | null;
  /** Residents carry a Training Level and Attachments. */
  resident: boolean;
  name: string;
  gradeId: string;
  unitId: string;
  phone: string;
  activeFrom: string;
  activeTo: string;
  trainingLevel: string;
  /** Omitted draft preserves the initial value; an enabled blank is refused. */
  contractedFraction?: string;
  sessions: SessionDraft;
  maxCalls: string;
  maxWeekends: string;
  blockedWeekdays: Weekday[];
  excludedSlotIds: string[];
  attachments: { consultantId: string; from: string; to: string }[];
}

export type DoctorFormResult =
  | { ok: true; doctor: Doctor; attachments: Attachment[] }
  | { ok: false; error: 'nameRequired' | 'gradeRequired' | 'fte' };

/**
 * The doctor form's save: trims text, writes undefined for blank fields (so
 * JSON omits them), keeps sessions and the Exception only when non-empty,
 * a Training Level for residents only, and complete Attachments only.
 */
export function doctorFromForm(input: DoctorFormInput, deps: OpDeps): DoctorFormResult {
  const { initial, resident, sessions } = input;
  if (!input.name.trim()) return { ok: false, error: 'nameRequired' };
  if (!input.gradeId) return { ok: false, error: 'gradeRequired' };

  const fraction = input.contractedFraction === undefined ? initial?.contractedFraction : dutyNumber(input.contractedFraction);
  if (input.contractedFraction !== undefined && (!input.contractedFraction.trim() || contractedFractionProblem(fraction))) {
    return { ok: false, error: 'fte' };
  }

  const cleanSessions: SessionPattern = {};
  if (sessions.orWeekdays.length) cleanSessions.orWeekdays = sessions.orWeekdays;
  if (sessions.orDates.length) cleanSessions.orDates = sessions.orDates;
  if (sessions.orCancelled.length) cleanSessions.orCancelled = sessions.orCancelled;
  if (sessions.clinics.length) cleanSessions.clinics = sessions.clinics;
  if (sessions.clinicDates.length) cleanSessions.clinicDates = sessions.clinicDates;
  if (sessions.clinicCancelled.length) cleanSessions.clinicCancelled = sessions.clinicCancelled;

  const exception: Doctor['exception'] = {};
  if (input.maxCalls) exception.maxCallsPerMonth = Number(input.maxCalls);
  if (input.maxWeekends) exception.maxWeekendsPerMonth = Number(input.maxWeekends);
  if (input.blockedWeekdays.length) exception.blockedWeekdays = input.blockedWeekdays;
  if (input.excludedSlotIds.length) exception.excludedSlotIds = input.excludedSlotIds;

  const doctor: Doctor = {
    ...(initial ?? { id: deps.newId() }),
    name: input.name.trim(),
    gradeId: input.gradeId,
    unitId: input.unitId || undefined,
    phone: input.phone.trim() || undefined,
    activeFrom: input.activeFrom || undefined,
    activeTo: input.activeTo || undefined,
    ...(resident
      ? input.trainingLevel
        ? { trainingLevel: Number(input.trainingLevel) }
        : { trainingLevel: undefined }
      : // A doctor saved as a non-resident drops the Training Level they had
        // as a resident: undefined leaves the JSON (plan 206y step 5). A
        // non-resident who never had the key does not gain it.
        initial?.trainingLevel !== undefined
        ? { trainingLevel: undefined }
        : {}),
    // Written unconditionally so emptied sessions/exception override the initial spread.
    sessions: Object.keys(cleanSessions).length ? cleanSessions : undefined,
    exception: Object.keys(exception).length ? exception : undefined,
  };

  if (input.contractedFraction !== undefined) {
    if (fraction === 1) delete doctor.contractedFraction;
    else doctor.contractedFraction = fraction;
  }

  const attachments: Attachment[] = resident
    ? input.attachments
        .filter((a) => a.consultantId && a.from && a.to)
        .map((a) => ({ residentId: initial?.id ?? doctor.id, consultantId: a.consultantId, from: a.from, to: a.to }))
    : [];
  return { ok: true, doctor, attachments };
}

// ── Slots ────────────────────────────────────────────────────────────────

export interface SlotTemplate {
  id: 'consultant' | 'senior' | 'junior-balanced' | 'night-float';
  name: string;
  make(grades: Grade[], deps: OpDeps): Slot[];
}

/**
 * Template Slots. Residents start at 16:00 on weekdays so they never overlap
 * a daytime Academic Day session. Hours are exact (plan 004 Step 2).
 */
export function templateSlots(): SlotTemplate[] {
  return [
    {
      id: 'consultant',
      name: t('setup.template.consultant'),
      make(grades, deps) {
        return [
          {
            id: deps.newId(),
            name: t('setup.template.consultantSlotName'),
            gradeIds: matchingGrades(grades, 'consultant'),
            hours: { weekday: { start: '07:00', hours: 24 } },
            weekendBlock: true,
          },
        ];
      },
    },
    {
      id: 'senior',
      name: t('setup.template.senior'),
      make(grades, deps) {
        return [
          {
            id: deps.newId(),
            name: t('setup.template.seniorSlotName'),
            gradeIds: matchingGrades(grades, 'senior'),
            hours: {
              weekday: { start: '16:00', hours: 15 },
              weekend: { start: '07:00', hours: 24 },
              holiday: { start: '07:00', hours: 24 },
            },
          },
        ];
      },
    },
    {
      id: 'junior-balanced',
      name: t('setup.template.juniorBalanced'),
      make(grades, deps) {
        const hours = {
          weekday: { start: '16:00', hours: 15 },
          weekend: { start: '07:00', hours: 24 },
          holiday: { start: '07:00', hours: 24 },
        };
        const gradeIds = matchingGrades(grades, 'junior');
        return [
          { id: deps.newId(), name: t('setup.template.juniorWardName'), gradeIds, hours, balanceGroup: 'junior' },
          { id: deps.newId(), name: t('setup.template.juniorErName'), gradeIds, hours, balanceGroup: 'junior' },
        ];
      },
    },
    {
      id: 'night-float',
      name: t('setup.template.nightFloat'),
      make(grades, deps) {
        return [
          {
            id: deps.newId(),
            name: t('setup.template.nightFloatName'),
            gradeIds: matchingGrades(grades, 'junior'),
            hours: { weekday: { start: '21:00', hours: 10 } },
            weekdays: [0, 1, 2, 3, 4],
            nightFloat: {},
          },
        ];
      },
    },
  ];
}

/**
 * The Grade whose name equals the key exactly (case-insensitive) wins;
 * otherwise the first Grade whose name starts with it. "Assistant
 * Consultant" therefore never matches the consultant template.
 */
export function matchingGrades(grades: Grade[], key: 'consultant' | 'senior' | 'junior'): string[] {
  const exact = grades.find((g) => g.name.toLowerCase() === key);
  if (exact) return [exact.id];
  const prefix = grades.find((g) => g.name.toLowerCase().startsWith(key));
  return prefix ? [prefix.id] : [];
}

/** Appends a template's Slots, matched to the department's Grades; an unknown template adds nothing. */
export function addTemplateSlots(record: DepartmentRecord, input: { templateId: SlotTemplate['id'] }, deps: OpDeps): DepartmentRecord {
  const template = templateSlots().find((tpl) => tpl.id === input.templateId);
  if (!template) return record;
  return withDepartment(record, (d) => ({ ...d, slots: [...d.slots, ...template.make(d.grades, deps)] }));
}

/** Swaps the Slot at `index` with its neighbour; past either end changes nothing. */
export function moveSlot(record: DepartmentRecord, input: { index: number; delta: -1 | 1 }, _deps: OpDeps): DepartmentRecord {
  return withDepartment(record, (d) => {
    const slots = [...d.slots];
    const target = input.index + input.delta;
    if (target < 0 || target >= slots.length) return d;
    [slots[input.index], slots[target]] = [slots[target]!, slots[input.index]!];
    return { ...d, slots };
  });
}

/** Replaces the Slot with the same id, or appends a new one. */
export function upsertSlot(record: DepartmentRecord, input: { slot: Slot }, _deps: OpDeps): DepartmentRecord {
  const { slot } = input;
  return withDepartment(record, (d) => ({
    ...d,
    slots: d.slots.some((s) => s.id === slot.id) ? d.slots.map((s) => (s.id === slot.id ? slot : s)) : [...d.slots, slot],
  }));
}

/**
 * Removes a Slot and cleans up after it (plan 206y step 4): the Slot goes,
 * every doctor's Exception "never fills" list loses it, and every month's
 * working Draft and Pins lose its Calls. Published `revisions` and the
 * Opening-Balance `history` are never rewritten — they are the record; the
 * readers tolerate their now-dangling Calls (ignored by the engine, "Removed
 * Slot" in the history views).
 */
export function removeSlot(record: DepartmentRecord, input: { slotId: Id }, _deps: OpDeps): DepartmentRecord {
  const id = input.slotId;
  const months = Object.fromEntries(
    Object.entries(record.months).map(([key, m]) => [
      key,
      { ...m, draft: m.draft.filter((call) => call.slotId !== id), pinned: m.pinned.filter((call) => call.slotId !== id) },
    ]),
  );
  return {
    ...withDepartment(record, (d) => ({
      ...d,
      slots: d.slots.filter((s) => s.id !== id),
      doctors: d.doctors.map((doc) =>
        doc.exception?.excludedSlotIds?.includes(id)
          ? { ...doc, exception: { ...doc.exception, excludedSlotIds: doc.exception.excludedSlotIds.filter((s) => s !== id) } }
          : doc,
      ),
    })),
    months,
  };
}

export interface HoursDraft {
  start: string;
  hours: string;
}

export interface CyclePhaseDraft { doctorId: string; line: string; }
export type CycleDraftProblem = 'anchor' | 'days' | 'tile' | 'phases' | 'unit' | 'conflict';

/** The Slot form's fields as typed: strings for inputs. */
export interface SlotFormInput {
  /** The Slot being edited, or null for a new one. */
  initial: Slot | null;
  /** The department's other Slots, for the unique-name check. */
  otherSlots: Slot[];
  name: string;
  /** Omitted preserves the stored code; false removes it. */
  codeEnabled?: boolean;
  code?: string;
  gradeIds: string[];
  weekdayHours: HoursDraft;
  weekendDifferent: boolean;
  weekendHours: HoursDraft;
  holidayDifferent: boolean;
  holidayHours: HoursDraft;
  runsOn: number[];
  balanceGroup: string;
  /** Omitted preserves the stored burden class; an empty draft removes it. */
  burdenClass?: string;
  weekendBlock: boolean;
  nightFloat: boolean;
  blockLength: string;
  restDaysBefore: string;
  restDaysAfter: string;
  releasedFromDayWork: boolean;
  countsAsCall: boolean;
  /** Call-type identity (plan 220b): omitted drafts preserve the stored keys; the defaults (in-house, primary, no link) omit them. */
  presence?: 'inHouse' | 'home';
  tier?: 'primary' | 'backup' | 'escalation';
  /** The primary Slot a backup or escalation Slot names; null removes the link. */
  primarySlotId?: string | null;
  /** Omitted drafts preserve stored overrides; disabled removes them. */
  callGapOverride?: boolean;
  callGapMinDays?: string;
  nightCapOverride?: boolean;
  maxConsecutiveNights?: string;
  inheritedCallGap?: number;
  inheritedNightCap?: number;
  weekdayCount?: string;
  weekendCountDifferent?: boolean;
  weekendCount?: string;
  holidayCountDifferent?: boolean;
  holidayCount?: string;
  /** Omitted enabled flag preserves an existing cycle; false removes it. Lines display one-based. */
  cycleEnabled?: boolean;
  cycleAnchorDate?: string;
  cycleOnDays?: string;
  cycleOffDays?: string;
  cyclePhases?: CyclePhaseDraft[];
  cycleFairnessUnit?: string;
  /** Required when editing phases; supplied by the department on both platforms. */
  doctorIds?: string[];
}

export type SlotFormResult =
  | { ok: true; slot: Slot }
  | { ok: false; error: 'nameRequired' | 'nameTaken' | 'gradesRequired' | 'code' | 'link' }
  | { ok: false; error: 'hours'; badHours: Record<'weekday' | 'weekend' | 'holiday', boolean> }
  | { ok: false; error: 'counts'; badCounts: Record<'weekday' | 'weekend' | 'holiday', boolean> }
  | { ok: false; error: 'rules-override'; badOverrides: { callGapMinDays: boolean; maxConsecutiveNights: boolean } }
  | { ok: false; error: 'cycle'; reason: CycleDraftProblem }
  | { ok: false; error: 'times'; badTimes: Record<'weekday' | 'weekend' | 'holiday', boolean> };

/** Counts parse in one place for web forms, import review and Apple. */
export function staffingFromForm(input: Pick<SlotFormInput, 'initial' | 'weekdayCount' | 'weekendCountDifferent' | 'weekendCount' | 'holidayCountDifferent' | 'holidayCount'>):
  { ok: true; count?: Slot['count'] } | { ok: false; error: 'counts'; badCounts: Record<'weekday' | 'weekend' | 'holiday', boolean> } {
  if (input.weekdayCount === undefined && input.weekendCountDifferent === undefined && input.holidayCountDifferent === undefined) return { ok: true, ...(input.initial?.count ? { count: input.initial.count } : {}) };
  const parse = (raw: string | undefined) => {
    const digits = asciiDigits(raw ?? '').trim();
    return /^\d+$/.test(digits) && Number.isSafeInteger(Number(digits)) && Number(digits) > 0 ? Number(digits) : undefined;
  };
  const weekday = parse(input.weekdayCount);
  const weekend = input.weekendCountDifferent ? parse(input.weekendCount) : undefined;
  const holiday = input.holidayCountDifferent ? parse(input.holidayCount) : undefined;
  const badCounts = { weekday: weekday === undefined, weekend: !!input.weekendCountDifferent && weekend === undefined, holiday: !!input.holidayCountDifferent && holiday === undefined };
  if (Object.values(badCounts).some(Boolean)) return { ok: false, error: 'counts', badCounts };
  const count = { weekday: weekday!, ...(weekend !== undefined ? { weekend } : {}), ...(holiday !== undefined ? { holiday } : {}) };
  return { ok: true, ...(Object.values(count).every(n => n === 1) ? {} : { count }) };
}

/** Validation and date arithmetic are shared by web and Apple, never guessed in Swift. */
export function cycleFromForm(input: Pick<SlotFormInput, 'initial' | 'nightFloat' | 'cycleEnabled' | 'cycleAnchorDate' | 'cycleOnDays' | 'cycleOffDays' | 'cyclePhases' | 'cycleFairnessUnit' | 'doctorIds'>):
  { ok: true; cycle?: Slot['cycle'] } | { ok: false; error: 'cycle'; reason: CycleDraftProblem } {
  const refuse = (reason: CycleDraftProblem) => ({ ok: false, error: 'cycle', reason } as const);
  if (input.cycleEnabled === false) return { ok: true };
  if (input.cycleEnabled === undefined) {
    if (input.initial?.cycle && input.nightFloat) return refuse('conflict');
    return { ok: true, ...(input.initial?.cycle ? { cycle: input.initial.cycle } : {}) };
  }
  if (input.nightFloat) return refuse('conflict');
  const whole = (raw: string | undefined) => {
    const digits = asciiDigits(raw ?? '').trim();
    return /^\d+$/.test(digits) && Number.isSafeInteger(Number(digits)) ? Number(digits) : NaN;
  };
  const onDays = whole(input.cycleOnDays), offDays = whole(input.cycleOffDays);
  const cycle: NonNullable<Slot['cycle']> = { anchorDate: asciiDigits(input.cycleAnchorDate ?? '').trim(), onDays, offDays };
  if (onDays < 1 || offDays < 1 || !Number.isFinite(onDays) || !Number.isFinite(offDays)) return refuse('days');
  if (!Number.isSafeInteger(onDays + offDays) || (onDays + offDays) % onDays !== 0) return refuse('tile');
  const phases = input.cyclePhases ?? [];
  if (phases.length) cycle.phases = phases.map(p => ({ doctorId: p.doctorId, line: whole(p.line) - 1 }));
  if (input.cycleFairnessUnit !== undefined && input.cycleFairnessUnit !== 'calls' && input.cycleFairnessUnit !== 'blocks') return refuse('unit');
  if (input.cycleFairnessUnit === 'blocks') cycle.fairnessUnit = 'blocks';
  const problem = cycleProblem(cycle, new Set(input.doctorIds ?? []));
  if (problem) return refuse(problem.startsWith('anchorDate') ? 'anchor' : 'phases');
  return { ok: true, cycle };
}

/** Preview the anchor's calendar month. Whole segments retain their cross-month edges. */
export function cyclePreview(input: Parameters<typeof cycleFromForm>[0]) {
  const result = cycleFromForm(input);
  if (!result.ok || !result.cycle) return [];
  const dates = monthDates(result.cycle.anchorDate.slice(0, 7));
  return cycleGrid(result.cycle, dates[0]!, dates.at(-1)!);
}

/** A start time as the engine reads it: HH:MM, 00–23 hours and 00–59 minutes. */
export function validTime(start: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start);
}

/**
 * The Slot form's save: a unique, trimmed name, at least one Grade, real
 * HH:MM start times for the groups shown, positive hours for every group
 * shown, and only the optional keys that differ from their defaults.
 */
export function slotFromForm(input: SlotFormInput, deps: OpDeps): SlotFormResult {
  const { initial } = input;
  const trimmed = input.name.trim();
  if (!trimmed) return { ok: false, error: 'nameRequired' };
  if (input.otherSlots.some((s) => s.id !== initial?.id && s.name.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, error: 'nameTaken' };
  }
  const code = input.codeEnabled === undefined && input.code === undefined ? initial?.code : input.codeEnabled === false ? undefined : input.code?.trim();
  const foldCode = (text: string) => asciiDigits(text).toLowerCase();
  if (code !== undefined && (!/^[\p{L}\p{Nd}]{1,4}$/u.test(code) || input.otherSlots.some(slot => slot.id !== initial?.id && slot.code !== undefined && foldCode(slot.code) === foldCode(code)))) return {ok:false,error:'code'};
  if (input.codeEnabled === true && code === undefined) return {ok:false,error:'code'};
  if (input.gradeIds.length === 0) return { ok: false, error: 'gradesRequired' };

  // Call-type identity (plan 220b): omitted drafts preserve the stored keys;
  // an empty link draft removes the link. A link must name another,
  // primary-tier Slot and never sits on a primary-tier Slot itself.
  const identity: Pick<Slot, 'presence' | 'tier' | 'primarySlotId'> = {};
  if (input.presence !== undefined) {
    if (input.presence !== 'inHouse' && input.presence !== 'home') return { ok: false, error: 'link' };
    if (input.presence === 'home') identity.presence = 'home';
  } else if (initial?.presence === 'home') identity.presence = 'home';
  if (input.tier !== undefined) {
    if (input.tier !== 'primary' && input.tier !== 'backup' && input.tier !== 'escalation') return { ok: false, error: 'link' };
    if (input.tier !== 'primary') identity.tier = input.tier;
  } else if (initial?.tier !== undefined && initial.tier !== 'primary') identity.tier = initial.tier;
  const linkDraft = input.primarySlotId === undefined ? initial?.primarySlotId : input.primarySlotId === null || input.primarySlotId === '' ? undefined : input.primarySlotId;
  if (linkDraft !== undefined) {
    if (identity.tier !== undefined) {
      const primary = input.otherSlots.find((s) => s.id === linkDraft);
      if (!primary || primary.tier !== undefined && primary.tier !== 'primary') return { ok: false, error: 'link' };
      identity.primarySlotId = linkDraft;
    } else {
      return { ok: false, error: 'link' };
    }
  }

  // An empty start still falls back to 07:00 below; anything else must be a
  // real HH:MM time (plan 206y step 6).
  const badTimes: Record<'weekday' | 'weekend' | 'holiday', boolean> = {
    weekday: input.weekdayHours.start !== '' && !validTime(input.weekdayHours.start),
    weekend: input.weekendDifferent && input.weekendHours.start !== '' && !validTime(input.weekendHours.start),
    holiday: input.holidayDifferent && input.holidayHours.start !== '' && !validTime(input.holidayHours.start),
  };
  if (badTimes.weekday || badTimes.weekend || badTimes.holiday) return { ok: false, error: 'times', badTimes };

  const weekdayH = Number(input.weekdayHours.hours || 0);
  const weekendH = Number(input.weekendHours.hours || 0);
  const holidayH = Number(input.holidayHours.hours || 0);
  const badHours: Record<'weekday' | 'weekend' | 'holiday', boolean> = {
    weekday: !(weekdayH > 0),
    weekend: input.weekendDifferent && !(weekendH > 0),
    holiday: input.holidayDifferent && !(holidayH > 0),
  };
  if (badHours.weekday || badHours.weekend || badHours.holiday) return { ok: false, error: 'hours', badHours };

  const countResult = staffingFromForm(input);
  if (!countResult.ok) return countResult;

  const overrides: Partial<Pick<Slot, 'callGapMinDays' | 'maxConsecutiveNights'>> = {};
  const badOverrides = { callGapMinDays: false, maxConsecutiveNights: false };
  for (const [key, enabled, draft, inherited] of [
    ['callGapMinDays', input.callGapOverride, input.callGapMinDays, input.inheritedCallGap],
    ['maxConsecutiveNights', input.nightCapOverride, input.maxConsecutiveNights, input.inheritedNightCap],
  ] as const) {
    if (enabled === undefined && draft === undefined) {
      if (initial?.[key] !== undefined) overrides[key] = initial[key];
    } else if (enabled !== false) {
      const digits = asciiDigits(draft ?? '').trim();
      const value = Number(digits);
      if (!/^\d+$/.test(digits) || !Number.isSafeInteger(value) || value < 1) badOverrides[key] = true;
      else if (value !== inherited) overrides[key] = value;
    }
  }
  if (Object.values(badOverrides).some(Boolean)) return { ok: false, error: 'rules-override', badOverrides };

  const cycleResult = cycleFromForm(input);
  if (!cycleResult.ok) return cycleResult;

  const hours: Slot['hours'] = { weekday: { start: input.weekdayHours.start || '07:00', hours: weekdayH } };
  if (input.weekendDifferent) hours.weekend = { start: input.weekendHours.start || '07:00', hours: weekendH };
  if (input.holidayDifferent) hours.holiday = { start: input.holidayHours.start || '07:00', hours: holidayH };

  const slot: Slot = {
    id: initial?.id ?? deps.newId(),
    name: trimmed,
    gradeIds: input.gradeIds,
    hours,
  };
  if (cycleResult.cycle) slot.cycle = cycleResult.cycle;
  if (countResult.count) slot.count = countResult.count;
  if (input.runsOn.length !== ALL_WEEKDAYS.length) slot.weekdays = [...input.runsOn].sort((a, b) => a - b) as Slot['weekdays'];
  if (input.balanceGroup.trim()) slot.balanceGroup = input.balanceGroup.trim();
  const burdenClass = input.burdenClass === undefined ? initial?.burdenClass : input.burdenClass.trim();
  if (burdenClass) slot.burdenClass = burdenClass;
  if (input.weekendBlock) slot.weekendBlock = true;
  if (input.nightFloat) {
    slot.nightFloat = {
      ...(input.blockLength ? { blockLength: Number(input.blockLength) } : {}),
      ...(Number(input.restDaysBefore) > 0 ? { restDaysBefore: Number(input.restDaysBefore) } : {}),
      restDaysAfter: Number(input.restDaysAfter),
      ...(input.releasedFromDayWork ? {} : { releasedFromDayWork: false }),
    };
  }
  if (input.countsAsCall !== !input.nightFloat) slot.countsAsCall = input.countsAsCall;
  if (code !== undefined) slot.code = code;
  Object.assign(slot, identity);
  Object.assign(slot, overrides);
  return { ok: true, slot };
}

// ── Academic Day ─────────────────────────────────────────────────────────

/** Turns the Academic Day on (Sunday 12:00–15:00) or off (the key goes). */
export function setAcademicDayEnabled(record: DepartmentRecord, input: { on: boolean }, _deps: OpDeps): DepartmentRecord {
  const next: AcademicDay | undefined = input.on ? { weekday: 0, start: '12:00', end: '15:00' } : undefined;
  return withDepartment(record, (d) => ({ ...d, academicDay: next }));
}

/**
 * Changes some Academic Day fields; a field set to undefined is omitted from
 * the JSON. With the Academic Day off there is nothing to patch: the same
 * record comes back, and no partial object is fabricated (plan 206y step 8).
 */
export function patchAcademicDay(record: DepartmentRecord, input: { change: Partial<AcademicDay> }, _deps: OpDeps): DepartmentRecord {
  if (!record.department.academicDay) return record;
  return withDepartment(record, (d) => ({ ...d, academicDay: { ...d.academicDay!, ...input.change } }));
}

/**
 * Ticks or unticks a released Grade. Kept in department Grade order, and the
 * key is omitted while it equals "every resident Grade".
 */
export function setAcademicGradeReleased(record: DepartmentRecord, input: { gradeId: Id; on: boolean }, deps: OpDeps): DepartmentRecord {
  const dept = record.department;
  const residentGrades = dept.grades.filter((g) => g.isResident);
  const released = dept.academicDay?.releasedGradeIds ?? residentGrades.map((g) => g.id);
  const next = input.on ? [...released, input.gradeId] : released.filter((id) => id !== input.gradeId);
  const inGradeOrder = residentGrades.map((g) => g.id).filter((id) => next.includes(id));
  return patchAcademicDay(record, { change: { releasedGradeIds: inGradeOrder.length === residentGrades.length ? undefined : inGradeOrder } }, deps);
}

export function addAcademicDoctor(
  record: DepartmentRecord,
  input: { list: 'alsoReleased' | 'notReleased'; doctorId: Id },
  deps: OpDeps,
): DepartmentRecord {
  const academic = record.department.academicDay;
  return patchAcademicDay(record, { change: { [input.list]: [...(academic?.[input.list] ?? []), input.doctorId] } }, deps);
}

export function removeAcademicDoctor(
  record: DepartmentRecord,
  input: { list: 'alsoReleased' | 'notReleased'; doctorId: Id },
  deps: OpDeps,
): DepartmentRecord {
  const academic = record.department.academicDay;
  return patchAcademicDay(record, { change: { [input.list]: academic?.[input.list]?.filter((d) => d !== input.doctorId) } }, deps);
}

// ── Rules ────────────────────────────────────────────────────────────────

/** Replaces one rule's settings object. On a pack-bearing department the write marks provenance modified. */
export function setRule<K extends keyof RuleSettings>(record: DepartmentRecord, input: { id: K; value: RuleSettings[K] }, deps: OpDeps): DepartmentRecord {
  const next = withDepartment(record, (d) => ({ ...d, rules: { ...d.rules, [input.id]: input.value } }));
  // No pack means no provenance key: the returned bytes stay exactly as before.
  if (record.rulePack === undefined) return next;
  return { ...next, rulePack: { ...record.rulePack, modifiedAt: deps.today() } };
}

/** Changes some fields of one rule; a field set to undefined is omitted from the JSON. */
export function patchRule<K extends keyof RuleSettings>(
  record: DepartmentRecord,
  input: { id: K; change: Partial<RuleSettings[K]> },
  deps: OpDeps,
): DepartmentRecord {
  // Schema 4 refuses invalid shift-rule weights. Both web and Apple edit
  // through this operation, so refuse here before an unloadable state is saved.
  const shiftIds: (keyof RuleSettings)[] = ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength'];
  if (shiftIds.includes(input.id) && 'weight' in input.change) {
    const weight = (input.change as { weight?: number }).weight;
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) return record;
  }
  // Schema 11 refuses a negative or non-finite fairness weight on load, so a
  // typed "-2" must never reach the store. An optional weight may be cleared.
  if (input.id === 'fairness') {
    const change = input.change as Record<string, unknown>;
    for (const key of ['total', 'weekend', 'holiday', 'night', 'lateFinish', 'home', 'backup']) {
      if (!(key in change)) continue;
      const weight = change[key];
      if (weight === undefined && !['total', 'weekend', 'holiday'].includes(key)) continue;
      if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) return record;
    }
  }
  const value: Record<string, unknown> = { ...ruleSetting(record.department.rules, input.id), ...input.change };
  // Delete cleared fields rather than keep them as undefined: structured clone
  // (IndexedDB, the worker) keeps an undefined key and the engine reads key
  // presence (Object.hasOwn), while JSON (backups, Apple) drops it.
  for (const key of Object.keys(value)) if (value[key] === undefined) delete value[key];
  return setRule(record, { id: input.id, value: value as RuleSettings[K] }, deps);
}

/** Sets or clears (undefined) one Grade's monthly limit; an empty map becomes undefined. */
export function setRuleGradeLimit(
  record: DepartmentRecord,
  input: { rule: 'maxCallsPerMonth' | 'maxWeekendsPerMonth'; gradeId: Id; value: number | undefined },
  deps: OpDeps,
): DepartmentRecord {
  const current = record.department.rules[input.rule];
  const byGrade = { ...current.byGrade };
  if (input.value === undefined) delete byGrade[input.gradeId];
  else byGrade[input.gradeId] = input.value;
  return setRule(record, { id: input.rule, value: { ...current, byGrade: Object.keys(byGrade).length ? byGrade : undefined } }, deps);
}

/** Sets or clears (undefined) the monthly Call limit for Training Level `key`; an empty map becomes undefined. */
export function setTrainingLevelLimit(record: DepartmentRecord, input: { key: string; value: number | undefined }, deps: OpDeps): DepartmentRecord {
  const current = record.department.rules.maxCallsPerMonth;
  const byTrainingLevel = { ...current.byTrainingLevel };
  if (input.value === undefined) delete byTrainingLevel[input.key];
  else byTrainingLevel[input.key] = input.value;
  return setRule(
    record,
    { id: 'maxCallsPerMonth', value: { ...current, byTrainingLevel: Object.keys(byTrainingLevel).length ? byTrainingLevel : undefined } },
    deps,
  );
}

/** Ticks or unticks a clinic part for the clinic post-call rule: morning goes first, afternoon last. */
export function setClinicPostCallPart(record: DepartmentRecord, input: { part: 'am' | 'pm'; on: boolean }, deps: OpDeps): DepartmentRecord {
  const { parts } = record.department.rules.clinicPostCall;
  const next = input.on ? (input.part === 'am' ? ['am' as const, ...parts] : [...parts, 'pm' as const]) : parts.filter((p) => p !== input.part);
  return patchRule(record, { id: 'clinicPostCall', change: { parts: next } }, deps);
}

/**
 * A rule's Grade list after ticking or unticking one Grade: every ticked
 * Grade in department order, or undefined (the key omitted) when that is
 * exactly the resident Grades.
 */
export function gradeSelection(grades: Grade[], selected: Id[] | undefined, gradeId: Id, on: boolean): Id[] | undefined {
  const residentIds = grades.filter((g) => g.isResident).map((g) => g.id);
  const effective = selected ?? residentIds;
  const next = on ? [...effective, gradeId] : effective.filter((x) => x !== gradeId);
  const inGradeOrder = grades.map((g) => g.id).filter((gid) => next.includes(gid));
  const exactlyResident = inGradeOrder.length === residentIds.length && inGradeOrder.every((gid) => residentIds.includes(gid));
  return exactlyResident ? undefined : inGradeOrder;
}

/** Reset rules to Preset: a fresh copy of the Preset's rules. The values are no longer the pack's, so provenance is cleared. */
export function resetRulesToPreset(record: DepartmentRecord, _input: Record<string, never>, _deps: OpDeps): DepartmentRecord {
  const preset = presetFor(record.presetId);
  return withoutRulePack(withDepartment(record, (d) => ({ ...d, rules: structuredClone(preset.rules) })));
}

/**
 * Applies a rule pack after the Scheduler's explicit preview + Apply (plan
 * 222, Contract item 3): the engine's confirmed, non-conditional provisions
 * are merged over the current rules, weights and unnamed rules untouched.
 * The EM overlay applies its general base first in the same write (N3).
 * Provenance records the overlay id; pending lists the provision ids left
 * unapplied (unconfirmed or conditional). An unknown pack id throws and
 * writes nothing.
 */
export function applyRulePack(record: DepartmentRecord, input: { packId: RulePack['id'] }, deps: OpDeps): DepartmentRecord {
  const pack = rulePack(input.packId);
  const layers = pack.base ? [rulePack(pack.base, pack.version), pack] : [pack];
  const pending = layers.flatMap((layer) =>
    layer.provisions.filter((p) => p.unconfirmed !== undefined || p.conditional === true).map((p) => p.id),
  );
  return {
    ...record,
    department: { ...record.department, rules: applyRulePackSettings(record.department.rules, pack) },
    rulePack: { id: pack.id, version: pack.version, appliedAt: deps.today(), pending },
  };
}

// ── Opening Balance ──────────────────────────────────────────────────────

/** A record without a first month gets today's month; one with a first month is unchanged. */
export function ensureFirstMonth(record: DepartmentRecord, _input: Record<string, never>, deps: OpDeps): DepartmentRecord {
  if (record.firstMonth) return record;
  return { ...record, firstMonth: deps.today().slice(0, 7) as MonthKey };
}

export function validFirstMonth(month: string): month is MonthKey {
  try {
    return monthDates(month as MonthKey).length > 0;
  } catch {
    return false;
  }
}

export function setFirstMonth(record: DepartmentRecord, input: { month: MonthKey | null }, _deps: OpDeps): DepartmentRecord {
  if (input.month !== null && !validFirstMonth(input.month)) return record;
  return { ...record, firstMonth: input.month };
}

/**
 * Sets (or, with doctorId '', clears) one required Opening Balance cell: the
 * Call on `date` in `slotId`. Calls on the window's other dates stay; filling
 * a cell un-skips the step. Without a first month nothing changes.
 */
export function openingCellView(record: DepartmentRecord, date: ISODate, slotId: Id) {
  const slot = record.department.slots.find(s => s.id === slotId);
  const holders = callsForSlotDate(record.history, date, slotId);
  const required = slot ? slotStaffingCount(slot, date, record.department.weekendDays, record.department.holidays.some(h => h.from <= date && date <= h.to)) : 0;
  const doctorIds = slot ? record.department.doctors.filter(d => slot.gradeIds.includes(d.gradeId)).map(d => d.id) : [];
  return { date, slotId, holders, required, canAdd: holders.length < required, doctorIds: doctorIds.filter(id => !holders.some(c => c.doctorId === id)) };
}

export function setOpeningCell(record: DepartmentRecord, input: { date: ISODate; slotId: Id; doctorId: Id | ''; replaceDoctorId?: Id; mode?: 'add' }, _deps: OpDeps): DepartmentRecord {
  const { date, slotId, doctorId, replaceDoctorId, mode } = input;
  if (!record.firstMonth || !lastDaysBefore(record.firstMonth).includes(date)) return record;
  const view = openingCellView(record, date, slotId);
  const source = mode === 'add' ? undefined : replaceDoctorId !== undefined ? view.holders.find(c => c.doctorId === replaceDoctorId) : view.holders.length <= 1 ? view.holders[0] : undefined;
  if (mode !== 'add' && (replaceDoctorId !== undefined && !source || replaceDoctorId === undefined && view.holders.length > 1)) return record;
  const slot = record.department.slots.find(s => s.id === slotId);
  // Frozen legacy wrapper accepts the old synthetic/no-Slot history callers.
  // Real Slot edits and every list edit use the shared eligibility/capacity gate.
  const legacy = !slot && replaceDoctorId === undefined && mode === undefined && view.holders.length <= 1;
  if (!slot && !legacy) return record;
  if (doctorId && !legacy) {
    const doctor = record.department.doctors.find(d => d.id === doctorId);
    if (!doctor || !slot!.gradeIds.includes(doctor.gradeId) || view.holders.some(c => c !== source && c.doctorId === doctorId) || !source && !view.canAdd) return record;
  }
  const window = lastDaysBefore(record.firstMonth);
  const kept = record.history.filter(call => window.includes(call.date) && !(source && call === source));
  const calls: Call[] = doctorId ? [...kept, { date, slotId, doctorId }] : kept;
  return { ...record, history: setHistoryForDates(record.history, window, calls), openingBalanceSkipped: doctorId ? false : record.openingBalanceSkipped };
}

export type OpeningTotalField = 'total' | 'weekend' | 'holiday';

/**
 * Upserts a doctor's year-to-date row from the saved row plus one field as
 * typed ('' is 0, negatives are 0). A row of all zeros is dropped.
 */
export function setOpeningTotal(
  record: DepartmentRecord,
  input: { doctorId: Id; field: OpeningTotalField; raw: string },
  _deps: OpDeps,
): DepartmentRecord {
  const { doctorId, field, raw } = input;
  const saved = record.openingTotals.find((row) => row.doctorId === doctorId);
  const parsed = Number(raw);
  const next: OpeningTotals = {
    ...(saved ?? { doctorId, total: 0, weekend: 0, holiday: 0 }),
    // Unreadable input is 0, never NaN: Math.max(0, NaN) is NaN (plan 206y step 1).
    [field]: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
  };
  // A row of all zeros carries no information; drop it.
  const isEmpty = next.total === 0 && next.weekend === 0 && next.holiday === 0;
  const others = record.openingTotals.filter((row) => row.doctorId !== doctorId);
  return { ...record, openingTotals: isEmpty ? others : [...others, next] };
}

/** Ticks or unticks a doctor as having worked a Holiday last year: the first month's year − 1, else today's. */
export function setHolidayWorked(
  record: DepartmentRecord,
  input: { holidayName: string; doctorId: Id; on: boolean },
  deps: OpDeps,
): DepartmentRecord {
  const { holidayName, doctorId } = input;
  const year = Number((record.firstMonth ?? deps.today()).slice(0, 4)) - 1;
  const kept = record.holidayHistory.filter((h) => !(h.holidayName === holidayName && h.doctorId === doctorId));
  const holidayHistory: HolidayWorked[] = input.on ? [...kept, { doctorId, holidayName, year }] : kept;
  return { ...record, holidayHistory };
}

export function skipOpeningBalance(record: DepartmentRecord, _input: Record<string, never>, _deps: OpDeps): DepartmentRecord {
  return { ...record, openingBalanceSkipped: true };
}

export function completeSetup(record: DepartmentRecord, _input: Record<string, never>, _deps: OpDeps): DepartmentRecord {
  return { ...record, setupComplete: true };
}

// ── Set-up checks ────────────────────────────────────────────────────────

/**
 * The engine's Attachment messages quote doctor ids. Where the id belongs to
 * a doctor in the department, show the name instead; genuinely unknown ids
 * stay as ids, and id-duplicate messages keep the id (the id is the point).
 */
export function readable(problem: string, names: Map<string, string>): string {
  return problem
    .replace(/Resident "([^"]+)"/g, (match, id: string) => (names.has(id) ? `Resident "${names.get(id)}"` : match))
    .replace(/An Attachment for "([^"]+)"/g, (match, id: string) =>
      names.has(id) ? `An Attachment for "${names.get(id)}"` : match,
    );
}
