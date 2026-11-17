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
import type { GenerateResult, MonthKey } from '@rota/engine';
import { getEngine } from '../../engine/client';
import { t } from '../../i18n';
import { useAppStore } from '../../state/store';
import { commitGeneration, generationInput, inputFingerprint, type GenerationPlan } from './generation';

/** Why a finished generate was not applied. */
export type GenerateNotice = 'draftChanged' | 'inputsChanged' | 'notShown' | 'published';

/** The generate state of one (department, month). */
export interface MonthGeneration {
  /** The running job, or null when none runs. */
  job: { id: number; startedAt: number } | null;
  /** The last finished result that was applied or failed (drives the status marker and warnings). */
  lastResult: GenerateResult | null;
  error: string | null;
  notice: GenerateNotice | null;
}

/** The one running generate, wherever it runs (plan 206y step 11). */
export interface RunningJob {
  key: string;
  recordId: string;
  month: MonthKey;
  startedAt: number;
}

interface GenerationJobs {
  months: Record<string, MonthGeneration>;
  /** How many mounted editors show each (department, month) key. */
  viewers: Record<string, number>;
  /**
   * The engine solves one month at a time, so exactly one generate may run
   * across all months (plan 206y step 11); a cancel can then only ever hit
   * that job.
   */
  running: RunningJob | null;
}

export const useGenerationJobs = create<GenerationJobs>(() => ({ months: {}, viewers: {}, running: null }));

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

/** The job that holds the engine right now, or null (null-safe for older store snapshots). */
export function getRunningJob(): RunningJob | null {
  return useGenerationJobs.getState().running ?? null;
}

/** React read of the running job, wherever it runs. */
export function useRunningJob(): RunningJob | null {
  return useGenerationJobs((s) => s.running ?? null);
}

/** Ends this key's job and frees the engine, when this job is the one holding it. */
function endJob(key: string, id: number): void {
  useGenerationJobs.setState((s) => {
    const current = s.months[key]?.job;
    const months = current?.id === id ? { ...s.months, [key]: { ...(s.months[key] ?? IDLE), job: null } } : s.months;
    return { months, running: s.running?.key === key ? null : s.running };
  });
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
  if (notice === 'inputsChanged') return t('rota.generate.discardedInputs');
  if (notice === 'notShown') return t('rota.generate.discardedNotShown');
  if (notice === 'published') return t('rota.generate.discardedPublished');
  return null;
}

export type GenerateOutcome = 'applied' | 'failed' | 'cancelled' | 'discarded' | 'error' | 'busy';

export interface GenerateJob extends GenerationPlan {
  recordId: string;
  month: MonthKey;
}

/**
 * Runs one generate for its (department, month) and applies the result when
 * it is still safe to. Resolves with what happened; never throws for a
 * cancel, a failure, a discard or a busy engine (they are recorded on the
 * key instead). The engine solves one month at a time, so while any job
 * runs this returns 'busy' without touching the engine (plan 206y step 11).
 */
export async function runGenerate(job: GenerateJob): Promise<{ outcome: GenerateOutcome; result?: GenerateResult }> {
  const key = generationKey(job.recordId, job.month);
  if (getRunningJob()) return { outcome: 'busy' };
  const id = nextJobId++;
  const startedAt = performance.now();
  patch(key, { job: { id, startedAt }, error: null, notice: null });
  useGenerationJobs.setState({ running: { key, recordId: job.recordId, month: job.month, startedAt } });
  const current = () => monthGeneration(key).job?.id === id;
  try {
    const result = await getEngine().generate(job.input);
    if (!current()) return { outcome: 'cancelled' };
    const { state } = useAppStore.getState();
    const record = state.departments.find((r) => r.department.id === job.recordId);
    // Leaving the page while a generate runs is normal: the result still
    // applies when nothing it started from has changed (checked below).
    const decision = commitGeneration({
      record,
      month: job.month,
      plan: job,
      result,
      now: new Date().toISOString(),
      currentInputFingerprint: record ? inputFingerprint(generationInput(record, job.month)) : '',
    });
    if (decision.outcome !== 'applied') {
      endJob(key, id);
      if (decision.outcome === 'failed') {
        const refusal = result.followingMonthRefusal;
        patch(key, {
          lastResult: result,
          error: refusal ? t('rota.generate.followingMonthRefusal', {
            rules: refusal.breaks.map(b => b.message).join('; '),
            currentCalls: refusal.currentCalls.join('; '),
            followingCalls: refusal.followingCalls.length
              ? t('rota.generate.followingMonthCalls', { calls: refusal.followingCalls.join('; ') })
              : t('rota.generate.noFollowingMonthCalls'),
          }) : t('rota.generate.draftKept'),
        });
      } else if (decision.outcome === 'draft-changed') patch(key, { notice: 'draftChanged' });
      else if (decision.outcome === 'inputs-changed') patch(key, { notice: 'inputsChanged' });
      else if (decision.outcome === 'published') patch(key, { notice: 'published' });
      else if (decision.outcome === 'not-shown') patch(key, { notice: 'notShown' });
      return { outcome: decision.outcome === 'failed' ? 'failed' : 'discarded', result };
    }
    useAppStore.getState().updateRecord(job.recordId, (r) => ({ ...r, months: { ...r.months, [job.month]: decision.month } }));
    endJob(key, id);
    patch(key, { lastResult: result, error: null, notice: null });
    return { outcome: 'applied', result };
  } catch (err) {
    if (!current()) return { outcome: 'cancelled' };
    // cancel() is not an error: the Draft stays exactly as it was.
    if (err instanceof Error && err.message === 'cancelled') {
      endJob(key, id);
      return { outcome: 'cancelled' };
    }
    endJob(key, id);
    // A timed-out solve is an error with a plain message, never a hang: the
    // Draft stays exactly as it was, like a failure.
    if (err instanceof Error && err.message === 'timeout') {
      patch(key, { error: t('rota.generate.timeout') });
      return { outcome: 'error' };
    }
    patch(key, { error: err instanceof Error ? err.message : String(err) });
    return { outcome: 'error' };
  }
}

/**
 * Cancels this key's running job. One job runs at a time (plan 206y step 11),
 * so the engine client's cancel — which rejects every pending request — can
 * only ever abort this one job; validations it also rejects ask the engine
 * again on their own.
 */
export function cancelGenerate(key: string): void {
  const job = monthGeneration(key).job;
  if (!job) return;
  endJob(key, job.id);
  getEngine().cancel();
}
