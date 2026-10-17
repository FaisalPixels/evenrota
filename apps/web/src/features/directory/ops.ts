/**
 * Pure hospital/directory operations (plan 230a step 3): locale-free, no
 * DOM/React/clock — ids and today come from `OpDeps`, mirroring the setup
 * `ops.ts`/`opDeps.ts` pattern. Every function returns new records and never
 * mutates its inputs.
 *
 * Phase-1 note: `validateHospitalRecord` is the strict validator the phase-2
 * `migrate()` step will call. It is written and tested now but not wired into
 * persistence yet, so nothing new reaches saved documents in phase 1.
 */
import { asciiDigits, normalisePhone } from '../../import/names';
import type { DirectoryImportRow } from '../../import/directory/rows';
import { CONTACT_TYPES, ENTRY_STATUSES, REVIEW_INTERVAL_MONTHS } from './types';
import type { DirectoryEntry, EntryProvenance, EntryStatus, HospitalRecord } from './types';

export interface DirectoryOpDeps {
  newId: () => string;
  /** Local YYYY-MM-DD date, like `localDate()`. */
  today: () => string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Exact digits as dialled: Arabic digit families become ASCII, separators
 * are stripped, a leading `+` and every leading zero survive. Throws when no
 * digit remains — an empty number is never stored.
 */
export function normaliseEntryNumber(raw: unknown): string {
  const number = normalisePhone(asciiDigits(String(raw ?? '')));
  if (!/\d/.test(number)) throw new Error('Directory entry "number" must contain at least one digit.');
  return number;
}

/**
 * Strict validation: a malformed entry refuses with nothing written — never
 * silently dropped or defaulted. Phase 2 calls this from `migrate()`; the
 * screen calls it before every save.
 */
export function validateDirectoryEntry(raw: unknown): DirectoryEntry {
  if (!isRecord(raw)) throw new Error('Not a directory entry.');
  const { id, service, serviceAr, aliases, contactType, number, diallingContext, hours, notes, provenance, verifiedAt, reviewDue, status } = raw;
  if (typeof id !== 'string' || id === '') throw new Error('Directory entry "id" must be a non-empty string.');
  if (typeof service !== 'string' || service.trim() === '') throw new Error('Directory entry "service" must be a non-empty string.');
  if (serviceAr !== undefined && (typeof serviceAr !== 'string' || serviceAr === '')) {
    throw new Error('Directory entry "serviceAr" must be a non-empty string when present.');
  }
  let cleanAliases: string[] | undefined;
  if (aliases !== undefined) {
    if (!Array.isArray(aliases) || aliases.some((a) => typeof a !== 'string' || a === '')) {
      throw new Error('Directory entry "aliases" must be an array of non-empty strings when present.');
    }
    cleanAliases = [...(aliases as string[])];
  }
  if (!CONTACT_TYPES.includes(contactType as DirectoryEntry['contactType'])) {
    throw new Error(`Directory entry "contactType" must be one of ${CONTACT_TYPES.join(', ')}.`);
  }
  if (typeof number !== 'string' || number === '') throw new Error('Directory entry "number" must be a non-empty string.');
  // Stored numbers are already normalised; re-normalising must be a no-op,
  // which also proves no digit was lost on the way in.
  if (normaliseEntryNumber(number) !== number) throw new Error('Directory entry "number" is not in normalised form.');
  if (!ENTRY_STATUSES.includes(status as EntryStatus)) {
    throw new Error(`Directory entry "status" must be one of ${ENTRY_STATUSES.join(', ')}.`);
  }
  if (provenance !== 'manual' && provenance !== 'excel' && provenance !== 'photo') {
    throw new Error('Directory entry "provenance" must be one of manual, excel, photo.');
  }
  for (const [key, value] of [['verifiedAt', verifiedAt], ['reviewDue', reviewDue]] as const) {
    if (value !== undefined && (typeof value !== 'string' || !ISO_DATE.test(value))) {
      throw new Error(`Directory entry "${key}" must be a YYYY-MM-DD date when present.`);
    }
  }
  return {
    id,
    service,
    ...(serviceAr !== undefined ? { serviceAr } : {}),
    ...(cleanAliases !== undefined ? { aliases: cleanAliases } : {}),
    contactType: contactType as DirectoryEntry['contactType'],
    number,
    ...(optionalText(diallingContext) !== undefined ? { diallingContext: optionalText(diallingContext) } : {}),
    ...(optionalText(hours) !== undefined ? { hours: optionalText(hours) } : {}),
    ...(optionalText(notes) !== undefined ? { notes: optionalText(notes) } : {}),
    provenance: provenance as EntryProvenance,
    ...(typeof verifiedAt === 'string' ? { verifiedAt } : {}),
    ...(typeof reviewDue === 'string' ? { reviewDue } : {}),
    status: status as EntryStatus,
  };
}

/** Strict validation for a whole hospital record (the phase-2 migrate() input shape). */
export function validateHospitalRecord(raw: unknown): HospitalRecord {
  if (!isRecord(raw)) throw new Error('Not a hospital record.');
  if (typeof raw.id !== 'string' || raw.id === '') throw new Error('Hospital "id" must be a non-empty string.');
  if (typeof raw.name !== 'string' || raw.name.trim() === '') throw new Error('Hospital "name" must be a non-empty string.');
  if (raw.nameAr !== undefined && (typeof raw.nameAr !== 'string' || raw.nameAr === '')) {
    throw new Error('Hospital "nameAr" must be a non-empty string when present.');
  }
  if (!Array.isArray(raw.entries)) throw new Error('Hospital "entries" must be an array.');
  return {
    id: raw.id,
    name: raw.name,
    ...(raw.nameAr !== undefined ? { nameAr: raw.nameAr as string } : {}),
    entries: raw.entries.map(validateDirectoryEntry),
  };
}

export interface HospitalDraft {
  name: string;
  nameAr?: string;
}

export function createHospital(hospitals: HospitalRecord[], draft: HospitalDraft, deps: DirectoryOpDeps): HospitalRecord[] {
  if (typeof draft.name !== 'string' || draft.name.trim() === '') throw new Error('Hospital "name" must be a non-empty string.');
  const nameAr = optionalText(draft.nameAr);
  return [...hospitals, { id: deps.newId(), name: draft.name, ...(nameAr !== undefined ? { nameAr } : {}), entries: [] }];
}

export function renameHospital(hospitals: HospitalRecord[], id: string, patch: HospitalDraft): HospitalRecord[] {
  if (typeof patch.name !== 'string' || patch.name.trim() === '') throw new Error('Hospital "name" must be a non-empty string.');
  const nameAr = optionalText(patch.nameAr);
  let found = false;
  const next = hospitals.map((h) => {
    if (h.id !== id) return h;
    found = true;
    const { nameAr: _dropped, ...rest } = h;
    return { ...rest, name: patch.name, ...(nameAr !== undefined ? { nameAr } : {}) };
  });
  if (!found) throw new Error('Unknown hospital id.');
  return next;
}

/** Removes the hospital's directory. Departments are untouched — they hold no link yet (phase 2 adds `hospitalId`). */
export function deleteHospital(hospitals: HospitalRecord[], id: string): HospitalRecord[] {
  if (!hospitals.some((h) => h.id === id)) throw new Error('Unknown hospital id.');
  return hospitals.filter((h) => h.id !== id);
}

export interface EntryDraft {
  service: string;
  serviceAr?: string;
  aliases?: string[];
  contactType: DirectoryEntry['contactType'];
  number: string;
  diallingContext?: string;
  hours?: string;
  notes?: string;
  provenance: EntryProvenance;
}

/** New entries land as `suggested` unless the caller explicitly passes another status. */
export function addEntry(hospital: HospitalRecord, draft: EntryDraft, deps: DirectoryOpDeps, status: EntryStatus = 'suggested'): HospitalRecord {
  const entry = validateDirectoryEntry({
    id: deps.newId(),
    service: draft.service,
    ...(draft.serviceAr !== undefined ? { serviceAr: draft.serviceAr } : {}),
    ...(draft.aliases !== undefined ? { aliases: draft.aliases } : {}),
    contactType: draft.contactType,
    number: normaliseEntryNumber(draft.number),
    ...(draft.diallingContext !== undefined ? { diallingContext: draft.diallingContext } : {}),
    ...(draft.hours !== undefined ? { hours: draft.hours } : {}),
    ...(draft.notes !== undefined ? { notes: draft.notes } : {}),
    provenance: draft.provenance,
    status,
  });
  return { ...hospital, entries: [...hospital.entries, entry] };
}

export type EntryPatch = Partial<Omit<EntryDraft, 'provenance'> & { provenance: EntryProvenance; status: EntryStatus }>;

export function updateEntry(hospital: HospitalRecord, entryId: string, patch: EntryPatch): HospitalRecord {
  let found = false;
  const entries = hospital.entries.map((entry) => {
    if (entry.id !== entryId) return entry;
    found = true;
    const merged: Record<string, unknown> = { ...entry, ...patch };
    if (patch.number !== undefined) merged.number = normaliseEntryNumber(patch.number);
    return validateDirectoryEntry(merged);
  });
  if (!found) throw new Error('Unknown directory entry id.');
  return { ...hospital, entries };
}

/** Permanently removes an entry. Prefer retiring: deletion rewrites history, retiring keeps it. */
export function deleteEntry(hospital: HospitalRecord, entryId: string): HospitalRecord {
  if (!hospital.entries.some((e) => e.id === entryId)) throw new Error('Unknown directory entry id.');
  return { ...hospital, entries: hospital.entries.filter((e) => e.id !== entryId) };
}

/** Retiring hides an entry from default results but keeps it for history and re-review. */
export function retireEntry(hospital: HospitalRecord, entryId: string): HospitalRecord {
  return updateEntryStatus(hospital, entryId, 'retired');
}

/** A retired entry re-enters as `suggested`: history is never rewritten, but it must be checked again. */
export function reopenEntry(hospital: HospitalRecord, entryId: string): HospitalRecord {
  const entry = requireEntry(hospital, entryId);
  if (entry.status !== 'retired') throw new Error('Only a retired entry can be re-opened.');
  return updateEntryStatus(hospital, entryId, 'suggested');
}

function updateEntryStatus(hospital: HospitalRecord, entryId: string, status: EntryStatus): HospitalRecord {
  let found = false;
  const entries = hospital.entries.map((entry) => {
    if (entry.id !== entryId) return entry;
    found = true;
    return { ...entry, status };
  });
  if (!found) throw new Error('Unknown directory entry id.');
  return { ...hospital, entries };
}

function requireEntry(hospital: HospitalRecord, entryId: string): DirectoryEntry {
  const entry = hospital.entries.find((e) => e.id === entryId);
  if (!entry) throw new Error('Unknown directory entry id.');
  return entry;
}

/**
 * Adds months on the calendar (YYYY-MM-DD string math, no Date object), so
 * the result is identical in every time zone. Clamps to the last day of the
 * target month (31 Jan + 1 month = 28/29 Feb).
 */
export function addCalendarMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y!, m! - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d!, lastDay);
  const out = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), day));
  return out.toISOString().slice(0, 10);
}

