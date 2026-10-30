import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ISODate, MonthKey } from '@rota/engine';
import { monthOf, weekdayOf, callsForSlotDate } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Select, Table } from '../../ui';
import { latestCalls } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import { useDepartmentEditor } from './useDepartment';
import { lastDaysBefore, openingBalanceResolved, trainingYearStart } from './openingBalance';
import { Checkbox } from './WeekdayPicker';
import { weekdayShortLabel } from './labels';
import {
  completeSetup,
  ensureFirstMonth,
  setFirstMonth,
  validFirstMonth,
  setHolidayWorked,
  setOpeningCell,
  openingCellView,
  setOpeningTotal,
  skipOpeningBalance,
} from './ops';
import type { OpeningTotalField } from './ops';
import { webOpDeps } from './opDeps';
import { monthTitle } from '../inputs/months';

const TOTAL_FIELDS = ['total', 'weekend', 'holiday'] as const;
type TotalField = OpeningTotalField;

const TOTAL_LABELS: Record<TotalField, 'opening.totals.calls' | 'opening.totals.weekends' | 'opening.totals.holidays'> = {
  total: 'opening.totals.calls',
  weekend: 'opening.totals.weekends',
  holiday: 'opening.totals.holidays',
};

/**
 * Departments that have already had their first month defaulted once, this
 * session: a cleared "First month" must stay cleared, so the default never
 * runs twice for one department (plan 206y step 9).
 */
const defaultedFirstMonth = new Set<string>();

/** True while the record is fresh: nothing of the Opening Balance exists yet. */
function openingBalanceUntouched(record: DepartmentRecord): boolean {
  return record.history.length === 0 && Object.keys(record.months).length === 0 && !record.openingBalanceSkipped;
}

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
  const [monthDraft, setMonthDraft] = useState<{ departmentId: string; value: string } | null>(null);
  const invalidDraft = monthDraft?.departmentId === record?.department.id ? monthDraft : null;

  // Only a fresh record gets the default (plan 206y step 9): the effect does
  // not re-run on every record change, so clearing the field keeps it cleared
  // until the Scheduler picks a month, and a record that already carries
  // Opening-Balance data is never defaulted at all.
  useEffect(() => {
    if (!record || record.firstMonth) return;
    if (defaultedFirstMonth.has(record.department.id) || !openingBalanceUntouched(record)) return;
    defaultedFirstMonth.add(record.department.id);
    updateRecord((r) => ensureFirstMonth(r, {}, webOpDeps));
  }, [record, updateRecord]);

  if (!record || !dept) return null;

  const dates = firstMonth ? lastDaysBefore(firstMonth) : [];
  const previousMonth: MonthKey | null = firstMonth ? monthOf(dates[0]!) : null;
  const importedMonth = previousMonth ? record.months[previousMonth] : undefined;
  const importedCalls = importedMonth ? latestCalls(importedMonth) : [];

  function setCell(date: ISODate, slotId: string, doctorId: string, replaceDoctorId?: string, mode?: 'add') {
    updateRecord((r) => setOpeningCell(r, { date, slotId, doctorId, replaceDoctorId, mode }, webOpDeps));
  }

  /** Upserts this doctor's row from the saved row plus the one edited field. */
  function setTotal(doctorId: string, field: TotalField, raw: string) {
    updateRecord((r) => setOpeningTotal(r, { doctorId, field, raw }, webOpDeps));
  }

  function toggleHoliday(holidayName: string, doctorId: string, on: boolean) {
    updateRecord((r) => setHolidayWorked(r, { holidayName, doctorId, on }, webOpDeps));
  }

  function skip() {
    updateRecord((r) => skipOpeningBalance(r, {}, webOpDeps));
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
          value={invalidDraft?.value ?? firstMonth ?? ''}
          aria-label={t('opening.firstMonth')}
          aria-invalid={invalidDraft ? true : undefined}
          aria-describedby={invalidDraft ? 'opening-month-error' : undefined}
          onChange={(e) => {
            const value = e.target.value;
            if (value !== '' && !validFirstMonth(value)) {
              setMonthDraft({ departmentId: record.department.id, value });
              return;
            }
            setMonthDraft(null);
            updateRecord((r) => setFirstMonth(r, { month: (value || null) as MonthKey | null }, webOpDeps));
          }}
          className="w-44 rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
        />
        {invalidDraft && <p id="opening-month-error" className="text-xs text-hard">{t('opening.firstMonth.invalid')}</p>}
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
                        {callsForSlotDate(importedCalls, date, slot.id).map(call => <div key={call.doctorId}>{dept.doctors.find(doc => doc.id === call.doctorId)?.name ?? call.doctorId}</div>)}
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
                      {(() => {
                        const view = openingCellView(record, date, slot.id);
                        if (view.required <= 1 && view.holders.length <= 1) return <Select aria-label={`${slot.name} — ${weekdayLabel(date)}`} value={view.holders[0]?.doctorId ?? ''} onChange={e => setCell(date, slot.id, e.target.value)} options={[{ value: '', label: t('opening.nobody') }, ...eligible(slot.gradeIds).map(doc => ({ value: doc.id, label: doc.name }))]} />;
                        return <div className="flex flex-col gap-3">
                          {view.holders.map(call => <div key={call.doctorId} className="flex flex-col gap-1">
                            <Select aria-label={`${t('staffing.replace')} ${dept.doctors.find(d => d.id === call.doctorId)?.name ?? call.doctorId}, ${slot.name}, ${weekdayLabel(date)}`} value={call.doctorId} onChange={e => setCell(date, slot.id, e.target.value, call.doctorId)} options={[{ value: '', label: t('staffing.remove') }, ...eligible(slot.gradeIds).filter(doc => doc.id === call.doctorId || view.doctorIds.includes(doc.id)).map(doc => ({ value: doc.id, label: doc.name }))]} />
                          </div>)}
                          {view.canAdd ? <Select aria-label={`${t('staffing.add')}, ${slot.name}, ${weekdayLabel(date)}`} value="" onChange={e => { if (e.target.value) setCell(date, slot.id, e.target.value, undefined, 'add'); }} options={[{ value: '', label: t('staffing.add') }, ...view.doctorIds.map(id => ({ value: id, label: dept.doctors.find(d => d.id === id)?.name ?? id }))]} /> : <p className="text-xs text-muted">{t('staffing.capacity')}</p>}
                        </div>;
                      })()}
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
          {t('opening.skippedWarning', { month: firstMonth ? monthTitle(firstMonth as MonthKey) : '' })}
        </div>
      )}

      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={skip}>
          {t('opening.skip')}
        </Button>
        <Button
          disabled={!resolved || !!invalidDraft}
          onClick={() => {
            updateRecord((r) => completeSetup(r, {}, webOpDeps));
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