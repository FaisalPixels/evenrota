import { useEffect, useRef, useState } from 'react';
import type { Call, GenerateResult, ISODate, MonthKey, MonthInput, ValidationResult } from '@rota/engine';
import { getEngine } from '../../engine/client';
import { t } from '../../i18n';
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
  generating: { startedAt: number } | null;
  generateError: string | null;
  lastResult: GenerateResult | null;
  /** Full generation, or partial from `from` (inclusive) with `seed` to replay or vary a version. */
  generate(opts?: { from?: ISODate; seed?: number }): Promise<void>;
  cancel(): void;
  /** Sets the cell's Call and pins it; `null` clears the Call and its Pin. */
  assign(date: ISODate, slotId: string, doctorId: string | null): void;
  togglePin(date: ISODate, slotId: string): void;
  /** Replaces the whole Draft, keeping only Pins still present (the "Apply this" action). */
  applyCalls(calls: Call[]): void;
  undo(): void;
  canUndo: boolean;
  /** "Make changes": enables the persisted Draft working copy of a published month. */
  makeChanges(): void;
  /** "Discard changes": the Draft goes back to the latest Revision exactly, and session change kinds are forgotten. */
  discardChanges(): void;
  /**
   * Session change kinds for cells changed since the last publish (keyed
   * `date|slotId`): Find cover marks its cell 'cover', Swap marks both cells
   * 'swap'. A direct later edit of a cell clears its stale override.
   */
  kindOverrides: Map<string, ChangeKind>;
  /** Applies a previewed Swap: the resulting Calls, with both swapped cells' Pins replaced and marked 'swap'. One undo snapshot. */
  commitSwap(calls: Call[], cells: { date: ISODate; slotId: string }[]): void;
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
  const [generating, setGenerating] = useState<{ startedAt: number } | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<GenerateResult | null>(null);
  const [undoDepth, setUndoDepth] = useState(0);
  /** "Make changes" on a published month; session-only, never persisted. */
  const [editMode, setEditMode] = useState(false);
  const kindOverrides = useRef(new Map<string, ChangeKind>());

  const undoStack = useRef<Snapshot[]>([]);
  const validationEpoch = useRef(0);
  const generationEpoch = useRef(0);
  const validationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const routeKey = `${recordId ?? ''}|${month}`;
  const lastRouteKey = useRef(routeKey);

  useEffect(
    () => () => {
      alive.current = false;
      clearTimeout(validationTimer.current);
    },
    [],
  );

  // Navigating to another month or department makes every in-flight result
  // stale: drop them, and with them the undo stack of the previous month.
  if (lastRouteKey.current !== routeKey) {
    lastRouteKey.current = routeKey;
    generationEpoch.current++;
    validationEpoch.current++;
    undoStack.current = [];
    kindOverrides.current = new Map();
    if (alive.current) {
      // The previous month's job no longer belongs to this view: its result
      // is dropped (the epoch moved on), and the new month is not generating.
      setGenerating(null);
      setUndoDepth(0);
      setValidation(null);
      setLastResult(null);
      setGenerateError(null);
      setValidationError(null);
      setEditMode(false);
    }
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
  }

  function pushUndo(): Snapshot {
    const stack = undoStack.current;
    const snapshot = { draft: monthRecord.draft, pinned: monthRecord.pinned };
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

  /** Full or partial generation. `from` regenerates that date onward (inclusive), keeping the earlier Draft; `seed` replays or varies a version. */
  async function generate(opts?: { from?: ISODate; seed?: number }): Promise<void> {
    if (!record) return;
    assertMutable();
    // A published month regenerates only from a Scheduler-chosen date, so the
    // official Calls before that boundary are protected; whole-month
    // regeneration stays an unpublished-month tool.
    if (published && !opts?.from) throw new Error(t('rota.publishedPartialOnly'));
    const input: MonthInput & { pinned: Call[]; keep?: Call[]; regenerateFrom?: ISODate; options: { seed: number } } = {
      ...monthInput(record, month),
      pinned: monthRecord.pinned,
      options: { seed: opts?.seed ?? newSeed() },
    };
    if (opts?.from) {
      input.keep = monthRecord.draft;
      input.regenerateFrom = opts.from;
    }
    const epoch = ++generationEpoch.current;
    // Every generate — whole month, "Another version" or partial — can be
    // undone (plan 010). The snapshot is taken back if the Draft ends up
    // unchanged (cancelled, failed or stale), so undo never has a no-op step.
    const snapshot = pushUndo();
    let applied = false;
    setGenerateError(null);
    setGenerating({ startedAt: performance.now() });
    try {
      const result = await getEngine().generate(input);
      if (generationEpoch.current !== epoch) return; // stale: cancelled or the month changed
      setLastResult(result);
      // A failed solve returns only the fixed (Pinned or kept) Calls. It is a
      // failure, not a new Draft: the Draft stays exactly as it was, and the
      // status marker and the engine's warnings say why.
      if (result.status === 'failed') {
        setGenerateError(t('rota.generate.draftKept'));
        return;
      }
      // The generated Calls replace the Draft from the boundary (or the whole
      // month) onward, so any session change kinds there are stale.
      for (const key of [...kindOverrides.current.keys()]) {
        if (!opts?.from || key >= `${opts.from}|`) kindOverrides.current.delete(key);
      }
      persistMonth((m) => ({
        ...m,
        draft: result.calls,
        lastGeneration: { at: new Date().toISOString(), seed: input.options.seed, status: result.status, stages: result.stages },
      }));
      applied = true;
      setValidation(result);
    } catch (err) {
      if (!alive.current) return;
      // cancel() is not an error: the Draft stays exactly as it was.
      if (err instanceof Error && err.message === 'cancelled') return;
      if (generationEpoch.current !== epoch) return;
      setGenerateError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!applied) dropUndo(snapshot);
      if (generationEpoch.current === epoch && alive.current) setGenerating(null);
    }
  }

  function cancel(): void {
    generationEpoch.current++;
    getEngine().cancel();
    setGenerating(null);
  }

  /** Sets the cell's Call and pins it; `null` clears the Call and its Pin. */
  function assign(date: ISODate, slotId: string, doctorId: string | null): void {
    assertMutable();
    // A direct edit supersedes how the cell was changed before (a stale Swap
    // or Cover kind no longer describes it).
    kindOverrides.current.delete(`${date}|${slotId}`);
    pushUndo();
    persistMonth((m) => ({
      ...m,
      draft: doctorId
        ? [...m.draft.filter((c) => !(c.date === date && c.slotId === slotId)), { doctorId, date, slotId }]
        : m.draft.filter((c) => !(c.date === date && c.slotId === slotId)),
      pinned: doctorId
        ? [...m.pinned.filter((c) => !(c.date === date && c.slotId === slotId)), { doctorId, date, slotId }]
        : m.pinned.filter((c) => !(c.date === date && c.slotId === slotId)),
    }));
  }

  /** Pins or unpins the Call in the cell. An empty cell has nothing to pin. */
  function togglePin(date: ISODate, slotId: string): void {
    assertMutable();
    const existing = monthRecord.draft.find((c) => c.date === date && c.slotId === slotId);
    if (!existing) return;
    const wasPinned = monthRecord.pinned.some((c) => c.date === date && c.slotId === slotId);
    pushUndo();
    persistMonth((m) => ({
      ...m,
      pinned: wasPinned ? m.pinned.filter((c) => !(c.date === date && c.slotId === slotId)) : [...m.pinned, existing],
    }));
  }

  /** Replaces the whole Draft (from "What would it take?" → "Apply this"), keeping only Pins still present in `calls`. */
  function applyCalls(calls: Call[]): void {
    assertMutable();
    // The whole Draft is replaced, so no session change kind describes it any more.
    kindOverrides.current = new Map();
    pushUndo();
    const present = new Set(calls.map((c) => `${c.date}|${c.slotId}`));
    persistMonth((m) => ({ ...m, draft: calls, pinned: m.pinned.filter((p) => present.has(`${p.date}|${p.slotId}`)) }));
  }

  /** Applies a previewed Swap atomically: one undo snapshot, both cells' Pins replaced by the resulting Calls, both marked 'swap'. */
  function commitSwap(calls: Call[], cells: { date: ISODate; slotId: string }[]): void {
    assertMutable();
    pushUndo();
    const swappedKeys = new Set(cells.map((c) => `${c.date}|${c.slotId}`));
    const newPins = cells.map((c) => calls.find((call) => call.date === c.date && call.slotId === c.slotId)).filter((c) => c !== undefined);
    persistMonth((m) => ({
      ...m,
      draft: calls,
      pinned: [...m.pinned.filter((p) => !swappedKeys.has(`${p.date}|${p.slotId}`)), ...newPins],
    }));
    for (const cell of cells) kindOverrides.current.set(`${cell.date}|${cell.slotId}`, 'swap');
  }

  /** "Make changes": a published month's persisted Draft becomes the working copy for the next Revision. */
  function makeChanges(): void {
    setEditMode(true);
  }

  /** "Discard changes": the Draft goes back to the latest Revision exactly; session change kinds are forgotten. */
  function discardChanges(): void {
    kindOverrides.current = new Map();
    setEditMode(false);
    persistMonth((m) => ({ ...m, draft: [...latestCalls(m)] }));
  }

  function undo(): void {
    assertMutable();
    const snapshot = undoStack.current.pop();
    if (!snapshot) return;
    setUndoDepth(undoStack.current.length);
    persistMonth((m) => ({ ...m, draft: snapshot.draft, pinned: snapshot.pinned }));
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
    generateError,
    lastResult,
    generate,
    cancel,
    assign,
    togglePin,
    applyCalls,
    undo,
    canUndo: undoDepth > 0,
    makeChanges,
    discardChanges,
    kindOverrides: kindOverrides.current,
    commitSwap,
  };
}
