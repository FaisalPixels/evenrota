import { useEffect, useRef, useState } from 'react';
import type { Call, GenerateResult, ISODate, MonthKey, MonthInput, ValidationResult } from '@rota/engine';
import { callsForSlotDate, slotStaffingCount, weekdayOf } from '@rota/engine';
import { editCall, toggleCallPin, setCallBackHours, applyDraftCalls, callKey, sourceCall, transitionKey, type CellIdentity } from './ops';
import { getEngine } from '../../engine/client';
import { t } from '../../i18n';
import { cancelGenerate, generationKey, inputFingerprint, isGenerating, noticeText, runGenerate, showMonth, useGenerationJobs } from './generationJobs';
import type { ChangeKind } from '../publish/revisions';
import { hasUnpublishedChanges } from '../publish/revisions';
import { emptyMonth } from '../../state/factory';
import { isPublished, latestCalls, monthInput } from '../../state/selectors';
import { useActiveDepartmentId, useActiveRecord, useAppStore } from '../../state/store';
import type { DepartmentRecord, MonthRecord } from '../../state/types';

/** How many previous {draft, pinned} snapshots undo() can restore. */
const UNDO_LIMIT = 50;
const VALIDATION_DEBOUNCE_MS = 150;

interface Snapshot {
  draft: Call[];
  pinned: Call[];
  kinds: Map<string, ChangeKind>;
}

/** The Rota editor's working state and actions for one month. */
export interface RotaMonthState {
  record: DepartmentRecord | null;
  monthRecord: MonthRecord;
  published: boolean;
  /** True while the editor can mutate the Draft: an unpublished month, or a published one being changed. */
  editing: boolean;
  calls: Call[];
  pinned: Call[];
  validation: ValidationResult | null;
  validating: boolean;
  validationError: string | null;
  /** The running generate of this department and month — also after leaving the page and coming back. Every editing action is refused meanwhile. */
  generating: { startedAt: number } | null;
  generateError: string | null;
  /** Why the last finished generate was not applied (the Draft changed meanwhile, or the month was not open), or null. */
  generateNotice: string | null;
  lastResult: GenerateResult | null;
  /** Full generation, or partial from `from` (inclusive) with `seed` to replay or vary a version. */
  generate(opts?: { from?: ISODate; seed?: number }): Promise<void>;
  cancel(): void;
  /** Sets the cell's Call and pins it; `null` clears the Call and its Pin. */
  assign(date: ISODate, slotId: string, doctorId: string | null, replaceDoctorId?: string, mode?: 'add'): void;
  togglePin(date: ISODate, slotId: string, doctorId?: string): void;
  /** Records (null clears) actual work during one home Call; invalid values are refused with nothing written (plan 220b). */
  recordCallBack(date: ISODate, slotId: string, hours: number | null, doctorId?: string): void;
  /** Replaces the whole Draft, keeping only Pins still present (the "Apply this" action). */
  applyCalls(calls: Call[]): void;
  undo(): void;
  canUndo: boolean;
  /** "Make changes": enables the persisted Draft working copy of a published month. */
  makeChanges(): void;
  /** "Discard changes": the whole working state goes back to the latest Revision — its Calls, no Pins, no undo history — and session change kinds are forgotten. */
  discardChanges(): void;
  /**
   * Session change kinds for cells changed since the last publish (keyed
   * `date|slotId`): Find cover marks its cell 'cover', Swap marks both cells
   * 'swap'. A direct later edit of a cell clears its stale override. The
   * kinds persist on the MonthRecord as `pendingKinds`, so they survive a
   * reload (plan 206y step 13).
   */
  kindOverrides: Map<string, ChangeKind>;
  /** Applies a previewed Swap: the resulting Calls, with both swapped cells' Pins replaced and marked 'swap'. One undo snapshot. */
  commitSwap(calls: Call[], cells: CellIdentity[]): void;
  /** Marks a cell as changed by Find cover, and persists the kind (plan 206y step 13). */
  markCover(date: ISODate, slotId: string, from?: string, to?: string): void;
}

