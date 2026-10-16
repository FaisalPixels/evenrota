import { Link, useParams } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { MonthArrow, MONTH_TITLE_CLASSES } from '../../components/MonthNav';
import { monthTitle, shiftMonth } from './months';
import { t } from '../../i18n';
import { Tabs } from '../../ui';
import { useActiveRecord } from '../../state/store';
import type { MonthKey } from '@rota/engine';
import { LeaveTab } from './LeaveTab';
import { DayOffRequests } from './DayOffRequests';
import { PreferencesTab } from './PreferencesTab';
import { HolidaysTab } from './HolidaysTab';
import { DeadlinesPanel } from './DeadlinesPanel';

/**
 * The five monthly-input tabs behind /inputs/:month (spec §4): Leave with
 * SCFHS balances, Day-off Requests with their cap and deadline, Preferences,
 * Holidays, and the month's Deadlines. Everything persists through
 * updateRecord. Lazy-loaded as one chunk from pages/InputsPage.tsx.
 */
export default function InputsScreen() {
  const { month = '' } = useParams();
  const record = useActiveRecord();
  const mk = month as MonthKey;

  if (!record) return null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <MonthArrow to={`/inputs/${shiftMonth(mk, -1)}`} label={t('inputs.month.prev')} direction="prev" />
          <MonthArrow to={`/inputs/${shiftMonth(mk, 1)}`} label={t('inputs.month.next')} direction="next" />
        </div>
        <div className="flex min-w-0 flex-col">
          <h2 className={MONTH_TITLE_CLASSES}>{monthTitle(mk)}</h2>
          <p className="truncate text-xs text-muted">{record.department.name}</p>
        </div>
        <span className="flex-1" />
        {/* The next step of the month, a link styled as the primary action (never a button inside a link). */}
        <Link
          to={`/rota/${mk}`}
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-accent px-3.5 py-1.5 text-sm font-medium text-on-accent shadow-[var(--shadow-card)] transition-colors hover:bg-accent-strong pointer-coarse:min-h-11"
        >
          {t('inputs.goToRota', { month: monthTitle(mk) })}
          <ArrowRight aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" />
        </Link>
      </div>

      <Tabs
        items={[
          { id: 'leave', label: t('inputs.tab.leave'), content: <LeaveTab record={record} month={mk} /> },
          { id: 'requests', label: t('inputs.tab.requests'), content: <DayOffRequests record={record} month={mk} /> },
          { id: 'preferences', label: t('inputs.tab.preferences'), content: <PreferencesTab record={record} /> },
          { id: 'holidays', label: t('inputs.tab.holidays'), content: <HolidaysTab record={record} month={mk} /> },
          { id: 'deadlines', label: t('inputs.tab.deadlines'), content: <DeadlinesPanel record={record} month={mk} /> },
        ]}
      />

    </div>
  );
}
