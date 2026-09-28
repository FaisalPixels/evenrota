import { WEEKDAY_LONG, formatLong, type DayView, type ISODate, type MonthView } from '@rota/core';

interface Props {
  view: MonthView;
  selected?: ISODate;
  onSelect: (date: ISODate) => void;
  today: ISODate;
}

function cellTone(day: DayView): string {
  if (day.violations.some((v) => v.severity === 'hard')) return 'bg-rose-50 ring-1 ring-rose-200';
  if (day.isToday) return 'bg-sky-50 ring-2 ring-sky-400';
  if (day.isHoliday) return 'bg-amber-50';
  if (day.isWeekend) return 'bg-slate-50';
  return 'bg-white';
}

export default function RotaGrid({ view, selected, onSelect, today }: Props) {
  const headers = Array.from({ length: 7 }, (_, i) => {
    const day = (view.weekStartsOn + i) % 7;
    return WEEKDAY_LONG[day] ?? '';
  });

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
        {headers.map((name, i) => (
          <div
            key={i}
            className="px-2 py-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase"
          >
            {name.slice(0, 3)}
          </div>
        ))}
      </div>

      {view.rows.map((row, rowIndex) => (
        <div key={rowIndex} className="grid grid-cols-7 border-b border-slate-100 last:border-b-0">
          {row.map((day) => {
            const hard = day.violations.filter((v) => v.severity === 'hard');
            const soft = day.violations.filter((v) => v.severity === 'soft');
            const isSelected = day.date === selected;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => onSelect(day.date)}
                title={formatLong(day.date)}
                className={[
                  'flex min-h-[112px] flex-col gap-1 border-r border-slate-100 p-2 text-left align-top',
                  'transition last:border-r-0 hover:bg-slate-50',
                  cellTone(day),
                  day.inMonth ? '' : 'opacity-40',
                  isSelected ? 'outline-2 outline-offset-[-2px] outline-sky-500' : '',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={[
                      'tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold',
                      day.isToday ? 'bg-sky-600 text-white' : 'text-slate-700',
                    ].join(' ')}
                  >
                    {Number(day.date.slice(8))}
                  </span>
                  <span className="flex gap-0.5">
                    {day.inMonth && day.isHoliday && (
                      <span
                        title="Public holiday"
                        className="rounded bg-amber-200 px-1 text-[9px] font-bold text-amber-900"
                      >
                        PH
                      </span>
                    )}
                    {day.inMonth && day.orTeams.length > 0 && (
                      <span
                        title={`Theatre: ${day.orTeams.join(', ')}`}
                        className="rounded bg-rose-200 px-1 text-[9px] font-bold text-rose-900"
                      >
                        OR
                      </span>
                    )}
                    {day.inMonth && day.opdTeams.length > 0 && (
                      <span
                        title={`Clinic: ${day.opdTeams.join(', ')}`}
                        className="rounded bg-indigo-200 px-1 text-[9px] font-bold text-indigo-900"
                      >
                        OPD
                      </span>
                    )}
                  </span>
                </div>

                <div className="min-w-0">
                  {day.inMonth ? (
                    <>
                      <p
                        className={[
                          'truncate text-[13px] leading-tight font-semibold',
                          day.residentName ? 'text-slate-900' : 'text-rose-600 italic',
                        ].join(' ')}
                      >
                        {day.residentName ?? 'Not covered'}
                      </p>
                      <p className="truncate text-[11px] leading-tight text-slate-500">
                        {day.consultantName ? `C: ${day.consultantName}` : 'No consultant'}
                      </p>
                      {day.postCallResidentName && (
                        <p className="truncate text-[10px] leading-tight text-amber-700">
                          post: {day.postCallResidentName}
                        </p>
                      )}
                    </>
                  ) : (
                    // Padding days from the neighbouring months: show the date
                    // only, so the grid does not shout "Not covered" 13 times.
                    <p className="text-[11px] text-slate-300">
                      {day.isWeekend ? 'weekend' : ''}
                    </p>
                  )}
                </div>

                {day.inMonth && (
                  <div className="mt-auto flex flex-wrap items-center gap-1">
                    {day.onLeave.length > 0 && (
                      <span className="rounded bg-slate-200 px-1 text-[9px] text-slate-700">
                        {day.onLeave.length} away
                      </span>
                    )}
                    {hard.length > 0 && (
                      <span
                        title={hard.map((v) => v.message).join('\n')}
                        className="rounded bg-rose-600 px-1 text-[9px] font-bold text-white"
                      >
                        {hard.length} conflict{hard.length > 1 ? 's' : ''}
                      </span>
                    )}
                    {hard.length === 0 && soft.length > 0 && (
                      <span
                        title={soft.map((v) => v.message).join('\n')}
                        className="rounded bg-amber-300 px-1 text-[9px] font-semibold text-amber-950"
                      >
                        {soft.length} note{soft.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ))}

      {view.month !== today.slice(0, 7) && (
        <p className="border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
          Showing a month other than the current one.
        </p>
      )}
    </div>
  );
}
