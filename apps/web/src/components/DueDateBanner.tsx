import { formatDate, diffDays } from '@rota/engine';
import type { MonthKey } from '@rota/engine';
import { t } from '../i18n';
import type { MonthRecord } from '../state/types';
import { todayISO } from '../features/inputs/months';

/**
 * The Rota page's Due Date banner (spec §4). With a Due Date set and the
 * month not yet published, counts down to it; strict colour from 3 calendar
 * days out, hard once overdue. Published or unset months render nothing.
 *
 * The countdown is whole calendar days between ISO strings (the engine's
 * diffDays) — never a millisecond difference of parsed instants, which a
 * host time zone could shift. Plan 010 mounts this on the Rota page.
 */
export function DueDateBanner({ month, monthRecord }: { month: MonthKey; monthRecord: MonthRecord | undefined }) {
  const dueDate = monthRecord?.dueDate;
  if (!dueDate || (monthRecord && monthRecord.revisions.length > 0)) return null;

  const days = diffDays(todayISO(), dueDate);
  if (days < 0) {
    return (
      <div
        role="note"
        data-testid="due-banner"
        data-month={month}
        className="rounded-xl border border-hard/30 bg-hard/10 px-4 py-3 text-sm font-medium text-hard"
      >
        {t('dueBanner.overdue', { n: -days })}
      </div>
    );
  }
  return (
    <div
      role="note"
      data-testid="due-banner"
      data-month={month}
      className={`rounded-xl border px-4 py-3 text-sm text-text ${
        days <= 3 ? 'border-strict/30 bg-strict/10 font-medium text-strict' : 'border-surface-2 bg-surface'
      }`}
    >
      {t('dueBanner.in', { n: days, date: formatDate(dueDate) })}
    </div>
  );
}
