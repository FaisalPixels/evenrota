import { Link, useParams } from 'react-router';
import { t } from '../i18n';
import { Tabs, Button } from '../ui';
import { useActiveRecord } from '../state/store';
import type { MonthKey } from '@rota/engine';
import { monthTitle, shiftMonth } from '../features/inputs/months';
import { LeaveTab } from '../features/inputs/LeaveTab';
import { DayOffRequests } from '../features/inputs/DayOffRequests';
import { PreferencesTab } from '../features/inputs/PreferencesTab';
import { HolidaysTab } from '../features/inputs/HolidaysTab';
import { DeadlinesPanel } from '../features/inputs/DeadlinesPanel';

/**
 * The monthly inputs (spec §4): Leave with SCFHS balances, Day-off Requests
 * with their cap and deadline, Preferences, Holidays and the month's
 * deadlines. Everything here persists through the store's updateRecord.
 */
export function InputsPage() {
  const { month = '' } = useParams();
  const record = useActiveRecord();

  if (!record) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('page.inputs.title')}</h2>
        <p className="text-sm text-muted">{t('setup.noDepartment.description')}</p>
        <Link to="/" className="text-sm font-medium text-accent underline">
          {t('setup.noDepartment.goHome')}
        </Link>
      </div>
    );
  }

  const mk = month as MonthKey;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={`/inputs/${shiftMonth(mk, -1)}`} aria-label={t('inputs.month.prev')} className="text-sm text-accent underline">
          ←
        </Link>
        <h2 className="text-xl font-semibold">{monthTitle(mk)}</h2>
        <Link to={`/inputs/${shiftMonth(mk, 1)}`} aria-label={t('inputs.month.next')} className="text-sm text-accent underline">
          →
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

      <div>
        <Link to={`/rota/${mk}`}>
          <Button>{t('inputs.goToRota', { month: monthTitle(mk) })}</Button>
        </Link>
      </div>
    </div>
  );
}
