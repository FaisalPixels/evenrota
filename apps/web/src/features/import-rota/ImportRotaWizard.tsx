import { Fragment, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ISODate, MonthKey } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Dialog, Select, Table, Field } from '../../ui';
import { readTableFile } from '../../import/table';
import { nameKey } from '../../import/names';
import { spillSummary } from '../../import/rota/parse';
import { readRotaPdf, ScannedPdfError } from '../../import/rota/pdf';
import { readPersonGridPdf } from '../../import/rota/personGridPdf';
import { suggestMerges } from '../../import/rota/identity';
import { cellTokens, type CellNameMode } from '../../import/rota/cellNames';
import { isMarkerCell, asciiDigits } from '../../import/names';
import { applyRotaImport, slotNameKey } from '../../import/rota/apply';
import { applyCodesImport, codesApplyProblems, codesSlotKey } from '../../import/rota/codesApply';
import { codeTokenKey, resolveCodeMeaning } from '../../import/rota/codes';
import {
  codesConflicts,
  codesMonthLabel,
  codesPeopleGradeError,
  codesSlotGradeError,
  codesSpillCount,
  codesWarnings,
  codesMonthDiff,
  collectCodesPeople,
  initCodesFiles,
  keptTokens,
  leaveVocabulary,
  needsSplitConfirmations,
  newSlotDefaults,
  newSlotProblems,
  parseCodesFile,
  tokenPreviews,
  unresolvedCodesTokens,
  type CodesFileReview,
  type CodesPersonChoice,
  type CodesSource,
} from './codesReview';
import {
  attachmentId,
  buildPlan,
  buildUnitPlan,
  fixSlotName,
  initFiles,
  initReview,
  monthLabel,
  nextMonth,
  observedCount,
  peopleGradeError,
  refreshPeople,
  signatureCount,
  slotsGradeError,
  staffingWarnings,
  unmatchedUnitNames,
  type FileError,
  type ReviewFile,
  type ReviewPerson,
  type ReviewSlotChoice,
  type ReviewState,
  type RotaFileSource,
} from './review';
import { useAppStore } from '../../state/store';
import { Checkbox } from '../setup/WeekdayPicker';

/** Moved to review.ts (plan 207 step 2.2); re-exported so existing importers are untouched. */
export { fixSlotName };

type Stage = 'files' | 'codes' | 'slots' | 'doctors' | 'units' | 'summary' | 'applied';

type FileState = ReviewFile;
type SlotChoiceState = ReviewSlotChoice;

/** How the Scheduler reads one file: names in a date grid, or codes in a person grid. */
type FileMode = 'names' | 'codes';

/**
 * One loaded file and both of its readings. The bytes are read once; the
 * mode decides which parsed form the review uses, and switching modes only
 * re-runs the pure decisions, never the file reading.
 */
interface LoadedFile {
  fileName: string;
  mode: FileMode;
  /** The name-grid reading: workbook sheets, or one rota per month for a PDF. */
  names: RotaFileSource | null;
  /** The person-grid reading of a PDF (a workbook's sheets are shared with `names`). */
  personPdf: { grid: string[][]; legend: string[][] } | null;
  /** Why the name-grid reading refused this file, when it did. */
  namesReason: string | null;
  /** Whether the person-grid reading found a person column with date columns. */
  personOk: boolean;
  /** A byte-level failure nothing can read; the file shows only its error. */
  readError: string | null;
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
  const [loaded, setLoaded] = useState<LoadedFile[]>([]);
  /** Byte-level failures: a file nothing can read, kept until the wizard closes. */
  const [byteErrors, setByteErrors] = useState<FileError[]>([]);
  const [files, setFiles] = useState<FileState[]>([]);
  const [fileErrors, setFileErrors] = useState<FileError[]>([]);
  const [reading, setReading] = useState(false);
  /** The codes reading's accepted files and its own mode errors. */
  const [codesFiles, setCodesFiles] = useState<CodesFileReview[]>([]);
  const [codesErrors, setCodesErrors] = useState<FileError[]>([]);
  const [codesPeople, setCodesPeople] = useState<CodesPersonChoice[]>([]);
  const [slotGrades, setSlotGrades] = useState<Record<string, string | undefined>>({});
  const [slotChoices, setSlotChoices] = useState<SlotChoiceState[]>([]);
  const [people, setPeople] = useState<ReviewPerson[]>([]);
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

