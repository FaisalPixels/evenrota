/**
 * Applying a reviewed rota import (plan 007 Step 4): one pure function that
 * returns the new DepartmentRecord. Never writes imported Calls into
 * `record.history` — monthInput() already counts earlier months' Calls, so
 * writing them twice would double-count the Call Gap and fairness.
 */
import type { Call, ISODate, MonthKey, Slot } from '@rota/engine';
import { monthDates, monthOf, slotStaffingCount, staffingCountProblem } from '@rota/engine';
import { cellNames, type CellNameMode } from './cellNames';
import { t } from '../../i18n';
import { nameKey, normalisePhone, unitNameKey } from '../names';
import { personKey } from './identity';
import type { GradeHint } from './parse';
import type { DepartmentRecord, Revision } from '../../state/types';

export interface SlotHours {
  weekday: { start: string; hours: number };
  weekend?: { start: string; hours: number };
  holiday?: { start: string; hours: number };
}

export interface ImportSlotChoice {
  /** The parsed column this choice came from; apply reads months' mapping instead. */
  col?: number;
  include: boolean;
  name: string;
  /** The parsed header's grade hint: the same key source collectPeople used. */
  gradeHint?: GradeHint;
  gradeId?: string;
  hours: SlotHours;
  balanceGroup?: string;
  weekendBlock?: boolean;
  count?: Slot['count'];
  nameMode?: CellNameMode;
  updateExistingCount?: boolean;
}

export interface ImportPersonChoice {
  key: string;
  name: string;
  hint: GradeHint;
  gradeId?: string;
  phone?: string;
  unitId?: string;
  /** Restores the leading 0 on 9-digit numbers starting with 5 (Saudi mobiles). */
  restoreLeadingZero?: boolean;
  /** When set, this person is the same as the target key and creates no Doctor. */
  mergedIntoKey?: string;
}

export interface ImportAttachmentChoice {
  residentKey: string;
  consultantKey: string;
  /**
   * The first day. The wizard reads each file's Units table for its own
   * month (finding 17); without it the Attachment starts on the first day
   * of the earliest imported month.
   */
  from?: ISODate;
  end: ISODate;
}

export interface ImportUnitChoice {
  name: string;
  attachments: ImportAttachmentChoice[];
}

export interface ImportMonthChoice {
  month: MonthKey;
  fileName: string;
  revisionLabel?: string;
  revisionDate?: ISODate;
  /**
   * Replacing an existing MonthRecord (its Draft, Pins, Revisions and
   * deadlines) needs this explicit authorisation; without it the month is
   * left exactly as it is (plan 017 F4).
   */
  replaceExisting?: boolean;
  /** The parsed data rows, carried from the parser. */
  rows: { date: ISODate; names: (string | null)[] }[];
  /** Which reviewed Slot each parsed column maps to (included ones only). */
  slotChoices: { col: number; slot: ImportSlotChoice }[];
}

export interface ImportPlan {
  slots: ImportSlotChoice[];
  people: ImportPersonChoice[];
  units: ImportUnitChoice[];
  months: ImportMonthChoice[];
  firstMonth: MonthKey;
  heading?: { organisation: string; title: string };
  signatures?: { name: string; title: string }[];
}

/**
 * The identity of a Slot name: trimmed, whitespace collapsed and
 * case-folded, with digits and punctuation kept ("Junior 1" ≠ "Junior 2").
 */
export function slotNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * The ids and clock an apply needs, injected so the Apple core passes
 * Swift's (deterministic goldens) and the web defaults to its own.
 */
export interface RotaApplyDeps {
  newId?(): string;
  now?(): string;
}

/**
 * Applies the plan. Warnings (skipped attachments, unresolvable names) are
 * appended to the optional `warnings` array so the caller can show them.
 */
