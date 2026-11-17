import { useLayoutEffect, useRef, useState } from 'react';
import type { Call, MonthKey, RuleBreak, ValidationResult } from '@rota/engine';
import { formatDate, callsForSlotDate } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Dialog } from '../../ui';
import { getEngine } from '../../engine/client';
import { monthInput } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import type { RotaMonthState } from '../rota/useRotaMonth';
import type { CellIdentity } from '../rota/ops';
import { captureProposalState, sameProposalState, swapNewBreaks } from '../rota/editor';
import type { ProposalState } from '../rota/editor';
import { newNextMonthBoundaryHardBreaks, nextMonthBoundaryInputs, nextMonthBoundarySnapshot } from '../rota/boundary';
import { swapCalls } from './revisions';

interface SwapDialogProps {
  record: DepartmentRecord;
  month: MonthKey;
  rota: RotaMonthState;
  /** The first Call of the swap: the cell selected in the grid. */
  first: CellIdentity;
  onClose: () => void;
}

interface SwapPreview {
  newBreaks: RuleBreak[];
  removedBreaks: RuleBreak[];
  /** The Calls the swap produces, kept for the confirmed commit. */
  swapped: Call[];
  /** The exact proposal state the preview checked. */
  checked: ProposalState;
}

/** Multiset difference between two validations, both directions: what the swap adds and what it removes. */
function previewDiff(
  before: RuleBreak[],
  after: RuleBreak[],
  beforeBoundary?: ValidationResult,
  afterBoundary?: ValidationResult,
): Omit<SwapPreview, 'swapped' | 'checked'> {
  const newBoundary = beforeBoundary && afterBoundary
    ? newNextMonthBoundaryHardBreaks(beforeBoundary.breaks, afterBoundary.breaks)
    : [];
  const removedBoundary = beforeBoundary && afterBoundary
    ? newNextMonthBoundaryHardBreaks(afterBoundary.breaks, beforeBoundary.breaks)
    : [];
  const newBreaks = [...swapNewBreaks(before, after), ...newBoundary];
  const removedBreaks = [...swapNewBreaks(after, before), ...removedBoundary];
  return { newBreaks, removedBreaks };
}

/**
 * Swap (spec §6): exchange the doctors of two Calls after the Rota has been
 * published. The first Call is the selected cell; the second is chosen from
 * every other filled cell in the month, filterable by doctor name. The
 * preview runs the full worker validator on both sides (plan 010's Hard
 * guard — rules are never reimplemented here): any newly introduced Hard
 * break rejects the swap with the engine's message; added or removed Strict
 * breaks are shown and confirmed before applying. Confirming replaces both
 * cells' Pins with the resulting Calls in one undo snapshot and marks both
 * cells 'swap' for the next Revision.
 */
