import { useMemo, useState } from 'react';
import {
  LEAVE_LABELS,
  formatLong,
  indexForMonth,
  isOpdDay,
  isOrDay,
  previewAssignment,
  type ISODate,
  type MonthKey,
  type PersonId,
  type Resident,
  type ResidentGrade,
  type Role,
} from '@rota/core';
import { useRotaStore } from '../store';

interface Props {
  month: MonthKey;
  date: ISODate;
}

interface Option {
  id: PersonId;
  name: string;
  teamName: string;
  grade?: ResidentGrade;
  hard: string[];
  soft: string[];
  current: boolean;
}

/**
 * The per-day editor. Every person is listed with the consequences of putting
 * them on this date, so a bad assignment is visible before it is made rather
 * than discovered on the ward.
 */
export default function DayEditor({ month, date }: Props) {
  const state = useRotaStore((s) => s.state);
  const assign = useRotaStore((s) => s.assign);
  const clearDay = useRotaStore((s) => s.clearDay);
  const swapDays = useRotaStore((s) => s.swapDays);
  const [swapWith, setSwapWith] = useState('');

  const index = useMemo(() => indexForMonth(state, month), [state, month]);
  const assignment = state.months[month]?.assignments[date] ?? {};

  const options = useMemo(() => {
    const build = (role: Role): Option[] => {
      const people = role === 'resident' ? state.residents : state.consultants;
      const currentId =
        role === 'resident' ? assignment.residentId : assignment.consultantId;
      return people
        .map((person) => {
          const violations = previewAssignment(state, month, date, person.id, role);
          return {
            id: person.id,
            name: person.name,
            teamName: state.teams.find((t) => t.id === person.teamId)?.name ?? 'No team',
            grade: role === 'resident' ? (person as Resident).grade : undefined,
            hard: violations.filter((v) => v.severity === 'hard').map((v) => v.message),
            soft: violations.filter((v) => v.severity === 'soft').map((v) => v.message),
            current: person.id === currentId,
          } satisfies Option;
        })
        .sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name));
    };
    return { resident: build('resident'), consultant: build('consultant') };
  }, [state, month, date, assignment.residentId, assignment.consultantId]);

  const orTeams = state.teams.filter((t) => isOrDay(index, t.id, date));
  const opdTeams = state.teams.filter((t) => isOpdDay(index, t.id, date));
  const away = state.leaves.filter((l) => l.start <= date && date <= l.end);

  const list = (role: Role, items: Option[]) => (
    <div className="space-y-1">
      {items.length === 0 && (
        <p className="px-1 py-2 text-xs text-slate-500">
          No {role}s yet — add them in Setup.
        </p>
      )}
      {items.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => assign(month, date, role, option.current ? null : option.id)}
          className={[
            'w-full rounded-lg border px-2.5 py-1.5 text-left transition',
            option.current ? 'border-sky-500 bg-sky-50' : 'border-slate-200 bg-white hover:bg-slate-50',
          ].join(' ')}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-slate-900">
              {option.name}
              {option.grade && (
                <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-emerald-800 uppercase">
                  {option.grade}
                </span>
              )}
              {option.current && <span className="ml-1.5 text-[10px] font-medium text-sky-700">on call</span>}
            </span>
            <span className="truncate text-[10px] text-slate-400">{option.teamName}</span>
          </div>
          {option.hard.length > 0 && (
            <p className="mt-0.5 text-[10px] leading-snug font-medium text-rose-700">
              ✕ {option.hard[0]}
              {option.hard.length > 1 && ` (+${option.hard.length - 1} more)`}
            </p>
          )}
          {option.hard.length === 0 && option.soft.length > 0 && (
            <p className="mt-0.5 text-[10px] leading-snug text-amber-700">! {option.soft[0]}</p>
          )}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">{formatLong(date)}</h2>
        <div className="mt-1 flex flex-wrap gap-1">
          {index.holidays.has(date) && (
            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
              Public holiday
            </span>
          )}
          {orTeams.map((t) => (
            <span key={t.id} className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-800">
              {t.name} in theatre
            </span>
          ))}
          {opdTeams.map((t) => (
            <span key={t.id} className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] text-indigo-800">
              {t.name} OPD pm
            </span>
          ))}
          {away.map((l) => (
            <span key={l.id} className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-700">
              {state.residents.find((r) => r.id === l.personId)?.name ??
                state.consultants.find((c) => c.id === l.personId)?.name}{' '}
              — {LEAVE_LABELS[l.type].toLowerCase()}
            </span>
          ))}
        </div>
      </div>

      <section>
        <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          On-call resident (24h)
        </h3>
        {list('resident', options.resident)}
      </section>

      <section>
        <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          On-call consultant
        </h3>
        {list('consultant', options.consultant)}
      </section>

      <section className="space-y-2 border-t border-slate-200 pt-3">
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={swapWith}
            onChange={(e) => setSwapWith(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
          />
          <button
            type="button"
            disabled={!swapWith || swapWith === date}
            onClick={() => {
              swapDays(month, date, swapWith, 'resident');
              swapDays(month, date, swapWith, 'consultant');
              setSwapWith('');
            }}
            className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-40 enabled:hover:bg-slate-50"
          >
            Swap with this date
          </button>
        </div>
        <button
          type="button"
          onClick={() => clearDay(month, date)}
          className="w-full rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
        >
          Clear this date
        </button>
      </section>
    </div>
  );
}
