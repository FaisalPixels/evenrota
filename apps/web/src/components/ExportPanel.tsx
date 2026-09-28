import { useState } from 'react';
import {
  buildRotaCsv,
  buildRotaIcs,
  buildRotaPrintHtml,
  csvFilename,
  formatLong,
  monthLabel,
  type MonthKey,
} from '@rota/core';
import { useRotaStore } from '../store';
import { downloadText, pickTextFile, printHtml } from '../lib/download';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-2 last:border-0">
      <span className="w-full text-xs font-medium text-slate-700 sm:w-56">{label}</span>
      {children}
    </div>
  );
}

const button =
  'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50';

export default function ExportPanel({ month }: { month: MonthKey }) {
  const state = useRotaStore((s) => s.state);
  const departmentName = useRotaStore((s) => s.departmentName);
  const store = useRotaStore();
  const [message, setMessage] = useState<string | null>(null);
  const [person, setPerson] = useState('');

  const people = [
    ...state.residents.map((r) => ({ id: r.id, name: r.name, role: 'Resident' })),
    ...state.consultants.map((c) => ({ id: c.id, name: c.name, role: 'Consultant' })),
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-sm font-semibold text-slate-900">Share the rota</h2>
        <p className="mb-2 text-xs text-slate-500">
          Nothing leaves this device until you export it. The calendar file is the one doctors
          keep, because it puts the call in their own phone calendar.
        </p>

        <Row label="PDF / print (this month)">
          <button
            type="button"
            className={button}
            onClick={() =>
              printHtml(`Rota ${month}`, buildRotaPrintHtml(state, month, departmentName))
            }
          >
            Print or save as PDF
          </button>
        </Row>

        <Row label="Excel / CSV (this month)">
          <button
            type="button"
            className={button}
            onClick={() => downloadText(csvFilename(month), buildRotaCsv(state, month), 'text/csv')}
          >
            Download CSV
          </button>
        </Row>

        <Row label="Calendar file for one person">
          <select
            value={person}
            onChange={(e) => setPerson(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
          >
            <option value="">Choose…</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.role})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!person}
            className={`${button} disabled:opacity-40`}
            onClick={() => {
              const name = people.find((p) => p.id === person)?.name ?? 'person';
              downloadText(
                `on-call-${name.toLowerCase().replace(/\s+/g, '-')}-${month}.ics`,
                buildRotaIcs(state, month, { personId: person, withReminders: true, name }),
                'text/calendar',
              );
            }}
          >
            Download .ics with reminders
          </button>
        </Row>

        <Row label="Calendar file for the whole department">
          <button
            type="button"
            className={button}
            onClick={() =>
              downloadText(
                `on-call-rota-${month}.ics`,
                buildRotaIcs(state, month, {}),
                'text/calendar',
              )
            }
          >
            Download .ics
          </button>
        </Row>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-sm font-semibold text-slate-900">Backup &amp; devices</h2>
        <p className="mb-2 text-xs text-slate-500">
          A backup holds every team, person, leave and month on this device. Keep one on a drive
          and re-import it on another device to move the rota across.
        </p>

        <Row label="Export a backup">
          <button
            type="button"
            className={button}
            onClick={() => {
              downloadText(
                `rota-backup-${new Date().toISOString().slice(0, 10)}.json`,
                store.exportBackup(),
                'application/json',
              );
              setMessage('Backup downloaded.');
            }}
          >
            Download JSON
          </button>
        </Row>

        <Row label="Import a backup">
          <button
            type="button"
            className={button}
            onClick={async () => {
              const json = await pickTextFile();
              if (!json) return;
              const replace = window.confirm(
                'Replace everything on this device with the backup?\n\nOK = replace, Cancel = merge into what is here.',
              );
              const result = store.importBackup(json, replace ? 'replace' : 'merge');
              setMessage(result.message);
            }}
          >
            Choose file…
          </button>
        </Row>

        <Row label="Sample department">
          <button
            type="button"
            className={button}
            onClick={() => {
              if (window.confirm('Replace the current data with a sample department?')) {
                store.loadSample(month);
                setMessage('Sample department loaded.');
              }
            }}
          >
            Load sample data
          </button>
        </Row>

        <Row label="Start again">
          <button
            type="button"
            className="rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
            onClick={() => {
              if (window.confirm('Delete all teams, people, leave and rotas on this device?')) {
                store.clearAll();
                setMessage('All data cleared.');
              }
            }}
          >
            Clear all data
          </button>
        </Row>

        {message && (
          <p className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">{message}</p>
        )}

        {state.editLog.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-1.5 text-xs font-semibold text-slate-700">Recent changes</h3>
            <ul className="max-h-48 space-y-1 overflow-auto text-[11px] text-slate-500">
              {state.editLog.slice(0, 25).map((entry) => (
                <li key={entry.id} className="tabular">
                  <span className="text-slate-400">{entry.at.slice(0, 16).replace('T', ' ')}</span>{' '}
                  {entry.summary}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
        <h2 className="mb-2 text-sm font-semibold text-slate-900">This month at a glance</h2>
        <p className="mb-2 text-xs text-slate-500">
          {monthLabel(month)} · published{' '}
          {state.months[month]?.publishedAt
            ? formatLong(state.months[month]!.publishedAt!.slice(0, 10))
            : 'not yet'}
          {state.months[month]?.isRevised ? ' — revised since publishing' : ''}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[10px] tracking-wide text-slate-500 uppercase">
                <th className="py-1 font-semibold">Date</th>
                <th className="py-1 font-semibold">Resident</th>
                <th className="py-1 font-semibold">Consultant</th>
                <th className="py-1 font-semibold">Post-call</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(state.months[month]?.assignments ?? {})
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([date, day]) => (
                  <tr key={date} className="tabular border-b border-slate-100">
                    <td className="py-1 text-slate-500">{date}</td>
                    <td className="py-1">
                      {state.residents.find((r) => r.id === day.residentId)?.name ?? '—'}
                    </td>
                    <td className="py-1">
                      {state.consultants.find((c) => c.id === day.consultantId)?.name ?? '—'}
                    </td>
                    <td className="py-1 text-slate-400">
                      {state.residents.find((r) => r.id === state.months[month]?.assignments[
                        new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10)
                      ]?.residentId)?.name ?? '—'}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
