import { useCallback, useEffect, useRef, useState } from 'react';
import { doctorColor } from '../../components/doctorColor';
import { Scale } from 'lucide-react';
import { MonthArrow, MONTH_TITLE_CLASSES } from '../../components/MonthNav';
import type { FairnessRow, MonthKey } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Card, EmptyState, Table, Tabs } from '../../ui';
import { getEngine } from '../../engine/client';
import { monthTitle, shiftMonth } from '../inputs/months';
import { isPublished, latestCalls, monthInput, revisionLabel } from '../../state/selectors';
import { useActiveRecord } from '../../state/store';
import type { DepartmentRecord } from '../../state/types';
import {
  band,
  bandColour,
  bandStatus,
  balanceGaps,
  currentCounts,
  trainingYearMonths,
  ytdWithCarryOver,
  ytdWithoutCarryOver,
  type BandColour,
  type Ytd,
} from './bands';

type MonthState = 'loading' | 'ready' | 'empty' | 'error';

/**
 * The Training Year's validated rows: which record and base month they
 * belong to, each month's FairnessRow list as it arrives, and whether the
 * sequential validation is finished. Lives in the screen (not the tab) so it
 * survives switching tabs and feeds the month tab's YTD columns.
 */
interface YearData {
  record: DepartmentRecord;
  base: MonthKey;
  months: MonthKey[];
  rows: Partial<Record<MonthKey, FairnessRow[]>>;
  complete: boolean;
  failed: boolean;
}

const COLOUR_CLASS: Record<BandColour, string> = {
  ok: 'text-ok',
  strict: 'text-strict',
  hard: 'text-hard',
};

/**
 * The Fairness screen (spec §9, plan 013): per-Grade fair-share bands for
 * one month, and the Training Year's months so far. Every number comes from
 * the engine's FairnessRow through the worker — never recomputed here.
 */
export default function FairnessScreen({ month }: { month: MonthKey }) {
  const record = useActiveRecord();
  const carryOver = record?.department.rules.fairness.carryOver ?? false;

  // This month's fairness. The epoch guard ignores a stale response after
  // the route or the department's inputs changed underneath the request.
  const [monthRows, setMonthRows] = useState<FairnessRow[] | null>(null);
  const [monthState, setMonthState] = useState<MonthState>('loading');
  const monthEpoch = useRef(0);

  // The Training Year's rows: needed by the year tab, and — with carry-over
  // on — by the month tab's YTD columns, so a carry-over department starts
  // the year loop on arrival and a carry-over-off one when the tab opens.
  const [year, setYear] = useState<YearData | null>(null);
  const [yearRequested, setYearRequested] = useState(false);
  const yearRun = useRef(0);
  const wantYear = carryOver || yearRequested;
  const onYearShown = useCallback(() => setYearRequested(true), []);

  useEffect(() => {
    if (!record) return;
    const calls = latestCalls(record.months[month]);
    const epoch = ++monthEpoch.current;
    if (calls.length === 0) {
      setMonthRows(null);
      setMonthState('empty');
      return;
    }
    setMonthState('loading');
    getEngine()
      .validate({ ...monthInput(record, month), calls })
      .then((result) => {
        if (monthEpoch.current !== epoch) return; // stale route or inputs
        setMonthRows(result.fairness);
        setMonthState('ready');
      })
      .catch(() => {
        if (monthEpoch.current !== epoch) return;
        setMonthState('error');
      });
  }, [record, month]);

  useEffect(() => {
    if (!record || !wantYear) return;
    if (year && year.record === record && year.base === month) return;
    const run = ++yearRun.current;
    const months = trainingYearMonths(record.department.trainingYearStartMonth, month);
    setYear({ record, base: month, months, rows: {}, complete: false, failed: false });
    void (async () => {
      // One month at a time through the worker; results land in state as
      // they arrive. Months without Calls are skipped — their column shows
      // a dash, and the latest available row still carries the YTD.
      for (const m of months) {
        const calls = latestCalls(record.months[m]);
        if (calls.length === 0) continue;
        let rows: FairnessRow[];
        try {
          const result = await getEngine().validate({ ...monthInput(record, m), calls });
          rows = result.fairness;
        } catch {
          if (yearRun.current === run) {
            setYear((c) => (c && c.record === record && c.base === month ? { ...c, failed: true, complete: true } : c));
          }
          return;
        }
        if (yearRun.current !== run) return; // superseded: the month or record changed
        setYear((c) => (c && c.record === record && c.base === month ? { ...c, rows: { ...c.rows, [m]: rows } } : c));
      }
      if (yearRun.current === run) {
        setYear((c) => (c && c.record === record && c.base === month ? { ...c, complete: true } : c));
      }
    })();
    // `year` is deliberately not a dependency: the loop above updates it as
    // months arrive, and re-running for every arrival would restart the loop.
  }, [record, month, wantYear]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!record) return null;
  const monthRecord = record.months[month];
  const using = isPublished(monthRecord)
    ? t('fairness.using.published', { label: revisionLabel(monthRecord.revisions[monthRecord.revisions.length - 1]!.number) })
    : t('fairness.using.draft');

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <MonthArrow to={`/fairness/${shiftMonth(month, -1)}`} label={t('fairness.month.prev')} direction="prev" />
          <MonthArrow to={`/fairness/${shiftMonth(month, 1)}`} label={t('fairness.month.next')} direction="next" />
        </div>
        <h2 className={MONTH_TITLE_CLASSES} data-testid="fairness-month-title">{monthTitle(month)}</h2>
        <span className="flex-1" />
        <span className="text-sm text-muted" data-testid="fairness-using">
          {using}
        </span>
      </div>

      <Tabs
        items={[
          {
            id: 'month',
            label: t('fairness.tab.month'),
            content: <MonthTab record={record} month={month} rows={monthRows} state={monthState} year={year} carryOver={carryOver} />,
          },
          {
            id: 'year',
            label: t('fairness.tab.year'),
            content: <YearTab record={record} month={month} year={year} onShown={onYearShown} />,
          },
        ]}
      />
    </div>
  );
}

