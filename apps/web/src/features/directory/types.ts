/**
 * The hospital phone directory (plan 230, X1): service contacts — kitchen,
 * IT, maintenance, lab, pharmacy, switchboard, radiology — owned by one
 * hospital, never by a department and never as staff.
 *
 * Phase-1 note: these types and validators are the whole persistence story
 * for now. `AppState.hospitals` and `DepartmentRecord.hospitalId` plus the
 * `migrate()` step arrive in phase 2 (schema step 4→5), so nothing here is
 * written to saved documents yet — the screen runs on an in-memory store.
 */

/** The only contact kinds. There is deliberately no `mobile`: personal mobiles are out by design. */
export type ContactType = 'extension' | 'direct' | 'switchboard' | 'pager';

/** suggested (never checked) → confirmed (a person checked it) → retired (history, never a top result). */
export type EntryStatus = 'suggested' | 'confirmed' | 'retired';

/** Where the entry came from. Phase 1 only ever writes `manual`. */
export type EntryProvenance = 'manual' | 'excel' | 'photo';

export interface DirectoryEntry {
  id: string;
  /** Canonical service name in English, e.g. "Kitchen". */
  service: string;
  /** Canonical Arabic name, e.g. "المطبخ"; optional, searched like the English one. */
  serviceAr?: string;
  /** Extra aliases in either language a search should also match. */
  aliases?: string[];
  contactType: ContactType;
  /** Exact digits as dialled, leading zeros kept: "0123" is not "123". Never re-formatted on save. */
  number: string;
  /** How to reach it: "internal only", "dial 9 first". Free text. */
  diallingContext?: string;
  /** Free-text hours, e.g. "Sun-Thu 07:00-15:00". Not parsed in X1. */
  hours?: string;
  notes?: string;
  provenance: EntryProvenance;
  /** "Checked on": set only by an explicit action. A date, never a timestamp. */
  verifiedAt?: string;
  /** When the entry should be re-checked; "review overdue" when past. A date, never a timestamp. */
  reviewDue?: string;
  status: EntryStatus;
}

export interface HospitalRecord {
  id: string;
  name: string;
  /** Optional Arabic name of the hospital, searched and displayed, never required. */
  nameAr?: string;
  entries: DirectoryEntry[];
}

/** Every contact type the directory accepts. Used for runtime validation and the type picker. */
export const CONTACT_TYPES: readonly ContactType[] = ['extension', 'direct', 'switchboard', 'pager'];

/** Every entry status, in lifecycle order. */
export const ENTRY_STATUSES: readonly EntryStatus[] = ['suggested', 'confirmed', 'retired'];

/** Default re-check interval: confirming an entry sets reviewDue to today + this many months. */
export const REVIEW_INTERVAL_MONTHS = 12;
