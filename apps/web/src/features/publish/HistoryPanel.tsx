import { revisionLabel } from '../../state/selectors';
import type { DepartmentRecord, Revision } from '../../state/types';
import { t } from '../../i18n';
import { Button, Card } from '../../ui';
import { affectedDoctors } from './revisions';
import { ChangeLine } from './ChangeLine';

interface HistoryPanelProps {
  record: DepartmentRecord;
  revisions: Revision[];
  /** Shows that Revision's Calls read-only in the grid. */
  onView: (revision: number) => void;
  onClose: () => void;
}

/**
 * The department's record of every Revision, newest first: label, date and
 * time, note, where an imported Rota came from, the changes with their Swap
 * and Cover tags, and the affected Doctors. Read-only — Revisions are
 * append-only history and are never edited or deleted.
 */
export function HistoryPanel({ record, revisions, onView, onClose }: HistoryPanelProps) {
  const doctorName = (id: string): string => record.department.doctors.find((d) => d.id === id)?.name ?? t('publish.unknownDoctor', { id });
  return (
    <Card data-testid="history-panel" className="flex flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{t('publish.history.title')}</h3>
        <Button variant="secondary" onClick={onClose} aria-label={t('publish.history.close')}>
          ×
        </Button>
      </div>
      {[...revisions].reverse().map((r) => (
        <div key={r.number} className="flex flex-col gap-1 rounded-md border border-surface-2 p-3" data-testid={`history-revision-${r.number}`}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{revisionLabel(r.number)}</p>
            <span className="text-muted">
              {new Date(r.publishedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
            <Button variant="secondary" className="ms-auto" onClick={() => onView(r.number)} data-testid={`history-view-${r.number}`}>
              {t('publish.history.view')}
            </Button>
          </div>
          {r.note && <p>{t('publish.history.note', { note: r.note })}</p>}
          {r.importedFrom && <p className="text-muted">{t('publish.history.importedFrom', { name: r.importedFrom })}</p>}
          {r.changes.length > 0 && (
            <>
              <ul className="ms-4 list-disc">
                {r.changes.map((c) => (
                  <ChangeLine key={`${c.date}|${c.slotId}`} change={c} department={record.department} />
                ))}
              </ul>
              <p className="text-muted">{t('publish.changeSummary', { n: r.changes.length, names: affectedDoctors(r.changes).map(doctorName).join(', ') })}</p>
            </>
          )}
        </div>
      ))}
    </Card>
  );
}
