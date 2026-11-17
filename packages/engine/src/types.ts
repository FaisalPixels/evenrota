/**
 * The engine's input and output vocabulary. Names follow CONTEXT.md; if a term
 * here and the glossary disagree, the glossary wins and this file is wrong.
 */
import type { ISODate, MonthKey, Weekday } from './dates';

export type { ISODate, MonthKey, Weekday };
export type Id = string;

// ── Department setup ─────────────────────────────────────────────────────────

export interface Grade {
  id: Id;
  name: string;
  /** Resident grades are the ones OR-Day and Academic Day rules protect by default. */
  isResident: boolean;
}

export interface Unit {
  id: Id;
  name: string;
}

export type ClinicPart = 'am' | 'pm';

/**
 * A consultant's weekly OR Days and OPD Sessions, plus one-off changes. A
 * pattern says only when each session happens; how long it lasts is one
 * department-wide number per session kind (`Department.sessionHours`).
 */
export interface SessionPattern {
  orWeekdays?: Weekday[];
  /** Extra OR Days outside the weekly pattern. */
  orDates?: ISODate[];
  /** Weekly OR Days that are cancelled on these dates. */
  orCancelled?: ISODate[];
  clinics?: { weekday: Weekday; part: ClinicPart }[];
  clinicDates?: { date: ISODate; part: ClinicPart }[];
  clinicCancelled?: ISODate[];
}

/** A per-doctor change to the department's rules. */
export interface DoctorException {
  maxCallsPerMonth?: number;
  maxWeekendsPerMonth?: number;
  /** Slots this doctor never fills. */
  excludedSlotIds?: Id[];
  /** Weekdays this doctor is never on call. */
  blockedWeekdays?: Weekday[];
}

export interface Doctor {
  id: Id;
  name: string;
  gradeId: Id;
  /** R1–R5 for residents; drives limits such as maximum Calls per month. */
  trainingLevel?: number;
  unitId?: Id;
  phone?: string;
  /** First and last dates the doctor is in this department (rotators). */
  activeFrom?: ISODate;
  activeTo?: ISODate;
  /**
   * Contracted fraction of full-time (FTE), e.g. 0.6 for a 60% post.
   * Absent means 1 (full-time). Full-time itself is not a number here: it is
   * the department's session lengths and Slot hours, so the two can never
   * disagree. The fraction scales the doctor's fair share, never demand.
   */
  contractedFraction?: number;
  /**
   * Consultants: their own OR Days and OPD Sessions.
   * Residents: extra sessions on top of those inherited through their Attachment.
   */
  sessions?: SessionPattern;
  exception?: DoctorException;
}

/** A resident's assignment to one consultant for a period. */
export interface Attachment {
  residentId: Id;
  consultantId: Id;
  from: ISODate;
  to: ISODate;
}

/** When a Slot's Call starts and how long it lasts. */
export interface CallHours {
  /** "07:00" */
  start: string;
  hours: number;
}

export interface NightFloatSettings {
  /** Split long runs of nights into Blocks of at most this many nights. Default: the whole run. */
  blockLength?: number;
  /** Days with no other Call before a Block starts. Default 0. */
  restDaysBefore?: number;
  /** Days with no other Call after a Block ends. Default 2. */
  restDaysAfter?: number;
  /**
   * Night floaters do no day work during their Block, so the OR-Day and
   * clinic rules do not apply to Night Float nights. Default true.
   */
  releasedFromDayWork?: boolean;
}

/** One Slot's calendar-anchored on/off template; lines tile the whole cycle. */
export interface CycleSettings {
  anchorDate: ISODate;
  onDays: number;
  offDays: number;
  phases?: CyclePhase[];
  /** Only total fairness changes; weekends and Holidays remain per Call. */
  fairnessUnit?: 'calls' | 'blocks';
}

export interface CyclePhase { doctorId: Id; line: number; }

export interface Slot {
  /** Exact accounting class, never a coverage or rest rule. */
  burdenClass?: string;
  /** The looser effective gap governs each counting pair. */
  callGapMinDays?: number;
  /** Narrows night runs confined to this Slot. */
  maxConsecutiveNights?: number;
  /** Required distinct doctors per running date; absence means one everywhere. */
  count?: { weekday: number; weekend?: number; holiday?: number };
  id: Id;
  name: string;
  /** Department-defined identity only: trimmed 1-4 letters/digits, never duty semantics. */
  code?: string;
  /** Grades allowed to fill the Slot, in order of preference. Later ones are fallbacks. */
  gradeIds: Id[];
  hours: {
    weekday: CallHours;
    weekend?: CallHours;
    holiday?: CallHours;
  };
  /** The Slot runs only on these weekdays. Default: every day. */
  weekdays?: Weekday[];
  /** Slots sharing a group are balanced per doctor, e.g. Junior Ward vs Junior ER. */
  balanceGroup?: string;
  /** Prefer one person for every weekend day of a weekend. */
  weekendBlock?: boolean;
  /** Fill this Slot in Blocks of consecutive nights. */
  nightFloat?: NightFloatSettings;
  /** Independent repeating template, mutually exclusive with Night Float. */
  cycle?: CycleSettings;
  /**
   * Whether a Call in this Slot counts toward the Call Gap, the maximum Calls
   * and weekends per month, and fairness totals. Default true, except Night
   * Float Slots, which default to false.
   */
  countsAsCall?: boolean;
  /** Absent or unknown presence reads as in-house. */
  presence?: 'inHouse' | 'home';
  /** Identity only; absence means primary. */
  tier?: 'primary' | 'backup' | 'escalation';
  /** Optional primary Slot named by a backup or escalation Slot. */
  primarySlotId?: Id;
}

