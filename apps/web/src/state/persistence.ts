/**
 * Loads and saves the one AppState document to IndexedDB (via idb-keyval),
 * and migrates a document written by an older, but not newer, schema.
 *
 * The stored document carries a save version that grows by one on every
 * save (review finding 3). A save names the version it builds on and is
 * written only if storage still holds that version — checked and written in
 * one IndexedDB transaction — so a tab holding an older copy can never
 * silently overwrite another tab's newer save.
 */
import { get, update } from 'idb-keyval';
import { contractedFractionProblem, isISODate, rulePack, sessionHoursProblem, staffingCountProblem, type Department, type RulePack } from '@rota/engine';
import { cycleProblem } from '../../../../packages/engine/src/cycles';
import { validDated, validHolidays, validLeaves, validPreferences } from '../lib/validDates';
import { validateHospitalRecord } from '../features/directory/ops';
import { defaultDepartmentRecordFields, presetLeaveEntitlements } from './factory';
import { SCHEMA_VERSION } from './types';
import type { AppState, DepartmentRecord, ExportLayout, HospitalRecord, LeaveEntitlement, MonthRecord } from './types';

const STORAGE_KEY = 'rota:state';

/** Thrown when a saved document's schema is newer than this build of the app understands. */
export class StateVersionError extends Error {
  constructor(public readonly storedVersion: number) {
    super(`Saved data is schema version ${storedVersion}; this app understands up to version ${SCHEMA_VERSION}.`);
    this.name = 'StateVersionError';
  }
}