  function reviewState(): ReviewState {
    return {
      files,
      slotChoices,
      people,
      restoreAll,
      attachmentEnds,
      firstMonth,
      useHeading,
      useSignatures,
      replaceMonths,
      unitNameMap,
    };
  }

  function codesSourceOf(entry: LoadedFile): CodesSource | null {
    if (!entry.names) return null;
    return entry.names.kind === 'workbook'
      ? { kind: 'workbook', fileName: entry.fileName, sheets: entry.names.sheets }
      : entry.personPdf
        ? { kind: 'pdf', fileName: entry.fileName, grid: entry.personPdf.grid, legend: entry.personPdf.legend }
        : null;
  }

  /**
   * Both readings' decisions, recomputed from the loaded files and their
   * modes. Months already taken by an earlier file (either mode) reject a
   * later file's duplicate, exactly as initFiles does within the name mode.
   */
  function decideAll(list: LoadedFile[]): void {
    const names: FileState[] = [];
    const namesErrors: FileError[] = [];
    const codes: CodesFileReview[] = [];
    const codesErrs: FileError[] = [];
    for (const entry of list) {
      if (entry.readError !== null || !entry.names) continue;
      if (entry.mode === 'names') {
        const decided = initFiles([entry.names], dept!.grades, [...names.map((f) => f.rota.month), ...codes.map((f) => f.month)]);
        names.push(...decided.files);
        namesErrors.push(...decided.errors);
      } else {
        const source = codesSourceOf(entry);
        if (!source) {
          codesErrs.push({ fileName: entry.fileName, message: t('importRota.codes.reason.unreadable', { file: entry.fileName }) });
          continue;
        }
        const decided = initCodesFiles([source], [...names.map((f) => f.rota.month), ...codes.map((f) => f.month)], dept!.slots, record!.codeConventions);
        codes.push(...decided.files);
        codesErrs.push(...decided.errors);
      }
    }
    setFiles(names);
    setFileErrors([...byteErrors, ...namesErrors]);
    setCodesFiles(codes);
    setCodesErrors(codesErrs);
  }

  /** Switching a file's mode re-runs only the pure decisions, never the reading. */
  function switchMode(fileName: string, mode: FileMode): void {
    const next = loaded.map((entry) => (entry.fileName === fileName ? { ...entry, mode } : entry));
    setLoaded(next);
    decideAll(next);
  }

