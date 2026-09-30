import { useState } from 'react';
import type { MonthKey } from '@rota/engine';
import { latestCalls, revisionLabel } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import { downloadBackup, serialiseBackup } from '../../state/backup';
import { useAppStore } from '../../state/store';
import { t } from '../../i18n';
import { Button, Dialog } from '../../ui';
import type { RotaMonthState } from '../rota/useRotaMonth';
import { diffCalls, publish } from './revisions';
import { ChangeLine } from './ChangeLine';

interface PublishDialogProps {
  record: DepartmentRecord;
  month: MonthKey;
  rota: RotaMonthState;
  open: boolean;
  onClose: () => void;
}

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
 */
export function PublishDialog({ record, month, rota, open, onClose }: PublishDialogProps) {
  const updateRecord = useAppStore((s) => s.updateRecord);
  const [note, setNote] = useState('');
  const [blocked, setBlocked] = useState(false);
  /** Owner-machine diagnostic for the Safari backup investigation: counts only, shown with ?debugBackup in the URL. */
  const debugReadout = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debugBackup');
  const [debugResult, setDebugResult] = useState<string | null>(null);

  if (!open) return null;
  const m = rota.monthRecord;
  const first = !rota.published;
  const last = m.revisions.length > 0 ? m.revisions[m.revisions.length - 1]! : undefined;
  const label = first ? revisionLabel(0) : revisionLabel(last!.number + 1);
  const changes = first ? [] : diffCalls(latestCalls(m), m.draft, 'assign', rota.kindOverrides);

  const hardCount = rota.validation?.breaks.filter((b) => b.strength === 'hard').length ?? 0;
  const strictCount = rota.validation?.breaks.filter((b) => b.strength === 'strict').length ?? 0;
  const emptyCount = rota.validation?.empty.length ?? 0;

  /**
   * Synchronous by design (see above): the guard, the store update, then
   * the backup download — no `await` anywhere. The guard runs BEFORE the
   * store update: serialising a pre-hydration or department-less store
   * would download an empty-shell backup (the real-Safari defect), so the
   * click refuses with a clear message instead.
   */
  function confirm(): void {
    const result = safePublishDownload();
    if (debugReadout) {
      const { status, state } = useAppStore.getState();
      setDebugResult(
        `returned: ${result.ok ? 'true' : 'false'} · bytes: ${result.bytes} · status: ${status} · departments: ${state.departments.length}`,
      );
    }
    if (!result.ok) {
      setBlocked(true);
      return;
    }
    rota.kindOverrides.clear();
    setNote('');
    // In a debug session the dialog stays open so the readout line stays readable.
    if (!debugReadout) onClose();
  }

  function safePublishDownload(): { ok: boolean; bytes: number } {
    if (useAppStore.getState().status !== 'ready') return { ok: false, bytes: 0 };
    const now = new Date().toISOString();
    updateRecord(record.department.id, (r) => ({
      ...r,
      months: { ...r.months, [month]: publish(rota.monthRecord, now, note.trim() || undefined, rota.kindOverrides) },
    }));
    // Debug measurement only: the payload exactly as downloadBackup serialises it.
    const bytes = debugReadout ? new Blob([serialiseBackup(useAppStore.getState().state)]).size : 0;
    return { ok: downloadBackup('publish', { expectDepartmentId: record.department.id }), bytes };
  }

  return (
    <Dialog open={open} onClose={onClose}>
      <div className="flex flex-col gap-3" data-testid="publish-dialog">
        <h3 className="text-base font-semibold">{first ? t('publish.dialog.title') : t('publish.dialog.revisionTitle', { label })}</h3>

        <p className="text-sm" data-testid="publish-counts">
          {t('publish.dialog.empty', { n: emptyCount })} · {t('publish.dialog.strict', { n: strictCount })}
        </p>
        {hardCount > 0 && (
          <p role="alert" className="rounded-md bg-hard/10 p-2 text-sm text-hard" data-testid="publish-hard-warning">
            {t('publish.dialog.hardWarning', { n: hardCount })}
          </p>
        )}

        {!first && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="text-xs font-semibold text-muted">{t('publish.dialog.changesTitle')}</p>
            <ul className="ms-4 list-disc" data-testid="publish-changes">
              {changes.map((c) => (
                <ChangeLine key={`${c.date}|${c.slotId}`} change={c} department={record.department} />
              ))}
            </ul>
          </div>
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

        <p className="text-sm font-medium">
          {t('publish.dialog.backup')}
          {debugReadout && ` [status: ${useAppStore.getState().status}; departments: ${record.department ? 1 : 0} active of ${useAppStore.getState().state.departments.length}]`}
        </p>
        {blocked && (
          <p role="alert" className="rounded-md bg-hard/10 p-2 text-sm text-hard" data-testid="publish-blocked">
            {t('publish.dialog.blocked')}
          </p>
        )}
        {debugReadout && (
          <p className="rounded-md bg-surface-2/60 p-2 font-mono text-xs" data-testid="publish-debug">
            {debugResult ?? 'waiting for Confirm — press Publish in this dialog'}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('rota.cancel')}
          </Button>
          <Button onClick={confirm} data-testid="publish-confirm">
            {t('publish.dialog.confirm')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
