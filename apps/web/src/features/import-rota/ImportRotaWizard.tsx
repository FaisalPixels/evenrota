import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ISODate, MonthKey, Slot } from '@rota/engine';
import { monthDates, slotStaffingCount } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Dialog, Select, Table, Field } from '../../ui';
import { readTableFile, type Sheet } from '../../import/table';
import { nameKey } from '../../import/names';
import { hasRotaHeader, parseRotaGrid, spillRows, spillSummary, type GradeHint, type ParsedRota } from '../../import/rota/parse';
import { readRotaPdf, ScannedPdfError, type PdfRota } from '../../import/rota/pdf';
import { collectPeople, personKey, suggestMerges, suggestPerson, type Person } from '../../import/rota/identity';
import { cellNames, cellTokens, hasListSeparator, type CellNameMode } from '../../import/rota/cellNames';
import { staffingFromForm } from '../setup/ops';
import { isMarkerCell } from '../../import/names';
import { applyRotaImport, slotNameKey, thirdMonthEnd, uniqueSignatures, type ImportPlan, type ImportSlotChoice, type SlotHours } from '../../import/rota/apply';
import { attachmentRanges, type MonthPairing } from '../../import/rota/attachments';
import { mostWeekendsSingle } from './prefill';
import { useAppStore } from '../../state/store';
import { Checkbox } from '../setup/WeekdayPicker';

type Stage = 'files' | 'slots' | 'doctors' | 'units' | 'summary' | 'applied';

interface FileState {
  fileName: string;
  /** Accepted files always carry a month: a sheet without one is rejected at load (F8). */
  rota: ParsedRota & { month: MonthKey };
}

/** One failing file, never a library stack: the message names the file. */
interface FileError {
  fileName: string;
  message: string;
}

interface SlotChoiceState extends Omit<ImportSlotChoice, 'col'> {
  header: string;
  needsMode: boolean;
  weekdayCount: string;
  weekendCountDifferent: boolean;
  weekendCount: string;
  holidayCountDifferent: boolean;
  holidayCount: string;
  empty: boolean;
  /** The parsed column index, per file that carries this header. */
  cols: { fileName: string; col: number }[];
}

const TYPO_MAP: [RegExp, string][] = [
  [/assitant/gi, 'assistant'],
  [/jonior/gi, 'junior'],
];

