import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Call, CandidateNote, FairnessRow, ValidationResult, WhatWouldItTake } from '@rota/engine';
import { formatDate, callsForSlotDate, slotStaffingCount, slotPresence } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Dialog, Field } from '../../ui';
import { getEngine } from '../../engine/client';
import { monthInput } from '../../state/selectors';
import { slotIdentityParts } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import { SwapDialog } from '../publish/SwapDialog';
import type { RotaMonthState } from './useRotaMonth';
import { captureProposalState, callContentFingerprint, ordinaryNewBreaks, sameProposalState, sortForCover } from './editor';
import type { ProposalState } from './editor';
import { newNextMonthBoundaryHardBreaks, nextMonthBoundaryInputs, nextMonthBoundarySnapshot } from './boundary';
import { editCall, CallEditError, callBackMax, parseCallBackHours } from './ops';
import type { SelectedCell } from './RotaGrid';

/**
 * Find cover's order within a status group: the fairest recipient first —
 * the doctor with the fewest fairness Calls so far, then name, then id.
 * Equal totals keep a deterministic name order instead of the engine's
 * internal order.
 */
function sortCoverCandidates(notes: CandidateNote[], fairness: FairnessRow[] | undefined): CandidateNote[] {
  const totalOf = (doctorId: string): number => fairness?.find((f) => f.doctorId === doctorId)?.total ?? 0;
  return sortForCover(notes.map((note) => ({ ...note, fairnessTotal: totalOf(note.doctorId) })));
}

interface GuardOutcome {
  /** 'aborted': the edit was not committed for a reason other than a new Hard break (e.g. a generate started meanwhile). */
  kind: 'rejected' | 'trades' | 'aborted';
  messages: string[];
  /** The Calls this outcome belongs to; Pins do not hide a Strict explanation after auto-pinning. */
  callsFingerprint: string;
}

interface SlotPanelProps {
  record: DepartmentRecord;
  month: Parameters<typeof monthInput>[1];
  rota: RotaMonthState;
  selected: SelectedCell;
  onClose: () => void;
}

/**
 * The side panel for the selected cell: its holder with Pin/Clear, the
 * breaks that concern it, who else could take it and why not, and — for an
 * empty cell — what it would take to fill it.
 *
 * Aggregate Hard/Strict safety (plan 010, Step 4): per-cell candidate notes
 * cannot see aggregate rules, so BEFORE committing any edit the panel runs
 * the same worker validator on the proposed Calls and compares the
 * before/after break multisets. Edits introducing a new Hard break are
 * rejected; Strict trades are applied with their explanation shown. Rules
 * are never reimplemented here — the engine is the only judge.
 */