export interface AcademicDay {
  weekday: Weekday;
  /** Session start and end, e.g. "12:00"–"15:00". */
  start: string;
  end: string;
  /** Grades released for the session. Default: every resident Grade. */
  releasedGradeIds?: Id[];
  alsoReleased?: Id[];
  notReleased?: Id[];
  /** Family Medicine style: no Call on the Academic Day or the day before. */
  noCallDayBefore?: boolean;
}

/** A named public-holiday period, e.g. "Eid al-Fitr" 2026-03-20 to 2026-03-23. */
export interface Holiday {
  name: string;
  from: ISODate;
  to: ISODate;
}

/**
 * How long each kind of day-work session lasts, in hours, for the whole
 * department: one OR-day length, one OPD-morning length and so on. Absent
 * (or an absent single key) means that session contributes 0 duty hours —
 * never a hidden default. Hours accrue only on dates the doctor actually
 * works the session: not on Leave, an approved day off or a Holiday.
 */
export interface SessionHours {
  orDay?: number;
  opdAm?: number;
  opdPm?: number;
  academicDay?: number;
}

export interface Department {
  id: Id;
  name: string;
  weekendDays: Weekday[];
  /** Inclusive end-clock threshold; absent disables late-finish counting. */
  lateFinishAfter?: string;
  /** 1–12: the month the Training Year starts. */
  trainingYearStartMonth: number;
  grades: Grade[];
  units: Unit[];
  doctors: Doctor[];
  attachments: Attachment[];
  slots: Slot[];
  academicDay?: AcademicDay;
  holidays: Holiday[];
  sessionHours?: SessionHours;
  rules: RuleSettings;
}

// ── Rules ────────────────────────────────────────────────────────────────────

/**
 * How firmly the engine obeys a rule. Hard: never broken. Strict: broken only
 * when a Slot would otherwise be empty. Soft: weighed against other Soft rules.
 */
export type Strength = 'hard' | 'strict' | 'soft' | 'off';

export interface RuleSetting {
  strength: Strength;
  /**
   * Cost of one unit of breakage. Among Strict rules it is the priority: the
   * rule with the lowest weight is the one broken first.
   */
  weight: number;
  /** Where the default value came from, shown next to it in the app. */
  source?: string;
}

export interface RuleSettings {
  maxConsecutiveNights: RuleSetting & { max: number; restHoursAfter?: number; homeFactor?: number };
  maxConsecutiveLongShifts: RuleSetting & { max: number; longShiftHours: number; restHoursAfter?: number; homeFactor?: number };
  maxConsecutiveDays: RuleSetting & { max: number; restHoursAfter?: number; homeFactor?: number };
  noQuickReturn: RuleSetting & { hours: number; homeFactor?: number };
  postCallOff: RuleSetting;
  rollingHours: RuleSetting & { max: number; windowHours: number; homeFactor?: number };
  dayOffPer7: RuleSetting & { mode: 'each-7' | 'average-28' };
  maxShiftLength: RuleSetting;
  /** On call, or Post-call, on the doctor's OR Day. */
  orDay: RuleSetting & { gradeIds?: Id[] };
  /** On call during the Academic Day session (or, Family Medicine style, on the day or the day before). */
  academicDay: RuleSetting;
  /** Post-call on the Academic Day. */
  academicPostCall: RuleSetting;
  callGap: RuleSetting & { minDays: number };
  maxCallsPerMonth: RuleSetting & {
    default?: number;
    byGrade?: Record<Id, number>;
    /** Keyed by Training Level, e.g. { "1": 7, "2": 7, "3": 6 }. Wins over byGrade. */
    byTrainingLevel?: Record<string, number>;
  };
  maxWeekendsPerMonth: RuleSetting & { default?: number; byGrade?: Record<Id, number> };
  minRest: RuleSetting & { hours: number; homeFactor?: number };
  /** Checked against Slot hours when setting up; one shift may not exceed it. */
  maxContinuousHours: { hours: number; source?: string };
  nightFloatBlock: RuleSetting;
  nightFloatRest: RuleSetting;
  cycleBlock: RuleSetting;
  cycleRest: RuleSetting;
  cycleRhythm: RuleSetting;
  /** Post-call into an OPD Session. */
  clinicPostCall: RuleSetting & { parts: ClinicPart[]; gradeIds?: Id[] };
  fairness: {
    strength: 'soft' | 'off';
    /** Count Calls from earlier in the Training Year. */
    carryOver: boolean;
    total: number;
    weekend: number;
    holiday: number;
    night?: number;
    lateFinish?: number;
    home?: number;
    backup?: number;
    burdenWeights?: Record<string, number>;
    weekendUnit?: 'episodes' | 'days' | 'hours';
  };
  balance: RuleSetting;
  preferences: RuleSetting;
  weekendBlock: RuleSetting;
  fallbackGrade: RuleSetting;
  holidayEquity: RuleSetting;
  weeklyHours: RuleSetting & { maxAverage: number; windowDays: number; homeFactor?: number };
  /** Prefer Calls at least this many days apart, beyond the Call Gap. */
  spacing: RuleSetting & { preferredGapDays: number };
}

