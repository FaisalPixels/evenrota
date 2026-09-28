import type { ISODate, MonthKey, Weekday } from './dates';

export type PersonId = string;
export type TeamId = string;

export interface Team {
  id: TeamId;
  /** Subspecialty, e.g. "Upper GI & Hepatobiliary". */
  name: string;
  consultantIds: PersonId[];
  residentIds: PersonId[];
  /** Recurring weekly operating-room list days. */
  orDays: Weekday[];
  /** One-off extra OR dates, e.g. an additional list on a public holiday. */
  orExceptions: ISODate[];
  /** Recurring weekly outpatient clinic afternoons. */
  opdDays: Weekday[];
  opdExceptions: ISODate[];
}

export interface Consultant {
  id: PersonId;
  name: string;
  teamId: TeamId;
}

export type ResidentGrade = 'junior' | 'senior';

export const RESIDENT_GRADES: ResidentGrade[] = ['junior', 'senior'];

export const GRADE_LABELS: Record<ResidentGrade, string> = {
  junior: 'Junior',
  senior: 'Senior',
};

export interface Resident {
  id: PersonId;
  name: string;
  teamId: TeamId;
  /** Training grade. Displayed on the rota; no assignment rules use it yet. */
  grade?: ResidentGrade;
  /** Rotation window; absent means the resident is available all month. */
  rotationStart?: ISODate;
  rotationEnd?: ISODate;
}

export type LeaveType = 'annual' | 'sick' | 'conference' | 'exam';

export const LEAVE_TYPES: LeaveType[] = ['annual', 'sick', 'conference', 'exam'];

export const LEAVE_LABELS: Record<LeaveType, string> = {
  annual: 'Annual leave',
  sick: 'Sick leave',
  conference: 'Conference',
  exam: 'Exam',
};

export interface Leave {
  id: string;
  personId: PersonId;
  /** Inclusive. */
  start: ISODate;
  /** Inclusive. */
  end: ISODate;
  type: LeaveType;
  note?: string;
}

export interface Settings {
  /** Days counted as weekend for fairness weighting. Default Fri + Sat. */
  weekendDays: Weekday[];
  weekStartsOn: Weekday;
  /** Nights that must be clear between two calls. 3 = q4 call, two nights off. */
  minGapDays: number;
  /** Hour of day the 24h call starts. Drives iCal events and reminders. */
  callStartHour: number;
  /** Nudge the consultant to back up their own team's resident. */
  preferSameTeamConsultant: boolean;
  /** Consultants also avoid their own team's OR list (call + post-call). */
  applyOrRulesToConsultants: boolean;
  /** Which doctor this device belongs to, for personal reminders. */
  currentUserId: PersonId | null;
}

export const DEFAULT_SETTINGS: Settings = {
  weekendDays: [5, 6],
  weekStartsOn: 6,
  minGapDays: 3,
  callStartHour: 8,
  preferSameTeamConsultant: true,
  applyOrRulesToConsultants: true,
  currentUserId: null,
};

export interface DayAssignment {
  residentId?: PersonId;
  consultantId?: PersonId;
}

export type AssignmentMap = Record<ISODate, DayAssignment>;

export interface MonthRota {
  month: MonthKey;
  assignments: AssignmentMap;
  /** ISO timestamp of the last publish; null while still a draft. */
  publishedAt: string | null;
  /** True when the draft has been edited since it was published. */
  isRevised: boolean;
}

/** One call ever recorded, in any month. Drives fairness and rest-gap checks. */
export interface CallRecord {
  date: ISODate;
  residentId?: PersonId;
  consultantId?: PersonId;
}

export type EditKind = 'generate' | 'assign' | 'clear' | 'swap' | 'publish' | 'revert' | 'import';

export interface EditLogEntry {
  id: string;
  at: string;
  month: MonthKey;
  kind: EditKind;
  date?: ISODate;
  summary: string;
}

export type Severity = 'hard' | 'soft';

export type RuleId =
  | 'LEAVE'
  | 'OR_DAY'
  | 'OR_PREV_DAY'
  | 'MIN_GAP'
  | 'DOUBLE_BOOK'
  | 'UNCOVERED'
  | 'POSTCALL_OPD'
  | 'TEAM_MISMATCH'
  | 'NOT_IN_ROTATION'
  | 'INACTIVE_PERSON';

export interface Violation {
  ruleId: RuleId;
  severity: Severity;
  date: ISODate;
  personId?: PersonId;
  personName?: string;
  message: string;
}

/**
 * The department's planned headcount, entered once and kept for every month.
 * Applying it creates empty slots to be named — it never deletes or renames
 * anyone, so turning over staff is an edit to people, not to the plan.
 */
export interface StaffingPlan {
  teams: number;
  juniorResidents: number;
  seniorResidents: number;
  consultants: number;
}

export interface AppState {
  schemaVersion: number;
  teams: Team[];
  consultants: Consultant[];
  residents: Resident[];
  leaves: Leave[];
  holidays: ISODate[];
  settings: Settings;
  /** Calls in every month, so fairness carries over rotation blocks. */
  history: CallRecord[];
  editLog: EditLogEntry[];
  months: Record<MonthKey, MonthRota>;
  /** Planned headcount, if the department has filled one in. */
  staffingPlan?: StaffingPlan;
}

export const SCHEMA_VERSION = 1;

export function emptyMonth(month: MonthKey): MonthRota {
  return { month, assignments: {}, publishedAt: null, isRevised: false };
}

export function emptyState(): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    teams: [],
    consultants: [],
    residents: [],
    leaves: [],
    holidays: [],
    settings: { ...DEFAULT_SETTINGS },
    history: [],
    editLog: [],
    months: {},
  };
}