export function SlotPanel({ record, month, rota, selected, onClose }: SlotPanelProps) {
  const { calls, validation, published } = rota;
  const dept = record.department;
  const slot = dept.slots.find((s) => s.id === selected.slotId);
  const date = selected.date;

  const holders = callsForSlotDate(calls, date, selected.slotId);
  const required = slot ? slotStaffingCount(slot, date, dept.weekendDays, dept.holidays.some(h => h.from <= date && date <= h.to)) : 0;
  const team = required > 1 || holders.length > 1;
  // Undefined means no team source selected; empty string means Add doctor.
  const [sourceChoice, setSourceChoice] = useState<string | undefined>(undefined);
  const holder = team ? holders.find(c => c.doctorId === sourceChoice) : holders[0];
  const doctor = holder ? dept.doctors.find(d => d.id === holder.doctorId) : undefined;
  const isPinned = !!holder && rota.pinned.some(p => p.date === date && p.slotId === selected.slotId && p.doctorId === holder.doctorId);
  const cellBreaks = (validation?.breaks ?? []).filter(b => b.dates.includes(date) && b.slotIds.includes(selected.slotId));
  const emptyNote = validation?.empty.find(e => e.date === date && e.slotId === selected.slotId);
  const canChoose = !team || !!holder || sourceChoice === '' && holders.length < required;

  const [candidates, setCandidates] = useState<CandidateNote[] | null>(null);
  const [candidatesError, setCandidatesError] = useState(false);
  /** Bumped by Retry: the candidates effect re-runs without waiting for a Draft change. */
  const [candidatesAttempt, setCandidatesAttempt] = useState(0);
  const [whatItTakes, setWhatItTakes] = useState<WhatWouldItTake | null>(null);
  const [whatItTakesError, setWhatItTakesError] = useState(false);
  const [guard, setGuard] = useState<GuardOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);

  /** Find cover: the candidate chooser of an edited, published month. */
  const coverMode = published && rota.editing;
  /** While a generate runs, every editing action waits (review finding 1). */
  const locked = busy || rota.generating !== null;

  // Every engine answer belongs to exactly one (draft, cell): discard stale results.
  const requestEpoch = useRef(0);

  // The editor state as of the latest render: an async action compares its
  // checked Calls with it before committing, and commits through its
  // functions, never through the click-time closure (review finding 11).
  const latest = useRef(rota);
  const latestRecord = useRef(record);
  const whatChecked = useRef<ProposalState | null>(null);
  useLayoutEffect(() => {
    latest.current = rota;
    latestRecord.current = record;
  });

  // A new cell (or month) starts with a clean slate.
  useEffect(() => {
    requestEpoch.current++;
    setSourceChoice(undefined);
    setCandidates(null);
    setCandidatesError(false);
    setWhatItTakes(null);
    setWhatItTakesError(false);
    setGuard(null);
  }, [month, date, selected.slotId]);

  // True when the engine rejected a panel request for a reason other than
  // cancellation: a worker crash is an error the Scheduler can retry, not a
  // "Checking rules…" that never ends (plan 206y step 15).
  function isRealError(err: unknown): boolean {
    return !(err instanceof Error && err.message === 'cancelled');
  }

  // Candidates for the current cell and current Draft; the latest answer wins.
  useEffect(() => {
    if (!slot) return;
    const epoch = ++requestEpoch.current;
    setCandidates(null);
    setCandidatesError(false);
    getEngine()
      .candidates({ ...monthInput(record, month), calls: rota.calls }, date, selected.slotId)
      .then((notes) => {
        if (requestEpoch.current === epoch) setCandidates(notes);
      })
      .catch((err) => {
        // A cancelled generate also rejects this request; the effect re-runs on the next change.
        if (requestEpoch.current !== epoch || !isRealError(err)) return;
        setCandidatesError(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record, month, rota.calls, date, selected.slotId, candidatesAttempt]);

  /** A guard outcome survives only while the Calls it judged (or produced) are still current. */
  const activeGuard = guard && guard.callsFingerprint === callContentFingerprint(rota.calls) ? guard : null;

  // The "before" half of the guard is cached and reused only for the exact proposal state.
  const beforeCache = useRef<{ state: ProposalState; result: ValidationResult } | null>(null);
  async function beforeValidation(state: ProposalState, input: ReturnType<typeof monthInput>, calls: Call[]): Promise<ValidationResult> {
    if (beforeCache.current && sameProposalState(beforeCache.current.state, state)) return beforeCache.current.result;
    const result = await getEngine().validate({ ...input, calls });
    beforeCache.current = { state, result };
    return result;
  }

  /**
   * Runs the aggregate guard on `proposed`, then commits it with `commit`
   * when it adds no new Hard break. Returns whether it was applied.
   *
   * The check judged the Draft as it was at the click. If the Draft changed
   * before the answer came back (another edit, a Swap, a generate), the
   * judgement no longer describes the change being committed: nothing is
   * committed, and the Scheduler is asked to choose again. An unchecked
   * change is never committed.
   */
  async function guardedApply(proposed: Call[], commit: (current: RotaMonthState) => void): Promise<boolean> {
    const input = monthInput(record, month);
    const checkedCalls = rota.calls;
    const checked = captureProposalState({ monthInput: input, nextMonthBoundary: nextMonthBoundarySnapshot(record, month) }, checkedCalls, rota.pinned);
    const boundary = nextMonthBoundaryInputs(record, month, checkedCalls, proposed);
    const proposedFingerprint = callContentFingerprint(proposed);
    setBusy(true);
    try {
      const validations = await Promise.all([
        beforeValidation(checked, input, checkedCalls),
        getEngine().validate({ ...input, calls: proposed }),
        ...(boundary ? [getEngine().validate(boundary.before), getEngine().validate(boundary.after)] : []),
      ]);
      const [before, after, beforeBoundary, afterBoundary] = validations;
      const boundaryAdded = beforeBoundary && afterBoundary
        ? newNextMonthBoundaryHardBreaks(beforeBoundary.breaks, afterBoundary.breaks)
        : [];
      const added = [...ordinaryNewBreaks(before.breaks, after.breaks), ...boundaryAdded];
      const newHard = added.filter((b) => b.strength === 'hard');
      const newStrict = added.filter((b) => b.strength === 'strict');
      if (newHard.length > 0) {
        // Not applied: the note stays while the current Draft is still the one that was judged.
        setGuard({ kind: 'rejected', messages: newHard.map((b) => b.message), callsFingerprint: checked.calls });
        return false;
      }
      const current = latest.current;
      const currentRecord = latestRecord.current;
      if (!sameProposalState(checked, captureProposalState({
        monthInput: monthInput(currentRecord, month),
        nextMonthBoundary: nextMonthBoundarySnapshot(currentRecord, month),
      }, current.calls, current.pinned))) {
        setGuard({ kind: 'aborted', messages: [t('rota.panel.staleDraft')], callsFingerprint: callContentFingerprint(current.calls) });
        return false;
      }
      try {
        commit(current);
      } catch (err) {
        // The hook refused the edit (e.g. a generate started while the check
        // ran): nothing changed, and the Scheduler is told why.
        setGuard({ kind: 'aborted', messages: [err instanceof Error ? err.message : String(err)], callsFingerprint: callContentFingerprint(current.calls) });
        return false;
      }
      setGuard(newStrict.length > 0 ? { kind: 'trades', messages: newStrict.map((b) => b.message), callsFingerprint: proposedFingerprint } : null);
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function chooseCandidate(note: CandidateNote): Promise<void> {
    let proposed: Call[];
    const mode = team && !holder ? 'add' : 'replace';
    if (!canChoose) return;
    try {
      proposed = editCall({ ...rota.monthRecord, draft: rota.calls }, { date, slotId: selected.slotId, doctorId: holder?.doctorId }, note.doctorId, required, mode).draft;
    } catch (error) {
      const code = error instanceof CallEditError ? error.code : 'missing';
      setGuard({ kind: 'aborted', messages: [t(code === 'capacity' ? 'staffing.capacity' : code === 'duplicate' ? 'staffing.duplicate' : code === 'ambiguous' ? 'staffing.ambiguous' : 'staffing.missingSource')], callsFingerprint: callContentFingerprint(rota.calls) });
      return;
    }
    await guardedApply(proposed, current => {
      if (team) current.assign(date, selected.slotId, note.doctorId, holder?.doctorId, mode === 'add' ? 'add' : undefined);
      else current.assign(date, selected.slotId, note.doctorId);
      if (coverMode) {
        if (team) current.markCover(date, selected.slotId, holder?.doctorId, note.doctorId);
        else current.markCover(date, selected.slotId);
      }
    });
  }

  async function applyWhatItTakes(): Promise<void> {
    if (!whatItTakes?.calls) return;
    const current = captureProposalState({
      monthInput: monthInput(record, month),
      nextMonthBoundary: nextMonthBoundarySnapshot(record, month),
    }, rota.calls, rota.pinned);
    if (!whatChecked.current || !sameProposalState(whatChecked.current, current)) {
      setGuard({ kind: 'aborted', messages: [t('rota.panel.staleDraft')], callsFingerprint: current.calls });
      return;
    }
    const calls = whatItTakes.calls;
    await guardedApply(calls, (current) => current.applyCalls(calls));
  }

  async function askWhatItTakes(): Promise<void> {
    const epoch = ++requestEpoch.current;
    const input = monthInput(record, month);
    const checkedCalls = rota.calls;
    const checkedPins = rota.pinned;
    const checked = captureProposalState({ monthInput: input, nextMonthBoundary: nextMonthBoundarySnapshot(record, month) }, checkedCalls, checkedPins);
    whatChecked.current = checked;
    setWhatItTakes(null);
    setWhatItTakesError(false);
    setGuard(null);
    try {
      const result = await getEngine().whatWouldItTake({ ...input, pinned: checkedPins }, checkedCalls, date, selected.slotId);
      if (requestEpoch.current === epoch) {
        const current = latest.current;
        const currentRecord = latestRecord.current;
        const now = captureProposalState({
          monthInput: monthInput(currentRecord, month),
          nextMonthBoundary: nextMonthBoundarySnapshot(currentRecord, month),
        }, current.calls, current.pinned);
        if (!sameProposalState(checked, now)) {
          setGuard({ kind: 'aborted', messages: [t('rota.panel.staleDraft')], callsFingerprint: callContentFingerprint(current.calls) });
          return;
        }
        setWhatItTakes(result);
      }
    } catch (err) {
      // Cancellation is not an error; anything else must be retryable, not silent.
      if (requestEpoch.current === epoch && isRealError(err)) setWhatItTakesError(true);
    }
  }

  if (!slot) {
    return (
      <Card className="text-sm text-muted">
        {t('rota.panel.noSlot')}&nbsp;
        <Button variant="secondary" onClick={onClose}>
          {t('rota.cancel')}
        </Button>
      </Card>
    );
  }

  const groups: CandidateNote['status'][] = ['free', 'would-break', 'busy', 'blocked'];
  const byStatus = (status: CandidateNote['status']) => (candidates ?? []).filter((n) => n.status === status);

  return (
    <Card data-testid="slot-panel" className="flex w-full flex-col gap-3 text-sm lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:w-96 lg:shrink-0 lg:overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-base font-semibold">
          {slot.name}, {formatDate(date)}
        </h3>
        <Button variant="secondary" onClick={onClose} aria-label={t('rota.panel.close')}>
          ×
        </Button>
      </div>

      {slotIdentityParts(slot, dept.slots).length > 0 && (
        <p data-testid="slot-identity" className="-mt-2 text-xs text-muted">
          {slotIdentityParts(slot, dept.slots).join(' · ')}
        </p>
      )}

      <div className="flex flex-col gap-1">
        <h4 className="text-xs font-semibold text-muted">{t('rota.panel.holder')}</h4>
        {team ? <div className="flex flex-col gap-3">
          {holders.map(call => {
            const pinned = rota.pinned.some(p => p.date === date && p.slotId === selected.slotId && p.doctorId === call.doctorId);
            const name = dept.doctors.find(d => d.id === call.doctorId)?.name ?? call.doctorId;
            return <div key={call.doctorId} className="flex flex-col gap-2">
              <p className="font-medium whitespace-normal break-words">{name}{pinned ? `, ${t('rota.cell.pinned')}` : ''}</p>
              {rota.editing && <div className="flex flex-wrap gap-2">
                <Button variant="ghost" disabled={locked} onClick={() => rota.togglePin(date, selected.slotId, call.doctorId)} aria-label={`${pinned ? t('rota.panel.unpin') : t('rota.panel.pin')} ${name}`}>{pinned ? t('rota.panel.unpin') : t('rota.panel.pin')}</Button>
                <Button variant="ghost" disabled={locked} onClick={() => rota.assign(date, selected.slotId, null, call.doctorId)} aria-label={`${t('staffing.remove')} ${name}`}>{t('staffing.remove')}</Button>
                <Button variant="ghost" disabled={locked} onClick={() => setSourceChoice(call.doctorId)} aria-pressed={sourceChoice === call.doctorId} aria-label={`${coverMode ? t('publish.cover.title') : t('staffing.replace')} ${name}`}>{coverMode ? t('publish.cover.title') : t('staffing.replace')}</Button>
                {coverMode && <Button variant="ghost" disabled={locked} onClick={() => { setSourceChoice(call.doctorId); setSwapOpen(true); }} aria-label={`${t('publish.swap.title')} ${name}`}>{t('publish.swap.title')}</Button>}
              </div>}
            </div>;
          })}
          {rota.editing && <Button variant="ghost" disabled={locked || holders.length >= required} onClick={() => setSourceChoice('')} aria-pressed={sourceChoice === ''}>{t('staffing.add')}</Button>}
          {holders.length >= required && <p className="text-xs text-muted">{t('staffing.capacity')}</p>}
          {holders.length < required && <p>{t('staffing.partial', { assigned: holders.length, required, missing: required - holders.length })}</p>}
        </div> : <>
          {holder ? <p>{doctor?.name ?? holder.doctorId} {isPinned && <Badge variant="muted">{t('rota.cell.pinned')}</Badge>}</p> : <p className="text-muted">{t('rota.panel.empty')}</p>}
          {rota.editing && holder && <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => rota.togglePin(date, selected.slotId)} disabled={locked}>{isPinned ? t('rota.panel.unpin') : t('rota.panel.pin')}</Button>
            <Button variant="secondary" onClick={() => rota.assign(date, selected.slotId, null)} disabled={locked}>{t('rota.panel.clear')}</Button>
            {coverMode && <Button variant="secondary" onClick={() => setSwapOpen(true)} disabled={locked} data-testid="swap-open">{t('publish.swap.title')}</Button>}
          </div>}
        </>}
      </div>

      {rota.editing && holders.length > 0 && (
        <Button variant="danger" disabled={locked} data-testid="remove-slot-calls" onClick={() => setRemoveOpen(true)}>
          {t('rota.panel.removeSlotCalls')}
        </Button>
      )}

      <Dialog open={removeOpen} onClose={() => setRemoveOpen(false)}>
        <div className="flex w-full max-w-96 flex-col gap-3" data-testid="remove-slot-calls-confirmation">
          <h3 className="text-lg font-medium">{t('rota.panel.removeSlotCallsTitle')}</h3>
          <p className="text-sm text-muted">{t('rota.panel.removeSlotCallsPrompt')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemoveOpen(false)}>{t('setup.doctor.cancel')}</Button>
            <Button variant="danger" disabled={locked} data-testid="confirmation" onClick={() => { setRemoveOpen(false); rota.removeSlotCalls(date, selected.slotId); }}>
              {t('rota.panel.removeSlotCallsConfirm')}
            </Button>
          </div>
        </div>
      </Dialog>

      {slotPresence(slot) === 'home' && rota.editing && (
        <div className="flex flex-col gap-1">
          <h4 className="text-xs font-semibold text-muted">{t('rota.panel.callBack')}</h4>
          {holders.map((call) => (
            <CallBackField
              key={call.doctorId}
              doctorName={dept.doctors.find(d => d.id === call.doctorId)?.name ?? call.doctorId}
              value={call.callBackHours}
              max={callBackMax(slot, date, dept)}
              onCommit={(hours) => {
                try {
                  rota.recordCallBack(date, slot.id, hours, team ? call.doctorId : undefined);
                } catch {
                  // The shared op refused the value: nothing was written, and the field shows the stored value again.
                }
              }}
            />
          ))}
          <p className="text-xs text-muted">{t('rota.panel.callBack.hint')}</p>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <h4 className="text-xs font-semibold text-muted">{t('rota.panel.breaks')}</h4>
        {cellBreaks.length === 0 && <p className="text-muted">{t('rota.panel.breaksNone')}</p>}
        {cellBreaks.map((b, i) => (
          <div key={`${b.ruleId}-${i}`} className="flex flex-col gap-1 rounded bg-surface-2/50 p-2">
            <span className="text-xs font-semibold text-text">{t(b.strength === 'hard' ? 'rota.breaks.group.hard' : b.strength === 'strict' ? 'rota.breaks.group.strict' : 'rota.breaks.group.soft')}</span>
            <p>{b.message}</p>
            {b.candidates && b.candidates.length > 0 && (
              <details>
                <summary className="cursor-pointer text-xs font-medium text-accent">{t('rota.panel.whyNotOthers')}</summary>
                <ul className="ms-4 list-disc">
                  {b.candidates.map((c) => (
                    <li key={c.doctorId}>
                      <span className="font-medium">{c.doctorName}</span> — {c.status}
                      {c.reasons.length > 0 && `: ${c.reasons.join('; ')}`}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
      </div>

      {(coverMode || !published) && (
        <div className="flex flex-col gap-1">
          <h4 className="text-xs font-semibold text-muted">{coverMode ? t('publish.cover.title') : t('rota.panel.chooseSomeone')}</h4>
          {candidates === null && !candidatesError && <p className="text-muted">{t('rota.status.validating')}</p>}
          {candidatesError && (
            <div role="alert" className="flex flex-col gap-1">
              <p className="text-hard">{t('rota.panel.checkError')}</p>
              <Button variant="secondary" onClick={() => setCandidatesAttempt((n) => n + 1)}>
                {t('rota.panel.retry')}
              </Button>
            </div>
          )}
          {groups.map((status) => {
            // Find cover presents the fairest recipient first; an unpublished
            // Draft keeps the engine's own order.
            const notes = coverMode ? sortCoverCandidates(byStatus(status), validation?.fairness) : byStatus(status);
            if (notes.length === 0) return null;
            const enabled = status === 'free' || status === 'would-break';
            const label = status === 'free' ? t('rota.panel.group.free') : status === 'would-break' ? t('rota.panel.group.wouldBreak') : status === 'busy' ? t('rota.panel.group.busy') : t('rota.panel.group.blocked');
            return (
              <div key={status} className="flex flex-col gap-0.5">
                <p className="text-xs font-medium">{label}</p>
                {notes.map((n) => (
                  <Button
                    key={n.doctorId}
                    variant={status === 'free' ? 'primary' : 'secondary'}
                    disabled={!enabled || locked || !canChoose}
                    onClick={() => void chooseCandidate(n)}
                    aria-label={`${n.doctorName}, ${label}${n.reasons.length > 0 ? `: ${n.reasons.join('; ')}` : ''}`}
                    className="w-full flex-col !items-start gap-0.5"
                  >
                    <span>{n.doctorName}</span>
                    {n.reasons.length > 0 && <span className="text-xs font-normal opacity-80">{n.reasons.join('; ')}</span>}
                  </Button>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {!published && holders.length < required && (
        <div className="flex flex-col gap-1">
          <h4 className="text-xs font-semibold text-muted">{t('rota.panel.whatWouldItTakeTitle')}</h4>
          {emptyNote && <p className="text-muted">{emptyNote.message}</p>}
          {whatItTakesError ? (
            <div role="alert" className="flex flex-col gap-1">
              <p className="text-hard">{t('rota.panel.checkError')}</p>
              <Button variant="secondary" onClick={() => void askWhatItTakes()} disabled={locked}>
                {t('rota.panel.retry')}
              </Button>
            </div>
          ) : whatItTakes === null ? (
            <Button variant="secondary" onClick={() => void askWhatItTakes()} disabled={locked}>
              {t('rota.panel.whatWouldItTake')}
            </Button>
          ) : (
            <div className="flex flex-col gap-1 rounded bg-surface-2/50 p-2">
              <p>{whatItTakes.message}</p>
              {whatItTakes.addedBreaks.length > 0 && (
                <div>
                  <p className="text-xs font-semibold">{t('rota.panel.addedBreaks')}</p>
                  <ul className="ms-4 list-disc">
                    {whatItTakes.addedBreaks.map((b, i) => (
                      <li key={i}>{b.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              {whatItTakes.newlyEmpty.length > 0 && (
                <div>
                  <p className="text-xs font-semibold">{t('rota.panel.newlyEmpty')}</p>
                  <ul className="ms-4 list-disc">
                    {whatItTakes.newlyEmpty.map((e, i) => (
                      <li key={i}>{e.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              {whatItTakes.possible && whatItTakes.calls && (
                <Button onClick={() => void applyWhatItTakes()} disabled={locked}>
                  {busy ? t('rota.panel.guardChecking') : t('rota.panel.apply')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {busy && <p className="text-xs text-muted">{t('rota.panel.guardChecking')}</p>}
      {activeGuard?.kind === 'rejected' && (
        <div role="alert" data-testid="guard-rejected" className="rounded border border-hard/30 bg-hard/10 p-2">
          <p className="font-semibold text-hard">{t('rota.panel.rejected')}</p>
          <ul className="ms-4 list-disc">
            {activeGuard.messages.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {activeGuard?.kind === 'aborted' && (
        <p role="alert" data-testid="guard-aborted" className="rounded border border-hard/30 bg-hard/10 p-2 text-hard">
          {activeGuard.messages.join(' ')}
        </p>
      )}
      {activeGuard?.kind === 'trades' && (
        <div role="note" data-testid="guard-trades" className="rounded border border-strict/30 bg-strict/10 p-2">
          <p className="font-semibold">{t('rota.panel.strictTrade')}</p>
          <ul className="ms-4 list-disc">
            {activeGuard.messages.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      {swapOpen && <SwapDialog record={record} month={month} rota={rota} first={{ date, slotId: selected.slotId, ...(team && holder ? { doctorId: holder.doctorId } : {}) }} onClose={() => setSwapOpen(false)} />}
    </Card>
  );
}

/**
 * Records the actual work done during one home Call (plan 220b, Contract
 * 4): a number from 0 to the Slot's availability hours, empty to clear.
 * Invalid drafts restore the stored value and write nothing.
 */
function CallBackField({ doctorName, value, max, onCommit }: { doctorName: string; value: number | undefined; max: number; onCommit(hours: number | null): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <Field
        label={doctorName}
        aria-label={`${t('rota.panel.callBack')}, ${doctorName}`}
        type="number"
        min={0}
        max={max}
        step="0.5"
        value={draft ?? (value === undefined ? '' : String(value))}
        onChange={(e) => { setDraft(e.target.value); setError(false); }}
        onBlur={() => {
          if (draft === null) return;
          let hours: number | null;
          try { hours = parseCallBackHours(draft, max); }
          catch { setError(true); setDraft(null); return; }
          onCommit(hours);
          setDraft(null);
        }}
        error={error ? t('rota.panel.callBack.error', { max }) : undefined}
      />
    </div>
  );
}
