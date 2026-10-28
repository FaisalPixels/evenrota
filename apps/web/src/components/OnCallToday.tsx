import { Link } from 'react-router';
import { CalendarDays, Phone } from 'lucide-react';
import { formatDate, monthOf, callsForSlotDate, slotStaffingCount } from '@rota/engine';
import type { ISODate } from '@rota/engine';
import { t } from '../i18n';
import { latestCalls } from '../state/selectors';
import type { DepartmentRecord } from '../state/types';
import { IDENTITY } from '../styles/tokens.generated';
import { identityColor } from './doctorColor';

/** Today on the Scheduler's own clock. */
function today(): ISODate {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` as ISODate;
}

/**
 * "Who is on call today?": the On-call Team for today's date, Slot by Slot in
 * the department's order, from the latest published Revision (or the Draft
 * before publishing), with each doctor's phone number one tap away.
 */
export function OnCallToday({ record, date = today() }: { record: DepartmentRecord; date?: ISODate }) {
  const month = monthOf(date);
  const calls = latestCalls(record.months[month]).filter((c) => c.date === date);
  const dept = record.department;

  if (calls.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line bg-surface/60 px-4 py-3 text-sm" data-testid="on-call-today">
        <CalendarDays aria-hidden="true" className="h-4 w-4 text-muted" />
        <span className="text-muted">{t('design.today.none', { date: formatDate(date) })}</span>
        <Link to={`/rota/${month}`} className="ms-auto inline-flex items-center font-medium text-accent hover:underline pointer-coarse:min-h-11">
          {t('design.today.open')}
        </Link>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="on-call-today-title"
      data-testid="on-call-today"
      className="rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]"
    >
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 id="on-call-today-title" className="font-display text-lg font-semibold tracking-tight">
          {t('design.today.title')}
        </h3>
        <span className="text-sm text-muted">
          {formatDate(date)} · {dept.name}
        </span>
        <Link to={`/rota/${month}`} className="ms-auto inline-flex items-center text-sm font-medium text-accent hover:underline pointer-coarse:min-h-11">
          {t('design.today.open')}
        </Link>
      </div>
      <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {dept.slots.flatMap((slot) => {
          const team = callsForSlotDate(calls, date, slot.id);
          const required = slotStaffingCount(slot, date, dept.weekendDays, dept.holidays.some(h => h.from <= date && date <= h.to));
          if (!required) return [];
          const missing = Math.max(0, required - new Set(team.map(c => c.doctorId)).size);
          return [...(team.length ? team : [undefined]), ...(team.length && missing ? [undefined] : [])].map(call => {
          const doctor = call ? dept.doctors.find((d) => d.id === call.doctorId) : undefined;
          return (
            <li key={`${slot.id}|${call?.doctorId ?? "empty"}`} className="flex items-center gap-3 rounded-xl border border-line bg-canvas/60 px-3 py-2.5">
              <span
                aria-hidden="true"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold"
                style={{
                  backgroundColor: call ? identityColor('avatar', call.doctorId) : 'var(--color-hard)',
                  color: call ? (IDENTITY.avatar.text ?? undefined) : 'var(--color-on-hard)',
                }}
              >
                {(doctor?.name ?? '?').slice(0, 2).toUpperCase()}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">{slot.name}</span>
                <span className={`whitespace-normal break-words text-sm font-semibold ${call ? '' : 'text-hard'}`}>
                  {doctor?.name ?? (call ? call.doctorId : required > 1 ? t('staffing.partial', { assigned: team.length, required, missing }) : t('rota.cell.empty'))}
                </span>
              </span>
              {doctor?.phone && (
                <a
                  href={`tel:${doctor.phone}`}
                  aria-label={t('design.today.call', { name: doctor.name })}
                  className="grid h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent hover:bg-accent hover:text-on-accent"
                >
                  <Phone aria-hidden="true" className="h-4 w-4" />
                </a>
              )}
            </li>
          );
          });
        })}
      </ul>
    </section>
  );
}