/** Thrown, with nothing written, when storage holds a newer save than the one this tab's copy is based on. */
export class SaveConflictError extends Error {
  constructor(
    public readonly storedVersion: number,
    public readonly expectedVersion: number,
  ) {
    super(`Another tab saved version ${storedVersion}; this copy is based on version ${expectedVersion}.`);
    this.name = 'SaveConflictError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The save version stored with a document; 0 for nothing saved, or for a document saved before versions existed. */
function versionOf(raw: unknown): number {
  return isRecord(raw) && typeof raw.saveVersion === 'number' ? raw.saveVersion : 0;
}

/**
 * Rebuilds the export layout field by field instead of spreading it (plan
 * 012, schema v2): a v1 document carries the removed
 * `includePhonesInPdf` toggle, and a spread would keep it in the stored
 * and restored data forever. Everything else is kept; anything missing
 * falls back to the factory defaults.
 */
function migrateExportLayout(raw: unknown, departmentName: string): ExportLayout {
  const layout = isRecord(raw) ? raw : {};
  const signatures = Array.isArray(layout.signatures)
    ? layout.signatures
        .filter((entry) => isRecord(entry) && typeof entry.name === 'string' && typeof entry.title === 'string')
        .map((entry) => ({ name: entry.name as string, title: entry.title as string }))
    : [];
  return {
    organisation: typeof layout.organisation === 'string' ? layout.organisation : '',
    title: typeof layout.title === 'string' ? layout.title : departmentName.toUpperCase() + ' ROTA',
    signatures,
    includePhonesInHtml: layout.includePhonesInHtml === true,
  };
}

/**
 * Fills any DepartmentRecord field missing from `raw` with Step 2's
 * defaults, so a document saved before that field existed still loads.
 * `department` and `presetId` are the record's actual data, so they must
 * already be present — they are never defaulted.
 */
function migrateDepartmentRecord(raw: unknown): DepartmentRecord {
  if (!isRecord(raw) || !isRecord(raw.department)) {
    throw new Error('Not a Rota department record: missing "department".');
  }
  const name = typeof raw.department.name === 'string' ? raw.department.name : '';
  const presetId = typeof raw.presetId === 'string' ? raw.presetId : 'generic';
  let department = raw.department as unknown as Department;
  for (const slot of department.slots) {
    const problem = staffingCountProblem(slot.count);
    if (problem) throw new Error(`${slot.name}: ${problem}.`);
  }
  if (department.slots.some(slot => slot.count && Object.values(slot.count).every(n => n === 1))) {
    department = { ...department, slots: department.slots.map(slot => {
      if (!slot.count || !Object.values(slot.count).every(n => n === 1)) return slot;
      const normal = { ...slot }; delete normal.count; return normal;
    }) };
  }
  return repairOpeningTotals(
    repairPendingKinds(
      repairInputDates({
        ...defaultDepartmentRecordFields(name),
        ...raw,
        department,
        presetId,
        exportLayout: migrateExportLayout(raw.exportLayout, name),
        leaveEntitlements: migrateLeaveEntitlements(raw.leaveEntitlements, presetId),
      } as unknown as DepartmentRecord),
    ),
  );
}

/**
 * The department's Leave entitlements (plan 018c finding 13): a document
 * saved before they were stored on the record gets its Preset's values;
 * stored ones are kept, minus any entry that is not a type with whole days.
 */
function migrateLeaveEntitlements(raw: unknown, presetId: string): LeaveEntitlement[] {
  if (!Array.isArray(raw)) return presetLeaveEntitlements(presetId);
  return raw
    .filter((e) => isRecord(e) && typeof e.type === 'string' && Number.isInteger(e.days) && (e.days as number) >= 0)
    .map((e) => ({ type: e.type as string, days: e.days as number, source: typeof e.source === 'string' ? e.source : '' }));
}

/**
 * Monthly inputs whose dates are not real calendar dates are dropped, and a
 * reversed From–To is put in order (plan 018c finding 2): a stored Leave with
 * a blank From would otherwise read as Hard Leave from the beginning of time.
 */
function repairInputDates(r: DepartmentRecord): DepartmentRecord {
  const holidays = validHolidays(r.department.holidays);
  return {
    ...r,
    department: holidays === r.department.holidays ? r.department : { ...r.department, holidays },
    leaves: validLeaves(r.leaves),
    dayOffRequests: validDated(r.dayOffRequests),
    preferences: validPreferences(r.preferences),
  };
}

/**
 * Opening totals a NaN bug stored are repaired (plan 206y step 1): each
 * field becomes 0 unless it is a finite number (negative floors at 0), and
 * a row that ends up all zeros carries no information, so it is dropped —
 * exactly what setOpeningTotal already does.
 */
function repairOpeningTotals(r: DepartmentRecord): DepartmentRecord {
  const repaired = r.openingTotals.map((row) => ({
    doctorId: row.doctorId,
    total: repairTotal(row.total),
    weekend: repairTotal(row.weekend),
    holiday: repairTotal(row.holiday),
    // The 221 counts (plan 221b) ride along exactly when stored; absence
    // stays absent so a legacy row's JSON never grows keys.
    ...(row.night !== undefined ? { night: repairTotal(row.night) } : {}),
    ...(row.lateFinish !== undefined ? { lateFinish: repairTotal(row.lateFinish) } : {}),
    ...(row.home !== undefined ? { home: repairTotal(row.home) } : {}),
    ...(row.backup !== undefined ? { backup: repairTotal(row.backup) } : {}),
    ...(row.byBurden !== undefined
      ? { byBurden: Object.fromEntries(Object.entries(row.byBurden ?? {}).map(([name, count]) => [name, repairTotal(count)])) }
      : {}),
  }));
  const hasCount = (n: number | undefined): boolean => n !== undefined && n !== 0;
  const kept = repaired.filter((row) =>
    row.total !== 0 || row.weekend !== 0 || row.holiday !== 0
    || hasCount(row.night) || hasCount(row.lateFinish) || hasCount(row.home) || hasCount(row.backup)
    || Object.values(row.byBurden ?? {}).some(n => n !== 0));
  return kept.length === r.openingTotals.length && kept.every((row, i) => row === r.openingTotals[i]) ? r : { ...r, openingTotals: kept };
}

function repairTotal(value: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

/**
 * Pending change kinds on months (plan 206y step 13): kept only when the
 * value is a real object whose entries are all 'swap' or 'cover' keyed by
 * non-empty strings; an empty or invalid map is omitted, so a record without
 * changes serialises exactly as before.
 */
function repairPendingKinds(r: DepartmentRecord): DepartmentRecord {
  let changed = false;
  const months = Object.fromEntries(
    Object.entries(r.months).map(([key, m]) => {
      const raw = m.pendingKinds;
      if (raw === undefined) return [key, m];
      const entries = isRecord(raw) ? Object.entries(raw) : [];
      const valid = entries.filter(([cell, kind]) => cell !== '' && (kind === 'swap' || kind === 'cover'));
      const allValid = isRecord(raw) && valid.length === entries.length && valid.length > 0;
      changed = changed || !allValid;
      if (allValid) return [key, m];
      if (valid.length === 0) {
        const without = { ...m };
        delete without.pendingKinds;
        return [key, without];
      }
      return [key, { ...m, pendingKinds: Object.fromEntries(valid) as MonthRecord['pendingKinds'] }];
    }),
  );
  return changed ? { ...r, months } : r;
}

/** Schema 3→4 is validation-only: absent fields remain absent and unknown fields survive. */
function migrate3To4(raw: Record<string, unknown>): Record<string, unknown> {
  validateShiftFields(raw);
  return { ...raw, schemaVersion: 4 };
}

function validateShiftFields(raw: Record<string, unknown>): void {
  const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const cap = (value: unknown) => positive(value) && Number.isSafeInteger(value);
  const keys = ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength'] as const;
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Not a Rota department record: missing "department".');
    const dept = record.department;
    if (('rules' in dept && !isRecord(dept.rules)) || !Array.isArray(dept.slots)) throw new Error('Invalid department rules or Slots.');
    for (const key of keys) {
      if (!isRecord(dept.rules) || !(key in dept.rules)) continue;
      const r = dept.rules[key];
      let valid = isRecord(r) && typeof r.strength === 'string' && ['hard', 'strict', 'soft', 'off'].includes(r.strength) && typeof r.weight === 'number' && Number.isFinite(r.weight) && r.weight >= 0 && (r.source === undefined || typeof r.source === 'string');
      if (isRecord(r)) {
        if (key.startsWith('maxConsecutive')) valid &&= cap(r.max);
        if (key === 'maxConsecutiveNights' && 'restHoursAfter' in r) valid &&= positive(r.restHoursAfter);
        if (key === 'maxConsecutiveLongShifts') valid &&= positive(r.longShiftHours);
        if (key === 'noQuickReturn') valid &&= positive(r.hours);
        if (key === 'rollingHours') valid &&= positive(r.max) && cap(r.windowHours) && (r.windowHours as number) >= 24 && (r.windowHours as number) % 24 === 0;
        if (key === 'dayOffPer7') valid &&= r.mode === 'each-7' || r.mode === 'average-28';
      }
      if (!valid) throw new Error(`Invalid shift rule: ${key}.`);
    }
    for (const slot of dept.slots) {
      if (!isRecord(slot)) throw new Error('Invalid Slot.');
      for (const key of ['callGapMinDays', 'maxConsecutiveNights']) if (key in slot && !cap(slot[key])) throw new Error(`Invalid Slot override: ${key}.`);
    }
  }
}

/** Schema 4→5 validates optional duty fields and never repairs or inserts them. */
function migrate4To5(raw: Record<string, unknown>): Record<string, unknown> {
  validateDutyFields(raw);
  return { ...raw, schemaVersion: 5 };
}

function validateDutyFields(raw: Record<string, unknown>): void {
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Missing department.');
    const dept = record.department;
    if ('sessionHours' in dept) {
      if (!isRecord(dept.sessionHours)) throw new Error('Invalid session hours.');
      for (const key of ['orDay', 'opdAm', 'opdPm', 'academicDay']) {
        if (!(key in dept.sessionHours)) continue;
        const problem = sessionHoursProblem(dept.sessionHours[key] as number);
        if (problem) throw new Error(`Invalid session hours (${key}): ${problem}.`);
      }
    }
    if (!Array.isArray(dept.doctors)) throw new Error('Invalid Doctors.');
    for (const doctor of dept.doctors) {
      if (!isRecord(doctor)) throw new Error('Invalid Doctor.');
      if (!('contractedFraction' in doctor)) continue;
      const problem = contractedFractionProblem(doctor.contractedFraction as number);
      if (problem) throw new Error(`Invalid contracted fraction: ${problem}.`);
    }
  }
}

/** Schema 5→6 validates optional cycle fields and never repairs or inserts them. */
function migrate5To6(raw: Record<string, unknown>): Record<string, unknown> {
  validateCycleFields(raw);
  return { ...raw, schemaVersion: 6 };
}

/** Schema 6→7 validates optional rule-pack provenance and never repairs or inserts it. */
function migrate6To7(raw: Record<string, unknown>): Record<string, unknown> {
  validateRulePackFields(raw);
  return { ...raw, schemaVersion: 7 };
}

/** Schema 7→8 validates optional Slot codes and remembered code conventions and never repairs or inserts them. */
function migrate7To8(raw: Record<string, unknown>): Record<string, unknown> {
  validateCodeFields(raw);
  return { ...raw, schemaVersion: 8 };
}

/**
 * Schema 8→9 (plan 230a) validates the hospital directory: absent
 * `hospitals` stays absent here and loads as `[]` in the rebuild; a present
 * one must be an array of strict hospital records. Malformed directories
 * refuse the load with nothing written — a dropped number is data loss.
 */
function migrate8To9(raw: Record<string, unknown>): Record<string, unknown> {
  validateDirectoryFields(raw);
  return { ...raw, schemaVersion: 9 };
}

function validateDirectoryFields(raw: Record<string, unknown>): void {
  if ('hospitals' in raw) {
    if (!Array.isArray(raw.hospitals)) throw new Error('Invalid hospitals.');
    for (const hospital of raw.hospitals) validateHospitalRecord(hospital);
  }
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Missing department.');
    if (record.hospitalId !== undefined && (typeof record.hospitalId !== 'string' || record.hospitalId === '')) {
      throw new Error('Invalid department hospital link.');
    }
  }
}

