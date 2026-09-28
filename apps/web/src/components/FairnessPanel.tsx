import { fairnessReport, type MonthKey, type PersonStats } from '@rota/core';
import { useRotaStore } from '../store';

function Bar({ value, max }: { value: number; max: number }) {
  const width = max === 0 ? 0 : Math.round((value / max) * 100);
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div
        className={[
          'h-full rounded-full',
          value === 0 ? 'bg-rose-400' : 'bg-sky-500',
        ].join(' ')}
        style={{ width: `${Math.max(width, value > 0 ? 6 : 0)}%` }}
      />
    </div>
  );
}

function Table({ rows, showGap, grades }: { rows: PersonStats[]; showGap: boolean; grades?: Map<string, string> }) {
  const max = Math.max(...rows.map((r) => r.total), 1);
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-left text-[10px] tracking-wide text-slate-500 uppercase">
          <th className="py-1.5 font-semibold">Name</th>
          <th className="w-16 py-1.5 text-right font-semibold">Calls</th>
          {showGap && <th className="w-16 py-1.5 text-right font-semibold">Avg gap</th>}
          <th className="w-16 py-1.5 text-right font-semibold">Weekend</th>
          <th className="w-16 py-1.5 text-right font-semibold">Holiday</th>
          <th className="w-28 py-1.5 pl-3 font-semibold">Share</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.personId} className="border-b border-slate-100 last:border-0">
            <td className="py-1.5 font-medium text-slate-800">
              {row.name}
              {grades?.get(row.personId) && (
                <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-emerald-800 uppercase">
                  {grades.get(row.personId)}
                </span>
              )}
            </td>
            <td className="tabular py-1.5 text-right font-semibold">{row.total}</td>
            {showGap && (
              <td className="tabular py-1.5 text-right text-slate-500">{row.avgGapDays ?? '—'}</td>
            )}
            <td className="tabular py-1.5 text-right text-slate-500">{row.weekend}</td>
            <td className="tabular py-1.5 text-right text-slate-500">{row.holiday}</td>
            <td className="py-1.5 pl-3">
              <Bar value={row.total} max={max} />
            </td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={6} className="py-3 text-xs text-slate-500">
              No people set up yet.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

export default function FairnessPanel({ month }: { month: MonthKey }) {
  const state = useRotaStore((s) => s.state);
  const report = fairnessReport(state, month);
  const grades = new Map(state.residents.map((r) => [r.id, r.grade ?? '']));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { label: 'Calls assigned', value: `${report.summary.callsAssigned}/${report.summary.daysInMonth}` },
          { label: 'Resident spread', value: report.summary.residentSpread },
          { label: 'Consultant spread', value: report.summary.consultantSpread },
          {
            label: 'Busiest resident',
            value: report.summary.busiestResident?.name ?? '—',
          },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <p className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
              {card.label}
            </p>
            <p className="mt-1 truncate text-lg font-semibold text-slate-900">{card.value}</p>
          </div>
        ))}
      </div>

      {report.summary.residentSpread > 1 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          The spread is more than one call. That usually means someone is on leave, off
          rotation, or blocked by their operating list — check their row before adjusting.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Residents</h2>
          <Table rows={report.residents} showGap grades={grades} />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Consultants</h2>
          <Table rows={report.consultants} showGap={false} />
        </div>
      </div>
    </div>
  );
}
