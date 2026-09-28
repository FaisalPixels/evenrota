import { useState } from 'react';
import {
  LEAVE_LABELS,
  LEAVE_TYPES,
  WEEKDAY_SHORT,
  isISODate,
  type ISODate,
  type LeaveType,
  type ResidentGrade,
  type StaffingPlan,
} from '@rota/core';
import { useRotaStore } from '../store';
import type { AppState } from '@rota/core';

function WeekdayToggles({
  label,
  hint,
  selected,
  onChange,
  tone,
}: {
  label: string;
  hint: string;
  selected: number[];
  onChange: (next: number[]) => void;
  tone: 'rose' | 'indigo';
}) {
  return (
    <div>
      <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
      <p className="mb-1.5 text-[11px] text-slate-400">{hint}</p>
      <div className="flex flex-wrap gap-1">
        {WEEKDAY_SHORT.map((day, index) => {
          const on = selected.includes(index);
          return (
            <button
              key={day}
              type="button"
              onClick={() =>
                onChange(on ? selected.filter((d) => d !== index) : [...selected, index].sort())
              }
              className={[
                'rounded-md px-2 py-1 text-[11px] font-medium transition',
                on
                  ? tone === 'rose'
                    ? 'bg-rose-600 text-white'
                    : 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
              ].join(' ')}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <header className="mb-3">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

function StaffingCard({
  plan,
  onPlanChange,
  state,
  onSave,
}: {
  plan: StaffingPlan;
  onPlanChange: (plan: StaffingPlan) => void;
  state: AppState;
  onSave: () => void;
}) {
  const named = {
    teams: state.teams.length,
    juniorResidents: state.residents.filter((r) => r.grade === 'junior').length,
    seniorResidents: state.residents.filter((r) => r.grade === 'senior').length,
    consultants: state.consultants.length,
  };
  const rows: { key: keyof StaffingPlan; label: string }[] = [
    { key: 'teams', label: 'Teams' },
    { key: 'juniorResidents', label: 'Junior residents' },
    { key: 'seniorResidents', label: 'Senior residents' },
    { key: 'consultants', label: 'Consultants' },
  ];
  const complete = rows.every((row) => named[row.key] === plan[row.key]);

  return (
    <Section
      title="Staffing plan"
      subtitle="Your department's usual headcount, saved for every month. Applying it creates empty slots to name — it never removes anyone."
    >
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((row) => (
          <label
            key={row.key}
            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2"
          >
            <span className="text-sm">{row.label}</span>
            <span className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={60}
                value={plan[row.key]}
                onChange={(e) =>
                  onPlanChange({ ...plan, [row.key]: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm"
                aria-label={`Planned ${row.label}`}
              />
              <span className="w-14 text-right text-[11px] text-slate-400">
                {named[row.key]} now
              </span>
            </span>
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={onSave}
          disabled={complete}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
        >
          Save plan &amp; create slots
        </button>
        <p className="text-[11px] text-slate-500">
          {complete
            ? 'All planned slots are in place.'
            : 'Unfilled slots appear as “Junior resident 3” etc. — rename them as people arrive.'}
        </p>
      </div>
    </Section>
  );
}

export default function SetupPanel() {
  const state = useRotaStore((s) => s.state);
  const store = useRotaStore();

  const [teamName, setTeamName] = useState('');
  const [consultantName, setConsultantName] = useState('');
  const [consultantTeam, setConsultantTeam] = useState(state.teams[0]?.id ?? '');
  const [residentName, setResidentName] = useState('');
  const [residentTeam, setResidentTeam] = useState(state.teams[0]?.id ?? '');
  const [leavePerson, setLeavePerson] = useState('');
  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>('annual');
  const [holidayText, setHolidayText] = useState('');
  const [plan, setPlan] = useState({
    teams: state.staffingPlan?.teams ?? state.teams.length,
    juniorResidents: state.staffingPlan?.juniorResidents ?? state.residents.filter((r) => r.grade === 'junior').length,
    seniorResidents: state.staffingPlan?.seniorResidents ?? state.residents.filter((r) => r.grade === 'senior').length,
    consultants: state.staffingPlan?.consultants ?? state.consultants.length,
  });

  const everyone = [
    ...state.residents.map((r) => ({ id: r.id, name: r.name, role: 'Resident' })),
    ...state.consultants.map((c) => ({ id: c.id, name: c.name, role: 'Consultant' })),
  ];
  const currentMonthHolidays = state.holidays;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <StaffingCard
        plan={plan}
        onPlanChange={setPlan}
        state={state}
        onSave={() => {
          store.setStaffingPlan(plan);
          store.applyStaffingSlots();
        }}
      />

      <Section
        title="Teams & subspecialties"
        subtitle="Operating lists and OPD afternoons drive what the rota may do."
      >
        <div className="mb-3 flex gap-2">
          <input
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="e.g. Upper GI & Hepatobiliary"
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
          <button
            type="button"
            disabled={!teamName.trim()}
            onClick={() => {
              store.addTeam(teamName.trim());
              setTeamName('');
            }}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          >
            Add team
          </button>
        </div>

        <div className="space-y-3">
          {state.teams.map((team) => (
            <div key={team.id} className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 flex items-center gap-2">
                <input
                  value={team.name}
                  onChange={(e) => store.updateTeam(team.id, { name: e.target.value })}
                  className="flex-1 rounded-md border border-transparent bg-slate-50 px-2 py-1 text-sm font-semibold hover:border-slate-300 focus:border-slate-400"
                />
                <button
                  type="button"
                  onClick={() => store.removeTeam(team.id)}
                  className="text-xs text-rose-600 hover:underline"
                >
                  Remove
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <WeekdayToggles
                  label="Operating days"
                  hint="Residents of this team never take a call on these days."
                  tone="rose"
                  selected={team.orDays}
                  onChange={(orDays) => store.updateTeam(team.id, { orDays: orDays as never })}
                />
                <WeekdayToggles
                  label="OPD afternoons"
                  hint="A call the night before is avoided."
                  tone="indigo"
                  selected={team.opdDays}
                  onChange={(opdDays) => store.updateTeam(team.id, { opdDays: opdDays as never })}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                {team.residentIds.length} resident(s) · {team.consultantIds.length} consultant(s)
              </p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Consultants" subtitle="The consultant on call each date backs up the resident.">
        <div className="mb-3 flex gap-2">
          <input
            value={consultantName}
            onChange={(e) => setConsultantName(e.target.value)}
            placeholder="Name"
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
          <select
            value={consultantTeam}
            onChange={(e) => setConsultantTeam(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          >
            {state.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!consultantName.trim() || !consultantTeam}
            onClick={() => {
              store.addConsultant(consultantName.trim(), consultantTeam);
              setConsultantName('');
            }}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          >
            Add
          </button>
        </div>
        <ul className="space-y-1">
          {state.consultants.map((consultant) => (
            <li key={consultant.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1 truncate">{consultant.name}</span>
              <span className="text-[11px] text-slate-400">
                {state.teams.find((t) => t.id === consultant.teamId)?.name ?? 'No team'}
              </span>
              <button
                type="button"
                onClick={() => store.removeConsultant(consultant.id)}
                className="text-xs text-rose-600 hover:underline"
              >
                Remove
              </button>
            </li>
          ))}
          {state.consultants.length === 0 && (
            <li className="text-xs text-slate-500">No consultants yet.</li>
          )}
        </ul>
      </Section>

      <Section title="Residents" subtitle="Rotation dates stop a resident being rostered after they move on.">
        <div className="mb-3 flex gap-2">
          <input
            value={residentName}
            onChange={(e) => setResidentName(e.target.value)}
            placeholder="Name"
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
          <select
            value={residentTeam}
            onChange={(e) => setResidentTeam(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          >
            {state.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!residentName.trim() || !residentTeam}
            onClick={() => {
              store.addResident(residentName.trim(), residentTeam);
              setResidentName('');
            }}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          >
            Add
          </button>
        </div>
        <ul className="space-y-2">
          {state.residents.map((resident) => (
            <li key={resident.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-32 flex-1 truncate font-medium">{resident.name}</span>
              <select
                value={resident.grade ?? ''}
                onChange={(e) =>
                  store.updateResident(resident.id, {
                    grade: (e.target.value || undefined) as ResidentGrade | undefined,
                  })
                }
                className="rounded border border-slate-200 px-1 py-0.5 text-[11px]"
                aria-label={`${resident.name} grade`}
              >
                <option value="">Grade…</option>
                <option value="junior">Junior</option>
                <option value="senior">Senior</option>
              </select>
              <span className="text-[11px] text-slate-400">
                {state.teams.find((t) => t.id === resident.teamId)?.name ?? 'No team'}
              </span>
              <label className="text-[10px] text-slate-400">
                from
                <input
                  type="date"
                  value={resident.rotationStart ?? ''}
                  onChange={(e) =>
                    store.updateResident(resident.id, {
                      rotationStart: e.target.value || undefined,
                    })
                  }
                  className="ml-1 rounded border border-slate-200 px-1 py-0.5 text-[11px]"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                to
                <input
                  type="date"
                  value={resident.rotationEnd ?? ''}
                  onChange={(e) =>
                    store.updateResident(resident.id, { rotationEnd: e.target.value || undefined })
                  }
                  className="ml-1 rounded border border-slate-200 px-1 py-0.5 text-[11px]"
                />
              </label>
              <button
                type="button"
                onClick={() => store.removeResident(resident.id)}
                className="text-xs text-rose-600 hover:underline"
              >
                Remove
              </button>
            </li>
          ))}
          {state.residents.length === 0 && <li className="text-xs text-slate-500">No residents yet.</li>}
        </ul>
      </Section>

      <Section title="Leave" subtitle="Nobody on leave can be on call on those dates.">
        <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
          <select
            value={leavePerson}
            onChange={(e) => setLeavePerson(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="">Person…</option>
            {everyone.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.role})
              </option>
            ))}
          </select>
          <input
            type="date"
            value={leaveStart}
            onChange={(e) => setLeaveStart(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          />
          <input
            type="date"
            value={leaveEnd}
            onChange={(e) => setLeaveEnd(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          />
          <button
            type="button"
            disabled={!leavePerson || !leaveStart}
            onClick={() => {
              store.addLeave({
                personId: leavePerson,
                start: leaveStart as ISODate,
                end: (leaveEnd || leaveStart) as ISODate,
                type: leaveType,
              });
              setLeaveStart('');
              setLeaveEnd('');
            }}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          >
            Add
          </button>
        </div>
        <div className="mb-2 flex gap-2">
          {LEAVE_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setLeaveType(type)}
              className={[
                'rounded-md px-2 py-1 text-[11px]',
                leaveType === type ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600',
              ].join(' ')}
            >
              {LEAVE_LABELS[type]}
            </button>
          ))}
        </div>
        <ul className="space-y-1">
          {state.leaves.map((leave) => (
            <li key={leave.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1 truncate">
                {everyone.find((p) => p.id === leave.personId)?.name ?? 'Unknown'} —{' '}
                <span className="tabular text-slate-500">
                  {leave.start} → {leave.end}
                </span>
              </span>
              <span className="text-[11px] text-slate-400">{LEAVE_LABELS[leave.type]}</span>
              <button
                type="button"
                onClick={() => store.removeLeave(leave.id)}
                className="text-xs text-rose-600 hover:underline"
              >
                Remove
              </button>
            </li>
          ))}
          {state.leaves.length === 0 && <li className="text-xs text-slate-500">No leave recorded.</li>}
        </ul>
      </Section>

      <Section title="Public holidays" subtitle="One date per line — pasted in bulk to save typing.">
        <div className="mb-2 flex gap-2">
          <textarea
            value={holidayText}
            onChange={(e) => setHolidayText(e.target.value)}
            rows={2}
            placeholder={'2026-09-23\n2026-09-24'}
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => {
              const dates = holidayText
                .split(/[\s,;]+/)
                .map((s) => s.trim())
                .filter(isISODate);
              if (dates.length) {
                store.addHolidays(dates);
                setHolidayText('');
              }
            }}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white"
          >
            Add
          </button>
        </div>
        <ul className="flex flex-wrap gap-1">
          {currentMonthHolidays.map((holiday) => (
            <li key={holiday}>
              <button
                type="button"
                onClick={() => store.removeHoliday(holiday)}
                className="tabular rounded bg-amber-100 px-2 py-0.5 text-[11px] text-amber-900 hover:bg-amber-200"
                title="Click to remove"
              >
                {holiday} ×
              </button>
            </li>
          ))}
          {state.holidays.length === 0 && <li className="text-xs text-slate-500">None listed.</li>}
        </ul>
      </Section>

      <Section title="Settings" subtitle="These rules apply to every month.">
        <div className="space-y-4">
          <WeekdayToggles
            label="Weekend days"
            hint="Counted separately in the fairness report."
            tone="indigo"
            selected={state.settings.weekendDays}
            onChange={(weekendDays) => store.updateSettings({ weekendDays: weekendDays as never })}
          />
          <WeekdayToggles
            label="Calendar starts on"
            hint="Where the week begins in the grid."
            tone="indigo"
            selected={[state.settings.weekStartsOn]}
            onChange={(days) => {
              if (days[0] !== undefined) store.updateSettings({ weekStartsOn: days[0] as never });
            }}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-600">
              Clear nights between calls
              <input
                type="number"
                min={1}
                max={14}
                value={state.settings.minGapDays}
                onChange={(e) => store.updateSettings({ minGapDays: Number(e.target.value) || 1 })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs text-slate-600">
              Call starts at
              <input
                type="number"
                min={0}
                max={23}
                value={state.settings.callStartHour}
                onChange={(e) => store.updateSettings({ callStartHour: Number(e.target.value) || 0 })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          {[
            {
              key: 'preferSameTeamConsultant' as const,
              label: 'Prefer a consultant from the resident’s own team',
            },
            {
              key: 'applyOrRulesToConsultants' as const,
              label: 'Consultants also avoid their own team’s operating days',
            },
          ].map((option) => (
            <label key={option.key} className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={state.settings[option.key]}
                onChange={(e) => store.updateSettings({ [option.key]: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300"
              />
              {option.label}
            </label>
          ))}

          <label className="block text-xs text-slate-600">
            This device belongs to
            <select
              value={state.settings.currentUserId ?? ''}
              onChange={(e) => store.updateSettings({ currentUserId: e.target.value || null })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value="">Nobody in particular</option>
              {everyone.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.role})
                </option>
              ))}
            </select>
          </label>
        </div>
      </Section>
    </div>
  );
}