// ── Monthly inputs ───────────────────────────────────────────────────────────

export interface Leave {
  doctorId: Id;
  from: ISODate;
  to: ISODate;
  type?: string;
}

export interface DayOffRequest {
  doctorId: Id;
  date: ISODate;
  /** Only approved requests bind. */
  status: 'pending' | 'approved' | 'declined';
}

export type Preference =
  | { doctorId: Id; kind: 'want-date'; date: ISODate; weight?: number }
  | { doctorId: Id; kind: 'avoid-date'; date: ISODate; weight?: number }
  | { doctorId: Id; kind: 'avoid-weekday'; weekday: Weekday; weight?: number }
  /** Month-wide: shortage once if no Call in this Slot. */
  | { doctorId: Id; kind: 'want-slot'; slotId: Id; weight?: number }
  /** Month-wide: prices every Call in this Slot. */
  | { doctorId: Id; kind: 'avoid-slot'; slotId: Id; weight?: number };

/** One person covering one Slot on one date. */
export interface Call {
  /** Actual work recorded during availability, data only in plan 220. */
  callBackHours?: number;
  date: ISODate;
  slotId: Id;
  doctorId: Id;
}

/** Year-to-date totals brought in when a department starts partway through the year. */
export interface OpeningTotals {
  night?: number;
  lateFinish?: number;
  home?: number;
  backup?: number;
  byBurden?: Record<string, number>;
  doctorId: Id;
  total: number;
  weekend: number;
  holiday: number;
}

/** A doctor worked this named Holiday in this year. */
export interface HolidayWorked {
  doctorId: Id;
  holidayName: string;
  year: number;
}

export interface GenerateOptions {
  /** Time limit for each of the three solving stages. Default 20 s. */
  stageTimeLimitSeconds?: number;
  /** Relative optimality gap accepted in the Soft stage. Default 0.001. */
  softGap?: number;
  /** A different seed gives a different, equally good Rota. Omit for a repeatable result. */
  seed?: number;
}

export interface MonthInput {
  department: Department;
  month: MonthKey;
  leaves?: Leave[];
  dayOffRequests?: DayOffRequest[];
  preferences?: Preference[];
  /** Calls before this month, used for the Call Gap, Post-call Days and carry-over. */
  history?: Call[];
  /** Each doctor's totals so far this Training Year, from the Opening Balance. */
  openingTotals?: OpeningTotals[];
  /**
   * The last date `openingTotals` cover: the day before the first month the
   * department scheduled in the app. The totals already include every
   * `history` Call up to this date (the last days entered with the Opening
   * Balance, imported months), so those Calls are counted once — see
   * fairness.ts. Default: the day before this month.
   */
  openingTotalsThrough?: ISODate;
  holidayHistory?: HolidayWorked[];
  /** Boundary context metadata for an immediate following-month validation. */
  boundary?: { unplanned: boolean };
}

export interface GenerateInput extends MonthInput {
  /** Authoritative Calls in the immediate next month; fixed context, never output. */
  followingMonth?: { month: MonthKey; calls: Call[]; published?: boolean };
  pinned?: Call[];
  /** The current Draft's Calls. With `regenerateFrom`, those before that date are kept. */
  keep?: Call[];
  /** Only dates on or after this are filled; earlier dates come from `keep`. */
  regenerateFrom?: ISODate;
  options?: GenerateOptions;
}

export interface ValidateInput extends MonthInput {
  /** The month's Calls as they stand. */
  calls: Call[];
  /** Return all overloaded Hard duty-hours windows, including Session-only doctors. */
  allHardWindows?: boolean;
}