/**
 * Schema 9→10 (plan 220b) validates the call-type fields and never inserts
 * or repairs anything: a Slot's `presence`/`tier`/`primarySlotId`, the
 * `homeFactor` on the rest and hours rules, and `callBackHours` on Calls.
 * Malformed values refuse the load with nothing written. A dangling
 * `primarySlotId` is tolerated here exactly as the engine's setup checks
 * report it (deleting a primary Slot leaves links behind); self-links and
 * links on primary-tier Slots are contradictions and refuse.
 */
function migrate9To10(raw: Record<string, unknown>): Record<string, unknown> {
  validateCallTypeFields(raw);
  return { ...raw, schemaVersion: 10 };
}

const FAIRNESS_WEIGHTS = ['night', 'lateFinish', 'home', 'backup'] as const;

/** A 24-hour HH:MM clock time, the shape `Department.lateFinishAfter` stores. */
function isClockTime(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/**
 * Schema 10→11 (plan 221b) validates the fairness-measure fields and never
 * inserts or repairs anything: the four static weights and the per-class
 * burden weights (finite, not negative), the weekend unit, the department's
 * late-finish clock threshold, Slot burden-class tags, and the extended
 * Opening Balance counts. Malformed values refuse the load with nothing
 * written. An empty `burdenWeights` map is valid (F5: presence, not
 * positivity), and an unknown burden-class weight key loads — the engine's
 * own setup checks name it as a hint, never data loss.
 */
function migrate10To11(raw: Record<string, unknown>): Record<string, unknown> {
  validateFairnessFields(raw);
  return { ...raw, schemaVersion: 11 };
}

function validateFairnessFields(raw: Record<string, unknown>): void {
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Missing department.');
    const dept = record.department;
    if (dept.lateFinishAfter !== undefined && !isClockTime(dept.lateFinishAfter)) throw new Error('Invalid late-finish threshold.');
    if (Array.isArray(dept.slots)) {
      for (const slot of dept.slots) {
        if (isRecord(slot) && slot.burdenClass !== undefined && typeof slot.burdenClass !== 'string') throw new Error('Invalid Slot burden class.');
      }
    }
    if (isRecord(dept.rules) && isRecord(dept.rules.fairness)) {
      const fairness = dept.rules.fairness;
      for (const key of FAIRNESS_WEIGHTS) {
        const weight = fairness[key];
        if (weight === undefined) continue;
        if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) throw new Error(`Invalid fairness weight: ${key}.`);
      }
      if (fairness.weekendUnit !== undefined && !['episodes', 'days', 'hours'].includes(fairness.weekendUnit as string)) {
        throw new Error('Invalid weekend fairness unit.');
      }
      if (fairness.burdenWeights !== undefined) {
        if (!isRecord(fairness.burdenWeights)) throw new Error('Invalid burden weights.');
        for (const [name, weight] of Object.entries(fairness.burdenWeights)) {
          if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) throw new Error(`Invalid burden weight: ${name}.`);
        }
      }
    }
    if (Array.isArray(record.openingTotals)) {
      for (const totals of record.openingTotals) {
        if (!isRecord(totals)) continue;
        for (const key of FAIRNESS_WEIGHTS) {
          const count = totals[key];
          if (count === undefined) continue;
          if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) throw new Error(`Invalid Opening Balance count: ${key}.`);
        }
        if (totals.byBurden !== undefined) {
          if (!isRecord(totals.byBurden)) throw new Error('Invalid Opening Balance burden counts.');
          for (const [name, count] of Object.entries(totals.byBurden)) {
            if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) throw new Error(`Invalid Opening Balance burden count: ${name}.`);
          }
        }
      }
    }
  }
}

