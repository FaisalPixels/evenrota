import { useEffect, useRef, useState } from 'react';
import type { Call, GenerateResult, ISODate, MonthKey, MonthInput, ValidationResult } from '@rota/engine';
import { getEngine } from '../../engine/client';
import { t } from '../../i18n';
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
 * here are read back from it. Only the undo stack (in-memory, max 50) and
 * the in-flight request guards live in refs.
 *
 * While the month is published every mutating function throws: a published
 * Rota is read-only until plan 011 adds working copies.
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
    if (alive.current) {
      setUndoDepth(0);
      setValidation(null);
      setLastResult(null);
      setGenerateError(null);
      setValidationError(null);
    }
  }

  // A month with no MonthRecord yet gets an empty one, so the editor always
  // edits a persisted record and never an invisible local copy.
  useEffect(() => {
    if (!record || !recordId) return;
    if (record.months[month]) return;
    updateRecord(recordId, (r) => (r.months[month] ? r : { ...r, months: { ...r.months, [month]: emptyMonth(month) } }));
  }, [record, recordId, month, updateRecord]);

  function assertMutable(): void {
    if (published) throw new Error(t('rota.publishedReadOnly'));
  }

  function pushUndo(): void {
    const stack = undoStack.current;
    stack.push({ draft: monthRecord.draft, pinned: monthRecord.pinned });
    if (stack.length > UNDO_LIMIT) stack.shift();
    setUndoDepth(stack.length);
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
    setGenerateError(null);
    setGenerating({ startedAt: performance.now() });
    try {
      const result = await getEngine().generate(input);
      if (generationEpoch.current !== epoch) return; // stale: cancelled or the month changed
      setLastResult(result);
      persistMonth((m) => ({
        ...m,
        draft: result.calls,
        lastGeneration: { at: new Date().toISOString(), seed: input.options.seed, status: result.status, stages: result.stages },
      }));
      setValidation(result);
    } catch (err) {
      if (!alive.current) return;
      // cancel() is not an error: the Draft stays exactly as it was.
      if (err instanceof Error && err.message === 'cancelled') return;
      if (generationEpoch.current !== epoch) return;
      setGenerateError(err instanceof Error ? err.message : String(err));
    } finally {
      if (generationEpoch.current === epoch && alive.current) setGenerating(null);
    }
  }

  function cancel(): void {
    generationEpoch.current++;
    getEngine().cancel();
    setGenerating(null);
  }

  /** Sets the cell's Call and pins it; `null` clears the cell and its Pin. */
  function assign(date: ISODate, slotId: string, doctorId: string | null): void {
    assertMutable();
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
    pushUndo();
    const present = new Set(calls.map((c) => `${c.date}|${c.slotId}`));
    persistMonth((m) => ({ ...m, draft: calls, pinned: m.pinned.filter((p) => present.has(`${p.date}|${p.slotId}`)) }));
  }

  function undo(): void {
    assertMutable();
    const snapshot = undoStack.current.pop();
    if (!snapshot) return;
    setUndoDepth(undoStack.current.length);
    persistMonth((m) => ({ ...m, draft: snapshot.draft, pinned: snapshot.pinned }));
  }

  // Live validation runs on the Calls the editor shows: the Draft while
  // unpublished, the latest Revision once published (read-only until 011).
  const shownCalls = published ? latestCalls(monthRecord) : monthRecord.draft;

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
    calls: shownCalls,
    pinned: published ? [] : monthRecord.pinned,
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
  };
}
