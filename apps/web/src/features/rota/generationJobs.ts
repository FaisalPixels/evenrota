/**
 * Generate jobs, one per (department, month), kept outside any component so
 * a job outlives the editor that started it: leaving the Rota page and
 * coming back still shows a running generate as running, with its Cancel.
 *
 * A finished job's Calls are applied only when it is safe (review finding 1):
 * the department still exists, the month was not published meanwhile, and
 * the Draft and its Pins are exactly what the job started from (whether or
 * not the month is open on screen when the solve finishes). Otherwise the result is
 * discarded and a notice says why — a generate never overwrites an edit
 * made while it ran. Editing is refused while a job runs (useRotaMonth),
 * so a discard is the rare case, not the normal one.
 */
import { create } from 'zustand';
import type { Call, GenerateInput, GenerateResult, ISODate, MonthKey } from '@rota/engine';
import { getEngine } from '../../engine/client';
import { t } from '../../i18n';
import { emptyMonth } from '../../state/factory';
import { isPublished } from '../../state/selectors';
import { useAppStore } from '../../state/store';
import { sameCells } from '../publish/revisions';

/** Why a finished generate was not applied. */
export type GenerateNotice = 'draftChanged' | 'notShown' | 'published';

/** The generate state of one (department, month). */
export interface MonthGeneration {
  /** The running job, or null when none runs. */
  job: { id: number; startedAt: number } | null;
  /** The last finished result that was applied or failed (drives the status marker and warnings). */
  lastResult: GenerateResult | null;
  error: string | null;
  notice: GenerateNotice | null;
}

interface GenerationJobs {
  months: Record<string, MonthGeneration>;
  /** How many mounted editors show each (department, month) key. */
  viewers: Record<string, number>;
}

export const useGenerationJobs = create<GenerationJobs>(() => ({ months: {}, viewers: {} }));

const IDLE: MonthGeneration = { job: null, lastResult: null, error: null, notice: null };

let nextJobId = 1;

export function generationKey(recordId: string, month: MonthKey): string {
  return `${recordId}|${month}`;
}

export function monthGeneration(key: string): MonthGeneration {
  return useGenerationJobs.getState().months[key] ?? IDLE;
}

/** True while a job runs for this key — read from the job store, never from a render. */
export function isGenerating(key: string): boolean {
  return monthGeneration(key).job !== null;
}

function patch(key: string, change: Partial<MonthGeneration>): void {
  useGenerationJobs.setState((s) => ({ months: { ...s.months, [key]: { ...(s.months[key] ?? IDLE), ...change } } }));
}

/** Registers a mounted editor showing this key; returns the cleanup that unregisters it. */
export function showMonth(key: string): () => void {
  const change = (delta: number) =>
    useGenerationJobs.setState((s) => ({ viewers: { ...s.viewers, [key]: Math.max(0, (s.viewers[key] ?? 0) + delta) } }));
  change(1);
  return () => change(-1);
}

/** Notice text for a discarded result. */
export function noticeText(notice: GenerateNotice | null): string | null {
  if (notice === 'draftChanged') return t('rota.generate.discardedChanged');
  if (notice === 'notShown') return t('rota.generate.discardedNotShown');
  if (notice === 'published') return t('rota.generate.discardedPublished');
  return null;
}

export type GenerateOutcome = 'applied' | 'failed' | 'cancelled' | 'discarded' | 'error';

export interface GenerateJob {
  recordId: string;
  month: MonthKey;
  input: GenerateInput;
  seed: number;
  /** The Draft, Pins and Revision count the job was built from; the result applies only while they are unchanged. */
  base: { draft: Call[]; pinned: Call[]; revisions: number };
  from?: ISODate;
}

/**
 * Runs one generate for its (department, month) and applies the result when
 * it is still safe to. Resolves with what happened; never throws for a
 * cancel, a failure or a discard (they are recorded on the key instead).
 */
export async function runGenerate(job: GenerateJob): Promise<{ outcome: GenerateOutcome; result?: GenerateResult }> {
  const key = generationKey(job.recordId, job.month);
  const id = nextJobId++;
  patch(key, { job: { id, startedAt: performance.now() }, error: null, notice: null });
  const current = () => monthGeneration(key).job?.id === id;
  try {
    const result = await getEngine().generate(job.input);
    if (!current()) return { outcome: 'cancelled' };
    // A failed solve returns only the fixed (Pinned or kept) Calls. It is a
    // failure, not a new Draft: the Draft stays exactly as it was, and the
    // status marker and the engine's warnings say why.
    if (result.status === 'failed') {
      patch(key, { job: null, lastResult: result, error: t('rota.generate.draftKept') });
      return { outcome: 'failed', result };
    }
    const discard = (notice: GenerateNotice) => {
      patch(key, { job: null, notice });
      return { outcome: 'discarded' as const };
    };
    const { state } = useAppStore.getState();
    const record = state.departments.find((r) => r.department.id === job.recordId);
    // Leaving the page while a generate runs is normal: the result still
    // applies when nothing it started from has changed (checked below). It
    // is discarded only when the department itself is gone.
    if (!record) return discard('notShown');
    const m = record.months[job.month] ?? emptyMonth(job.month);
    // Published (or revised) while the solve ran (review finding 2): the
    // working state the job started from is gone, and a whole-month result
    // must never land on a Published Rota.
    if (m.revisions.length !== job.base.revisions || (!job.from && isPublished(m))) return discard('published');
    if (!sameCells(m.draft, job.base.draft) || !sameCells(m.pinned, job.base.pinned)) return discard('draftChanged');

    useAppStore.getState().updateRecord(job.recordId, (r) => {
      const month = r.months[job.month] ?? emptyMonth(job.month);
      return {
        ...r,
        months: {
          ...r.months,
          [job.month]: {
            ...month,
            draft: result.calls,
            lastGeneration: { at: new Date().toISOString(), seed: job.seed, status: result.status, stages: result.stages },
          },
        },
      };
    });
    patch(key, { job: null, lastResult: result, error: null, notice: null });
    return { outcome: 'applied', result };
  } catch (err) {
    if (!current()) return { outcome: 'cancelled' };
    // cancel() is not an error: the Draft stays exactly as it was.
    if (err instanceof Error && err.message === 'cancelled') {
      patch(key, { job: null });
      return { outcome: 'cancelled' };
    }
    // A timed-out solve is an error with a plain message, never a hang: the
    // Draft stays exactly as it was, like a failure.
    if (err instanceof Error && err.message === 'timeout') {
      patch(key, { job: null, error: t('rota.generate.timeout') });
      return { outcome: 'error' };
    }
    patch(key, { job: null, error: err instanceof Error ? err.message : String(err) });
    return { outcome: 'error' };
  }
}

/** Cancels this key's running job. The engine client's cancel stops every pending request; their jobs end as cancelled. */
export function cancelGenerate(key: string): void {
  if (!isGenerating(key)) return;
  patch(key, { job: null });
  getEngine().cancel();
}