const CALL_TYPE_RULES = ['minRest', 'noQuickReturn', 'maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'rollingHours', 'weeklyHours'] as const;

function validateCallTypeFields(raw: Record<string, unknown>): void {
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Missing department.');
    const dept = record.department;
    if (!Array.isArray(dept.slots)) throw new Error('Invalid Slots.');
    const slots = new Map<string, unknown>();
    for (const slot of dept.slots) {
      if (!isRecord(slot)) throw new Error('Invalid Slot.');
      if (typeof slot.id === 'string') slots.set(slot.id, slot);
      if (slot.presence !== undefined && slot.presence !== 'inHouse' && slot.presence !== 'home') throw new Error('Invalid Slot presence.');
      if (slot.tier !== undefined && !['primary', 'backup', 'escalation'].includes(slot.tier as string)) throw new Error('Invalid Slot tier.');
      if (slot.primarySlotId !== undefined) {
        if (typeof slot.primarySlotId !== 'string' || slot.primarySlotId === '') throw new Error('Invalid Slot primary link.');
        if (slot.primarySlotId === slot.id) throw new Error('Invalid Slot primary link: a Slot cannot name itself.');
        if (slot.tier === undefined || slot.tier === 'primary') throw new Error('Invalid Slot primary link on a primary-tier Slot.');
      }
    }
    for (const slot of dept.slots) {
      if (!isRecord(slot) || slot.primarySlotId === undefined) continue;
      const primary = slots.get(slot.primarySlotId as string);
      if (primary !== undefined && isRecord(primary) && primary.tier !== undefined && primary.tier !== 'primary') {
        throw new Error('Invalid Slot primary link: the named Slot is not primary tier.');
      }
    }
    if (isRecord(dept.rules)) {
      for (const key of CALL_TYPE_RULES) {
        const rule = dept.rules[key];
        if (!isRecord(rule) || rule.homeFactor === undefined) continue;
        const factor = rule.homeFactor;
        if (typeof factor !== 'number' || !Number.isFinite(factor) || factor < 0 || factor > 1) throw new Error(`Invalid home factor: ${key}.`);
      }
    }
    const months = isRecord(record.months) ? Object.values(record.months) : [];
    const callLists = [
      ...(Array.isArray(record.history) ? [record.history as unknown[]] : []),
      ...months.flatMap(m => isRecord(m) ? [
        ...(Array.isArray(m.draft) ? [m.draft as unknown[]] : []),
        ...(Array.isArray(m.pinned) ? [m.pinned as unknown[]] : []),
        ...(Array.isArray(m.revisions) ? (m.revisions as unknown[]).flatMap(r => isRecord(r) && Array.isArray(r.calls) ? [r.calls as unknown[]] : []) : []),
      ] : []),
    ];
    for (const calls of callLists) {
      for (const call of calls) {
        if (!isRecord(call) || call.callBackHours === undefined) continue;
        const hours = call.callBackHours;
        if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0) throw new Error('Invalid call-back hours.');
      }
    }
  }
}