/**
 * "Mark checked": stamps `verifiedAt` with today and sets `reviewDue` to
 * today + 12 months unless the caller passes an explicit date. A `suggested`
 * entry becomes `confirmed`; a `retired` entry must be re-opened first.
 */
export function markChecked(hospital: HospitalRecord, entryId: string, deps: DirectoryOpDeps, reviewDue?: string): HospitalRecord {
  const entry = requireEntry(hospital, entryId);
  if (entry.status === 'retired') throw new Error('Re-open a retired entry before marking it checked.');
  if (reviewDue !== undefined && !ISO_DATE.test(reviewDue)) throw new Error('Directory entry "reviewDue" must be a YYYY-MM-DD date when present.');
  const today = deps.today();
  if (!ISO_DATE.test(today)) throw new Error('Today must be a YYYY-MM-DD date.');
  const next: DirectoryEntry = {
    ...entry,
    verifiedAt: today,
    reviewDue: reviewDue ?? addCalendarMonths(today, REVIEW_INTERVAL_MONTHS),
    status: entry.status === 'suggested' ? 'confirmed' : entry.status,
  };
  return { ...hospital, entries: hospital.entries.map((e) => (e.id === entryId ? next : e)) };
}

/** True when the entry's re-check date is past — compared as date strings, so time zones cannot shift it. */
export function isReviewOverdue(entry: DirectoryEntry, today: string): boolean {
  return entry.reviewDue !== undefined && entry.reviewDue < today;
}

/**
 * The directory import's Confirm (plan 230b): a pure operation that writes
 * hospitals only. It never touches a DepartmentRecord, and the doctor
 * importer's applyDoctorImport is never in its import graph — a contact
 * list can never arrive as staff. Imported rows always land as `suggested`
 * with `excel` provenance (a pasted list shares it), so an unverified
 * spreadsheet is never presented as checked.
 */
export function applyDirectoryImport(hospital: HospitalRecord, rows: DirectoryImportRow[], deps: DirectoryOpDeps): HospitalRecord {
  const entries = rows
    .filter((row) => row.include)
    .map((row) =>
      validateDirectoryEntry({
        id: deps.newId(),
        service: row.service,
        ...(row.serviceAr !== undefined ? { serviceAr: row.serviceAr } : {}),
        ...(row.aliases !== undefined && row.aliases.length > 0 ? { aliases: row.aliases } : {}),
        contactType: row.contactType,
        number: normaliseEntryNumber(row.number),
        ...(row.hours !== undefined ? { hours: row.hours } : {}),
        ...(row.notes !== undefined ? { notes: row.notes } : {}),
        provenance: 'excel',
        status: 'suggested',
      }),
    );
  return { ...hospital, entries: [...hospital.entries, ...entries] };
}