export function applyRotaImport(record: DepartmentRecord, plan: ImportPlan, warnings: string[] = [], deps: RotaApplyDeps = {}): DepartmentRecord {
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const now = deps.now ?? (() => new Date().toISOString());
  for (const choice of plan.slots) {
    const problem = staffingCountProblem(choice.count);
    if (problem) { warnings.push(t('setup.slot.count.invalid')); return record; }
  }
  // F7: a non-merged person needs a real Grade of this department — there is
  // no first-Grade fallback. Validating before anything is built means an
  // invalid plan throws with no mutation and no partial record.
  const gradeIds = new Set(record.department.grades.map((g) => g.id));
  const gradeless = plan.people
    .filter((person) => !person.mergedIntoKey && (person.gradeId === undefined || !gradeIds.has(person.gradeId)))
    .map((person) => person.name);
  if (gradeless.length > 0) throw new Error(t('importRota.error.gradeRequired', { names: gradeless.join(', ') }));

  const resolvedIds = new Map<string, string>();

  function resolveId(key: string): string | undefined {
    const seen = new Set<string>();
    let current: ImportPersonChoice | undefined = plan.people.find((p) => p.key === key);
    while (current?.mergedIntoKey && !seen.has(current.key)) {
      seen.add(current.key);
      current = plan.people.find((p) => p.key === current!.mergedIntoKey);
    }
    if (!current) return undefined;
    return resolvedIds.get(current.key);
  }

  // Doctors: link existing ones by personKey (name + Grade), create the rest.
  const doctors = [...record.department.doctors];
  for (const person of plan.people) {
    const targetKey = person.mergedIntoKey ?? person.key;
    if (person.mergedIntoKey) continue; // merges resolve through their target
    const importedPhone =
      person.phone && person.restoreLeadingZero && /^5\d{8}$/.test(person.phone) ? `0${person.phone}` : person.phone;
    const existing = doctors.find((doc) => nameKey(doc.name) === nameKey(person.name) && doc.gradeId === person.gradeId);
    if (existing) {
      resolvedIds.set(targetKey, existing.id);
      // A linked Doctor keeps their identity: the phone is only ever filled
      // in, never overwritten, and a difference is named (206i).
      if (!existing.phone && importedPhone) {
        doctors[doctors.indexOf(existing)] = { ...existing, phone: importedPhone };
      } else if (existing.phone && importedPhone && normalisePhone(existing.phone) !== normalisePhone(importedPhone)) {
        warnings.push(t('importRota.warning.phoneKept', { name: existing.name }));
      }
      continue;
    }
    const phone = importedPhone;
    const id = newId();
    resolvedIds.set(targetKey, id);
    doctors.push({
      id,
      name: person.name,
      gradeId: person.gradeId!, // the validation above rejected every Grade-less, non-merged person
      ...(phone ? { phone } : {}),
      ...(person.unitId ? { unitId: person.unitId } : {}),
    });
  }

  // Slots: append included ones in header order, skipping existing names.
  // Slot names match on slotNameKey, never on the letters-only nameKey:
  // "Junior 1" and "Junior 2" are two Slots.
  // Choices are keyed by value, not object identity: the plan crosses the
  // core bridge as JSON, which breaks identity between plan.slots and the
  // months' slotChoices entries. Two choices with byte-identical JSON share
  // one Slot — they are interchangeable.
  const slots = [...record.department.slots];
  const slotIds = new Map<string, string>();
  const slotKey = (slot: ImportSlotChoice): string => JSON.stringify(slot);
  for (const slot of plan.slots) {
    if (!slot.include) continue;
    const existing = slots.find((s) => slotNameKey(s.name) === slotNameKey(slot.name));
    if (existing) {
      slotIds.set(slotKey(slot), existing.id);
      if (JSON.stringify(existing.count) !== JSON.stringify(slot.count)) {
        if (slot.updateExistingCount) {
          const updated = { ...existing }; delete updated.count;
          if (slot.count) updated.count = slot.count;
          slots[slots.indexOf(existing)] = updated;
        } else warnings.push(t('importRota.staffing.existing', { slot: existing.name }));
      }
      continue;
    }
    const id = newId();
    slotIds.set(slotKey(slot), id);
    slots.push({
      id,
      name: slot.name,
      gradeIds: slot.gradeId ? [slot.gradeId] : [],
      hours: slot.hours,
      ...(slot.count ? { count: slot.count } : {}),
      ...(slot.balanceGroup ? { balanceGroup: slot.balanceGroup } : {}),
      ...(slot.weekendBlock ? { weekendBlock: true } : {}),
    });
  }

  // Units: add missing ones, matched by unitNameKey (plan 207 R2): an
  // imported "UNIT  old" matches an existing "Unit Old", and "وحدة ١"
  // matches "وحدة ۱" — while "Unit 1" and "Unit 2" stay two Units.
  const units = [...record.department.units];
  const unitIds = new Map(units.map((unit) => [unitNameKey(unit.name), unit.id]));
  for (const unit of plan.units) {
    if (unitIds.has(unitNameKey(unit.name))) continue;
    const id = newId();
    unitIds.set(unitNameKey(unit.name), id);
    units.push({ id, name: unit.name });
  }

  // Attachments: from their own first day (else the first day of the
  // earliest imported month) to the chosen end. Skip overlaps and unknown
  // people, with a warning each that names both people, as callUnmatched
  // does. An overlap is per RESIDENT, whichever consultant they are
  // attached to.
  const attachments = [...record.department.attachments];
  const nameOfKey = (key: string): string => plan.people.find((p) => p.key === key)?.name ?? key;
  const earliest = plan.months.length
    ? plan.months.flatMap((m) => monthDates(m.month)).sort()[0]!
    : (plan.firstMonth + '-01' as ISODate);
  for (const unit of plan.units) {
    for (const attachment of unit.attachments) {
      const residentId = resolveId(attachment.residentKey);
      const consultantId = resolveId(attachment.consultantKey);
      if (!residentId || !consultantId) {
        warnings.push(
          t('importRota.warning.attachmentUnknown', {
            resident: nameOfKey(attachment.residentKey),
            consultant: nameOfKey(attachment.consultantKey),
          }),
        );
        continue;
      }
      const from = attachment.from ?? earliest;
      const overlaps = attachments.some(
        (existing) => existing.residentId === residentId && existing.from <= attachment.end && existing.to >= from,
      );
      if (overlaps) {
        warnings.push(
          t('importRota.warning.attachmentOverlap', {
            resident: nameOfKey(attachment.residentKey),
            consultant: nameOfKey(attachment.consultantKey),
          }),
        );
        continue;
      }
      attachments.push({ residentId, consultantId, from, to: attachment.end });
    }
  }

  // Months: one Call per non-blank cell of an included Slot column. An
  // existing MonthRecord is skipped unless the plan explicitly replaces it.
  // A row dated outside the month is spill (plan 017 F5) and never lands here.
  const months = { ...record.months };
  for (const month of plan.months) {
    if (record.months[month.month] && month.replaceExisting !== true) {
      warnings.push(t('importRota.warning.monthKept', { month: month.month }));
      continue;
    }
    const keptRows = month.rows.filter((row) => monthOf(row.date) === month.month);
    if (keptRows.length !== month.rows.length) {
      // The months the dropped rows fell in, with their counts (206i).
      const dropped = month.rows.filter((row) => monthOf(row.date) !== month.month);
      const byMonth = new Map<MonthKey, number>();
      for (const row of dropped) byMonth.set(monthOf(row.date), (byMonth.get(monthOf(row.date)) ?? 0) + 1);
      const detail = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([m, n]) => `${m}: ${n}`).join(', ');
      warnings.push(t('importRota.rowsOutside', { n: dropped.length, month: month.month, counts: detail }));
    }
    const calls: Call[] = [];
    for (const row of keptRows) {
      for (const { col, slot } of month.slotChoices) {
        // A month's columns always resolve to one of the plan's Slots
        // (buildPlan pairs them); a hand-built plan that does not is rejected.
        const slotId = slotIds.get(slotKey(slot));
        if (!slotId) throw new Error(`The plan's month ${month.month} maps a column to "${slot.name}", which is not one of the plan's Slots.`);
        const names = cellNames(row.names[col], slot.nameMode);
        const seen = new Set<string>();
        for (const name of names) {
          const key = personKey(name, slot.gradeHint ?? 'unknown');
          const doctorId = resolveId(key) ?? resolveId(personKey(name, 'unknown'));
          if (!doctorId) { warnings.push(t('importRota.warning.callUnmatched', { date: row.date, name })); continue; }
          if (seen.has(doctorId) || calls.some(c => c.date === row.date && c.slotId === slotId && c.doctorId === doctorId)) {
            warnings.push(t('importRota.staffing.duplicate', { date: row.date, name })); continue;
          }
          seen.add(doctorId);
          calls.push({ date: row.date, slotId, doctorId });
        }
        const effective = slots.find(s => s.id === slotId)!;
        const required = slotStaffingCount(effective, row.date, record.department.weekendDays, record.department.holidays.some(h => h.from <= row.date && row.date <= h.to));
        const assigned = new Set(calls.filter(c => c.date === row.date && c.slotId === effective.id).map(c => c.doctorId)).size;
        if (assigned > required) { warnings.push(t('importRota.staffing.capacity', { date: row.date, slot: effective.name, assigned, required })); return record; }
      }
    }
    const number = Number(month.revisionLabel?.match(/(\d+)/)?.[1] ?? 0);
    const revision: Revision = {
      number,
      publishedAt: month.revisionDate ? `${month.revisionDate}T12:00:00` : now(),
      calls,
      changes: [],
      importedFrom: month.fileName,
    };
    months[month.month] = { month: month.month, draft: calls, pinned: [], revisions: [revision] };
  }

  return {
    ...record,
    department: { ...record.department, slots, doctors, units, attachments },
    months,
    firstMonth: plan.firstMonth,
    // The heading and the signatures are separate choices: either applies
    // on its own tick.
    exportLayout: {
      ...record.exportLayout,
      ...(plan.heading ? { organisation: plan.heading.organisation, title: plan.heading.title } : {}),
      ...(plan.signatures ? { signatures: plan.signatures } : {}),
    },
  };
}

/**
 * Signature pairs without repeats: several months' files usually carry the
 * same signature block, which must be stored once. Pairs match on name and
 * title with whitespace collapsed and case folded; the first spelling wins.
 */
export function uniqueSignatures(signatures: { name: string; title: string }[]): { name: string; title: string }[] {
  const seen = new Set<string>();
  const key = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();
  return signatures.filter((signature) => {
    const id = `${key(signature.name)}\u0000${key(signature.title)}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}



/** The last day of the third month after `month` (April → 31 July). */
export function thirdMonthEnd(month: MonthKey): ISODate {
  const year = Number(month.slice(0, 4));
  const shifted = Number(month.slice(5, 7)) + 3;
  const endMonthKey = `${shifted > 12 ? year + 1 : year}-${String(shifted > 12 ? shifted - 12 : shifted).padStart(2, '0')}` as MonthKey;
  return monthDates(endMonthKey).at(-1)!;
}