function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/**
 * The Rota editor's working state for one month (spec §6): the Draft and its
 * Pinned Calls, live validation, generation with cancel, and manual edits.
 *
 * The store stays the single source of truth: every mutation writes an
 * immutable new MonthRecord through updateRecord, and the values returned
 * here are read back from it. Only the undo stack (in-memory, max 50), the
 * in-flight request guards and the session change kinds live in refs.
 * Generation runs in generationJobs.ts, keyed by department and month, so a
 * running generate survives leaving the page; while it runs every editing
 * action is refused, and its result lands only on an unchanged, shown Draft.
 *
 * A published month is read-only until the Scheduler chooses "Make changes"
 * (plan 011): then the persisted Draft becomes the working copy for the next
 * Revision, generation is partial-only ("Regenerate from…"), and "Discard
 * changes" restores the latest Revision exactly.
 */
export function useRotaMonth(month: MonthKey): RotaMonthState {
  const record = useActiveRecord();
  const recordId = useActiveDepartmentId();
  const updateRecord = useAppStore((s) => s.updateRecord);

  const monthRecord: MonthRecord = record?.months[month] ?? emptyMonth(month);
  const published = isPublished(monthRecord);

  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [undoDepth, setUndoDepth] = useState(0);
  /** "Make changes" on a published month; session-only, never persisted. */
  const [editMode, setEditMode] = useState(false);
  // Restored from the record's persisted `pendingKinds`, when there are any.
  const kindOverrides = useRef(new Map<string, ChangeKind>(Object.entries(monthRecord.pendingKinds ?? {})));

  const undoStack = useRef<Snapshot[]>([]);
  const validationEpoch = useRef(0);
  const validationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const routeKey = generationKey(recordId ?? '', month);
  const lastRouteKey = useRef(routeKey);

  // Generation lives outside this component, keyed by department and month
  // (generationJobs.ts): a job outlives the editor that started it, and its
  // result is applied only while this month is shown and its Draft unchanged.
  const job = useGenerationJobs((s) => s.months[routeKey]);
  const generating = job?.job ? { startedAt: job.job.startedAt } : null;
  useEffect(() => showMonth(routeKey), [routeKey]);

  // Set on every mount, not only the first: development builds (StrictMode)
  // mount, unmount and mount again, and a flag left false by that rehearsal
  // would drop every validation result ("Checking rules…" forever).
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(validationTimer.current);
    };
  }, []);

  // Navigating to another month or department makes every in-flight
  // validation stale: drop them, and with them the undo stack of the previous
  // month. Generation state is per month already: the new month shows its
  // own (usually none), and the old month's job never touches it.
  if (lastRouteKey.current !== routeKey) {
    lastRouteKey.current = routeKey;
    validationEpoch.current++;
    undoStack.current = [];
    kindOverrides.current = new Map(Object.entries(monthRecord.pendingKinds ?? {}));
    if (alive.current) {
      setUndoDepth(0);
      setValidation(null);
      setValidationError(null);
      setEditMode(false);
    }
  }

  // Publishing (any new Revision, from wherever it comes) closes the undo
  // history: a snapshot from before it would bring back pre-publish Calls and
  // Pins into the working copy of the Published Rota (review finding 7).
  const revisionCount = monthRecord.revisions.length;
  const lastRevisionCount = useRef(revisionCount);
  if (lastRevisionCount.current !== revisionCount) {
    lastRevisionCount.current = revisionCount;
    undoStack.current = [];
    if (alive.current) setUndoDepth(0);
  }

  // A month with no MonthRecord yet gets an empty one, so the editor always
  // edits a persisted record and never an invisible local copy.
  useEffect(() => {
    if (!record || !recordId) return;
    if (record.months[month]) return;
    updateRecord(recordId, (r) => (r.months[month] ? r : { ...r, months: { ...r.months, [month]: emptyMonth(month) } }));
  }, [record, recordId, month, updateRecord]);

  // A published month is read-only until the Scheduler chooses to change it:
  // "Make changes" (or any already-present unpublished change) enables the
  // persisted Draft working copy.
  const editing = !published || hasUnpublishedChanges(monthRecord) || editMode;

  function assertMutable(): void {
    if (!editing) throw new Error(t('rota.publishedReadOnly'));
    // Read from the job store, not this render: a stale closure (an async
    // panel action finishing late) must not slip an edit under a generate.
    if (isGenerating(routeKey)) throw new Error(t('rota.generatingLocked'));
  }

  function pushUndo(): Snapshot {
    const stack = undoStack.current;
    const snapshot = { draft: monthRecord.draft, pinned: monthRecord.pinned, kinds: new Map(kindOverrides.current) };
    stack.push(snapshot);
    if (stack.length > UNDO_LIMIT) stack.shift();
    setUndoDepth(stack.length);
    return snapshot;
  }

  /** Takes back an undo snapshot that turned out to guard nothing (a generate that did not change the Draft). */
  function dropUndo(snapshot: Snapshot): void {
    const stack = undoStack.current;
    if (stack[stack.length - 1] !== snapshot) return;
    stack.pop();
    if (alive.current) setUndoDepth(stack.length);
  }

  function persistMonth(update: (m: MonthRecord) => MonthRecord): void {
    if (!recordId) return;
    updateRecord(recordId, (r) => ({
      ...r,
      months: { ...r.months, [month]: update(r.months[month] ?? emptyMonth(month)) },
    }));
  }

  /** Writes the session change kinds onto the month (`pendingKinds`), or omits the key when empty (plan 206y step 13). */
  function withKinds(m: MonthRecord): MonthRecord {
    if (kindOverrides.current.size === 0) {
      if (m.pendingKinds === undefined) return m;
      const without = { ...m };
      delete without.pendingKinds;
      return without;
    }
    const pending = Object.fromEntries([...kindOverrides.current].filter(([, kind]) => kind !== 'assign')) as MonthRecord['pendingKinds'];
    return pending && Object.keys(pending).length ? { ...m, pendingKinds: pending } : m;
  }

  /** Full or partial generation. `from` regenerates that date onward (inclusive), keeping the earlier Draft; `seed` replays or varies a version. */
  async function generate(opts?: { from?: ISODate; seed?: number }): Promise<void> {
    if (!record || !recordId) return;
    assertMutable();
    // A published month regenerates only from a Scheduler-chosen date, so the
    // official Calls before that boundary are protected; whole-month
    // regeneration stays an unpublished-month tool.
    if (published && !opts?.from) throw new Error(t('rota.publishedPartialOnly'));
    const engineInput = monthInput(record, month);
    const input: MonthInput & { pinned: Call[]; keep?: Call[]; regenerateFrom?: ISODate; options: { seed: number } } = {
      ...engineInput,
      pinned: monthRecord.pinned,
      options: { seed: opts?.seed ?? newSeed() },
    };
    if (opts?.from) {
      input.keep = monthRecord.draft;
      input.regenerateFrom = opts.from;
    }
    const key = routeKey;
    // Every generate — whole month, "Another version" or partial — can be
    // undone (plan 010). The snapshot is taken back if the Draft ends up
    // unchanged (cancelled, failed, discarded), so undo never has a no-op step.
    const snapshot = pushUndo();
    const { outcome, result } = await runGenerate({
      recordId,
      month,
      input,
      seed: input.options.seed,
      base: {
        draft: monthRecord.draft,
        pinned: monthRecord.pinned,
        revisions: monthRecord.revisions.length,
        inputFingerprint: inputFingerprint(engineInput),
      },
      from: opts?.from,
    });
    if (outcome !== 'applied' || !result) {
      dropUndo(snapshot);
      return;
    }
    if (!alive.current || lastRouteKey.current !== key) return;
    // The generated Calls replace the Draft from the boundary (or the whole
    // month) onward, so any session change kinds there are stale.
    for (const cell of [...kindOverrides.current.keys()]) {
      const date = cell.startsWith('[') ? (JSON.parse(cell) as string[])[0]! : cell.split('|')[0]!;
      if (!opts?.from || date >= opts.from) kindOverrides.current.delete(cell);
    }
    persistMonth(withKinds);
    setValidation(result);
  }

  function cancel(): void {
    cancelGenerate(routeKey);
  }

  /** Sets the cell's Call and pins it; `null` clears the Call and its Pin. */
  function requiredOn(date: ISODate, slotId: string): number {
    const currentRecord = useAppStore.getState().state.departments.find(r => r.department.id === recordId);
    const dept = currentRecord?.department;
    const slot = dept?.slots.find(s => s.id === slotId);
    return dept && slot ? slotStaffingCount(slot, date, dept.weekendDays, dept.holidays.some(h => h.from <= date && date <= h.to)) : 0;
  }

  function clearKinds(date: ISODate, slotId: string, source?: string, to?: string): void {
    kindOverrides.current.delete(`${date}|${slotId}`);
    for (const key of [...kindOverrides.current.keys()]) {
      if (!key.startsWith('[')) continue;
      const [d, s, from, next] = JSON.parse(key) as (string | null)[];
      if (d === date && s === slotId && (from === source || next === source || from === to || next === to)) kindOverrides.current.delete(key);
    }
  }

  function assign(date: ISODate, slotId: string, doctorId: string | null, replaceDoctorId?: string, mode?: 'add'): void {
    assertMutable();
    const current = useAppStore.getState().state.departments.find(r => r.department.id === recordId)?.months[month] ?? monthRecord;
    const next = editCall(current, { date, slotId, doctorId: replaceDoctorId }, doctorId, requiredOn(date, slotId), mode);
    pushUndo();
    const source = mode === 'add' ? undefined : sourceCall(current.draft, { date, slotId, doctorId: replaceDoctorId });
    clearKinds(date, slotId, source?.doctorId, doctorId ?? undefined);
    persistMonth(() => withKinds(next));
  }

  function togglePin(date: ISODate, slotId: string, doctorId?: string): void {
    assertMutable();
    const next = toggleCallPin(monthRecord, { date, slotId, doctorId });
    if (next === monthRecord) return;
    pushUndo();
    persistMonth(() => next);
  }

  function recordCallBack(date: ISODate, slotId: string, hours: number | null, doctorId?: string): void {
    assertMutable();
    if (!record) return;
    const current = useAppStore.getState().state.departments.find(r => r.department.id === recordId)?.months[month] ?? monthRecord;
    const slot = record.department.slots.find(s => s.id === slotId);
    const holiday = record.department.holidays.some(h => h.from <= date && date <= h.to);
    const hoursGroup = holiday ? slot?.hours.holiday : record.department.weekendDays.includes(weekdayOf(date)) ? slot?.hours.weekend : undefined;
    const next = setCallBackHours(current, { date, slotId, doctorId }, hours, hoursGroup?.hours ?? slot?.hours.weekday.hours);
    pushUndo();
    persistMonth(() => next);
  }

  function applyCalls(calls: Call[]): void {
    assertMutable();
    pushUndo();
    kindOverrides.current = new Map();
    persistMonth(m => withKinds(applyDraftCalls(m, calls)));
  }

  function commitSwap(calls: Call[], cells: CellIdentity[]): void {
    assertMutable();
    if (cells.length !== 2 || cells[0]!.date === cells[1]!.date && cells[0]!.slotId === cells[1]!.slotId) return;
    // Preserve the public count-one preview wrapper and its existing ordering.
    if (cells.every(c => c.doctorId === undefined && requiredOn(c.date, c.slotId) <= 1 && callsForSlotDate(monthRecord.draft, c.date, c.slotId).length <= 1)) {
      pushUndo();
      const keys = new Set(cells.map(c => `${c.date}|${c.slotId}`));
      const pins = cells.flatMap(c => callsForSlotDate(calls, c.date, c.slotId));
      for (const c of cells) kindOverrides.current.set(`${c.date}|${c.slotId}`, 'swap');
      persistMonth(m => withKinds({ ...m, draft: calls, pinned: [...m.pinned.filter(p => !keys.has(`${p.date}|${p.slotId}`)), ...pins] }));
      return;
    }
    const sources = cells.map(c => sourceCall(monthRecord.draft, c));
    if (sources.some(c => !c)) return;
    const changed = sources.map((c, i) => ({ ...c!, doctorId: sources[1 - i]!.doctorId }));
    const sourceKeys = new Set(sources.map(c => callKey(c!)));
    pushUndo();
    sources.forEach((source, i) => {
      const next = changed[i]!;
      clearKinds(source!.date, source!.slotId, source!.doctorId, next.doctorId);
      const team = requiredOn(source!.date, source!.slotId) > 1 || callsForSlotDate(monthRecord.draft, source!.date, source!.slotId).length > 1;
      kindOverrides.current.set(team ? transitionKey({ ...source!, from: source!.doctorId, to: next.doctorId }) : `${source!.date}|${source!.slotId}`, 'swap');
    });
    persistMonth(m => withKinds({ ...m, draft: calls, pinned: [...m.pinned.filter(p => !sourceKeys.has(callKey(p))), ...changed] }));
  }

  function markCover(date: ISODate, slotId: string, from?: string, to?: string): void {
    assertMutable();
    const team = requiredOn(date, slotId) > 1 || callsForSlotDate(monthRecord.draft, date, slotId).length > 1;
    kindOverrides.current.set(team ? transitionKey({ date, slotId, from, to }) : `${date}|${slotId}`, 'cover');
    persistMonth(withKinds);
  }

  /** "Make changes": a published month's persisted Draft becomes the working copy for the next Revision. */
  function makeChanges(): void {
    if (isGenerating(routeKey)) throw new Error(t('rota.generatingLocked'));
    setEditMode(true);
  }

  /** "Discard changes": the Draft goes back to the latest Revision exactly, with no Pins and no undo history; session change kinds are forgotten. */
  function discardChanges(): void {
    if (isGenerating(routeKey)) throw new Error(t('rota.generatingLocked'));
    kindOverrides.current = new Map();
    setEditMode(false);
    // The whole working state goes back to the last official Revision: its
    // Calls, and the Pins as they were right after publishing (none — publish
    // clears them). Keeping the discarded edits' Pins would let a later
    // "Regenerate from…" bring a discarded cover back. The undo stack goes
    // too, so undo cannot restore what was discarded.
    undoStack.current = [];
    setUndoDepth(0);
    persistMonth((m) => withKinds({ ...m, draft: [...latestCalls(m)], pinned: [] }));
  }

  function undo(): void {
    assertMutable();
    const snapshot = undoStack.current.pop();
    if (!snapshot) return;
    setUndoDepth(undoStack.current.length);
    kindOverrides.current = new Map(snapshot.kinds);
    persistMonth((m) => withKinds({ ...m, draft: snapshot.draft, pinned: snapshot.pinned }));
  }

  // Live validation runs on the Calls the editor shows: the Draft while
  // editing, the latest Revision while a published month is read-only.
  const shownCalls = editing ? monthRecord.draft : latestCalls(monthRecord);

  // Live validation: 150 ms after every Draft (or month) change, and on first load.
  const draft = shownCalls;
  useEffect(() => {
    if (!record || !recordId) return;
    const epoch = ++validationEpoch.current;
    validationTimer.current = setTimeout(() => {
      void runValidation(epoch);
    }, VALIDATION_DEBOUNCE_MS);
    return () => {
      clearTimeout(validationTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record, recordId, month, draft]);

  async function runValidation(epoch: number): Promise<void> {
    if (!record) return;
    setValidating(true);
    try {
      const result = await getEngine().validate({ ...monthInput(record, month), calls: draft });
      if (!alive.current || validationEpoch.current !== epoch) return;
      setValidation(result);
      setValidationError(null);
    } catch (err) {
      if (!alive.current || validationEpoch.current !== epoch) return;
      if (err instanceof Error && err.message === 'cancelled') {
        // A generate's cancel() rejected this shared-worker request too; ask again.
        const next = ++validationEpoch.current;
        validationTimer.current = setTimeout(() => void runValidation(next), VALIDATION_DEBOUNCE_MS);
        return;
      }
      if (err instanceof Error && err.message === 'timeout') {
        // The worker was already replaced; show the message, never retry in a
        // loop and never hang on "Checking rules…".
        setValidationError(t('rota.generate.timeout'));
        return;
      }
      setValidationError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current && validationEpoch.current === epoch) setValidating(false);
    }
  }

  return {
    record: record ?? null,
    monthRecord,
    published,
    editing,
    calls: shownCalls,
    pinned: editing ? monthRecord.pinned : [],
    validation,
    validating,
    validationError,
    generating,
    generateError: job?.error ?? null,
    generateNotice: noticeText(job?.notice ?? null),
    lastResult: job?.lastResult ?? null,
    generate,
    cancel,
    assign,
    togglePin,
    recordCallBack,
    applyCalls,
    undo,
    canUndo: undoDepth > 0,
    makeChanges,
    discardChanges,
    kindOverrides: kindOverrides.current,
    commitSwap,
    markCover,
  };
}