function validateRulePackFields(raw: Record<string, unknown>): void {
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Missing department.');
    if (!('rulePack' in record)) continue;
    const pack = record.rulePack;
    const isoDate = (value: unknown) => typeof value === 'string' && isISODate(value);
    const shape = isRecord(pack)
      && typeof pack.id === 'string'
      && Number.isSafeInteger(pack.version) && (pack.version as number) >= 1
      && isoDate(pack.appliedAt)
      && (pack.modifiedAt === undefined || isoDate(pack.modifiedAt));
    if (!shape) throw new Error('Invalid rule pack provenance.');
    let layers: RulePack[];
    try {
      const top = rulePack(pack.id as RulePack['id'], pack.version as number);
      layers = top.base ? [rulePack(top.base, top.version), top] : [top];
    } catch {
      throw new Error('Invalid rule pack provenance.');
    }
    const known = new Set(layers.flatMap(layer => layer.provisions.map(provision => provision.id)));
    if (!Array.isArray(pack.pending) || pack.pending.some(id => typeof id !== 'string' || id === '' || !known.has(id))) {
      throw new Error('Invalid rule pack provenance.');
    }
  }
}

function validateCycleFields(raw: Record<string, unknown>): void {
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Missing department.');
    const dept = record.department;
    if (!Array.isArray(dept.doctors)) throw new Error('Invalid Doctors.');
    const doctorIds = new Set(dept.doctors.filter(isRecord).map(doctor => doctor.id).filter((id): id is string => typeof id === 'string'));
    if (!Array.isArray(dept.slots)) throw new Error('Invalid Slots.');
    for (const slot of dept.slots) {
      if (!isRecord(slot)) throw new Error('Invalid Slot.');
      if (!('cycle' in slot)) continue;
      const problem = cycleProblem(slot.cycle, doctorIds);
      if (problem) throw new Error(`Invalid cycle: ${problem}.`);
      if (slot.cycle !== undefined && slot.nightFloat !== undefined) throw new Error('Invalid cycle: choose either a repeating cycle or Night Float, never both.');
    }
  }
}

