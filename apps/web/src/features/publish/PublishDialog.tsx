import { useEffect, useRef, useState } from 'react';
import type { MonthKey, ValidationResult } from '@rota/engine';
import { getEngine } from '../../engine/client';
import { latestCalls, revisionLabel } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import { downloadBackup } from '../../state/backup';
import { useAppStore } from '../../state/store';
import { t } from '../../i18n';
import { Button, Dialog } from '../../ui';
import { monthTitle } from '../inputs/months';
import type { RotaMonthState } from '../rota/useRotaMonth';
import { diffCalls, publish } from './revisions';
import { ChangeLine } from './ChangeLine';
import { publicationReviewInputs } from './review';

interface PublishDialogProps {
  record: DepartmentRecord;
  month: MonthKey;
  rota: RotaMonthState;
  open: boolean;
  onClose: () => void;
}

type PublishReviewState =
  | { status: 'idle' }
  | { status: 'pending'; fingerprint: string }
  | { status: 'error'; fingerprint: string }
  | {
      status: 'ready';
      fingerprint: string;
      current: ValidationResult;
      followingMonth?: { month: MonthKey; validation: ValidationResult };
    };

/**
 * The publish dialog (spec §6, §7): the empty and Strict counts, a warning
 * about any Hard breaks, an optional note, and the non-removable statement
 * that a backup file will be saved. Confirming appends the Revision — the
 * first publication is number 0, a later one is diffed against the last
 * official Calls — and downloads the backup.
 *
 * The Confirm handler is fully synchronous: `updateRecord(...publish(...))`
 * followed immediately by `downloadBackup('publish')`, with no `await` in
 * between. An asynchronous gap would lose Safari's user activation and the
 * download would be blocked.
 *
 * Once this opening of the dialog has published, it can never publish again
 * (review finding 9). If the backup step then fails — refused, or the
 * browser throws while creating the file — the dialog says plainly that
 * the Rota IS published but has no backup file, and offers "Download
 * backup again".
 */
