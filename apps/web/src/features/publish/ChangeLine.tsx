import type { RevisionChange } from '../../state/types';
import { formatDate } from '@rota/engine';
import { t } from '../../i18n';
import { Badge } from '../../ui';
import type { DepartmentRecord } from '../../state/types';

/**
 * One line of a Revision's changes: "{Slot} on {date}: {from} → {to}", with
 * a Swap or Cover tag where the change was recorded as one. Doctor ids are
 * resolved to names here, at presentation, with a safe fallback for an id
 * the department no longer knows.
 */
export function ChangeLine({ change, department }: { change: RevisionChange; department: DepartmentRecord['department'] }) {
  const doctorName = (id: string | undefined): string => {
    if (!id) return t('publish.dialog.nobody');
    return department.doctors.find((d) => d.id === id)?.name ?? t('publish.unknownDoctor', { id });
  };
  const slotName = department.slots.find((s) => s.id === change.slotId)?.name ?? change.slotId;
  return (
    <li className="flex flex-wrap items-center gap-1.5">
      <span>
        {t('publish.dialog.change', { slot: slotName, date: formatDate(change.date), from: doctorName(change.from), to: doctorName(change.to) })}
      </span>
      {change.kind === 'swap' && <Badge variant="muted">{t('publish.kind.swap')}</Badge>}
      {change.kind === 'cover' && <Badge variant="muted">{t('publish.kind.cover')}</Badge>}
    </li>
  );
}