/**
 * Schema 8's own view of a Slot code: exactly the engine's checkDepartment
 * rules (trimmed, 1-4 letters or digits in either script), with the same
 * Arabic-digit-folded duplicate key, stated here because the engine's check
 * is a display list, not a reusable validator.
 */
function validateCodeFields(raw: Record<string, unknown>): void {
  const foldedKey = (code: string) => code.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) & 0x0f)).toLowerCase();
  for (const record of raw.departments as unknown[]) {
    if (!isRecord(record) || !isRecord(record.department)) throw new Error('Missing department.');
    const dept = record.department;
    if (!Array.isArray(dept.slots)) throw new Error('Invalid Slots.');
    const codes = new Set<string>();
    for (const slot of dept.slots) {
      if (!isRecord(slot)) throw new Error('Invalid Slot.');
      if (!('code' in slot)) continue;
      const code = slot.code;
      if (typeof code !== 'string' || code !== code.trim() || !/^[\p{L}\p{Nd}]{1,4}$/u.test(code)) throw new Error('Invalid Slot code.');
      const key = foldedKey(code);
      if (codes.has(key)) throw new Error('Invalid Slot code: used by another Slot.');
      codes.add(key);
    }
    if (!('codeConventions' in record)) continue;
    const conventions = record.codeConventions;
    if (!isRecord(conventions) || !Array.isArray(conventions.tokens)) throw new Error('Invalid code conventions.');
    for (const entry of conventions.tokens) {
      if (!isRecord(entry) || typeof entry.token !== 'string' || entry.token === '' || entry.token !== entry.token.trim()) throw new Error('Invalid code conventions.');
      const meaning = entry.meaning;
      // Only what a reviewed import confirms is remembered: a Slot by its id,
      // a Leave type or off. 'unknown' is never remembered, and a new-Slot
      // draft is resolved to its id before anything is written.
      const valid = isRecord(meaning) && (
        (meaning.kind === 'slot' && typeof meaning.slotId === 'string' && meaning.slotId !== '')
        || (meaning.kind === 'leave' && typeof meaning.type === 'string' && meaning.type !== '')
        || meaning.kind === 'off'
      );
      if (!valid) throw new Error('Invalid code conventions.');
    }
  }
}

/**
 * Validates that `raw` is at least the outline of an AppState document
 * (an object with a `schemaVersion` and a `departments` array), then fills
 * any gaps left by an older schema. Used both when loading from IndexedDB
 * and when importing a backup file.
 */