export function SwapDialog({ record, month, rota, first, onClose }: SwapDialogProps) {
  const [filter, setFilter] = useState('');
  const [second, setSecond] = useState<CellIdentity | null>(null);
  const [preview, setPreview] = useState<SwapPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const epoch = useRef(0);
  const latest = useRef({ record, month, rota });
  useLayoutEffect(() => { latest.current = { record, month, rota }; }, [record, month, rota]);

  const firstSlotName = record.department.slots.find((s) => s.id === first.slotId)?.name ?? first.slotId;

  const doctorName = (id: string): string => record.department.doctors.find((d) => d.id === id)?.name ?? id;
  const needle = filter.trim().toLowerCase();

  const options = rota.calls
    .filter((c) => !(c.date === first.date && c.slotId === first.slotId))
    .filter((c) => !needle || doctorName(c.doctorId).toLowerCase().includes(needle))
    .sort((a, b) => (a.date === b.date ? (a.slotId < b.slotId ? -1 : 1) : a.date < b.date ? -1 : 1));

  /** Selects the second Call and previews the swap through the full validator. */
  async function chooseSecond(cell: CellIdentity): Promise<void> {
    setError(null);
    setPreview(null);
    setSecond(cell);
    if (cell.date === first.date && cell.slotId === first.slotId) return; // a same-cell swap is a no-op
    const run = ++epoch.current;
    let swapped: Call[];
    const input = monthInput(record, month);
    const checkedCalls = rota.calls;
    const checked = captureProposalState({ monthInput: input, nextMonthBoundary: nextMonthBoundarySnapshot(record, month) }, checkedCalls, rota.pinned);
    try {
      swapped = swapCalls(checkedCalls, first, cell);
    } catch {
      // The listed cell holds no Call: nothing to exchange.
      setError(t('publish.swap.emptyCell'));
      return;
    }
    const boundary = nextMonthBoundaryInputs(record, month, checkedCalls, swapped);
    setChecking(true);
    try {
      const validations = await Promise.all([
        getEngine().validate({ ...input, calls: checkedCalls }),
        getEngine().validate({ ...input, calls: swapped }),
        ...(boundary ? [getEngine().validate(boundary.before), getEngine().validate(boundary.after)] : []),
      ]);
      if (epoch.current !== run) return; // a newer selection superseded this preview
      const [before, after, beforeBoundary, afterBoundary] = validations;
      const current = latest.current;
      const currentState = captureProposalState({
        monthInput: monthInput(current.record, current.month),
        nextMonthBoundary: nextMonthBoundarySnapshot(current.record, current.month),
      }, current.rota.calls, current.rota.pinned);
      if (!sameProposalState(checked, currentState)) {
        setError(t('publish.swap.staleDraft'));
        return;
      }
      setPreview({ ...previewDiff(before.breaks, after.breaks, beforeBoundary, afterBoundary), swapped, checked });
    } catch {
      // A cancelled generate also rejects these requests; the preview can be asked again.
    } finally {
      if (epoch.current === run) setChecking(false);
    }
  }

  /**
   * Applies the previewed swap atomically; a second cell that has emptied in
   * the meantime fails clearly. The preview judged the Draft as it was then:
   * if the Draft has changed since, nothing is committed and the swap must
   * be checked again — an unchecked change is never committed.
   */
  function confirm(): void {
    if (!second || !preview) return;
    const current = latest.current;
    const currentState = captureProposalState({
      monthInput: monthInput(current.record, current.month),
      nextMonthBoundary: nextMonthBoundarySnapshot(current.record, current.month),
    }, current.rota.calls, current.rota.pinned);
    let swapped: Call[];
    try {
      swapped = swapCalls(current.rota.calls, first, second);
    } catch {
      setError(t('publish.swap.emptyCell'));
      setPreview(null);
      setSecond(null);
      return;
    }
    if (!sameProposalState(preview.checked, currentState)) {
      setError(t('publish.swap.staleDraft'));
      setPreview(null);
      setSecond(null);
      return;
    }
    try {
      current.rota.commitSwap(swapped, [first, second]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPreview(null);
      setSecond(null);
    }
  }

  const newHard = preview?.newBreaks.filter((b) => b.strength === 'hard') ?? [];
  const newNonHard = preview?.newBreaks.filter((b) => b.strength !== 'hard') ?? [];

  return (
    <Dialog open={true} onClose={onClose}>
      <div className="flex max-h-[80vh] flex-col gap-3 text-sm" data-testid="swap-dialog">
        <h3 className="text-base font-semibold">{t('publish.swap.chooseSecond', { slot: firstSlotName, date: formatDate(first.date) })}</h3>

        <label className="flex flex-col gap-1">
          {t('publish.swap.filter')}
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            data-testid="swap-filter"
            className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm"
          />
        </label>

        <div role="group" aria-label={t('publish.swap.options')} className="flex max-h-48 flex-col gap-0.5 overflow-y-auto">
          {options.length === 0 && <p className="text-muted">{t('publish.swap.emptyCell')}</p>}
          {options.map((c) => {
            const slotName = record.department.slots.find((s) => s.id === c.slotId)?.name ?? c.slotId;
            const chosen = second?.date === c.date && second?.slotId === c.slotId && (second.doctorId === undefined || second.doctorId === c.doctorId);
            return (
              <Button
                key={`${c.date}|${c.slotId}|${c.doctorId}`}
                variant={chosen ? 'primary' : 'secondary'}
                aria-pressed={chosen}
                onClick={() => void chooseSecond({ date: c.date, slotId: c.slotId, ...(callsForSlotDate(rota.calls, c.date, c.slotId).length > 1 ? { doctorId: c.doctorId } : {}) })}
                data-testid={`swap-option-${c.date}-${c.slotId}${callsForSlotDate(rota.calls, c.date, c.slotId).length > 1 ? `-${c.doctorId}` : ""}`}
              >
                {doctorName(c.doctorId)} — {slotName}, {formatDate(c.date)}
              </Button>
            );
          })}
        </div>

        {error && (
          <p role="alert" className="rounded-md bg-hard/10 p-2 text-hard" data-testid="swap-error">
            {error}
          </p>
        )}

        {checking && <p className="text-muted">{t('publish.swap.checking')}</p>}

        {preview && (
          <div className="flex flex-col gap-2" data-testid="swap-preview">
            {newHard.length > 0 && (
              <div role="alert" className="rounded border border-hard/30 bg-hard/10 p-2">
                <p className="font-semibold text-hard">{t('publish.swap.newHard')}</p>
                <ul className="ms-4 list-disc">
                  {newHard.map((b, i) => (
                    <li key={i}>{b.message}</li>
                  ))}
                </ul>
              </div>
            )}
            {newNonHard.length > 0 && (
              <div>
                <p className="text-xs font-semibold">{t('publish.swap.newBreaks')}</p>
                <ul className="ms-4 list-disc">
                  {newNonHard.map((b, i) => (
                    <li key={i}>
                      <Badge variant={b.strength}>{b.strength === 'hard' ? t('rota.breaks.group.hard') : b.strength === 'strict' ? t('rota.breaks.group.strict') : t('rota.breaks.group.soft')}</Badge> {b.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {preview.removedBreaks.length > 0 && (
              <div>
                <p className="text-xs font-semibold">{t('publish.swap.removedBreaks')}</p>
                <ul className="ms-4 list-disc">
                  {preview.removedBreaks.map((b, i) => (
                    <li key={i}>
                      <Badge variant={b.strength}>{b.strength === 'hard' ? t('rota.breaks.group.hard') : b.strength === 'strict' ? t('rota.breaks.group.strict') : t('rota.breaks.group.soft')}</Badge> {b.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {preview.newBreaks.length === 0 && preview.removedBreaks.length === 0 && <p className="text-muted">—</p>}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('rota.cancel')}
          </Button>
          <Button onClick={confirm} disabled={!preview || newHard.length > 0 || checking} data-testid="swap-confirm">
            {t('publish.swap.confirm')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