export function PublishDialog({ record, month, rota, open, onClose }: PublishDialogProps) {
  const updateRecord = useAppStore((s) => s.updateRecord);
  const [note, setNote] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [stale, setStale] = useState(false);
  /** Published, but the backup file could not be created. */
  const [backupFailed, setBackupFailed] = useState(false);
  /** Set synchronously the moment this opening publishes, so no second click can publish again. */
  const publishedRef = useRef(false);
  const reviewSequence = useRef(0);
  const [review, setReview] = useState<PublishReviewState>({ status: 'idle' });
  const reviewInputs = publicationReviewInputs(record, month);

  useEffect(() => {
    if (!open) {
      setReview({ status: 'idle' });
      return;
    }
    const sequence = ++reviewSequence.current;
    const inputs = publicationReviewInputs(record, month);
    setReview({ status: 'pending', fingerprint: inputs.fingerprint });
    setStale(false);
    const current = getEngine().validate(inputs.current);
    const following = inputs.followingMonth
      ? getEngine().validate(inputs.followingMonth.input)
      : Promise.resolve(undefined);
    Promise.all([current, following]).then(([currentResult, followingResult]) => {
      if (sequence !== reviewSequence.current) return;
      setReview({
        status: 'ready',
        fingerprint: inputs.fingerprint,
        current: currentResult,
        ...(inputs.followingMonth && followingResult ? {
          followingMonth: { month: inputs.followingMonth.month, validation: followingResult },
        } : {}),
      });
    }).catch(() => {
      if (sequence !== reviewSequence.current) return;
      setReview({ status: 'error', fingerprint: inputs.fingerprint });
    });
    return () => {
      if (reviewSequence.current === sequence) reviewSequence.current += 1;
    };
  }, [open, record, month]);

  /** Closes the dialog; the next opening starts fresh. */
  function close(): void {
    reviewSequence.current += 1;
    publishedRef.current = false;
    setBackupFailed(false);
    setBlocked(false);
    setStale(false);
    setReview({ status: 'idle' });
    onClose();
  }

  if (!open) return null;
  const m = rota.monthRecord;
  const first = !rota.published;
  const last = m.revisions.length > 0 ? m.revisions[m.revisions.length - 1]! : undefined;
  const label = first ? revisionLabel(0) : revisionLabel(last!.number + 1);
  const changes = first ? [] : diffCalls(latestCalls(m), m.draft, 'assign', rota.kindOverrides);
  const readyReview = review.status === 'ready' ? review : undefined;
  const validatedFingerprint = readyReview?.fingerprint;
  const reviewCurrent = validatedFingerprint === reviewInputs.fingerprint;
  const reviewFailed = review.status === 'error' && review.fingerprint === reviewInputs.fingerprint;
  const currentValidation = reviewCurrent && readyReview ? readyReview.current : undefined;
  const followingValidation = reviewCurrent && readyReview ? readyReview.followingMonth?.validation : undefined;
  const followingHard = followingValidation?.breaks.filter((b) => b.strength === 'hard') ?? [];
  const hardCount = (currentValidation?.breaks.filter((b) => b.strength === 'hard').length ?? 0) + followingHard.length;
  const strictCount = currentValidation?.breaks.filter((b) => b.strength === 'strict').length ?? 0;
  const currentEmpty = currentValidation?.empty ?? [];
  const emptyCount = currentEmpty.reduce((n, e) => n + (e.missing ?? 1), 0);

  /**
   * Synchronous by design (see above): the guard, the store update, then
   * the backup download — no `await` anywhere. The guard runs BEFORE the
   * store update: serialising a pre-hydration or department-less store
   * would download an empty-shell backup (the real-Safari defect), so the
   * click refuses with a clear message instead and nothing changes.
   */
  function confirm(): void {
    if (publishedRef.current || stale) return;
    // A running generate must finish (or be cancelled) first: publishing
    // under it would let its result land on the Published Rota.
    if (rota.generating !== null) return;
    if (!reviewCurrent || !validatedFingerprint) return;
    if (useAppStore.getState().status !== 'ready') {
      setBlocked(true);
      return;
    }
    const liveRecord = useAppStore.getState().state.departments
      .find((item) => item.department.id === record.department.id);
    if (!liveRecord || publicationReviewInputs(liveRecord, month).fingerprint !== validatedFingerprint) {
      setStale(true);
      return;
    }
    const now = new Date().toISOString();
    updateRecord(liveRecord.department.id, (r) => ({
      ...r,
      months: { ...r.months, [month]: publish(r.months[month] ?? rota.monthRecord, now, note.trim() || undefined, rota.kindOverrides) },
    }));
    publishedRef.current = true;
    rota.kindOverrides.clear();
    setNote('');
    if (!saveBackup()) {
      setBackupFailed(true);
      return;
    }
    close();
  }

  /** Downloads the publish backup; false when no file was produced (refused, or the browser threw). */
  function saveBackup(): boolean {
    try {
      return downloadBackup('publish', { expectDepartmentId: record.department.id });
    } catch {
      return false;
    }
  }

  function downloadAgain(): void {
    if (saveBackup()) close();
  }

  if (backupFailed) {
    return (
      <Dialog open={open} onClose={close}>
        <div className="flex flex-col gap-3" data-testid="publish-dialog">
          <p role="alert" className="rounded-md bg-hard/10 p-2 text-sm text-hard" data-testid="publish-backup-failed">
            {t('publish.dialog.backupFailed')}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close}>
              {t('publish.dialog.close')}
            </Button>
            <Button onClick={downloadAgain} data-testid="publish-download-again">
              {t('publish.dialog.downloadAgain')}
            </Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onClose={close}>
      <div className="flex flex-col gap-3" data-testid="publish-dialog">
        <h3 className="text-base font-semibold">{first ? t('publish.dialog.title') : t('publish.dialog.revisionTitle', { label })}</h3>

        {!reviewCurrent && !reviewFailed && (
          <p role="status" className="text-sm text-muted" data-testid="publish-review-pending">
            {t('publish.dialog.reviewing')}
          </p>
        )}
        {reviewFailed && (
          <p role="alert" className="rounded-md bg-hard/10 p-2 text-sm text-hard" data-testid="publish-review-error">
            {t('publish.dialog.reviewFailed')}
          </p>
        )}
        {reviewCurrent && (
          <>
            <p className="text-sm" data-testid="publish-counts">
              {currentEmpty.some(e => e.required !== undefined) ? t('staffing.missing', { places: emptyCount, cells: currentEmpty.length }) : t('publish.dialog.empty', { n: emptyCount })} · {t('publish.dialog.strict', { n: strictCount })}
            </p>
            {hardCount > 0 && (
              <p role="alert" className="rounded-md bg-hard/10 p-2 text-sm text-hard" data-testid="publish-hard-warning">
                {t('publish.dialog.hardWarning', { n: hardCount })}
              </p>
            )}
            {followingHard.length > 0 && reviewInputs.followingMonth && (
              <div className="flex flex-col gap-1 text-sm" data-testid="publish-following-month">
                <p className="text-xs font-semibold text-muted">
                  {t('publish.dialog.followingMonthHeading', { month: monthTitle(reviewInputs.followingMonth.month) })}
                </p>
                <ul className="ms-4 list-disc" data-testid="publish-following-month-breaks">
                  {followingHard.map((item, index) => (
                    <li key={`${item.ruleId}|${item.dates.join(',')}|${item.slotIds.join(',')}|${index}`}>
                      {item.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {!first && (
          changes.length === 0
            ? <p role="note" className="text-sm" data-testid="publish-hours-only">{t('publish.hoursOnlyChanges')}</p>
            : (
              <div className="flex flex-col gap-1 text-sm">
                <p className="text-xs font-semibold text-muted">{t('publish.dialog.changesTitle')}</p>
                <ul className="ms-4 list-disc" data-testid="publish-changes">
                  {changes.map((c) => (
                    <ChangeLine key={`${c.date}|${c.slotId}`} change={c} department={record.department} />
                  ))}
                </ul>
              </div>
            )
        )}

        <label className="flex flex-col gap-1 text-sm">
          {t('publish.dialog.note')}
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            data-testid="publish-note"
            className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm"
          />
        </label>

        <p className="text-sm font-medium">{t('publish.dialog.backup')}</p>
        {blocked && (
          <p role="alert" className="rounded-md bg-hard/10 p-2 text-sm text-hard" data-testid="publish-blocked">
            {t('publish.dialog.blocked')}
          </p>
        )}
        {stale && (
          <p role="alert" className="rounded-md bg-hard/10 p-2 text-sm text-hard" data-testid="publish-stale">
            {t('publish.dialog.stale')}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t('rota.cancel')}
          </Button>
          <Button onClick={confirm} disabled={rota.generating !== null || !reviewCurrent || stale} data-testid="publish-confirm">
            {t('publish.dialog.confirm')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
