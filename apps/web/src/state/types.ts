/**
 * The one data shape every later plan reads and writes: everything a
 * Scheduler enters, as it is saved to IndexedDB. See
 * plans/002-app-state-persistence-backups.md for the rationale.
 */
import type { Call, Department, HolidayWorked, ISODate, Leave, MonthKey, OpeningTotals, Preference, RulePack, StageReport, Weekday } from '@rota/engine';
import type { RememberedCodeMeaning } from '../import/rota/codes';
import type { HospitalRecord } from '../features/directory/types';

export type { HospitalRecord };

export const SCHEMA_VERSION = 10;

/** Everything the app stores. One document, saved as a whole. */
export interface AppState {
  schemaVersion: number;
  departments: DepartmentRecord[];
  /**
   * The hospital phone directories (plan 230, schema 9): one top-level
   * list per user-created hospital, never department data. Absent on
   * documents saved before schema 9, which load as an empty list.
   */
  hospitals: HospitalRecord[];
  activeDepartmentId: string | null;
  /** ISO timestamp of the last backup file written, or null. */
  lastBackupAt: string | null;
}

export type UnitLabel = 'Unit' | 'Team' | 'Subspecialty';

export interface ExportLayout {
  /** First header line, e.g. "DAMMAM HEALTH NETWORK". */
  organisation: string;
  /** Second header line, e.g. "GENERAL SURGERY ROTA". */
  title: string;
  signatures: { name: string; title: string }[];
  /**
   * The only phone toggle (plan 012): phones may appear in the self-contained
   * HTML page file, opt-in and off by default. The PDF and Excel are always
   * phone-free; the v1 `includePhonesInPdf` was removed with schema v2.
   */
  includePhonesInHtml: boolean;
}

export interface LeaveRecord extends Leave { id: string }
/** Days of one Leave type a resident is entitled to per Training Year; 0 means "set by the hospital: do not warn". */
export interface LeaveEntitlement {
  type: string;
  days: number;
  /** Where the figure comes from (the Preset's citation); empty once the department edits it. */
  source: string;
}
export interface DayOffRequestRecord { id: string; doctorId: string; date: ISODate; status: 'pending' | 'approved' | 'declined'; note?: string; createdAt: string }
export type PreferenceRecord = Preference & { id: string };

export interface RevisionChange {
  date: ISODate;
  slotId: string;
  /** Doctor before and after; undefined means the Slot was empty. */
  from?: string;
  to?: string;
  kind: 'assign' | 'swap' | 'cover';
}

export interface Revision {
  /** 0 = first publication; 1 = "1st revise"; 2 = "2nd revise"… */
  number: number;
  publishedAt: string;
  calls: Call[];
  changes: RevisionChange[];
  note?: string;
  /** Set when the revision came from importing an existing rota file. */
  importedFrom?: string;
}

export interface MonthRecord {
  month: MonthKey;
  /** The Draft: the working Calls for the month (after publishing, the working copy for the next Revision). */
  draft: Call[];
  /** Pinned Calls: a subset of `draft` that generation must keep. */
  pinned: Call[];
  lastGeneration?: { at: string; seed?: number; status: string; stages: StageReport[] };
  requestDeadline?: ISODate;
  dueDate?: ISODate;
  /** Empty until the first publish. The last one is the Published Rota. */
  revisions: Revision[];
  /**
   * Session change kinds that outlive a reload (plan 206y step 13), keyed
   * `${date}|${slotId}`: a Swap or Find cover made in the working copy that
   * is not published yet. Optional and omitted when empty, so a record
   * without changes serialises exactly as before; schema 3 adds encoded full-transition keys for teams; legacy cell keys
   * remain readable.
   */
  pendingKinds?: Record<string, 'swap' | 'cover'>;
}

export interface DepartmentRecord {
  department: Department;
  presetId: string;
  unitLabel: UnitLabel;
  setupComplete: boolean;
  /** First month this department schedules in the app; months before it come from the Opening Balance or imports. */
  firstMonth: MonthKey | null;
  leaves: LeaveRecord[];
  /**
   * The department's own, editable Leave entitlements (plan 018c finding 13),
   * seeded from the Preset. Optional only for documents saved before it
   * existed: loading seeds a missing list from the record's Preset.
   */
  leaveEntitlements?: LeaveEntitlement[];
  dayOffRequests: DayOffRequestRecord[];
  /** Maximum approved Day-off Requests per doctor per month. Default 2; null means no cap. */
  requestCapPerMonth: number | null;
  preferences: PreferenceRecord[];
  /** Calls from before the app was used: the Opening Balance and imported history. */
  history: Call[];
  openingTotals: OpeningTotals[];
  openingBalanceSkipped: boolean;
  holidayHistory: HolidayWorked[];
  /** Holidays whose dates are estimates (e.g. Eid from the Umm al-Qura calendar), keyed `${name}|${from}`. */
  estimatedHolidays: Record<string, true>;
  months: Record<MonthKey, MonthRecord>;
  exportLayout: ExportLayout;
  /**
   * Which rule pack the settings are based on (plan 222b): set only by the
   * explicit Apply confirmation, never by presets or new departments.
   * Absent means no pack was applied. The schema version that validates
   * this shape lands with the 222b schema bump (Step 3); until then the
   * field is optional-additive and old documents simply omit it.
   */
  rulePack?: RulePackProvenance;
  /**
   * The department's remembered code-token meanings, confirmed by the last
   * reviewed codes import (plan 217b). Only resolved meanings are kept; the
   * blank rule is reviewed afresh per file and never remembered. Absent
   * means no codes import has confirmed a mapping yet.
   */
  codeConventions?: { tokens: { token: string; meaning: RememberedCodeMeaning }[] };
  /**
   * The hospital whose directory this department uses (plan 230): an
   * optional link the user sets, never injected. Absent means the
   * department simply has no directory. A hospital's deletion clears the
   * link but never deletes the department.
   */
  hospitalId?: string;
}

/** The record of an explicitly applied rule pack (plan 222, Contract item 4). */
export interface RulePackProvenance {
  id: RulePack['id'];
  version: number;
  /** The Scheduler's own clock on the day of Apply, as YYYY-MM-DD. */
  appliedAt: ISODate;
  /** Set by any later rules write; cleared only by re-applying or reset. */
  modifiedAt?: ISODate;
  /** Provision ids left unapplied (unconfirmed or conditional). */
  pending: string[];
}

export type { Weekday };
