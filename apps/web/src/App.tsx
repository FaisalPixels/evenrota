import { useMemo, useState } from 'react';
import {
  coverageGaps,
  formatLong,
  monthLabel,
  monthView,
  shiftMonth,
  todayISO,
  todayInfo,
  validateMonth,
  type ISODate,
  type MonthKey,
} from '@rota/core';
import { useRotaStore } from './store';
import RotaGrid from './components/RotaGrid';
import DayEditor from './components/DayEditor';
import SetupPanel from './components/SetupPanel';
import FairnessPanel from './components/FairnessPanel';
import ExportPanel from './components/ExportPanel';

type Tab = 'rota' | 'setup' | 'fairness' | 'export';

const TABS: { id: Tab; label: string }[] = [
  { id: 'rota', label: 'Rota' },
  { id: 'setup', label: 'Setup' },
  { id: 'fairness', label: 'Fairness' },
  { id: 'export', label: 'Share' },
];

export default function App() {
  const state = useRotaStore((s) => s.state);
  const departmentName = useRotaStore((s) => s.departmentName);
  const setDepartmentName = useRotaStore((s) => s.setDepartmentName);
  const generate = useRotaStore((s) => s.generate);
  const publish = useRotaStore((s) => s.publish);
  const lastBackupAt = useRotaStore((s) => s.lastBackupAt);
  const undo = useRotaStore((s) => s.undo);
  const canUndo = useRotaStore((s) => s.past.length > 0);
  const loadSample = useRotaStore((s) => s.loadSample);

  const today = todayISO();
  const [tab, setTab] = useState<Tab>('rota');
  const [month, setMonth] = useState<MonthKey>(today.slice(0, 7));
  const [selected, setSelected] = useState<ISODate>(today);
  const [relaxed, setRelaxed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const view = useMemo(() => monthView(state, month, today), [state, month, today]);
  const info = useMemo(() => todayInfo(state, today), [state, today]);
  const gaps = useMemo(() => coverageGaps(state, month), [state, month]);
  const rota = state.months[month];
  const validation = useMemo(() => validateMonth(state, month), [state, month]);
  const hasStaff = state.residents.length > 0 || state.consultants.length > 0;

  const status = !rota
    ? { label: 'Not started', tone: 'bg-slate-200 text-slate-700' }
    : rota.publishedAt === null
      ? { label: 'Draft', tone: 'bg-amber-200 text-amber-900' }
      : rota.isRevised
        ? { label: 'Revised', tone: 'bg-rose-200 text-rose-900' }
        : { label: 'Published', tone: 'bg-emerald-200 text-emerald-900' };

  const runGenerate = (withSeed?: number) => {
    const summary = generate(month, {
      relaxMinGap: relaxed,
      ...(withSeed !== undefined ? { seed: withSeed } : {}),
    });
    const messages = [
      summary.complete ? 'Rota generated.' : `Generated, but ${summary.uncovered.length} date(s) could not be covered.`,
      summary.hardCount ? `${summary.hardCount} hard conflict(s) to resolve.` : 'No hard conflicts.',
      summary.softCount ? `${summary.softCount} soft note(s).` : '',
      relaxed ? 'Rest-gap rule relaxed for this run.' : '',
    ].filter(Boolean);
    setToast(messages.join(' '));
  };

  const runPublish = () => {
    publish(month);
    setToast('Published — a dated backup has been downloaded. Keep it with the department records.');
  };

  return (
    <div className="min-h-full">
      <header className="no-print border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-3 px-4 py-3">
          <input
            value={departmentName}
            onChange={(e) => setDepartmentName(e.target.value)}
            className="min-w-48 flex-1 rounded-lg border border-transparent bg-slate-50 px-2.5 py-1.5 text-base font-semibold text-slate-900 hover:border-slate-200 focus:border-slate-400 focus:bg-white"
            aria-label="Department name"
          />
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${status.tone}`}>
            {status.label}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMonth(shiftMonth(month, -1))}
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm hover:bg-slate-50"
            >
              ‹
            </button>
            <span className="tabular min-w-36 text-center text-sm font-semibold">
              {monthLabel(month)}
            </span>
            <button
              type="button"
              onClick={() => setMonth(shiftMonth(month, 1))}
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm hover:bg-slate-50"
            >
              ›
            </button>
            <button
              type="button"
              onClick={() => {
                setMonth(today.slice(0, 7));
                setSelected(today);
              }}
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs hover:bg-slate-50"
            >
              Today
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-[1500px] gap-1 px-4">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={[
                'rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium transition',
                tab === item.id
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800',
              ].join(' ')}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1500px] px-4 py-4">
        {!hasStaff ? (
          <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <h1 className="text-lg font-semibold text-slate-900">Set up your department</h1>
            <p className="mt-2 text-sm text-slate-600">
              Add your teams and subspecialties first, then the residents and consultants, then let
              the app build the month. Everything stays on this device.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => setTab('setup')}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
              >
                Go to setup
              </button>
              <button
                type="button"
                onClick={() => loadSample(month)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Try a sample department
              </button>
            </div>
          </div>
        ) : tab === 'rota' ? (
          <>
            <div className="no-print mb-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => runGenerate()}
                className="rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-sky-700"
              >
                {rota ? 'Regenerate' : 'Generate rota'}
              </button>
              <button
                type="button"
                onClick={() => runGenerate(Math.floor(Math.random() * 2 ** 31))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Try another arrangement
              </button>
              <label className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={relaxed}
                  onChange={(e) => setRelaxed(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300"
                />
                Relax rest gap if needed
              </label>
              <button
                type="button"
                disabled={!canUndo}
                onClick={undo}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 enabled:hover:bg-slate-50"
              >
                Undo
              </button>
              <button
                type="button"
                disabled={!rota || rota.publishedAt !== null}
                onClick={runPublish}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 enabled:hover:bg-slate-50"
              >
                Publish
              </button>
              {lastBackupAt && (
                <span
                  className="text-[11px] text-slate-400"
                  title="The JSON backup saved when the rota was last published."
                >
                  backed up {lastBackupAt.slice(0, 16).replace('T', ' ')}
                </span>
              )}

              <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-rose-100 px-2.5 py-1 font-medium text-rose-800">
                  {validation.hardCount} conflict{validation.hardCount === 1 ? '' : 's'}
                </span>
                <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-800">
                  {validation.softCount} note{validation.softCount === 1 ? '' : 's'}
                </span>
                {gaps.length > 0 && (
                  <span className="rounded-full bg-slate-200 px-2.5 py-1 font-medium text-slate-700">
                    {gaps.length} uncovered
                  </span>
                )}
              </div>
            </div>

            {toast && (
              <p className="no-print mb-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                {toast}
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="ml-2 font-semibold underline"
                >
                  dismiss
                </button>
              </p>
            )}

            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm">
              <span className="font-semibold text-slate-700">Today</span>
              <span className="text-slate-600">{formatLong(today)}</span>
              <span className="text-slate-600">
                Resident: <strong className="text-slate-900">{info.residentName ?? 'not covered'}</strong>
              </span>
              <span className="text-slate-600">
                Consultant: <strong className="text-slate-900">{info.consultantName ?? 'none'}</strong>
              </span>
              {info.postCallResidentName && (
                <span className="text-amber-700">Post-call: {info.postCallResidentName}</span>
              )}
              {info.myNextCall && (
                <span className="text-slate-600">
                  Your next call: <strong className="text-slate-900">{info.myNextCall.date}</strong> (
                  {info.myNextCall.daysAway === 0 ? 'today' : `in ${info.myNextCall.daysAway} day(s)`})
                </span>
              )}
            </div>

            <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
              <RotaGrid view={view} selected={selected} onSelect={setSelected} today={today} />
              <aside className="no-print rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-auto">
                <DayEditor month={month} date={selected} />
              </aside>
            </div>
          </>
        ) : tab === 'setup' ? (
          <SetupPanel />
        ) : tab === 'fairness' ? (
          <FairnessPanel month={month} />
        ) : (
          <ExportPanel month={month} />
        )}
      </main>
    </div>
  );
}
