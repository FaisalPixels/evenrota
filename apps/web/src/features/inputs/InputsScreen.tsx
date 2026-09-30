import { Link, useParams } from 'react-router';
import { MonthArrow, MONTH_TITLE_CLASSES } from '../../components/MonthNav';
import { monthTitle, shiftMonth } from './months';
import { t } from '../../i18n';
import { Button, Tabs } from '../../ui';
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
        <h2 className={MONTH_TITLE_CLASSES}>{monthTitle(mk)}</h2>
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
