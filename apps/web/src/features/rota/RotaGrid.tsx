import type { Call, EmptySlot, ISODate, MonthKey, RuleBreak, Slot } from '@rota/engine';
import { formatDate, monthDates, weekdayOf, callsForSlotDate, slotStaffingCount } from '@rota/engine';
import { t } from '../../i18n';
import { Pin } from 'lucide-react';
import { Badge } from '../../ui';
import { doctorColor } from '../../components/doctorColor';
import { slotDisplayName, slotLegend } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';

export interface SelectedCell {
  date: ISODate;
  slotId: string;
}

interface RotaGridProps {
  record: DepartmentRecord;
  month: MonthKey;
  calls: Call[];
  /** The Pins shown on cells (the working Draft's Pins; none on a read-only published month). */
  pinned: Call[];
  /** The live ValidationResult; null while nothing has been checked yet. */
  validation: { breaks: RuleBreak[]; empty: EmptySlot[] } | null;
  selected: SelectedCell | null;
  onSelect: (cell: SelectedCell) => void;
}

const WORST: Record<RuleBreak['strength'], number> = { hard: 0, strict: 1, soft: 2 };

function worstStrength(breaks: RuleBreak[]): RuleBreak['strength'] {
  return breaks.reduce<RuleBreak['strength']>((worst, b) => (WORST[b.strength] < WORST[worst] ? b.strength : worst), 'soft');
}

function slotRunsOn(slot: Slot, date: ISODate): boolean {
  return !slot.weekdays || slot.weekdays.includes(weekdayOf(date));
}

/** The break counts an accessible label mentions, worst strength first. */
function breakLabelParts(breaks: RuleBreak[]): string[] {
  const counts: Record<RuleBreak['strength'], number> = { hard: 0, strict: 0, soft: 0 };
  for (const b of breaks) counts[b.strength]++;
  return (['hard', 'strict', 'soft'] as const)
    .filter((s) => counts[s] > 0)
    .map((s) => t('rota.cell.aria.breaks', { n: counts[s], strength: s === 'hard' ? 'Hard' : s === 'strict' ? 'Strict' : 'Soft' }));
}

/**
 * The month grid: one row per date, one column per Slot in the department's
 * order. Every cell is a native button carrying date, Slot, Doctor, Pin and
 * break information in its accessible label; clicking selects the cell for
 * the side panel.
 */
