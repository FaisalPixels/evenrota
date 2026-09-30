import type { Call, EmptySlot, ISODate, MonthKey, RuleBreak, Slot } from '@rota/engine';
import { formatDate, monthDates, weekdayOf } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Table } from '../../ui';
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

/** A break concerns a cell when it touches its date and Slot, and is about its holder (or about nobody in particular). */
function breaksConcerning(breaks: RuleBreak[], date: ISODate, slotId: string, holder: string | undefined): RuleBreak[] {
  return breaks.filter((b) => b.dates.includes(date) && b.slotIds.includes(slotId) && (!b.doctorId || b.doctorId === holder));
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

  return (
    <Table data-testid="rota-grid">
      <thead>
        <tr>
          <th scope="col" className="p-1 text-start text-xs font-semibold text-muted">
            {t('rota.grid.dateColumn')}
          </th>
          {dept.slots.map((s) => (
            <th key={s.id} scope="col" className="p-1 text-start text-xs font-semibold text-muted">
              {s.name}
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
          return (
            <tr key={date} className={isWeekend ? 'bg-surface-2/60' : undefined}>
              <th scope="row" className="p-1 text-start text-xs font-medium whitespace-nowrap">
                {formatDate(date)}
                {holiday && <span className="ms-1 text-hard"> {holiday.name}</span>}
                {isAcademicDay && (
                  <span
                    aria-label={t('rota.grid.academicDay')}
                    title={t('rota.grid.academicDay')}
                    className="ms-1 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle"
                  />
                )}
              </th>
              {dept.slots.map((slot) => {
                if (!slotRunsOn(slot, date)) {
                  return (
                    <td
                      key={slot.id}
                      data-testid={`cell-${date}-${slot.id}`}
                      className="bg-surface-2/40 p-1 text-center text-xs text-muted"
                      aria-label={t('rota.grid.notRunning', { slot: slot.name, date: formatDate(date) })}
                    >
                      –
                    </td>
                  );
                }
                const holder = calls.find((c) => c.date === date && c.slotId === slot.id);
                const doctor = holder ? dept.doctors.find((d) => d.id === holder.doctorId) : undefined;
                const isPinned = !!holder && pinned.some((p) => p.date === date && p.slotId === slot.id);
                const cellBreaks = breaksConcerning(validation?.breaks ?? [], date, slot.id, holder?.doctorId);
                const isSelected = selected?.date === date && selected.slotId === slot.id;
                const label = [
                  holder
                    ? t('rota.cell.aria.held', { slot: slot.name, date: formatDate(date), doctor: doctor?.name ?? holder.doctorId })
                    : t('rota.cell.aria.empty', { slot: slot.name, date: formatDate(date) }),
                  ...(isPinned ? [t('rota.cell.pinned')] : []),
                  ...breakLabelParts(cellBreaks),
                  ...(isSelected ? [t('rota.grid.selected')] : []),
                ].join(', ');
                return (
                  <td key={slot.id} className="p-0.5">
                    <button
                      type="button"
                      onClick={() => onSelect({ date, slotId: slot.id })}
                      aria-label={label}
                      aria-pressed={isSelected}
                      data-testid={`cell-${date}-${slot.id}`}
                      className={`w-full rounded p-1 text-xs ${isSelected ? 'ring-2 ring-accent' : 'hover:bg-surface-2'} ${isWeekend ? 'bg-surface-2/80' : 'bg-surface'}`}
                    >
                      <span className="flex items-center justify-between gap-1">
                        <span className={`truncate ${holder ? '' : 'font-semibold text-hard'}`}>
                          {holder ? doctor?.name ?? holder.doctorId : t('rota.cell.empty')}
                        </span>
                        <span className="flex items-center gap-0.5">
                          {isPinned && <PinMarker />}
                          {cellBreaks.length > 0 && (
                            <Badge variant={worstStrength(cellBreaks)} aria-hidden="true">
                              {cellBreaks.length}
                            </Badge>
                          )}
                        </span>
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

/** A small pushpin, drawn as SVG (never an emoji). */
function PinMarker() {
  return (
    <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0 fill-muted" aria-hidden="true">
      <path d="M6 1a3 3 0 0 1 3 3c0 1.4-.9 2.4-1.9 2.9L7 9h1.2v1.2H3.8V9H5l-.1-2.1C3.9 6.4 3 5.4 3 4a3 3 0 0 1 3-3Z" />
    </svg>
  );
}