export function fixSlotName(header: string): string {
  const fixed = TYPO_MAP.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), header.trim());
  // Keep acronyms (ER, PHC, OR) as written; only fully lowercase words are title-cased.
  return fixed
    .split(/\s+/)
    .map((word) => (word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function gradeForHint(hint: GradeHint, grades: { id: string; name: string }[]): string | undefined {
  const text = (name: string): boolean => {
    const lower = name.toLowerCase();
    if (hint === 'assistant') return /assi|specialist/.test(lower);
    if (hint === 'consultant') return /consult/.test(lower) && !/assi/.test(lower);
    if (hint === 'senior') return /senior/.test(lower);
    return /jun|jon/.test(lower);
  };
  return grades.find((g) => text(g.name))?.id;
}

const DEFAULT_HOURS: SlotHours = {
  weekday: { start: '16:00', hours: 15 },
  weekend: { start: '07:00', hours: 24 },
  holiday: { start: '07:00', hours: 24 },
};

function nextMonth(month: MonthKey): MonthKey {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * Why a parsed sheet or PDF table cannot be imported, or null when it can.
 * Every skip is shown with its file (and sheet) name: nothing is dropped
 * silently. `grid` is passed for spreadsheet sheets, whose header row may be
 * missing altogether.
 */
function skipReason(rota: ParsedRota, grid?: string[][]): string | null {
  if (grid && !hasRotaHeader(grid)) return t('importRota.reason.noHeader');
  if (rota.rows.length === 0) return t('importRota.reason.noDatedRows');
  if (rota.slotColumns.length === 0) return t('importRota.reason.noSlots');
  if (rota.month === null) return t('importRota.reason.noMonth');
  return null;
}

/** A name the Units tables give for a consultant or a resident, keyed like a person. */
interface UnitTableName {
  key: string;
  name: string;
  hint: 'consultant' | 'senior' | 'junior';
  units: string[];
}

/** Every consultant, senior and junior named in the files' Units tables, once per person key. */
function unitTableNames(rotas: ParsedRota[]): UnitTableName[] {
  const byKey = new Map<string, UnitTableName>();
  const add = (name: string, hint: UnitTableName['hint'], unit: string): void => {
    const key = personKey(name, hint);
    const entry = byKey.get(key) ?? { key, name, hint, units: [] };
    if (!entry.units.includes(unit)) entry.units.push(unit);
    byKey.set(key, entry);
  };
  for (const rota of rotas) {
    for (const unit of rota.units) {
      for (const row of unit.rows) {
        if (row.consultant) add(row.consultant, 'consultant', unit.unit);
        row.seniors.forEach((name) => add(name, 'senior', unit.unit));
        row.juniors.forEach((name) => add(name, 'junior', unit.unit));
      }
    }
  }
  return [...byKey.values()];
}

/** An Attachment's identity in the review: resident, consultant and first day. */
function attachmentId(attachment: { residentKey: string; consultantKey: string; from: ISODate }): string {
  return `${attachment.residentKey}|${attachment.consultantKey}|${attachment.from}`;
}

/** The rota's spill rows as a set, so the filters stay cheap and consistent. */
function spillSet(rota: ParsedRota): Set<ParsedRota['rows'][number]> {
  return new Set(spillRows(rota));
}

/**
 * The rota import wizard (plan 007): files, Slots, Doctors, Units and
 * Attachments, then months and summary. Nothing is saved before Confirm,
 * which applies the whole import in one store update.
 */
export function ImportRotaWizard({ onClose }: { onClose(): void }) {
  const record = useAppStore((s) => s.state.departments.find((r) => r.department.id === s.state.activeDepartmentId));
  const updateRecord = useAppStore((s) => s.updateRecord);
  const activeId = useAppStore((s) => s.state.activeDepartmentId);
  const navigate = useNavigate();

  const [stage, setStage] = useState<Stage>('files');
  const [files, setFiles] = useState<FileState[]>([]);
  const [fileErrors, setFileErrors] = useState<FileError[]>([]);
  const [reading, setReading] = useState(false);
  const [slotChoices, setSlotChoices] = useState<SlotChoiceState[]>([]);
  const [people, setPeople] = useState<(Person & { gradeId?: string; unitId?: string; restore?: boolean; mergedIntoKey?: string })[]>([]);
  const [restoreAll, setRestoreAll] = useState(false);
  const [attachmentEnds, setAttachmentEnds] = useState<Record<string, ISODate>>({});
  const [firstMonth, setFirstMonth] = useState<MonthKey | null>(null);
  const [useHeading, setUseHeading] = useState(false);
  const [useSignatures, setUseSignatures] = useState(false);
  /** Explicit per-month authorisation to replace an existing MonthRecord (F4). */
  const [replaceMonths, setReplaceMonths] = useState<Record<string, boolean>>({});
  /**
   * Units-table names that match no imported person, mapped by the
   * Scheduler to the person they mean ('' = not mapped). Keyed by the
   * name's own person key; only mapped names form Attachments.
   */
  const [unitNameMap, setUnitNameMap] = useState<Record<string, string>>({});
  const [appliedReports, setAppliedReports] = useState<string[] | null>(null);

  const dept = record?.department;
  if (!record || !dept) return null;

  const monthsFound = files.map((file) => file.rota.month);
  const latestMonth = monthsFound.slice().sort().at(-1);
  const suggestedFirstMonth: MonthKey | null = latestMonth ? nextMonth(latestMonth) : null;

  function monthCalls(rota: FileState['rota']): number {
    // The label describes what will be imported: the month's own rows only.
    const spill = spillSet(rota);
    return rota.rows.reduce((sum, row) => (spill.has(row) ? sum : sum + row.names.reduce((n, raw, col) => n + new Set(cellNames(raw, slotChoices.find(s => s.header.toLowerCase() === rota.slotColumns[col]!.header.toLowerCase())?.nameMode).map(nameKey)).size, 0)), 0);
  }

  function monthLabel(rota: FileState['rota']): string {
    return `${monthDates(rota.month).length} days, ${monthCalls(rota)} Calls`;
  }

  async function loadFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setReading(true);
    try {
      const next: FileState[] = [];
      const errors: FileError[] = [];
      /**
       * One parsed rota can hold two months (a two-month sheet, 206i): each
       * month enters review on its own, with the per-month duplicate check.
       * `skipMessage` is the already-formed rejection message, or null when
       * the rota is usable.
       */
      const addRota = (rota: ParsedRota, labelFor: (month: MonthKey) => string, skipMessage: string | null): void => {
        const usable = rota.month !== null && skipMessage === null;
        const parts: { month: MonthKey; rows: ParsedRota['rows'] }[] =
          usable && rota.extraMonth
            ? [
                { month: rota.month!, rows: rota.rows },
                { month: rota.extraMonth.month, rows: rota.extraMonth.rows },
              ]
            : usable
              ? [{ month: rota.month!, rows: rota.rows }]
              : [];
        if (parts.length === 0) {
          errors.push({ fileName: labelFor(rota.month ?? ('' as MonthKey)), message: skipMessage ?? t('importRota.reason.noMonth') });
          return;
        }
        for (const part of parts) {
          const fileName = parts.length > 1 ? labelFor(part.month) : labelFor(rota.month!);
          if (monthsFound.includes(part.month) || next.some((f) => f.rota.month === part.month)) {
            errors.push({ fileName, message: t('importRota.duplicateMonth', { month: part.month, name: fileName }) });
            continue;
          }
          next.push({ fileName, rota: { ...rota, month: part.month, rows: part.rows, extraMonth: undefined } });
        }
      };
      for (const file of Array.from(list)) {
        // Each file fails on its own: a good file can never clear a
        // sibling's error, and a bad one never loses the good months.
        // PDFs join the same flow: readRotaPdf yields one rota per page
        // with a header row (plan 008), then the checks below apply.
        if (file.name.toLowerCase().endsWith('.pdf')) {
          let rotas: PdfRota[];
          try {
            rotas = await readRotaPdf(file, undefined, dept!.grades);
          } catch (error) {
            errors.push({
              fileName: file.name,
              message: error instanceof ScannedPdfError ? error.message : t('importRota.fileError', { name: file.name }),
            });
            continue;
          }
          if (rotas.length === 0) {
            errors.push({ fileName: file.name, message: t('importRota.skippedFile', { file: file.name, reason: t('importRota.reason.noHeader') }) });
            continue;
          }
          // readRotaPdf returns one rota per month (a month continued or
          // repeated over pages is merged), so the duplicate check below only
          // ever rejects a month that another FILE already brought.
          rotas.forEach((rota) => {
            const pdfPart = t('importRota.pdfPart', { file: file.name, pages: rota.pages.join(', ') });
            // Only a two-month table needs the month spelled out in its name;
            // a month-per-page PDF is already named by its pages.
            const labelFor = (month: MonthKey): string =>
              rota.extraMonth ? `${pdfPart} — ${month}` : rotas.length > 1 ? pdfPart : file.name;
            const reason = skipReason(rota);
            const skipMessage = reason !== null || rota.month === null
              ? t('importRota.skippedFile', { file: labelFor(rota.month ?? ('' as MonthKey)), reason: reason ?? t('importRota.reason.noMonth') })
              : null;
            addRota(rota, labelFor, skipMessage);
          });
          continue;
        }
        let sheets: Sheet[];
        try {
          sheets = await readTableFile(file);
        } catch {
          errors.push({ fileName: file.name, message: t('importRota.fileError', { name: file.name }) });
          continue;
        }
        sheets.forEach((sheet, index) => {
          const rota = parseRotaGrid(sheet.grid, undefined, dept!.grades);
          const sheetLabel = sheet.sheetName ?? String(index + 1);
          const baseName = sheets.length > 1 ? `${file.name} — ${sheetLabel}` : file.name;
          // An unusable sheet (no header, no dated rows, no Slot columns) is
          // rejected before any date arithmetic (F6) with a message naming
          // the file, the sheet and the reason; valid sibling sheets still load.
          const reason = skipReason(rota, sheet.grid);
          const skipMessage =
            reason !== null || rota.month === null
              ? t('importRota.skippedSheet', { file: file.name, sheet: sheetLabel, reason: reason ?? t('importRota.reason.noMonth') })
              : null;
          addRota(rota, (month) => (rota.extraMonth ? `${baseName} — ${month}` : baseName), skipMessage);
        });
      }
      if (next.length) setFiles((prev) => [...prev, ...next]);
      if (errors.length) setFileErrors((prev) => [...prev, ...errors]);
    } finally {
      setReading(false);
    }
  }

  function startReview() {
    const all = files.map((f) => f.rota);
    // One slot row per unique header across files.
    const byHeader = new Map<string, SlotChoiceState>();
    for (const file of files) {
      file.rota.slotColumns.forEach((slot, position) => {
        const key = slot.header.toLowerCase();
        if (!byHeader.has(key)) {
          const weekendBlock = slot.gradeHint === 'consultant' && mostWeekendsSingle(file.rota.rows, position, dept!.weekendDays);
          byHeader.set(key, {
            header: slot.header,
            needsMode: files.some(f => f.rota.slotColumns.some((s, col) => s.header.toLowerCase() === key && f.rota.rows.some(row => hasListSeparator(row.names[col])))),
            nameMode: files.some(f => f.rota.slotColumns.some((s, col) => s.header.toLowerCase() === key && f.rota.rows.some(row => hasListSeparator(row.names[col])))) ? undefined : 'single',
            weekdayCount: String(dept!.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.weekday ?? 1),
            weekendCountDifferent: dept!.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.weekend !== undefined,
            weekendCount: String(dept!.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.weekend ?? 1),
            holidayCountDifferent: dept!.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.holiday !== undefined,
            holidayCount: String(dept!.slots.find(s => slotNameKey(s.name) === slotNameKey(fixSlotName(slot.header)))?.count?.holiday ?? 1),
            cols: [],
            empty: slot.empty,
            include: !slot.empty,
            name: fixSlotName(slot.header),
            gradeHint: slot.gradeHint,
            gradeId: gradeForHint(slot.gradeHint, dept!.grades),
            hours: DEFAULT_HOURS,
            // Two or more junior columns share a balance group (plan 007).
            ...(slot.gradeHint === 'junior' && file.rota.slotColumns.filter((s) => s.gradeHint === 'junior').length >= 2
              ? { balanceGroup: 'junior' }
              : {}),
            weekendBlock,
          });
        }
        byHeader.get(key)!.cols.push({ fileName: file.fileName, col: position });
      });
    }
    setSlotChoices([...byHeader.values()]);

    const collected = collectPeople(all);
    const isSaudi = record!.presetId === 'saudi-scfhs';
    setPeople(collected.map((p) => ({ ...p, gradeId: gradeForHint(p.hint, dept!.grades), restore: isSaudi })));
    setRestoreAll(isSaudi);
    // A Units-table spelling that matches nobody starts mapped to the close
    // spelling the merge rule suggests, if any; otherwise it stays unmapped.
    const defaults: Record<string, string> = {};
    for (const entry of unitTableNames(all)) {
      if (collected.some((person) => person.key === entry.key)) continue;
      defaults[entry.key] = suggestPerson(entry.name, entry.hint, collected)?.key ?? '';
    }
    setUnitNameMap(defaults);

    // Attachment ends start at their defaults (see buildUnitPlan); edits
    // are kept per Attachment.
    setAttachmentEnds({});
    setFirstMonth(suggestedFirstMonth);
    setUseHeading(!!all.some((rota) => rota.header.organisation && rota.header.title));
    setUseSignatures(all.some((rota) => rota.signatures.length > 0));
    setStage('slots');
  }

  function reviewedFiles(): ParsedRota[] {
    return files.map(file => ({ ...file.rota, nameModes: file.rota.slotColumns.map(column => slotChoices.find(s => s.header.toLowerCase() === column.header.toLowerCase())?.nameMode ?? 'single') }));
  }

  function continueToDoctors(): void {
    const collected = collectPeople(reviewedFiles());
    setPeople(collected.map(p => ({ ...people.find(old => old.key === p.key), ...p, gradeId: people.find(old => old.key === p.key)?.gradeId ?? gradeForHint(p.hint, dept!.grades), restore: people.find(old => old.key === p.key)?.restore ?? record!.presetId === 'saudi-scfhs' })));
    setStage('doctors');
  }

  const staffingWarnings = slotChoices.filter(s => s.include).flatMap(choice => {
    if (choice.needsMode && !choice.nameMode) return [t('importRota.staffing.chooseMode')];
    const parsedCount = staffingFromForm({ ...choice, initial: null });
    if (!parsedCount.ok) return [t('setup.slot.count.invalid')];
    const existing = dept.slots.find(s => slotNameKey(s.name) === slotNameKey(choice.name));
    const effective: Slot = existing && !choice.updateExistingCount ? existing : { id: existing?.id ?? choice.header, name: choice.name, gradeIds: [], hours: choice.hours, ...(parsedCount.count ? { count: parsedCount.count } : {}) };
    const warnings: string[] = [];
    for (const col of choice.cols) {
      const file = files.find(f => f.fileName === col.fileName)!;
      for (const row of file.rota.rows.filter(row => !spillSet(file.rota).has(row))) {
        const assigned = new Set(cellNames(row.names[col.col], choice.nameMode).map(nameKey)).size;
        const required = slotStaffingCount(effective, row.date, dept.weekendDays, dept.holidays.some(h => h.from <= row.date && row.date <= h.to));
        if (assigned > required) warnings.push(t('importRota.staffing.capacity', { date: row.date, slot: choice.name, assigned, required }));
      }
    }
    return warnings;
  });

  function observed(choice: SlotChoiceState): number {
    return Math.max(0, ...choice.cols.flatMap(col => files.find(f => f.fileName === col.fileName)!.rota.rows.map(row => new Set(cellNames(row.names[col.col], choice.nameMode).map(nameKey)).size)));
  }

  function patchSlot(header: string, change: Partial<SlotChoiceState>) {
    if (change.nameMode !== undefined) { setUnitNameMap({}); setAttachmentEnds({}); }
    setSlotChoices((list) => list.map((slot) => (slot.header === header ? { ...slot, ...change } : slot)));
  }

  function patchPerson(key: string, change: Partial<(typeof people)[number]>) {
    setPeople((list) => list.map((person) => (person.key === key ? { ...person, ...change } : person)));
  }

  const suggestions = useMemo(() => (stage === 'doctors' ? suggestMerges(people) : []), [stage, people]);

  // F7: every non-merged person needs a Grade of this department; Confirm
  // stays disabled until they have one.
  const gradeIds = new Set(dept.grades.map((g) => g.id));
  const gradeless = people.filter((p) => !p.mergedIntoKey && (p.gradeId === undefined || !gradeIds.has(p.gradeId)));
  const gradeError = gradeless.length > 0 ? t('importRota.error.gradeRequired', { names: gradeless.map((p) => p.name).join(', ') }) : null;
  // 206i: every included Slot needs a Grade too, with the same style of
  // message and the same Confirm gate.
  const gradelessSlots = slotChoices.filter((slot) => slot.include && (slot.gradeId === undefined || !gradeIds.has(slot.gradeId)));
  const slotGradeError = gradelessSlots.length > 0 ? t('importRota.error.slotGradeRequired', { names: gradelessSlots.map((slot) => slot.name).join(', ') }) : null;

  function buildPlan(converted: Map<SlotChoiceState, ImportSlotChoice>): ImportPlan {
    const all = files.map((f) => f.rota);
    return {
      slots: slotChoices.filter((slot) => slot.include).map((slot) => converted.get(slot)!),
      people: people.map((p) => ({
        key: p.key,
        name: p.name,
        hint: p.hint,
        gradeId: p.gradeId,
        phone: p.phone,
        restoreLeadingZero: restoreAll && p.restore === true,
        unitId: p.unitId,
        mergedIntoKey: p.mergedIntoKey,
      })),
      units: buildUnitPlan(),
      months: files.map((file) => ({
        month: file.rota.month,
        fileName: file.fileName,
        revisionLabel: file.rota.header.revisionLabel,
        revisionDate: file.rota.header.revisionDate,
        replaceExisting: !!replaceMonths[file.rota.month],
        // Spill rows never enter the month (plan 017 F5); apply filters
        // again for its other callers.
        rows: file.rota.rows.filter((row) => !spillSet(file.rota).has(row)),
        slotChoices: file.rota.slotColumns.flatMap((slot, position) => {
          const choice = slotChoices.find((s) => s.header.toLowerCase() === slot.header.toLowerCase());
          return choice && choice.include ? [{ col: position, slot: converted.get(choice)! }] : [];
        }),
      })),
      firstMonth: firstMonth!,
      heading: useHeading
        ? {
            organisation: all.map((rota) => rota.header.organisation).find(Boolean) ?? record!.exportLayout.organisation,
            title: all.map((rota) => rota.header.title).find(Boolean) ?? record!.exportLayout.title,
          }
        : undefined,
      // Several months' files usually repeat one signature block: store it once.
      signatures: useSignatures ? uniqueSignatures(all.flatMap((rota) => rota.signatures)) : undefined,
    };
  }

  /** The imported person a Units-table name means: the same person key, else the Scheduler's mapping. */
  function unitPerson(name: string, hint: UnitTableName['hint']): (typeof people)[number] | undefined {
    const key = personKey(name, hint);
    const exact = people.find((p) => p.key === key);
    if (exact) return exact;
    const mapped = unitNameMap[key];
    return mapped ? people.find((p) => p.key === mapped) : undefined;
  }

  /**
   * Units and Attachments (finding 17). Each file's Units table describes
   * its own month, so a pairing read from month M covers M; the same
   * pairing in consecutive months is one Attachment, and a pairing in the
   * latest imported month runs to the editable end (default: the last day
   * of the third month after it).
   */
  function buildUnitPlan(): ImportPlan['units'] {
    const byName = new Map<string, ImportPlan['units'][number]>();
    const pairings: MonthPairing[] = [];
    for (const file of files) {
      for (const unit of file.rota.units) {
        if (!byName.has(unit.unit)) byName.set(unit.unit, { name: unit.unit, attachments: [] });
        // Row by row: each consultant takes the residents written on their
        // own row of the Units table, never the whole Unit's.
        for (const row of unit.rows) {
          const consultantPerson = row.consultant ? unitPerson(row.consultant, 'consultant') : undefined;
          if (!consultantPerson) continue;
          const residents = [...row.juniors.map((name) => unitPerson(name, 'junior')), ...row.seniors.map((name) => unitPerson(name, 'senior'))];
          for (const resident of residents) {
            if (resident) pairings.push({ month: file.rota.month, unit: unit.unit, residentKey: resident.key, consultantKey: consultantPerson.key });
          }
        }
      }
    }
    if (!latestMonth) return [...byName.values()];
    for (const range of attachmentRanges(pairings, latestMonth, defaultEnd())) {
      byName.get(range.unit)!.attachments.push({
        residentKey: range.residentKey,
        consultantKey: range.consultantKey,
        from: range.from,
        end: attachmentEnds[attachmentId(range)] ?? range.to,
      });
    }
    return [...byName.values()];
  }

  function defaultEnd(): ISODate {
    // The last day of the THIRD month after the latest import (April → 31 July).
    // Only reachable once files are loaded, so latestMonth is set.
    return thirdMonthEnd(latestMonth!);
  }

  const signatureCount = uniqueSignatures(files.flatMap((file) => file.rota.signatures)).length;
  const unmatchedUnitNames = unitTableNames(files.map((file) => file.rota)).filter((entry) => !people.some((p) => p.key === entry.key));

  // The 'applied' stage renders the report and is not part of the nav.
  const navStages: ('files' | 'slots' | 'doctors' | 'units' | 'summary')[] = ['files', 'slots', 'doctors', 'units', 'summary'];

  return (
    <Dialog open onClose={onClose}>
      <div className="flex max-h-[85vh] w-[46rem] flex-col gap-3 overflow-y-auto">
        <h3 className="text-lg font-medium">{t('importRota.heading')}</h3>
        <nav aria-label={t('importRota.stagesNav')} className="flex flex-wrap gap-1 text-xs text-muted">
          {navStages.map((s, i) => (
            <span key={s} className={s === stage ? 'font-medium text-accent' : ''}>
              {i + 1}. {t(`importRota.stage.${s}`)}
            </span>
          ))}
        </nav>

        {stage === 'files' && (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-start">
              <span className="text-sm font-medium text-text">{t('importRota.files')}</span>
              <input
                type="file"
                multiple
                accept=".xlsx,.pdf"
                onChange={(e) => {
                  void loadFiles(e.target.files);
                  // Clear the input so choosing the same file again after a
                  // failure still fires a change event.
                  e.target.value = '';
                }}
                className="text-sm"
              />
            </label>
            {fileErrors.map((fileError, index) => (
              <p key={`${fileError.fileName}-${index}`} className="text-sm text-hard">
                {fileError.message}
              </p>
            ))}
            {files.length > 0 && (
              <Table>
                <tbody>
                  {files.map((file) => (
                    <tr key={file.fileName} className="border-b border-surface-2">
                      <td className="p-2">{file.fileName}</td>
                      <td className="p-2">{t('importRota.monthSummary', { month: file.rota.month, summary: monthLabel(file.rota) })}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            {files.flatMap((file) =>
              file.rota.warnings.map((warning, ordinal) => (
                // Per-file warning keys use file identity + ordinal, never the
                // message text (F8).
                <p key={`${file.fileName}-${ordinal}`} className="text-xs text-strict">
                  {warning}
                </p>
              )),
            )}
            {files
              .map((file) => spillSummary(file.rota))
              .filter((warning): warning is string => warning !== null)
              .map((warning, ordinal) => (
                <p key={`spill-${ordinal}`} className="text-xs text-strict">
                  {warning}
                </p>
              ))}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                {t('importRota.cancel')}
              </Button>
              <Button disabled={reading || files.length === 0} onClick={startReview}>
                {t('importRota.continue')}
              </Button>
            </div>
          </div>
        )}

        {stage === 'slots' && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-strict">{t('importRota.slotHoursWarning')}</p>
            <Table>
              <thead>
                <tr className="border-b border-surface-2">
                  <th scope="col" className="p-2 text-start">{t('importRota.col.include')}</th>
                  <th scope="col" className="p-2 text-start">{t('importRota.col.slot')}</th>
                  <th scope="col" className="p-2 text-start">{t('setup.col.grade')}</th>
                  <th scope="col" className="p-2 text-start">{t('importRota.col.balance')}</th>
                  <th scope="col" className="p-2 text-start">{t('importRota.col.weekendBlock')}</th>
                  <th scope="col" className="p-2 text-start">{t('setup.slot.staffing')}</th>
                </tr>
              </thead>
              <tbody>
                {slotChoices.map((slot) => (
                  <tr key={slot.header} className="border-b border-surface-2 align-top">
                    <td className="p-2">
                      <div className="flex flex-col gap-1">
                        <Checkbox label={t('importRota.includeSlot', { slot: slot.header })} checked={slot.include} onChange={(on: boolean) => patchSlot(slot.header, { include: on })} />
                      </div>
                    </td>
                    <td className="p-2">
                      <input
                        value={slot.name}
                        aria-label={t('importRota.slotName', { header: slot.header })}
                        onChange={(e) => patchSlot(slot.header, { name: e.target.value })}
                        className="w-40 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                      />
                      {slot.empty && <span className="block text-xs text-muted">{t('importRota.noNames')}</span>}
                    </td>
                    <td className="p-2">
                      <div className="flex flex-col gap-1">
                        <Select
                          aria-label={t('importRota.gradeOf', { slot: slot.header })}
                          value={slot.gradeId ?? ''}
                          onChange={(e) => patchSlot(slot.header, { gradeId: e.target.value || undefined })}
                          options={[{ value: '', label: t('importRota.grade.none') }, ...dept.grades.map((g) => ({ value: g.id, label: g.name }))]}
                        />
                        {!slot.gradeId && <span className="block text-xs font-semibold text-text">{t('importRota.check')}</span>}
                      </div>
                    </td>
                    <td className="p-2">
                      <Select
                        aria-label={t('importRota.balanceOf', { slot: slot.header })}
                        value={slot.balanceGroup ?? ''}
                        onChange={(e) => patchSlot(slot.header, { balanceGroup: e.target.value || undefined })}
                        options={[{ value: '', label: t('importRota.balance.none') }, { value: 'junior', label: 'junior' }]}
                      />
                    </td>
                    <td className="p-2">
                      <Checkbox
                        label={t('importRota.weekendBlockFor', { slot: slot.header })}
                        checked={!!slot.weekendBlock}
                        onChange={(on: boolean) => patchSlot(slot.header, { weekendBlock: on })}
                      />
                    </td>
                    <td className="p-2">
                      <div className="flex min-w-52 flex-col gap-3">
                        <Select aria-label={t('importRota.staffing.mode', { slot: slot.header })} value={slot.nameMode ?? ''} onChange={e => patchSlot(slot.header, { nameMode: e.target.value as CellNameMode })} options={[...(slot.needsMode ? [{ value: '', label: t('importRota.staffing.chooseMode') }] : []), { value: 'single', label: t('importRota.staffing.single') }, { value: 'list', label: t('importRota.staffing.list') }]} />
                        <Field label={`${slot.header}: ${t('setup.slot.count.weekday')}`} inputMode="numeric" value={slot.weekdayCount} onChange={e => patchSlot(slot.header, { weekdayCount: e.target.value })} />
                        <Checkbox label={t('setup.slot.count.weekendDifferent')} checked={slot.weekendCountDifferent} onChange={on => patchSlot(slot.header, { weekendCountDifferent: on })} />
                        {slot.weekendCountDifferent && <Field label={`${slot.header}: ${t('setup.slot.count.weekend')}`} inputMode="numeric" value={slot.weekendCount} onChange={e => patchSlot(slot.header, { weekendCount: e.target.value })} />}
                        <Checkbox label={t('setup.slot.count.holidayDifferent')} checked={slot.holidayCountDifferent} onChange={on => patchSlot(slot.header, { holidayCountDifferent: on })} />
                        {slot.holidayCountDifferent && <Field label={`${slot.header}: ${t('setup.slot.count.holiday')}`} inputMode="numeric" value={slot.holidayCount} onChange={e => patchSlot(slot.header, { holidayCount: e.target.value })} />}
                        <p className="text-xs text-muted">{t('setup.slot.count.hint')}</p>
                        <p className="text-xs text-muted">{t('importRota.staffing.observed', { count: observed(slot) })}</p>
                        {slot.nameMode === 'list' && slot.cols.some(col => files.find(f => f.fileName === col.fileName)!.rota.rows.some(row => cellTokens(row.names[col.col], 'list').some(isMarkerCell))) && <p className="text-xs text-strict">{t('importRota.staffing.markers')}</p>}
                        {dept.slots.some(s => slotNameKey(s.name) === slotNameKey(slot.name)) && <Checkbox label={t('importRota.staffing.update')} checked={!!slot.updateExistingCount} onChange={on => patchSlot(slot.header, { updateExistingCount: on })} />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {staffingWarnings.length > 0 && <div role="alert" className="text-sm text-hard">{[...new Set(staffingWarnings)].slice(0, 5).map(message => <p key={message}>{message}</p>)}</div>}
            {slotGradeError && (
              <p className="text-sm text-hard" role="alert">
                {slotGradeError}
              </p>
            )}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('files')}>
                {t('importRota.back')}
              </Button>
              <Button disabled={staffingWarnings.length > 0} onClick={continueToDoctors}>{t('importRota.continue')}</Button>
            </div>
          </div>
        )}

        {stage === 'doctors' && (
          <div className="flex flex-col gap-3">
            <Checkbox label={t('importRota.restoreZero')} checked={restoreAll} onChange={setRestoreAll} />
            <Table>
              <thead>
                <tr className="border-b border-surface-2">
                  <th scope="col" className="p-2 text-start">{t('setup.col.name')}</th>
                  <th scope="col" className="p-2 text-start">{t('setup.col.grade')}</th>
                  <th scope="col" className="p-2 text-start">{t('setup.col.phone')}</th>
                  <th scope="col" className="p-2 text-start">{t('importRota.col.unit')}</th>
                  <th scope="col" className="p-2 text-start">{t('importRota.col.calls')}</th>
                </tr>
              </thead>
              <tbody>
                {people.map((person) => {
                  const flagged = person.hint === 'unknown' || person.appearances === 0 || person.suspect === true;
                  const existing = dept.doctors.find(
                    (doc) => nameKey(doc.name) === nameKey(person.name) && person.gradeId && doc.gradeId === person.gradeId,
                  );
                  return (
                    <tr key={person.key} className="border-b border-surface-2 align-top">
                      <td className="p-2">
                        <input
                          value={person.name}
                          aria-label={t('importRota.nameOf', { person: person.key })}
                          onChange={(e) => patchPerson(person.key, { name: e.target.value })}
                          className="w-32 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                        />
                        {existing && <span className="block text-xs text-muted">{t('importRota.linked')}</span>}
                        {flagged && <span className="block text-xs font-semibold text-text">{t('importRota.check')}</span>}
                      </td>
                      <td className="p-2">
                        <Select
                          aria-label={t('importRota.gradeOf', { slot: person.name })}
                          value={person.gradeId ?? ''}
                          onChange={(e) => patchPerson(person.key, { gradeId: e.target.value || undefined })}
                          options={[{ value: '', label: t('importRota.grade.none') }, ...dept.grades.map((g) => ({ value: g.id, label: g.name }))]}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          value={person.phone ?? ''}
                          aria-label={t('importRota.phoneOf', { person: person.name })}
                          onChange={(e) => patchPerson(person.key, { phone: e.target.value.trim() || undefined })}
                          className="w-28 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                        />
                      </td>
                      <td className="p-2">
                        <Select
                          aria-label={t('importRota.unitOf', { person: person.name })}
                          value={person.unitId ?? ''}
                          onChange={(e) => patchPerson(person.key, { unitId: e.target.value || undefined })}
                          options={[{ value: '', label: t('importRota.unit.none') }, ...dept.units.map((unit) => ({ value: unit.id, label: unit.name }))]}
                        />
                      </td>
                      <td className="p-2">{person.appearances}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            {suggestions.length > 0 && (
              <div className="flex flex-col gap-2">
                <h4 className="text-sm font-medium">{t('importRota.merges')}</h4>
                {suggestions.map((suggestion) => {
                  const merged = people.find((p) => p.key === suggestion.merge)?.mergedIntoKey === suggestion.keep;
                  return (
                    <div key={suggestion.merge} className="flex flex-wrap items-center gap-2 text-sm">
                      <span>{suggestion.reason}</span>
                      {merged ? (
                        <Badge variant="ok">{t('importRota.merged')}</Badge>
                      ) : (
                        <Button variant="secondary" onClick={() => patchPerson(suggestion.merge, { mergedIntoKey: suggestion.keep })}>
                          {t('importRota.merge')}
                        </Button>
                      )}
                      <Button variant="ghost" onClick={() => patchPerson(suggestion.merge, { mergedIntoKey: undefined })}>
                        {t('importRota.keepSeparate')}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
            {gradeError && (
              <p className="text-sm text-hard" role="alert">
                {gradeError}
              </p>
            )}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('slots')}>
                {t('importRota.back')}
              </Button>
              <Button onClick={() => setStage('units')}>{t('importRota.continue')}</Button>
            </div>
          </div>
        )}

        {stage === 'units' && (
          <div className="flex flex-col gap-3">
            {unmatchedUnitNames.length > 0 && (
              <div className="flex flex-col gap-2">
                <h4 className="text-sm font-medium">{t('importRota.unmatched.heading')}</h4>
                <p className="text-xs text-muted">{t('importRota.unmatched.help')}</p>
                {unmatchedUnitNames.map((entry) => (
                  <div key={entry.key} className="flex flex-wrap items-center gap-2 text-sm">
                    <span>{t('importRota.unmatched.name', { name: entry.name, role: t(`importRota.role.${entry.hint}`), units: entry.units.join(', ') })}</span>
                    <Select
                      aria-label={t('importRota.unmatched.select', { name: entry.name })}
                      value={unitNameMap[entry.key] ?? ''}
                      onChange={(e) => setUnitNameMap((prev) => ({ ...prev, [entry.key]: e.target.value }))}
                      options={[
                        { value: '', label: t('importRota.unmatched.none') },
                        ...people.filter((p) => p.hint === entry.hint && !p.mergedIntoKey).map((p) => ({ value: p.key, label: p.name })),
                      ]}
                    />
                  </div>
                ))}
              </div>
            )}
            {buildUnitPlan().map((unit) => (
              <Card key={unit.name} className="flex flex-col gap-2">
                <h4 className="font-medium">{unit.name}</h4>
                {unit.attachments.length === 0 ? (
                  <p className="text-xs text-muted">{t('importRota.noAttachments')}</p>
                ) : (
                  unit.attachments.map((attachment) => {
                    const resident = people.find((p) => p.key === attachment.residentKey);
                    const consultant = people.find((p) => p.key === attachment.consultantKey);
                    const key = attachmentId({ ...attachment, from: attachment.from! });
                    const notes = files
                      .flatMap((f) => f.rota.units)
                      .filter((unit2) => unit2.unit === unit.name)
                      .flatMap((unit2) => unit2.notes);
                    return (
                      <div key={key} className="flex flex-wrap items-center gap-2 text-sm">
                        <span>
                          {resident?.name} → {consultant?.name}
                        </span>
                        <span>{t('importRota.attachmentFrom', { from: attachment.from ?? '' })}</span>
                        <input
                          type="date"
                          value={attachment.end}
                          aria-label={t('importRota.endOf', { resident: resident?.name ?? '', consultant: consultant?.name ?? '', from: attachment.from ?? '' })}
                          onChange={(e) => setAttachmentEnds((prev) => ({ ...prev, [key]: e.target.value as ISODate }))}
                          className="rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                        />
                        {notes.length > 0 && <span className="text-xs text-muted">{notes.join('; ')}</span>}
                      </div>
                    );
                  })
                )}
              </Card>
            ))}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('doctors')}>
                {t('importRota.back')}
              </Button>
              <Button onClick={() => setStage('summary')}>{t('importRota.continue')}</Button>
            </div>
          </div>
        )}

        {stage === 'summary' && (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-start">
              <span className="text-sm font-medium text-text">{t('importRota.startScheduling')}</span>
              <input
                type="month"
                value={firstMonth ?? ''}
                onChange={(e) => setFirstMonth((e.target.value || null) as MonthKey | null)}
                className="w-44 rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
              />
            </label>
            <ul className="flex list-disc flex-col gap-1 ps-5 text-sm">
              {files.map((file) => (
                <li key={file.fileName}>
                  {record.months[file.rota.month] && !replaceMonths[file.rota.month]
                    ? t('importRota.storedAsKept', { month: file.rota.month })
                    : firstMonth && file.rota.month < firstMonth
                      ? t('importRota.storedAsHistory', { month: file.rota.month })
                      : t('importRota.storedAsPublished', { month: file.rota.month })}
                </li>
              ))}
            </ul>
            {files.some((file) => record.months[file.rota.month]) && (
              <div className="flex flex-col gap-2 rounded-md border border-surface-2 bg-surface-2 p-3">
                <p className="text-sm font-medium text-text">{t('importRota.existingMonths')}</p>
                {files
                  .filter((file) => record.months[file.rota.month])
                  .map((file) => {
                    const existing = record.months[file.rota.month]!;
                    const deadlines = [existing.requestDeadline, existing.dueDate].filter(Boolean).join(', ');
                    return (
                      <Checkbox
                        key={file.fileName}
                        checked={!!replaceMonths[file.rota.month]}
                        onChange={(on: boolean) => setReplaceMonths((prev) => ({ ...prev, [file.rota.month]: on }))}
                        label={t('importRota.replaceMonth', {
                          month: file.rota.month,
                          draft: existing.draft.length,
                          pinned: existing.pinned.length,
                          revisions: existing.revisions.map((r) => r.number).join(', '),
                          deadlines: deadlines || t('importRota.noDeadlines'),
                        })}
                      />
                    );
                  })}
                <p className="text-xs text-muted">{t('importRota.replacementNote')}</p>
              </div>
            )}
            {files.some((file) => file.rota.header.organisation && file.rota.header.title) && (
              <Checkbox
                label={t('importRota.useHeading', {
                  organisation: files.map((f) => f.rota.header.organisation).find(Boolean) ?? '',
                  title: files.map((f) => f.rota.header.title).find(Boolean) ?? '',
                })}
                checked={useHeading}
                onChange={setUseHeading}
              />
            )}
            {signatureCount > 0 && (
              <Checkbox
                label={signatureCount === 1 ? t('importRota.useSignature') : t('importRota.useSignatures', { n: signatureCount })}
                checked={useSignatures}
                onChange={setUseSignatures}
              />
            )}
            {gradeError && (
              <p className="text-sm text-hard" role="alert">
                {gradeError}
              </p>
            )}
            {staffingWarnings.length > 0 && <div role="alert" className="text-sm text-hard">{[...new Set(staffingWarnings)].slice(0, 5).map(message => <p key={message}>{message}</p>)}</div>}
            {slotGradeError && (
              <p className="text-sm text-hard" role="alert">
                {slotGradeError}
              </p>
            )}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('units')}>
                {t('importRota.back')}
              </Button>
              <Button
                disabled={
                  !firstMonth || staffingWarnings.length > 0 ||
                  gradeless.length > 0 ||
                  gradelessSlots.length > 0 ||
                  // An unticked existing month is skipped and the others import
                  // (as the note says); only a choice with no eligible month at
                  // all — every month exists and none is ticked — is locked.
                  files.every((file) => record.months[file.rota.month] && !replaceMonths[file.rota.month])
                }
                onClick={() => {
                  const converted = new Map(
                    slotChoices.filter((slot) => slot.include).map((slot) => [slot, stripState(slot)] as const),
                  );
                  const warnings: string[] = [];
                  updateRecord(activeId!, (r) => applyRotaImport(r, buildPlan(converted), warnings));
                  // The wizard hands apply only kept rows, so the spill
                  // warnings come from the review counts; apply adds its own
                  // (skipped Attachments) for direct callers. Shown instead of
                  // the summary, so Confirm cannot fire a second time.
                  const spillWarnings = files
                    .map((file) => spillSummary(file.rota))
                    .filter((warning): warning is string => warning !== null);
                  setAppliedReports([...spillWarnings, ...warnings]);
                  setStage('applied');
                }}
              >
                {t('importRota.confirm')}
              </Button>
            </div>
          </div>
        )}

        {stage === 'applied' && appliedReports !== null && (
          <div className="flex flex-col gap-2">
            <p className="text-sm">{t('importRota.applied')}</p>
            {appliedReports.map((report, ordinal) => (
              // Applied messages key by ordinal, never the text alone (F8).
              <p key={ordinal} className="text-xs text-strict">
                {report}
              </p>
            ))}
            <div className="flex justify-end">
              <Button
                onClick={() => {
                  navigate('/setup?step=slots');
                  onClose();
                }}
              >
                {t('importRota.continueToSlots')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Strips wizard-only fields so the choice matches ImportSlotChoice by identity. */
function stripState(slot: SlotChoiceState): ImportSlotChoice {
  const { header: _header, empty: _empty, cols: _cols, needsMode: _needsMode, weekdayCount: _weekday, weekendCountDifferent: _weekendOn, weekendCount: _weekend, holidayCountDifferent: _holidayOn, holidayCount: _holiday, ...choice } = slot;
  const staffing = staffingFromForm({ ...slot, initial: null });
  if (!staffing.ok) throw new Error(t('setup.slot.count.invalid'));
  return { ...choice, ...(staffing.count ? { count: staffing.count } : {}) };
}