export function RotaGrid({ record, month, calls, pinned, validation, selected, onSelect }: RotaGridProps) {
  const dept = record.department;
  const dates = monthDates(month);

  const today = localToday();

  return (
    <div className="w-full overflow-auto rounded-xl border border-line bg-surface shadow-[var(--shadow-card)] lg:max-h-[calc(100vh-11rem)]">
      <table data-testid="rota-grid" className="w-full border-separate border-spacing-0 text-start text-sm">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 start-0 z-20 border-b border-line bg-surface px-3 py-2.5 text-start text-[11px] font-semibold tracking-wide text-muted uppercase"
            >
              {t('rota.grid.dateColumn')}
            </th>
            {dept.slots.map((s) => (
              <th
                key={s.id}
                scope="col"
                className="sticky top-0 z-10 min-w-36 border-b border-line bg-surface px-2 py-2.5 text-start text-[11px] font-semibold tracking-wide text-muted uppercase"
              >
                {slotDisplayName(s, dept.slots)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((date) => {
            const weekday = weekdayOf(date);
            const isWeekend = dept.weekendDays.includes(weekday);
            const holiday = dept.holidays.find((h) => h.from <= date && date <= h.to);
            const isAcademicDay = dept.academicDay?.weekday === weekday;
            const isToday = date === today;
            const [dayName, dayNumber, monthName] = formatDate(date).split(' ');
            return (
              <tr key={date} className={isWeekend ? 'bg-surface-2/60' : undefined}>
                <th
                  scope="row"
                  className={`sticky start-0 z-[5] border-b border-line/70 px-3 py-1 text-start text-xs font-medium whitespace-nowrap ${
                    isWeekend ? 'bg-surface-2' : 'bg-surface'
                  } ${isToday ? 'shadow-[inset_3px_0_0_var(--color-accent)] rtl:shadow-[inset_-3px_0_0_var(--color-accent)]' : ''}`}
                >
                  <span className="flex items-center gap-2">
                    <span className={`w-8 text-[11px] ${isWeekend ? 'font-semibold text-accent' : 'text-muted'}`}>{dayName}</span>{' '}
                    <span
                      className={`tabular grid h-7 w-7 place-items-center rounded-lg text-sm font-semibold ${
                        isToday ? 'bg-accent text-on-accent' : 'text-text'
                      }`}
                    >
                      {dayNumber}
                    </span>{' '}
                    <span className="sr-only">{monthName}</span>
                    {isAcademicDay && (
                      <span
                        aria-label={t('rota.grid.academicDay')}
                        title={t('rota.grid.academicDay')}
                        className="inline-block h-1.5 w-1.5 rounded-full bg-accent"
                      />
                    )}
                  </span>
                  {holiday && (
                    <span className="mt-0.5 block max-w-40 truncate text-[10px] font-semibold text-hard"> {holiday.name}</span>
                  )}
                </th>
                {dept.slots.map((slot) => {
                  if (!slotRunsOn(slot, date)) {
                    return (
                      <td
                        key={slot.id}
                        data-testid={`cell-${date}-${slot.id}`}
                        className="border-b border-line/70 bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-surface-2)_6px_7px)] p-1 text-center text-xs text-muted"
                        aria-label={t('rota.grid.notRunning', { slot: slotDisplayName(slot, dept.slots), date: formatDate(date) })}
                      >
                        –
                      </td>
                    );
                  }
                  const holders = callsForSlotDate(calls, date, slot.id).sort((a, b) => a.doctorId.localeCompare(b.doctorId));
                  const holder = holders[0];
                  const required = slotStaffingCount(slot, date, dept.weekendDays, !!holiday);
                  const missing = Math.max(0, required - new Set(holders.map(c => c.doctorId)).size);
                  const cellBreaks = (validation?.breaks ?? []).filter(b => b.dates.includes(date) && b.slotIds.includes(slot.id));
                  const worst = cellBreaks.length > 0 ? worstStrength(cellBreaks) : null;
                  const isSelected = selected?.date === date && selected.slotId === slot.id;
                  const label = [
                    ...(holders.length ? holders.map(c => [t('rota.cell.aria.held', { slot: slotDisplayName(slot, dept.slots), date: formatDate(date), doctor: dept.doctors.find(d => d.id === c.doctorId)?.name ?? c.doctorId }), ...(c.callBackHours === undefined ? [] : [t('rota.cell.callBackHours', { hours: `${c.callBackHours} h` })]), ...(pinned.some(p => p.date === date && p.slotId === slot.id && p.doctorId === c.doctorId) ? [t('rota.cell.pinned')] : []), ...breakLabelParts(cellBreaks.filter(b => b.doctorId === c.doctorId))].join(', ')) : [t('rota.cell.aria.empty', { slot: slotDisplayName(slot, dept.slots), date: formatDate(date) })]),
                    ...(required > 1 && missing > 0 ? [t('staffing.partial', { assigned: holders.length, required, missing })] : []),
                    ...breakLabelParts(cellBreaks.filter(b => !b.doctorId)),
                    ...(isSelected ? [t('rota.grid.selected')] : []),
                  ].join(', ');
                  const tone = !holder
                    ? 'border-dashed border-hard/50 bg-hard/6'
                    : worst === 'hard'
                      ? 'border-hard/60 bg-hard/8'
                      : worst === 'strict'
                        ? 'border-strict/60 bg-strict/8'
                        : 'border-line bg-surface hover:border-muted/40';
                  return (
                    <td key={slot.id} className="border-b border-line/70 px-1 py-1">
                      <button
                        type="button"
                        onClick={() => onSelect({ date, slotId: slot.id })}
                        aria-label={label}
                        aria-pressed={isSelected}
                        data-testid={`cell-${date}-${slot.id}`}
                        className={`group w-full rounded-lg border px-2 py-1.5 text-xs transition-[border-color,box-shadow,background-color] ${tone} ${
                          isSelected ? 'ring-2 ring-accent ring-offset-1 ring-offset-surface' : ''
                        }`}
                      >
                        <span className="flex flex-col gap-2">
                          {holders.map(call => {
                            const doctor = dept.doctors.find(d => d.id === call.doctorId);
                            const isPinned = pinned.some(p => p.date === date && p.slotId === slot.id && p.doctorId === call.doctorId);
                            const personBreaks = cellBreaks.filter(b => b.doctorId === call.doctorId);
                            return <span key={call.doctorId} className="flex items-center gap-1.5">
                              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: doctorColor(call.doctorId) }} />
                              <span className="min-w-0 flex-1 whitespace-normal break-words text-start font-medium">
                                <span className="block">{doctor?.name ?? call.doctorId}</span>
                                {call.callBackHours !== undefined && (
                                  <span className="block text-[11px] font-normal text-muted">
                                    {t('rota.cell.callBackHours', { hours: `${call.callBackHours} h` })}
                                  </span>
                                )}
                              </span>
                              {isPinned && <PinMarker />}
                              {personBreaks.length > 0 && <Badge variant={worstStrength(personBreaks)} aria-hidden="true" className="px-1.5 py-0 text-[10px]">{personBreaks.length}</Badge>}
                            </span>;
                          })}
                          {!holder && <span className="text-start font-semibold text-hard">{t('rota.cell.empty')}</span>}
                          {required > 1 && missing > 0 && <span className="text-start text-hard">{t('staffing.partial', { assigned: holders.length, required, missing })}</span>}
                          {cellBreaks.some(b => !b.doctorId) && <span className="text-start text-xs">{breakLabelParts(cellBreaks.filter(b => !b.doctorId)).join(', ')}</span>}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {slotLegend(dept.slots).length > 0 && (
        <p data-testid="rota-grid-legend" className="border-t border-line px-3 py-2 text-xs text-muted">
          {slotLegend(dept.slots).join(' · ')}
        </p>
      )}
    </div>
  );
}

/** Today's date on the Scheduler's own clock, as an ISO date. */
function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** A small pushpin (an icon, never an emoji). */
function PinMarker() {
  return <Pin aria-hidden="true" className="h-3 w-3 shrink-0 fill-current text-accent" />;
}
