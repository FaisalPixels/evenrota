import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import type { Call, HolidayWorked, ISODate, MonthKey, OpeningTotals } from '@rota/engine';
import { monthOf, weekdayOf } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Select, Table } from '../../ui';
import { currentMonth } from '../../lib/month';
import { latestCalls } from '../../state/selectors';
import { useDepartmentEditor } from './useDepartment';
import { lastDaysBefore, openingBalanceResolved, setHistoryForDates, trainingYearStart } from './openingBalance';
import { Checkbox } from './WeekdayPicker';
import { weekdayShortLabel } from './labels';

const TOTAL_FIELDS = ['total', 'weekend', 'holiday'] as const;
type TotalField = (typeof TOTAL_FIELDS)[number];

const TOTAL_LABELS: Record<TotalField, 'opening.totals.calls' | 'opening.totals.weekends' | 'opening.totals.holidays'> = {
  total: 'opening.totals.calls',
  weekend: 'opening.totals.weekends',
  holiday: 'opening.totals.holidays',
};

/**
 * The wizard's Opening Balance step (plan 006): the previous month's last
 * Calls (required), year-to-date totals and last year's Holidays (optional).
 * "Skip for now" records an explicit skip; "Finish setup" needs the step
 * resolved either way.
 */
export function OpeningBalanceStep() {
  const { record, dept, updateRecord } = useDepartmentEditor();
  const navigate = useNavigate();

  const firstMonth = record?.firstMonth ?? null;

  // The whole step depends on a month; a fresh record gets the current one at once.
  useEffect(() => {
    if (record && !record.firstMonth) {
      updateRecord((r) => ({ ...r, firstMonth: currentMonth() }));
    }
  }, [record, updateRecord]);

  if (!record || !dept) return null;

  const dates = firstMonth ? lastDaysBefore(firstMonth) : [];
  const previousMonth: MonthKey | null = firstMonth ? monthOf(dates[0]!) : null;
  const importedMonth = previousMonth ? record.months[previousMonth] : undefined;
  const importedCalls = importedMonth ? latestCalls(importedMonth) : [];

  /** Existing typed Call for a date+slot, else blank. */
  function historyCell(date: ISODate, slotId: string): string {
    return record!.history.find((call) => call.date === date && call.slotId === slotId)?.doctorId ?? '';
  }

  function setCell(date: ISODate, slotId: string, doctorId: string) {
    updateRecord((r) => {
      if (!r.firstMonth) return r;
      const window = lastDaysBefore(r.firstMonth);
      const kept = r.history.filter((call) => window.includes(call.date) && !(call.date === date && call.slotId === slotId));
      const calls: Call[] = doctorId ? [...kept, { date, slotId, doctorId }] : kept;
      return {
        ...r,
        history: setHistoryForDates(r.history, window, calls),
        // Filling a required cell un-skips the step.
        openingBalanceSkipped: doctorId ? false : r.openingBalanceSkipped,
      };
    });
  }

  /** Upserts this doctor's row from the saved row plus the one edited field. */
  function setTotal(doctorId: string, field: TotalField, raw: string) {
    updateRecord((r) => {
      const saved = r.openingTotals.find((row) => row.doctorId === doctorId);
      const next: OpeningTotals = {
        ...(saved ?? { doctorId, total: 0, weekend: 0, holiday: 0 }),
        [field]: raw === '' ? 0 : Math.max(0, Number(raw)),
      };
      // A row of all zeros carries no information; drop it.
      const isEmpty = next.total === 0 && next.weekend === 0 && next.holiday === 0;
      const others = r.openingTotals.filter((row) => row.doctorId !== doctorId);
      return { ...r, openingTotals: isEmpty ? others : [...others, next] };
    });
  }

  function toggleHoliday(holidayName: string, doctorId: string, on: boolean) {
    updateRecord((r) => {
      const year = (r.firstMonth ? Number(r.firstMonth.slice(0, 4)) : new Date().getFullYear()) - 1;
      const kept = r.holidayHistory.filter((h) => !(h.holidayName === holidayName && h.doctorId === doctorId));
      const holidayHistory: HolidayWorked[] = on ? [...kept, { doctorId, holidayName, year }] : kept;
      return { ...r, holidayHistory };
    });
  }

  function skip() {
    updateRecord((r) => ({ ...r, openingBalanceSkipped: true }));
  }

  const eligible = (slotGradeIds: string[]) => dept.doctors.filter((doc) => slotGradeIds.includes(doc.gradeId));
  const slotDoctors = new Set(dept.slots.flatMap((slot) => eligible(slot.gradeIds).map((doc) => doc.id)));
  const totalsDoctors = dept.doctors.filter((doc) => slotDoctors.has(doc.id));
  const holidayNames = [...new Set(dept.holidays.map((holiday) => holiday.name))];
  const resolved = openingBalanceResolved(record);
  const carryOver = dept.rules.fairness.carryOver;

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-2">
        <h4 className="font-medium">{t('opening.firstMonth')}</h4>
        <input
          type="month"
          value={firstMonth ?? ''}
          aria-label={t('opening.firstMonth')}
          onChange={(e) => updateRecord((r) => ({ ...r, firstMonth: (e.target.value || null) as MonthKey | null }))}
          className="w-44 rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
        />
        <p className="text-xs text-muted">{t('opening.firstMonth.hint')}</p>
      </Card>

      <Card className="flex flex-col gap-3">
        <h4 className="font-medium">{t('opening.previousMonth')}</h4>
        <p className="text-xs text-muted">{t('opening.previousMonth.why')}</p>
        {importedMonth ? (
          <>
            <p className="text-xs text-muted">{t('opening.fromRota', { month: previousMonth ?? '' })}</p>
            <Table>
              <tbody>
                {dates.map((date) => (
                  <tr key={date} className="border-b border-surface-2">
                    <td className="p-2">{weekdayLabel(date)}</td>
                    {dept.slots.map((slot) => (
                      <td key={slot.id} className="p-2">
                        {importedCalls.find((call) => call.date === date && call.slotId === slot.id)?.doctorId &&
                          dept.doctors.find((doc) => doc.id === importedCalls.find((call) => call.date === date && call.slotId === slot.id)!.doctorId)
                            ?.name}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        ) : (
          <Table>
            <thead>
              <tr className="border-b border-surface-2">
                <th className="p-2 text-start">{t('opening.date')}</th>
                {dept.slots.map((slot) => (
                  <th key={slot.id} className="p-2 text-start">
                    {slot.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dates.map((date) => (
                <tr key={date} className="border-b border-surface-2">
                  <td className="p-2">{weekdayLabel(date)}</td>
                  {dept.slots.map((slot) => (
                    <td key={slot.id} className="p-2">
                      <Select
                        aria-label={`${slot.name} — ${weekdayLabel(date)}`}
                        value={historyCell(date, slot.id)}
                        onChange={(e) => setCell(date, slot.id, e.target.value)}
                        options={[
                          { value: '', label: t('opening.nobody') },
                          ...eligible(slot.gradeIds).map((doc) => ({ value: doc.id, label: doc.name })),
                        ]}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-medium">{t('opening.totals')}</h4>
          <Badge variant={carryOver ? 'ok' : 'muted'}>{t(carryOver ? 'opening.carryOver.on' : 'opening.carryOver.off')}</Badge>
        </div>
        <p className="text-xs text-muted">
          {firstMonth ? t('opening.totals.hint', { date: trainingYearStart(firstMonth, dept.trainingYearStartMonth) }) : ''}
        </p>
        <Table>
          <thead>
            <tr className="border-b border-surface-2">
              <th className="p-2 text-start">{t('setup.col.name')}</th>
              {TOTAL_FIELDS.map((field) => (
                <th key={field} className="p-2 text-start">
                  {t(TOTAL_LABELS[field])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {totalsDoctors.map((doc) => {
              const saved = record.openingTotals.find((row) => row.doctorId === doc.id);
              const value = (field: TotalField) => saved?.[field]?.toString() ?? '';
              return (
                <tr key={doc.id} className="border-b border-surface-2">
                  <td className="p-2">{doc.name}</td>
                  {TOTAL_FIELDS.map((field) => (
                    <td key={field} className="p-2">
                      <input
                        type="number"
                        min={0}
                        value={value(field)}
                        aria-label={`${doc.name} — ${t(TOTAL_LABELS[field])}`}
                        onChange={(e) => setTotal(doc.id, field, e.target.value)}
                        className="w-20 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      <Card className="flex flex-col gap-3">
        <h4 className="font-medium">{t('opening.holidays')}</h4>
        <p className="text-xs text-muted">{t('opening.holidays.hint')}</p>
        {holidayNames.length === 0 ? (
          <p className="text-xs text-muted">{t('opening.holidays.none')}</p>
        ) : (
          holidayNames.map((name) => (
            <div key={name} className="flex flex-col gap-1">
              <span className="text-sm font-medium text-text">{name}</span>
              <div role="group" aria-label={t('opening.holidays.group', { name })} className="flex flex-wrap gap-x-4 gap-y-1">
                {dept.doctors.map((doc) => (
                  <Checkbox
                    key={doc.id}
                    label={doc.name}
                    checked={record.holidayHistory.some((h) => h.holidayName === name && h.doctorId === doc.id)}
                    onChange={(on) => toggleHoliday(name, doc.id, on)}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </Card>

      {record.openingBalanceSkipped && (
        <div role="note" className="rounded-md border border-strict/30 bg-strict/10 p-3 text-sm text-text">
          {t('opening.skippedWarning', { month: firstMonth ?? '' })}
        </div>
      )}

      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={skip}>
          {t('opening.skip')}
        </Button>
        <Button
          disabled={!resolved}
          onClick={() => {
            updateRecord((r) => ({ ...r, setupComplete: true }));
            if (firstMonth) navigate(`/inputs/${firstMonth}`);
          }}
        >
          {t('opening.finish')}
        </Button>
      </div>
    </div>
  );
}

function weekdayLabel(date: ISODate): string {
  return `${weekdayShortLabel(weekdayOf(date))} ${date}`;
}
