import { useState } from 'react';
import { Send } from 'lucide-react';
import type { MonthKey } from '@rota/engine';
import { revisionLabel } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import { t } from '../../i18n';
import { Badge, Button, Dialog } from '../../ui';
import type { RotaMonthState } from '../rota/useRotaMonth';
import { affectedDoctors, diffCalls, hasUnpublishedChanges } from './revisions';
import { HistoryPanel } from './HistoryPanel';
import { PublishDialog } from './PublishDialog';

interface PublishControlsProps {
  record: DepartmentRecord;
  month: MonthKey;
  rota: RotaMonthState;
  /** Revision number currently viewed read-only in the grid, or null. */
  viewingRevision: number | null;
  onViewRevision: (revision: number | null) => void;
}

/**
 * The publish controls beside the editor toolbar (spec §6, §7):
 * - not published: "Publish" opens the publish dialog;
 * - published without changes: the "Published · label · date" Badge and
 *   "Make changes";
 * - published with changes: the unpublished-changes banner, "Publish
 *   {next label}", and "Discard changes";
 * - always (once published): "History", with the read-only History panel.
 *
 * While a Revision is viewed in the grid, the mutating controls hide — the
 * view is read-only.
 */
export function PublishControls({ record, month, rota, viewingRevision, onViewRevision }: PublishControlsProps) {
  const [publishOpen, setPublishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const published = rota.published;
  /** While a generate runs every editing action waits (review finding 1). */
  const generating = rota.generating !== null;
  const last = rota.monthRecord.revisions[rota.monthRecord.revisions.length - 1];
  const changed = hasUnpublishedChanges(rota.monthRecord);
  const nextLabel = revisionLabel((last?.number ?? -1) + 1);
  const changes = changed && last ? diffCalls(last.calls, rota.monthRecord.draft) : [];

  const doctorName = (id: string): string => record.department.doctors.find((d) => d.id === id)?.name ?? t('publish.unknownDoctor', { id });

  // While viewing an old Revision the controls stay read-only.
  if (viewingRevision !== null) return null;

  return (
    <>
      {published && changed && (
        <div role="note" className="rounded-xl border border-strict/30 bg-strict/10 px-4 py-3 text-sm" data-testid="unpublished-banner">
          {changes.length === 0
            ? t('publish.hoursOnlyChanges')
            : t('publish.unpublishedBanner', {
              n: changes.length,
              names: affectedDoctors(changes).map(doctorName).join(', ') || '—',
            })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!published && (
          <Button
            variant={rota.calls.length === 0 ? 'secondary' : 'primary'}
            onClick={() => setPublishOpen(true)}
            disabled={generating}
            data-testid="publish"
            icon={<Send />}
          >
            {t('publish.action')}
          </Button>
        )}
        {published && (
          <Badge variant="ok" dot data-testid="published-badge">
            {last!.number === 0
              ? t('publish.badge.first', { date: publishedDateLabel(last!.publishedAt) })
              : t('publish.badge', { label: revisionLabel(last!.number), date: publishedDateLabel(last!.publishedAt) })}
          </Badge>
        )}
        {published && !rota.editing && (
          <Button onClick={rota.makeChanges} disabled={generating} data-testid="make-changes">
            {t('publish.makeChanges')}
          </Button>
        )}
        {published && changed && (
          <>
            <Button onClick={() => setPublishOpen(true)} disabled={generating} data-testid="publish-next" icon={<Send />}>
              {t('publish.publishNext', { label: nextLabel })}
            </Button>
            <Button variant="secondary" onClick={() => setDiscardOpen(true)} disabled={generating} data-testid="discard">
              {t('publish.discard')}
            </Button>
          </>
        )}
        {published && (
          <Button variant="secondary" onClick={() => setHistoryOpen((v) => !v)} data-testid="history">
            {t('publish.history')}
          </Button>
        )}
      </div>

      {historyOpen && published && (
        <HistoryPanel record={record} revisions={rota.monthRecord.revisions} onView={onViewRevision} onClose={() => setHistoryOpen(false)} />
      )}

      <PublishDialog record={record} month={month} rota={rota} open={publishOpen} onClose={() => setPublishOpen(false)} />

      <Dialog open={discardOpen} onClose={() => setDiscardOpen(false)}>
        <div className="flex flex-col gap-3" data-testid="discard-dialog">
          <h3 className="text-base font-semibold">{t('publish.discard.confirmTitle')}</h3>
          <p className="text-sm">{t('publish.discard.confirmBody', { label: revisionLabel(last?.number ?? 0) })}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDiscardOpen(false)}>
              {t('rota.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={generating}
              onClick={() => {
                rota.discardChanges();
                setDiscardOpen(false);
              }}
              data-testid="discard-confirm"
            >
              {t('publish.discard.confirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

const MONTH_KEYS = [
  'month.january', 'month.february', 'month.march', 'month.april', 'month.may', 'month.june',
  'month.july', 'month.august', 'month.september', 'month.october', 'month.november', 'month.december',
] as const;

/**
 * "1 Oct 2026": the day a Revision was published on the Scheduler's own
 * clock, day first, never the browser's US-style default.
 */
export function publishedDateLabel(publishedAt: string): string {
  const d = new Date(publishedAt);
  return `${d.getDate()} ${t(MONTH_KEYS[d.getMonth()]!).slice(0, 3)} ${d.getFullYear()}`;
}