// ── Outputs ──────────────────────────────────────────────────────────────────

export type RuleId =
  | 'uncovered'
  | 'leave'
  | 'dayOff'
  | 'grade'
  | 'excludedSlot'
  | 'blockedWeekday'
  | 'inactive'
  | 'doubleBooked'
  | 'overlap'
  | 'slotNotRunning'
  | 'orDay'
  | 'academicDay'
  | 'academicPostCall'
  | 'callGap'
  | 'maxCallsPerMonth'
  | 'maxWeekendsPerMonth'
  | 'minRest'
  | 'nightFloatBlock'
  | 'nightFloatRest'
  | 'cycleBlock'
  | 'cycleRest'
  | 'cycleRhythm'
  | 'clinicPostCall'
  | 'preferences'
  | 'weekendBlock'
  | 'fallbackGrade'
  | 'balance'
  | 'holidayEquity'
  | 'weeklyHours'
  | 'spacing'
  | 'maxConsecutiveNights'
  | 'maxConsecutiveLongShifts'
  | 'maxConsecutiveDays'
  | 'noQuickReturn'
  | 'postCallOff'
  | 'rollingHours'
  | 'dayOffPer7'
  | 'maxShiftLength';

export interface CandidateNote {
  doctorId: Id;
  doctorName: string;
  /** Why this doctor did not take the Slot. */
  status: 'blocked' | 'busy' | 'would-break' | 'free';
  reasons: string[];
}

export interface RuleBreak {
  ruleId: RuleId;
  strength: Exclude<Strength, 'off'>;
  /** Units of breakage times the rule's weight. */
  cost: number;
  doctorId?: Id;
  dates: ISODate[];
  slotIds: Id[];
  message: string;
  /** For Strict breaks: the other doctors, and what stopped each of them. */
  candidates?: CandidateNote[];
}

export interface EmptySlot {
  /** Present only for effective staffing counts above one. */
  required?: number;
  assigned?: number;
  missing?: number;
  /** Extra shortage caused by a what-would-it-take suggestion. */
  additionalMissing?: number;
  date: ISODate;
  slotId: Id;
  message: string;
  candidates: CandidateNote[];
}

export interface FairnessRow {
  /** New accounting columns are absent on legacy/default rows. */
  night?: number;
  lateFinish?: number;
  home?: number;
  backup?: number;
  priorNight?: number;
  priorLateFinish?: number;
  priorHome?: number;
  priorBackup?: number;
  targetNight?: number;
  targetLateFinish?: number;
  targetHome?: number;
  targetBackup?: number;
  byBurden?: Record<string, number>;
  priorByBurden?: Record<string, number>;
  targetByBurden?: Record<string, number>;
  eligibleExposure?: Record<string, number>;
  doctorId: Id;
  doctorName: string;
  gradeId: Id;
  /** Calls this month that count as Calls. */
  total: number;
  /** Weekends worked this month; a Weekend Block is one weekend. */
  weekend: number;
  /** Calls on Holidays this month. */
  holiday: number;
  /** Carried in from earlier in the Training Year, when carry-over is on. */
  priorTotal: number;
  priorWeekend: number;
  priorHoliday: number;
  /** The doctor's fair share of the group's total, given availability. */
  targetTotal: number;
  bySlot: Record<Id, number>;
  availableDays: number;
  /**
   * This month's duty hours: Call hours of counting Calls plus accrued
   * session hours. Present only once the department configures session
   * lengths; a row without them is a legacy row.
   */
  hours?: number;
  /** The doctor's fair share of the group's duty hours, one decimal like `targetTotal`. */
  targetHours?: number;
}

export interface StageReport {
  stage: 'cover' | 'strict' | 'soft' | 'what-would-it-take';
  status: string;
  objective: number;
  seconds: number;
}

export interface ValidationResult {
  breaks: RuleBreak[];
  empty: EmptySlot[];
  fairness: FairnessRow[];
  /** Total cost of Strict breaks; the optimiser minimises exactly this. */
  strictCost: number;
  softCost: number;
}

export interface GenerateResult extends ValidationResult {
  followingMonthRefusal?: { month: MonthKey; breaks: RuleBreak[]; currentCalls: string[]; followingCalls: string[]; message: string };
  status: 'optimal' | 'time-limit' | 'failed';
  /** The whole month: kept, pinned and generated Calls. */
  calls: Call[];
  stages: StageReport[];
  warnings: string[];
}

export interface WhatWouldItTake {
  date: ISODate;
  slotId: Id;
  possible: boolean;
  message: string;
  /** Strict breaks that filling the Slot would add. */
  addedBreaks: RuleBreak[];
  /** Other Slots that would become empty instead. */
  newlyEmpty: EmptySlot[];
  calls?: Call[];
}