export function migrate(raw: unknown): AppState {
  if (!isRecord(raw) || typeof raw.schemaVersion !== 'number' || !Array.isArray(raw.departments)) {
    throw new Error('Not a Rota app-state document.');
  }
  if (!Number.isSafeInteger(raw.schemaVersion) || raw.schemaVersion < 1) throw new Error('Invalid schema version.');
  if (raw.schemaVersion > SCHEMA_VERSION) throw new StateVersionError(raw.schemaVersion);
  // Existing v1/v2 repairs are unchanged; 215's schema-3 counts still validate below.
  let versioned = raw;
  if ((versioned.schemaVersion as number) < 3) versioned = { ...versioned, schemaVersion: 3 };
  if (versioned.schemaVersion === 3) versioned = migrate3To4(versioned);
  else validateShiftFields(versioned);
  if (versioned.schemaVersion === 4) versioned = migrate4To5(versioned);
  else validateDutyFields(versioned);
  if (versioned.schemaVersion === 5) versioned = migrate5To6(versioned);
  else validateCycleFields(versioned);
  if (versioned.schemaVersion === 6) versioned = migrate6To7(versioned);
  else validateRulePackFields(versioned);
  if (versioned.schemaVersion === 7) versioned = migrate7To8(versioned);
  else validateCodeFields(versioned);
  if (versioned.schemaVersion === 8) versioned = migrate8To9(versioned);
  else validateDirectoryFields(versioned);
  if (versioned.schemaVersion === 9) versioned = migrate9To10(versioned);
  else validateCallTypeFields(versioned);
  if (versioned.schemaVersion === 10) versioned = migrate10To11(versioned);
  else validateFairnessFields(versioned);
  return {
    schemaVersion: SCHEMA_VERSION,
    departments: (versioned.departments as unknown[]).map(migrateDepartmentRecord),
    hospitals: Array.isArray(versioned.hospitals) ? (versioned.hospitals as HospitalRecord[]) : [],
    activeDepartmentId: typeof raw.activeDepartmentId === 'string' ? raw.activeDepartmentId : null,
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
  };
}

/** A loaded document and the save version it was stored with. */
export interface StoredDocument {
  state: AppState | null;
  saveVersion: number;
}

/**
 * Loads the saved document (null when nothing has been saved yet) with its
 * save version. Throws StateVersionError when the stored schema is newer
 * than SCHEMA_VERSION — that document must not be overwritten by this build.
 */
export async function loadDocument(): Promise<StoredDocument> {
  const raw = await get(STORAGE_KEY);
  if (raw === undefined) return { state: null, saveVersion: 0 };
  if (isRecord(raw) && typeof raw.schemaVersion === 'number' && raw.schemaVersion > SCHEMA_VERSION) {
    throw new StateVersionError(raw.schemaVersion);
  }
  return { state: migrate(raw), saveVersion: versionOf(raw) };
}

/** Loads the saved document, or null when nothing has been saved yet. */
export async function loadState(): Promise<AppState | null> {
  return (await loadDocument()).state;
}

/** The save version storage holds now. */
export async function readSaveVersion(): Promise<number> {
  return versionOf(await get(STORAGE_KEY));
}

/**
 * Saves the whole document as the next version after `expectedVersion`, and
 * returns that new version. Storage must still hold `expectedVersion`: the
 * check and the write happen in one IndexedDB transaction, so another tab's
 * newer save can never be silently overwritten — SaveConflictError instead,
 * and nothing is written.
 */
export async function saveState(state: AppState, expectedVersion: number): Promise<number> {
  let saved = expectedVersion;
  await update(STORAGE_KEY, (raw: unknown) => {
    const stored = versionOf(raw);
    if (stored !== expectedVersion) throw new SaveConflictError(stored, expectedVersion);
    saved = stored + 1;
    return { ...state, saveVersion: saved };
  });
  return saved;
}

/**
 * Asks the browser not to evict this site's storage under pressure. Purely
 * best-effort: the API may be unavailable, or the browser may say no, and
 * either way this is silently ignored.
 */
export function requestPersistentStorage(): void {
  try {
    navigator.storage?.persist?.()?.catch(() => {
      // Best-effort only: the browser may decline.
    });
  } catch {
    // Best-effort only: the API may not exist.
  }
}