  async function loadFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setReading(true);
    try {
      // The bytes are read here; every decision about them lives in
      // initFiles / initCodesFiles (review.ts, codesReview.ts), which the
      // Apple core calls too. Decisions run per file, in order, so errors
      // keep file order exactly as before.
      const next: LoadedFile[] = [];
      const readErrors: FileError[] = [];
      for (const file of Array.from(list)) {
        // Each file fails on its own: a good file can never clear a
        // sibling's error, and a bad one never loses the good months.
        // PDFs join the same flow: readRotaPdf yields one rota per page
        // with a header row (plan 008), then the checks below apply.
        let source: RotaFileSource | null = null;
        let personPdf: LoadedFile['personPdf'] = null;
        let readError: string | null = null;
        if (file.name.toLowerCase().endsWith('.pdf')) {
          try {
            source = { kind: 'pdf', fileName: file.name, rotas: await readRotaPdf(file, undefined, dept!.grades) };
          } catch (error) {
            readError = error instanceof ScannedPdfError ? error.message : t('importRota.fileError', { name: file.name });
          }
          // The person reading of the same bytes: pages gridified into one
          // person × date grid. A scanned PDF refuses here too, quietly:
          // the name reading's error already names the file.
          if (readError === null) {
            try {
              personPdf = await readPersonGridPdf(file);
            } catch {
              personPdf = null;
            }
          }
        } else {
          try {
            const sheets = await readTableFile(file);
            source = { kind: 'workbook', fileName: file.name, sheets: sheets.map((sheet) => ({ sheetName: sheet.sheetName ?? null, grid: sheet.grid })) };
          } catch {
            readError = t('importRota.fileError', { name: file.name });
          }
        }
        if (readError !== null) {
          readErrors.push({ fileName: file.name, message: readError });
          next.push({ fileName: file.name, mode: 'names', names: null, personPdf: null, namesReason: null, personOk: false, readError });
          continue;
        }
        // Keep the existing name mode until the Scheduler chooses codes.
        // The file card offers the alternative when its headers fit.
        const namesDecision = initFiles([source!], dept!.grades, []);
        const personSource: CodesSource | null = source!.kind === 'workbook'
          ? { kind: 'workbook', fileName: file.name, sheets: source!.sheets }
          : personPdf
            ? { kind: 'pdf', fileName: file.name, grid: personPdf.grid, legend: personPdf.legend }
            : null;
        const personDecision = personSource ? initCodesFiles([personSource], [], dept!.slots, record!.codeConventions) : { files: [], errors: [] };
        const personOk = personDecision.files.length > 0;
        next.push({
          fileName: file.name,
          mode: 'names',
          names: source!,
          personPdf,
          namesReason: namesDecision.errors[0]?.message ?? null,
          personOk,
          readError: null,
        });
      }
      const withPrevious = [...loaded, ...next];
      const allErrors = [...byteErrors, ...readErrors];
      setLoaded(withPrevious);
      setByteErrors(allErrors);
      decideAll(withPrevious);
    } finally {
      setReading(false);
    }
  }

  /** The codes stage's fresh review state; re-entering re-runs it, as startReview does. */
  function startCodesReview() {
    setCodesPeople(collectCodesPeople(codesFiles).map((person) => ({
      ...person,
      gradeId: codesPeople.find((old) => old.key === person.key)?.gradeId,
    })));
    if (!firstMonth) {
      const latest = [...codesFiles.map((file) => file.month)].sort().at(-1);
      setFirstMonth(latest ? nextMonth(latest) : null);
    }
    setStage('codes');
  }

  function startReview() {
    const initial = initReview(files, dept!, record!.presetId);
    setSlotChoices(initial.slotChoices);
    setPeople(initial.people);
    setRestoreAll(initial.restoreAll);
    setUnitNameMap(initial.unitNameMap);
    // Attachment ends start at their defaults (see buildUnitPlan); edits
    // are kept per Attachment.
    setAttachmentEnds(initial.attachmentEnds);
    setFirstMonth(initial.firstMonth ?? firstMonth);
    setUseHeading(initial.useHeading);
    setUseSignatures(initial.useSignatures);
    setStage('slots');
  }

  function continueToDoctors(): void {
    setPeople(refreshPeople(slotChoices, files, people, dept!, record!.presetId));
    setStage('doctors');
  }

  const slotStaffingWarnings = staffingWarnings(slotChoices, files, dept!);

  function observed(choice: SlotChoiceState): number {
    return observedCount(choice, files);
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
  const gradeError = peopleGradeError(people, dept.grades);
  // 206i: every included Slot needs a Grade too, with the same style of
  // message and the same Confirm gate.
  const slotGradeError = slotsGradeError(slotChoices, dept.grades);
  const gradeless = gradeError !== null;
  const gradelessSlots = slotGradeError !== null;

  // The codes mode's gates: unresolved tokens, surfaced conflicts, Grades
  // for every person and every Slot created from a token.
  const codesUnresolved = codesFiles.flatMap((file) => unresolvedCodesTokens(file));
  const codesConflictLists = codesFiles.map((file) => ({ file, conflicts: codesConflicts(file) }));
  const codesConflictCount = codesConflictLists.reduce((sum, entry) => sum + entry.conflicts.length, 0);
  const codesGradeError = codesFiles.length > 0 ? codesPeopleGradeError(codesPeople, dept.grades) : null;
  const codesSlotsGradeError = codesFiles.length > 0 ? codesSlotGradeError(codesFiles, slotGrades, dept.grades, dept.slots) : null;
  const codesGate =
    codesUnresolved.length > 0
      ? t('importRota.codes.unresolved', { tokens: [...new Set(codesUnresolved)].join(', ') })
      : codesConflictCount > 0
        ? t('importRota.codes.conflicts')
        : codesGradeError ?? codesSlotsGradeError ?? newSlotProblems(codesFiles)[0] ?? codesApplyProblems(record, {files:codesFiles, people:codesPeople, slotGrades, replaceMonths, firstMonth:firstMonth ?? '2026-01'})[0] ?? null;

  function patchCodesFile(fileName: string, change: Partial<CodesFileReview>) {
    setCodesFiles((list) => list.map((file) => (file.fileName === fileName ? { ...file, ...change } : file)));
  }

  function patchCodesToken(fileName: string, token: string, meaning: CodesFileReview['conventions']['tokens'][number]['meaning']) {
    setCodesFiles((list) => list.map((file) =>
      file.fileName === fileName
        ? { ...file, conventions: { ...file.conventions, tokens: file.conventions.tokens.map((entry) => (entry.token === token ? { ...entry, meaning } : entry)) } }
        : file,
    ));
  }

  function patchCodesPerson(key: string, change: Partial<CodesPersonChoice>) {
    setCodesPeople((list) => list.map((person) => (person.key === key ? { ...person, ...change } : person)));
  }

  const unitPlan = buildUnitPlan(reviewState());

  const signatureCountValue = signatureCount(files);
  const unmatchedNames = unmatchedUnitNames(files, people);

  // The 'applied' stage renders the report and is not part of the nav.
  const navStages: ('files' | 'codes' | 'slots' | 'doctors' | 'units' | 'summary')[] = [
    'files',
    ...(codesFiles.length > 0 ? (['codes'] as const) : []),
    ...(files.length > 0 ? (['slots', 'doctors', 'units'] as const) : []),
    'summary',
  ];

  /** Whether a decided file or error came from this loaded file (its label, or a sheet of it). */
  function ownedBy(label: string, fileName: string): boolean {
    return label === fileName || label.startsWith(`${fileName} — `) || label.startsWith(`${fileName} (`);
  }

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
            {loaded.map((entry) => {
              const entryFiles = files.filter((file) => ownedBy(file.fileName, entry.fileName));
              const entryErrors = fileErrors.filter((fileError) => ownedBy(fileError.fileName, entry.fileName));
              const entryCodesFiles = codesFiles.filter((file) => ownedBy(file.fileName, entry.fileName));
              const entryCodesErrors = codesErrors.filter((fileError) => ownedBy(fileError.fileName, entry.fileName));
              return (
                <div key={entry.fileName} className="flex flex-col gap-1 border-b border-surface-2 pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-text">{entry.fileName}</span>
                    {entry.readError === null && entry.names !== null && (
                      <Select
                        aria-label={t('importRota.mode', { file: entry.fileName })}
                        value={entry.mode}
                        onChange={(e) => switchMode(entry.fileName, e.target.value as FileMode)}
                        options={[
                          { value: 'names', label: t('importRota.mode.names') },
                          { value: 'codes', label: t('importRota.mode.codes') },
                        ]}
                      />
                    )}
                  </div>
                  {entry.readError !== null ? (
                    <p className="text-sm text-hard">{entry.readError}</p>
                  ) : entry.mode === 'names' ? (
                    <>
                      {entry.mode === 'names' && entry.namesReason !== null && entry.personOk && (
                        <p className="text-xs text-muted">{t('importRota.mode.offeredCodes', { reason: entry.namesReason })}</p>
                      )}
                      {entryErrors.map((fileError) => (
                        <p key={fileError.fileName} className="text-sm text-hard">
                          {fileError.message}
                        </p>
                      ))}
                      {entryFiles.length > 0 && (
                        <Table>
                          <tbody>
                            {entryFiles.map((file) => (
                              <tr key={file.fileName} className="border-b border-surface-2">
                                <td className="p-2">{file.fileName}</td>
                                <td className="p-2">{t('importRota.monthSummary', { month: file.rota.month, summary: monthLabel(file.rota, slotChoices) })}</td>
                              </tr>
                            ))}
                          </tbody>
                        </Table>
                      )}
                    </>
                  ) : (
                    <>
                      {entry.namesReason !== null && (
                        <p className="text-xs text-muted">{t('importRota.mode.offeredCodes', { reason: entry.namesReason })}</p>
                      )}
                      {entryCodesErrors.map((fileError) => (
                        <p key={fileError.fileName} className="text-sm text-hard">
                          {fileError.message}
                        </p>
                      ))}
                      {entryCodesFiles.map((file) => (
                        <p key={file.fileName} className="text-sm">
                          {codesMonthLabel(file)}
                        </p>
                      ))}
                    </>
                  )}
                </div>
              );
            })}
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
              <Button
                disabled={reading || (files.length === 0 && codesFiles.length === 0)}
                onClick={() => {
                  if (codesFiles.length > 0) startCodesReview();
                  else startReview();
                }}
              >
                {t('importRota.continue')}
              </Button>
            </div>
          </div>
        )}

        {stage === 'codes' && (
          <div className="flex flex-col gap-4">
            {codesFiles.map((file) => {
              const tokens = keptTokens(parseCodesFile(file)).filter(({ token }) => token.trim() !== '');
              const warnings = [...codesWarnings(file)];
              const spill = codesSpillCount(file);
              if (spill > 0) warnings.push(t('importRota.codes.warning.spillCells', { n: spill, month: file.month }));
              const conflicts = codesConflictLists.find((entry) => entry.file.fileName === file.fileName)?.conflicts ?? [];
              return (
                <Card key={file.fileName} className="flex flex-col gap-3" aria-label={file.fileName}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-medium">{file.fileName}</h4>
                    <span className="text-sm text-muted">{codesMonthLabel(file)}</span>
                  </div>
                  {warnings.map((warning, ordinal) => (
                    <p key={ordinal} className="text-xs text-strict">
                      {warning}
                    </p>
                  ))}
                  {needsSplitConfirmations([file]) && (
                    <div className="flex flex-col gap-1">
                      <Checkbox
                        label={t('importRota.codes.splitConfirm')}
                        checked={!!file.split.plus || !!file.split.comma}
                        onChange={(on: boolean) => patchCodesFile(file.fileName, { split: on ? { plus: true, comma: true } : {} })}
                      />
                      <p className="text-xs text-muted">{t('importRota.codes.splitHint')}</p>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{t('importRota.codes.blank')}</span>
                    <Select
                      aria-label={t('importRota.codes.blank')}
                      value={file.conventions.blank.kind === 'unknown' ? 'unknown' : file.conventions.blank.kind === 'off' ? 'off' : leaveVocabulary(record!).includes(file.conventions.blank.type) ? `leave:${file.conventions.blank.type}` : 'leave-other'}
                      onChange={(e) => {
                        const value = e.target.value;
                        patchCodesFile(file.fileName, {
                          conventions: {
                            ...file.conventions,
                            blank: value === 'unknown' ? { kind: 'unknown' } : value === 'off' ? { kind: 'off' } : value === 'leave-other' ? { kind: 'leave', type: '' } : { kind: 'leave', type: value.slice('leave:'.length) },
                          },
                        });
                      }}
                      options={[
                        { value: 'unknown', label: t('importRota.codes.blank.unknown') },
                        { value: 'off', label: t('importRota.codes.blank.off') },
                        ...leaveVocabulary(record!).map((type) => ({ value: `leave:${type}`, label: type })),
                        { value: 'leave-other', label: t('importRota.codes.meaning.leaveOther') },
                      ]}
                    />
                    {file.conventions.blank.kind === 'leave' && (
                      <Field
                        label={t('importRota.codes.blank.leaveType')}
                        value={file.conventions.blank.type}
                        onChange={(e) => patchCodesFile(file.fileName, { conventions: { ...file.conventions, blank: { kind: 'leave', type: e.target.value } } })}
                      />
                    )}
                  </div>
                  <Table>
                    <thead>
                      <tr className="border-b border-surface-2">
                        <th scope="col" className="p-2 text-start">{t('importRota.codes.col.token')}</th>
                        <th scope="col" className="p-2 text-start">{t('importRota.codes.col.count')}</th>
                        <th scope="col" className="p-2 text-start">{t('importRota.codes.col.preview')}</th>
                        <th scope="col" className="p-2 text-start">{t('importRota.codes.col.meaning')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tokens.map(({ token, count }) => {
                        // The stored choice, not the resolver: a leave whose
                        // type is still being typed stays on its own select
                        // value instead of snapping back to unknown.
                        const meaning = file.conventions.tokens.find((entry) => codeTokenKey(entry.token) === codeTokenKey(token))?.meaning
                          ?? resolveCodeMeaning(token, file.conventions);
                        const value = meaning.kind === 'unknown' ? 'unknown' : meaning.kind === 'off' ? 'off' : meaning.kind === 'leave' ? (leaveVocabulary(record!).includes(meaning.type) ? `leave:${meaning.type}` : 'leave-other') : 'slotId' in meaning ? `slot:${meaning.slotId}` : 'new';
                        return (
                          <Fragment key={token}>
                            <tr className="border-b border-surface-2 align-top">
                              <td className="p-2 font-mono">{token}</td>
                              <td className="p-2">{count}</td>
                              <td className="p-2 text-xs text-muted">
                                {tokenPreviews(file, token).map((preview) => `${preview.person} — ${preview.date}: "${preview.value}"`).join('; ')}
                              </td>
                              <td className="p-2">
                                <Select
                                  aria-label={t('importRota.codes.meaningOf', { token })}
                                  value={value}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    patchCodesToken(
                                      file.fileName,
                                      token,
                                      next === 'unknown'
                                        ? { kind: 'unknown' }
                                        : next === 'off'
                                          ? { kind: 'off' }
                                          : next === 'new'
                                            ? { kind: 'slot', newSlot: newSlotDefaults(token) }
                                            : next === 'leave-other'
                                              ? { kind: 'leave', type: '' }
                                              : next.startsWith('leave:')
                                                ? { kind: 'leave', type: next.slice('leave:'.length) }
                                                : { kind: 'slot', slotId: next.slice('slot:'.length) },
                                    );
                                  }}
                                  options={[
                                    { value: 'unknown', label: t('importRota.codes.meaning.unknown') },
                                    ...dept!.slots.map((slot) => ({ value: `slot:${slot.id}`, label: `${slot.name}${slot.code ? ` (${slot.code})` : ''}` })),
                                    { value: 'new', label: t('importRota.codes.meaning.newSlot') },
                                    { value: 'off', label: t('importRota.codes.meaning.off') },
                                    ...leaveVocabulary(record!).map((type) => ({ value: `leave:${type}`, label: type })),
                                    { value: 'leave-other', label: t('importRota.codes.meaning.leaveOther') },
                                  ]}
                                />
                                {meaning.kind === 'leave' && (
                                  <Field
                                    label={t('importRota.codes.leaveType', { token })}
                                    value={meaning.type}
                                    onChange={(e) => patchCodesToken(file.fileName, token, { kind: 'leave', type: e.target.value })}
                                  />
                                )}
                              </td>
                            </tr>
                            {meaning.kind === 'slot' && 'newSlot' in meaning && (
                              <tr className="border-b border-surface-2 bg-surface-2/50 align-top">
                                <td className="p-2 text-xs text-muted" />
                                <td className="p-2" colSpan={3}>
                                  <div className="flex flex-wrap items-end gap-2">
                                    <Field label={t('importRota.codes.newSlot.name', { token })} value={meaning.newSlot.name} onChange={(e) => patchCodesToken(file.fileName, token, { kind: 'slot', newSlot: { ...meaning.newSlot, name: e.target.value } })} />
                                    <Field label={t('importRota.codes.newSlot.code', { token })} value={meaning.newSlot.code ?? ''} onChange={(e) => patchCodesToken(file.fileName, token, { kind: 'slot', newSlot: { ...meaning.newSlot, code: e.target.value } })} />
                                    <Select
                                      aria-label={t('importRota.gradeOf', { slot: meaning.newSlot.name })}
                                      value={slotGrades[codesSlotKey(file.fileName, token)] ?? ''}
                                      onChange={(e) => setSlotGrades((prev) => ({ ...prev, [codesSlotKey(file.fileName, token)]: e.target.value || undefined }))}
                                      options={[{ value: '', label: t('importRota.grade.none') }, ...dept!.grades.map((grade) => ({ value: grade.id, label: grade.name }))]}
                                    />
                                    {(['weekday', 'weekend', 'holiday'] as const).map((group) => (
                                      <div key={group} className="flex flex-wrap items-end gap-2">
                                        <Field
                                          label={t(`importRota.codes.newSlot.hours.${group}` as 'importRota.codes.newSlot.hours.weekday', { token })}
                                          value={meaning.newSlot.hours[group]?.start ?? meaning.newSlot.hours.weekday.start}
                                          onChange={(e) => patchCodesToken(file.fileName, token, { kind: 'slot', newSlot: { ...meaning.newSlot, hours: { ...meaning.newSlot.hours, [group]: { start: e.target.value, hours: meaning.newSlot.hours[group]?.hours ?? meaning.newSlot.hours.weekday.hours } } } })}
                                        />
                                        <Field
                                          label={t('setup.slot.hours')}
                                          aria-label={`${t(`importRota.codes.newSlot.hours.${group}` as 'importRota.codes.newSlot.hours.weekday', { token })} — ${t('setup.slot.hours')}`}
                                          inputMode="numeric"
                                          value={String(meaning.newSlot.hours[group]?.hours ?? meaning.newSlot.hours.weekday.hours)}
                                          onChange={(e) => patchCodesToken(file.fileName, token, { kind: 'slot', newSlot: { ...meaning.newSlot, hours: { ...meaning.newSlot.hours, [group]: { start: meaning.newSlot.hours[group]?.start ?? meaning.newSlot.hours.weekday.start, hours: Number(asciiDigits(e.target.value)) || 0 } } } })}
                                        />
                                      </div>
                                    ))}
                                    <Field label={t('setup.slot.count.weekday')} inputMode="numeric" value={String(meaning.newSlot.count?.weekday ?? 1)} onChange={(e) => patchCodesToken(file.fileName, token, { kind: 'slot', newSlot: { ...meaning.newSlot, count: { weekday: Number(asciiDigits(e.target.value)) || 0 } } })} />
                                  </div>
                                  <p className="text-xs text-muted">{t('importRota.slotHoursWarning')} {t('setup.slot.count.hint')}</p>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </Table>
                  {conflicts.length > 0 && (
                    <div role="alert" className="flex flex-col gap-1 text-sm text-hard">
                      <p className="font-medium">{t('importRota.codes.conflicts')}</p>
                      {conflicts.map((conflict, index) => (
                        <p key={index}>{t('importRota.codes.conflict', { person: conflict.person, date: conflict.date, value: conflict.value })}</p>
                      ))}
                    </div>
                  )}
                </Card>
              );
            })}
            <div className="flex flex-col gap-2">
              <h4 className="text-sm font-medium">{t('importRota.codes.people')}</h4>
              {codesPeople.length === 0 ? (
                <p className="text-sm text-muted">{t('importRota.codes.people.none')}</p>
              ) : (
                <Table>
                  <thead>
                    <tr className="border-b border-surface-2">
                      <th scope="col" className="p-2 text-start">{t('setup.col.name')}</th>
                      <th scope="col" className="p-2 text-start">{t('setup.col.grade')}</th>
                      <th scope="col" className="p-2 text-start">{t('importRota.col.calls')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {codesPeople.map((person) => (
                      <tr key={person.key} className="border-b border-surface-2">
                        <td className="p-2">
                          <input
                            value={person.name}
                            aria-label={t('importRota.nameOf', { person: person.name })}
                            onChange={(e) => patchCodesPerson(person.key, { name: e.target.value })}
                            className="w-40 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                          />
                        </td>
                        <td className="p-2">
                          <Select
                            aria-label={t('importRota.gradeOf', { slot: person.name })}
                            value={person.gradeId ?? ''}
                            onChange={(e) => patchCodesPerson(person.key, { gradeId: e.target.value || undefined })}
                            options={[{ value: '', label: t('importRota.grade.none') }, ...dept!.grades.map((grade) => ({ value: grade.id, label: grade.name }))]}
                          />
                        </td>
                        <td className="p-2">{person.appearances}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </div>
            {codesGate !== null && (
              <p className="text-sm text-hard" role="alert">
                {codesGate}
              </p>
            )}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('files')}>
                {t('importRota.back')}
              </Button>
              <Button
                disabled={codesGate !== null}
                onClick={() => {
                  if (files.length > 0) startReview();
                  else setStage('summary');
                }}
              >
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
            {slotStaffingWarnings.length > 0 && <div role="alert" className="text-sm text-hard">{[...new Set(slotStaffingWarnings)].slice(0, 5).map(message => <p key={message}>{message}</p>)}</div>}
            {slotGradeError && (
              <p className="text-sm text-hard" role="alert">
                {slotGradeError}
              </p>
            )}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage(codesFiles.length > 0 ? 'codes' : 'files')}>
                {t('importRota.back')}
              </Button>
              <Button disabled={slotStaffingWarnings.length > 0} onClick={continueToDoctors}>{t('importRota.continue')}</Button>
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
            {unmatchedNames.length > 0 && (
              <div className="flex flex-col gap-2">
                <h4 className="text-sm font-medium">{t('importRota.unmatched.heading')}</h4>
                <p className="text-xs text-muted">{t('importRota.unmatched.help')}</p>
                {unmatchedNames.map((entry) => (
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
            {unitPlan.map((unit) => (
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
              {codesFiles.map((file) => (
                <li key={file.fileName}>
                  {record.months[file.month] && !replaceMonths[file.month]
                    ? t('importRota.storedAsKept', { month: file.month })
                    : firstMonth && file.month < firstMonth
                      ? t('importRota.storedAsHistory', { month: file.month })
                      : t('importRota.storedAsPublished', { month: file.month })}
                </li>
              ))}
            </ul>
            {(files.some((file) => record.months[file.rota.month]) || codesFiles.some((file) => record.months[file.month])) && (
              <div className="flex flex-col gap-2 rounded-md border border-surface-2 bg-surface-2 p-3">
                <p className="text-sm font-medium text-text">{t('importRota.existingMonths')}</p>
                {codesFiles.filter((file) => record.months[file.month]).map((file) => {
                  const diff = codesMonthDiff(record!, file, codesPeople);
                  return (
                    <div key={file.fileName} className="flex flex-col gap-1 border-b border-surface-2 pb-2 text-sm">
                      <p className="font-medium">{t('importRota.codes.diff.heading', { month: file.month })}</p>
                      <p className="text-xs text-muted">{t('importRota.codes.diff.counts', diff.counts)}</p>
                      {diff.cells.slice(0, 10).map((cell) => (
                        <p key={`${cell.date}-${cell.slotName}`} className="text-xs">
                          {t('importRota.codes.diff.cell', {
                            date: cell.date,
                            slot: cell.slotName,
                            detail: [
                              ...(cell.added.length > 0 ? [`+ ${cell.added.join(', ')}`] : []),
                              ...(cell.removed.length > 0 ? [`- ${cell.removed.join(', ')}`] : []),
                            ].join(' · '),
                          })}
                        </p>
                      ))}
                      {diff.cells.length > 10 && (
                        <p className="text-xs text-muted">{t('importRota.codes.diff.more', { n: diff.cells.length - 10 })}</p>
                      )}
                    </div>
                  );
                })}
                {[
                  ...files.filter((file) => record.months[file.rota.month]).map((file) => ({ month: file.rota.month, key: file.fileName })),
                  ...codesFiles.filter((file) => record.months[file.month]).map((file) => ({ month: file.month, key: file.fileName })),
                ].map(({ month, key }) => {
                  const existing = record.months[month]!;
                  const deadlines = [existing.requestDeadline, existing.dueDate].filter(Boolean).join(', ');
                  return (
                    <Checkbox
                      key={key}
                      checked={!!replaceMonths[month]}
                      onChange={(on: boolean) => setReplaceMonths((prev) => ({ ...prev, [month]: on }))}
                      label={t('importRota.replaceMonth', {
                        month,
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
            {signatureCountValue > 0 && (
              <Checkbox
                label={signatureCountValue === 1 ? t('importRota.useSignature') : t('importRota.useSignatures', { n: signatureCountValue })}
                checked={useSignatures}
                onChange={setUseSignatures}
              />
            )}
            {gradeError && (
              <p className="text-sm text-hard" role="alert">
                {gradeError}
              </p>
            )}
            {slotStaffingWarnings.length > 0 && <div role="alert" className="text-sm text-hard">{[...new Set(slotStaffingWarnings)].slice(0, 5).map(message => <p key={message}>{message}</p>)}</div>}
            {slotGradeError && (
              <p className="text-sm text-hard" role="alert">
                {slotGradeError}
              </p>
            )}
            {codesGate !== null && (
              <p className="text-sm text-hard" role="alert">
                {codesGate}
              </p>
            )}
            {codesFiles.length > 0 && codesGate !== null && <p className="text-xs text-muted">{t('importRota.codes.applyDisabled')}</p>}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage(files.length > 0 ? 'units' : codesFiles.length > 0 ? 'codes' : 'files')}>
                {t('importRota.back')}
              </Button>
              <Button
                disabled={
                  !firstMonth || slotStaffingWarnings.length > 0 ||
                  gradeless ||
                  gradelessSlots ||
                  codesGate !== null ||
                  // An unticked existing month is skipped and the others import
                  // (as the note says); only a choice with no eligible month at
                  // all — every month exists and none is ticked — is locked.
                  [...files.map((file) => file.rota.month), ...codesFiles.map((file) => file.month)]
                    .every((month) => record.months[month] && !replaceMonths[month])
                }
                onClick={() => {
                  const warnings: string[] = [];
                  updateRecord(activeId!, (r) => {
                    let next = files.length > 0 ? applyRotaImport(r, buildPlan(reviewState(), r), warnings) : r;
                    if (codesFiles.length > 0) {
                      next = applyCodesImport(next, {
                        files: codesFiles,
                        people: codesPeople,
                        slotGrades,
                        replaceMonths,
                        firstMonth: firstMonth!,
                      }, warnings);
                    }
                    return next;
                  });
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