/** The Calls cell's CSS-only bar: the Calls as a solid run, the fair band as a lighter segment behind it. */
function CallsBar({ value, target, scale }: { value: number; target: number; scale: number }) {
  const { lo, hi } = band(target);
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / scale) * 100))}%`;
  return (
    <span className="relative mt-1 block h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
      <span className="absolute inset-y-0 bg-accent/30" style={{ insetInlineStart: pct(lo), inlineSize: pct(hi + 1 - lo) }} />
      <span className="absolute inset-y-0 start-0 bg-accent" style={{ inlineSize: pct(value) }} />
    </span>
  );
}

function MonthTab({
  record,
  month,
  rows,
  state,
  year,
  carryOver,
}: {
  record: DepartmentRecord;
  month: MonthKey;
  rows: FairnessRow[] | null;
  state: MonthState;
  year: YearData | null;
  carryOver: boolean;
}) {
  if (state === 'loading') {
    return (
      <p className="text-sm text-muted" data-testid="fairness-loading">
        {t('fairness.loading')}
      </p>
    );
  }
  if (state === 'error') {
    return (
      <p className="text-sm text-hard" role="alert" data-testid="fairness-error">
        {t('fairness.error')}
      </p>
    );
  }
  if (state === 'empty' || !rows) {
    return (
      <div data-testid="fairness-empty">
        <EmptyState icon={<Scale />} title={t('fairness.empty.title')} description={t('fairness.empty.description')} />
      </div>
    );
  }

  const showHours = rows.some(r => r.hours !== undefined);
  const dept = record.department;
  const slotsOfGrade = (gradeId: string) => dept.slots.filter((s) => s.gradeIds.includes(gradeId));
  const yearCurrent = !!year && year.record === record && year.base === month;
  const ytdOf = (doctorId: string): Ytd | null => {
    if (!yearCurrent) return null;
    const perMonth = year.months.map((m) => year.rows[m]?.find((r) => r.doctorId === doctorId));
    return carryOver ? ytdWithCarryOver(perMonth) : ytdWithoutCarryOver(perMonth.map(currentCounts));
  };

  return (
    <div className="flex flex-col gap-4">
      {dept.grades.map((grade) => {
        // The engine's rows are authoritative: a Grade with no returned rows
        // has no eligible Doctors this month and gets no card.
        const gradeRows = rows.filter((r) => r.gradeId === grade.id);
        if (gradeRows.length === 0) return null;
        const slots = slotsOfGrade(grade.id);
        const scale = Math.max(1, ...gradeRows.map((r) => Math.max(r.total, band(r.targetTotal).hi)));
        const hoursScale = Math.max(1, ...gradeRows.map(r => Math.max(r.hours ?? 0, band(r.targetHours ?? 0).hi)));
        return (
          <Card key={grade.id} data-testid={`fairness-grade-${grade.id}`}>
            <h3 className="mb-3 text-base font-semibold">{grade.name}</h3>
            <Table data-testid={`fairness-table-${grade.id}`}>
              <thead>
                <tr>
                  <th scope="col" className="pb-2 text-start text-xs font-medium text-muted">{t('fairness.col.doctor')}</th>
                  <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.calls')}</th>
                  {showHours && <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.hours')}</th>}
                  <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.weekends')}</th>
                  <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.holidays')}</th>
                  {slots.map((s) => (
                    <th key={s.id} scope="col" className="pb-2 text-end text-xs font-medium text-muted">
                      {s.name}
                    </th>
                  ))}
                  <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.availableDays')}</th>
                  {carryOver && (
                    <>
                      <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdCalls')}</th>
            {showHours && <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdHours')}</th>}
                      <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdWeekends')}</th>
                      <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdHolidays')}</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {gradeRows.map((row) => {
                  const { lo, hi } = band(row.targetTotal);
                  const status = bandStatus(row.total, row.targetTotal);
                  const gaps = balanceGaps(row, slots);
                  const ytd = carryOver ? ytdOf(row.doctorId) : null;
                  return (
                    <tr key={row.doctorId} className="border-t border-surface-2">
                      <td className="px-3 py-1">
                        <span className="inline-flex items-center gap-2">
                          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: doctorColor(row.doctorId) }} />
                          {row.doctorName}
                        </span>
                      </td>
                      <td
                        data-testid={`fairness-calls-${row.doctorId}`}
                        data-status={status}
                        aria-label={t('fairness.aria.calls', {
                          doctor: row.doctorName,
                          count: row.total,
                          lo,
                          hi,
                          status: t(`fairness.status.${status}`),
                        })}
                        className={`w-40 px-3 py-1 text-end whitespace-nowrap ${COLOUR_CLASS[bandColour(row.total, row.targetTotal)]}`}
                      >
                        <span className="tabular-nums">
                          {row.total} ({lo}–{hi})
                        </span>
                        <CallsBar value={row.total} target={row.targetTotal} scale={scale} />
                      </td>
                      {showHours && <td data-testid={`fairness-hours-${row.doctorId}`} className="w-40 px-3 py-1 text-end tabular-nums whitespace-nowrap"
                        aria-label={row.hours !== undefined && row.targetHours !== undefined ? t('fairness.aria.hours', {doctor: row.doctorName, hours: row.hours.toFixed(1), target: row.targetHours.toFixed(1)}) : undefined}>
                        {row.hours === undefined ? '—' : row.targetHours === undefined ? row.hours.toFixed(1) : <>
                          {row.hours.toFixed(1)} ({row.targetHours.toFixed(1)})
                          <CallsBar value={row.hours} target={row.targetHours} scale={hoursScale} />
                        </>}
                      </td>}
                      <td data-testid={`fairness-weekends-${row.doctorId}`} className="px-3 py-1 text-end tabular-nums">
                        {row.weekend}
                      </td>
                      <td data-testid={`fairness-holidays-${row.doctorId}`} className="px-3 py-1 text-end tabular-nums">
                        {row.holiday}
                      </td>
                      {slots.map((s) => {
                        const gap = s.balanceGroup !== undefined ? gaps.find((g) => g.group === s.balanceGroup) : undefined;
                        const firstOfGroup = gap ? slots.find((x) => x.balanceGroup === gap.group)!.id === s.id : false;
                        const groupNames = gap
                          ? slots
                              .filter((x) => x.balanceGroup === gap.group)
                              .map((x) => x.name)
                              .join(' / ')
                          : '';
                        return (
                          <td key={s.id} data-testid={`fairness-slot-${row.doctorId}-${s.id}`} className="px-3 py-1 text-end tabular-nums">
                            {row.bySlot[s.id] ?? 0}
                            {gap?.uneven && firstOfGroup && (
                              <span className="mt-1 block">
                                <Badge variant="strict" data-testid={`fairness-uneven-${row.doctorId}-${s.id}`}>
                                  {t('fairness.uneven', { group: groupNames })}
                                </Badge>
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td data-testid={`fairness-days-${row.doctorId}`} className="px-3 py-1 text-end tabular-nums">
                        {row.availableDays}
                      </td>
                      {carryOver && ytd && (
                        <>
                          <td data-testid={`fairness-ytd-calls-${row.doctorId}`} className="px-3 py-1 text-end tabular-nums">
                            {ytd.total}
                          </td>
                          {showHours && <td data-testid={`fairness-ytd-hours-${row.doctorId}`} className="px-3 py-1 text-end tabular-nums">{ytd.hours?.toFixed(1) ?? '—'}</td>}
                          <td data-testid={`fairness-ytd-weekends-${row.doctorId}`} className="px-3 py-1 text-end tabular-nums">
                            {ytd.weekend}
                          </td>
                          <td data-testid={`fairness-ytd-holidays-${row.doctorId}`} className="px-3 py-1 text-end tabular-nums">
                            {ytd.holiday}
                          </td>
                        </>
                      )}
                      {carryOver && !ytd && (
                        <>
                          <td colSpan={showHours ? 4 : 3} className="px-3 py-1 text-muted">
                            …
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>
        );
      })}

      <div className="flex flex-col gap-1 text-sm text-muted" data-testid="fairness-notes">
        <p>{t('fairness.explain.availableDays')}</p>
        <p>{t('fairness.explain.band')}</p>
        {showHours && <p>{t('fairness.explain.hours')}</p>}
        <p>{t('fairness.explain.weekend')}</p>
        <p>{carryOver ? t('fairness.explain.carryOver') : t('fairness.explain.noCarryOver')}</p>
      </div>
    </div>
  );
}

function YearTab({
  record,
  month,
  year,
  onShown,
}: {
  record: DepartmentRecord;
  month: MonthKey;
  year: YearData | null;
  onShown(): void;
}) {
  // The Tabs render only the active panel, so first mount is how the screen
  // learns the tab was opened (and starts the year loop when carry-over is off).
  useEffect(() => {
    onShown();
  }, [onShown]);

  const yearCurrent = !!year && year.record === record && year.base === month;
  if (!yearCurrent) {
    return (
      <p className="text-sm text-muted" data-testid="fairness-year-loading">
        {t('fairness.loading')}
      </p>
    );
  }
  const carryOver = record.department.rules.fairness.carryOver;

  // Every doctor with a row in any month of the Training Year so far, in
  // order of first appearance — including doctors who departed mid-year.
  const doctorIds: string[] = [];
  const names = new Map<string, string>();
  for (const m of year.months) {
    for (const r of year.rows[m] ?? []) {
      if (!doctorIds.includes(r.doctorId)) {
        doctorIds.push(r.doctorId);
        names.set(r.doctorId, r.doctorName);
      }
    }
  }
  if (doctorIds.length === 0) {
    return (
      <div data-testid="fairness-year-empty">
        <EmptyState icon={<Scale />} title={t('fairness.year.empty.title')} description={t('fairness.year.empty.description')} />
      </div>
    );
  }

  const rowsOf = (doctorId: string): (FairnessRow | undefined)[] =>
    year.months.map((m) => year.rows[m]?.find((r) => r.doctorId === doctorId));
  const showHours = year.months.some(m => year.rows[m]?.some(r => r.hours !== undefined));
  const ready = year.complete && !year.failed;
  const ytdOf = (doctorId: string): Ytd | null => {
    if (!ready) return null; // the latest row may still be missing: no early YTD figures
    const perMonth = rowsOf(doctorId);
    return carryOver ? ytdWithCarryOver(perMonth) : ytdWithoutCarryOver(perMonth.map(currentCounts));
  };

  return (
    <div className="flex flex-col gap-2">
      {year.failed && (
        <p className="text-sm text-hard" role="alert">
          {t('fairness.error')}
        </p>
      )}
      <Table data-testid="fairness-year-table">
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-start text-xs font-medium text-muted">{t('fairness.col.doctor')}</th>
            {year.months.map((m) => (
              <th key={m} scope="col" className="pb-2 text-end text-xs font-medium text-muted whitespace-nowrap">
                {monthTitle(m)}
              </th>
            ))}
            <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdCalls')}</th>
            {showHours && <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdHours')}</th>}
            <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdWeekends')}</th>
            <th scope="col" className="pb-2 text-end text-xs font-medium text-muted">{t('fairness.col.ytdHolidays')}</th>
          </tr>
        </thead>
        <tbody>
          {doctorIds.map((id) => {
            const perMonth = rowsOf(id);
            const ytd = ytdOf(id);
            return (
              <tr key={id} className="border-t border-surface-2">
                <td className="px-3 py-1 whitespace-nowrap">{names.get(id) ?? id}</td>
                {year.months.map((m, i) => {
                  const counts = currentCounts(perMonth[i]);
                  return (
                    <td key={m} data-testid={`fairness-year-${id}-${m}`} className="px-3 py-1 text-end tabular-nums">
                      {counts ? counts.total : '—'}
                    </td>
                  );
                })}
                {ytd ? (
                  <>
                    <td data-testid={`fairness-year-ytd-calls-${id}`} className="px-3 py-1 text-end tabular-nums">
                      {ytd.total}
                    </td>
                    {showHours && <td data-testid={`fairness-year-ytd-hours-${id}`} className="px-3 py-1 text-end tabular-nums">{ytd.hours?.toFixed(1) ?? '—'}</td>}
                    <td data-testid={`fairness-year-ytd-weekends-${id}`} className="px-3 py-1 text-end tabular-nums">
                      {ytd.weekend}
                    </td>
                    <td data-testid={`fairness-year-ytd-holidays-${id}`} className="px-3 py-1 text-end tabular-nums">
                      {ytd.holiday}
                    </td>
                  </>
                ) : (
                  <td colSpan={showHours ? 4 : 3} className="px-3 py-1 text-muted">
                    …
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </Table>
      {showHours && <p className="text-sm text-muted">{t('fairness.explain.hours')}</p>}
      <p className="text-sm text-muted">{carryOver ? t('fairness.explain.carryOver') : t('fairness.explain.noCarryOver')}</p>
    </div>
  );
}
