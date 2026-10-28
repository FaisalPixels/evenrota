import { useEffect, useRef, useState } from 'react';
import { Check, GitCompareArrows } from 'lucide-react';
import { MonthArrow, MONTH_TITLE_CLASSES } from '../../components/MonthNav';
import type { Call, Department, GenerateResult, ISODate, MonthKey, RuleId, ValidationResult } from '@rota/engine';
import { monthOf, RULES } from '@rota/engine';
import { en } from '../../i18n/en';
import { t, type TextKey } from '../../i18n';
import { Button, Card, Dialog, EmptyState, Table } from '../../ui';
import { getEngine } from '../../engine/client';
import { monthTitle, shiftMonth } from '../inputs/months';
import { isPublished, latestCalls, monthInput, revisionLabel } from '../../state/selectors';
import { useActiveDepartmentId, useActiveRecord, useAppStore } from '../../state/store';
import { rotaMetrics, liveSlotCalls, type RotaMetrics } from './metrics';

/** The real side's validation: loading on arrival, then ready or failed. */
type RealState = 'loading' | 'ready' | 'error';
type EngineState = 'idle' | 'running' | 'ready' | 'error';

interface EngineRun {
  /** The month the engine ran for; "Use as Draft" writes only into this month. */
  month: MonthKey;
  result: ValidationResult;
  calls: Call[];
  seconds: number;
  status: GenerateResult['status'];
}

/** One cell of the metrics table: a count, a min–max range, a day count, or nothing yet. */
type CellValue =
  | { kind: 'count'; n: number }
  | { kind: 'range'; lo: number; hi: number }
  | { kind: 'days'; n: number | null }
  | { kind: 'missing' };

interface MetricRow {
  /** Stable suffix for the row's data-testids. */
  key: string;
  label: string;
  real: CellValue;
  engine: CellValue;
  /** Which direction is the better value; ranges and day counts differ from counts. */
  better: 'lower' | 'narrower' | 'higher';
}

/**
 * The Compare screen (spec §8, plan 014): the published/imported month's
 * Calls and the engine's proposal for the same month, judged by the same
 * validator over the identical monthInput — placeholder sessions and
 * previous-month history included — so the comparison isolates the Calls
 * themselves. Running a comparison never mutates storage; only the
 * confirmed "Use as Draft" writes, and it touches the working copy only.
 */
export default function CompareScreen({ month }: { month: MonthKey }) {
  const record = useActiveRecord();
  const recordId = useActiveDepartmentId();
  const updateRecord = useAppStore((s) => s.updateRecord);

  const monthRecord = record?.months[month];
  // Published or imported: the months whose official Calls exist to compare.
  const eligible = isPublished(monthRecord);

  const [realState, setRealState] = useState<RealState>('loading');
  const [realResult, setRealResult] = useState<ValidationResult | null>(null);
  const realEpoch = useRef(0);

  const [engineState, setEngineState] = useState<EngineState>('idle');
  const [engineRun, setEngineRun] = useState<EngineRun | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const engineEpoch = useRef(0);

  const [useDraftOpen, setUseDraftOpen] = useState(false);
  const [useDraftRefused, setUseDraftRefused] = useState(false);

  // The real side is validated on arrival, like the Fairness page; the epoch
  // guard drops a stale answer after the route or the department changed.
  useEffect(() => {
    if (!record || !eligible) {
      realEpoch.current++;
      setRealResult(null);
      setRealState('loading');
      return;
    }
    const calls = liveSlotCalls(record.department, latestCalls(record.months[month]));
    const epoch = ++realEpoch.current;
    setRealResult(null);
    setRealState('loading');
    getEngine()
      .validate({ ...monthInput(record, month), calls })
      .then((result) => {
        if (realEpoch.current !== epoch) return; // stale route or inputs
        setRealResult(result);
        setRealState('ready');
      })
      .catch(() => {
        if (realEpoch.current !== epoch) return;
        setRealState('error');
      });
  }, [record, month, eligible]);

  if (!record) return null;

  function runEngine(): void {
    if (!record) return;
    // Both sides use this one identical monthInput — including the
    // department's placeholder sessions and every earlier month's history —
    // and the engine runs with no Pinned Calls at all.
    const input = { ...monthInput(record, month), pinned: [] };
    const epoch = ++engineEpoch.current;
    setEngineError(null);
    setEngineState('running');
    const started = performance.now();
    void (async () => {
      try {
        const gen = await getEngine().generate(input);
        if (engineEpoch.current !== epoch) return; // cancelled or superseded
        const seconds = (performance.now() - started) / 1000;
        const result = await getEngine().validate({ ...input, calls: gen.calls });
        if (engineEpoch.current !== epoch) return;
        setEngineRun({ month, result, calls: gen.calls, seconds, status: gen.status });
        setEngineState('ready');
      } catch (err) {
        if (engineEpoch.current !== epoch) return;
        // cancel() is not an error: the column simply stays empty.
        if (err instanceof Error && err.message === 'cancelled') {
          setEngineState('idle');
          return;
        }
        setEngineError(err instanceof Error ? err.message : String(err));
        setEngineState('error');
      }
    })();
  }

  /** Cancels a running solve: nothing is written, the engine column stays empty. */
  function cancelEngine(): void {
    engineEpoch.current++;
    getEngine().cancel();
    setEngineState('idle');
  }

  /**
   * The confirmed cutover: the working copy becomes the engine's Calls, the
   * now-obsolete Pins are cleared, and every Revision and official Call
   * stays byte-identical until a later publish. Calls made for another month,
   * or dated outside the shown month, are refused: nothing is written.
   */
  function confirmUseDraft(): void {
    setUseDraftOpen(false);
    if (!recordId || !engineRun) return;
    const calls = engineRun.calls;
    if (engineRun.month !== month || calls.some((c) => monthOf(c.date) !== month)) {
      setUseDraftRefused(true);
      return;
    }
    setUseDraftRefused(false);
    updateRecord(recordId, (r) => {
      const m = r.months[month];
      if (!m) return r;
      return { ...r, months: { ...r.months, [month]: { ...m, draft: calls, pinned: [] } } };
    });
  }

  const realCalls = eligible ? liveSlotCalls(record.department, latestCalls(monthRecord)) : [];
  const realMetrics = realResult ? rotaMetrics(record.department, realResult, realCalls) : null;
  const engineMetrics = engineRun ? rotaMetrics(record.department, engineRun.result, engineRun.calls) : null;

  const imported = monthRecord?.revisions[0]?.importedFrom !== undefined;
  const using =
    !eligible
      ? ''
      : imported
        ? t('compare.using.imported')
        : t('compare.using.published', {
            label: revisionLabel(monthRecord!.revisions[monthRecord!.revisions.length - 1]!.number),
          });

  const rows = buildRows(record.department, realMetrics, engineMetrics);
  const diffs = engineRun ? diffCells(record.department, realCalls, engineRun.calls) : [];

  const statusKey: Record<GenerateResult['status'], TextKey> = {
    optimal: 'rota.status.optimal',
    'time-limit': 'rota.status.timeLimit',
    failed: 'rota.status.failed',
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <MonthArrow to={`/compare/${shiftMonth(month, -1)}`} label={t('compare.month.prev')} direction="prev" />
          <MonthArrow to={`/compare/${shiftMonth(month, 1)}`} label={t('compare.month.next')} direction="next" />
        </div>
        <h2 className={MONTH_TITLE_CLASSES} data-testid="compare-month-title">
          {monthTitle(month)}
        </h2>
        <span className="flex-1" />
        {eligible && (
          <span className="text-sm text-muted" data-testid="compare-using">
            {using}
          </span>
        )}
      </div>

      {!eligible ? (
        <div data-testid="compare-not-eligible">
          <EmptyState icon={<GitCompareArrows />} title={t('compare.notEligible.title')} description={t('compare.notEligible.description')} />
        </div>
      ) : (
        <>
          <p role="note" className="rounded-md border border-surface-2 bg-surface-2/50 p-3 text-sm" data-testid="compare-caveat">
            {t('compare.caveat')}
          </p>

          {realState === 'loading' && (
            <p className="text-sm text-muted" data-testid="compare-real-loading">
              {t('compare.loading')}
            </p>
          )}
          {realState === 'error' && (
            <p className="text-sm text-hard" role="alert" data-testid="compare-real-error">
              {t('compare.realError')}
            </p>
          )}

          {realState === 'ready' && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {engineState !== 'running' && (
                  <Button onClick={runEngine} data-testid="compare-run">
                    {t('compare.run')}
                  </Button>
                )}
                {engineState === 'running' && (
                  <>
                    <span className="text-sm text-muted" data-testid="compare-engine-running">
                      {t('compare.running')}
                    </span>
                    <Button variant="secondary" onClick={cancelEngine} data-testid="compare-cancel">
                      {t('compare.cancel')}
                    </Button>
                  </>
                )}
                {engineRun && (
                  <span className="text-sm text-muted" data-testid="compare-engine-meta">
                    {t('compare.engineMeta', { seconds: engineRun.seconds.toFixed(1), status: t(statusKey[engineRun.status]) })}
                  </span>
                )}
                {engineRun && (
                  <Button variant="secondary" onClick={() => setUseDraftOpen(true)} data-testid="compare-use-draft">
                    {t('compare.useDraft')}
                  </Button>
                )}
              </div>

              {useDraftRefused && (
                <p className="text-sm text-hard" role="alert" data-testid="compare-use-draft-refused">
                  {t('compare.useDraft.wrongMonth', { month: monthTitle(month) })}
                </p>
              )}

              {engineState === 'error' && engineError && (
                <p className="text-sm text-hard" role="alert" data-testid="compare-engine-error">
                  {t('compare.engineError', { message: engineError })}
                </p>
              )}

              <Table data-testid="compare-table">
                <thead>
                  <tr>
                    <th scope="col" className="pb-2 text-start text-xs font-medium text-muted">
                      {t('compare.col.metric')}
                    </th>
                    <th scope="col" className="pb-2 text-start text-xs font-medium text-muted">
                      {t('compare.col.real')}
                    </th>
                    <th scope="col" className="pb-2 text-start text-xs font-medium text-muted">
                      {t('compare.col.engine')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const better = betterSide(row.real, row.engine, row.better);
                    return (
                      <tr key={row.key} className="border-t border-surface-2">
                        <td className="py-1 pe-3">{row.label}</td>
                        <MetricCell testid={`compare-real-${row.key}`} value={row.real} better={better === 'real'} />
                        <MetricCell testid={`compare-engine-${row.key}`} value={row.engine} better={better === 'engine'} />
                      </tr>
                    );
                  })}
                </tbody>
              </Table>

              {engineRun && (
                <Card data-testid="compare-differences">
                  <h3 className="mb-1 text-base font-semibold">{t('compare.differences.title')}</h3>
                  <p className="text-sm" data-testid="compare-differences-summary">
                    {diffs.length === 0
                      ? t('compare.differences.allSame')
                      : t('compare.differences.summary', { equal: diffCellTotal(realCalls, engineRun.calls) - diffs.length, different: diffs.length })}
                  </p>
                  {diffs.length > 0 && (
                    <div className="mt-2 max-h-64 overflow-y-auto" data-testid="compare-differences-list">
                      {diffs.map((d) => (
                        <p key={`${d.date}|${d.slotId}`} className="text-sm" data-testid={`compare-diff-${d.date}-${d.slotId}`}>
                          {d.date} · {slotName(record.department, d.slotId)}:{' '}
                          {(d.real && d.real.map(id => doctorName(record.department, id)).join(' / ')) ?? t('compare.differences.emptyCell')} →{' '}
                          {(d.engine && d.engine.map(id => doctorName(record.department, id)).join(' / ')) ?? t('compare.differences.emptyCell')}
                        </p>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </>
          )}
        </>
      )}

      <Dialog open={useDraftOpen} onClose={() => setUseDraftOpen(false)}>
        <div className="flex flex-col gap-3" data-testid="compare-use-draft-dialog">
          <h3 className="text-base font-semibold">{t('compare.useDraft.title')}</h3>
          <p className="text-sm">{t('compare.useDraft.confirmBody')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setUseDraftOpen(false)} data-testid="compare-use-draft-cancel">
              {t('compare.cancel')}
            </Button>
            <Button onClick={confirmUseDraft} data-testid="compare-use-draft-confirm">
              {t('compare.useDraft.confirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function MetricCell({ testid, value, better }: { testid: string; value: CellValue; better: boolean }) {
  const text =
    value.kind === 'count'
      ? String(value.n)
      : value.kind === 'range'
        ? `${value.lo}–${value.hi}`
        : value.kind === 'days'
          ? value.n === null
            ? '—'
            : String(value.n)
          : '—';
  return (
    <td
      data-testid={testid}
      data-better={better ? 'true' : undefined}
      aria-label={better ? `${text} — ${t('compare.better')}` : undefined}
      className={`py-1 pe-3 tabular-nums ${better ? 'font-semibold text-ok' : ''}`}
    >
      <span className="inline-flex items-center gap-1">
        {better && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
        {text}
      </span>
    </td>
  );
}

/** The translated rule label; a future engine rule with no key yet falls back to the engine's English title. */
function ruleLabel(ruleId: RuleId): string {
  const key = `rule.${ruleId}` as TextKey;
  return key in en ? t(key) : RULES[ruleId].title;
}

/** Builds the table's rows from both sides' metrics; the engine side is all dashes until it has run. */
function buildRows(dept: Department, real: RotaMetrics | null, engine: RotaMetrics | null): MetricRow[] {
  const missing: CellValue = { kind: 'missing' };
  const count = (m: RotaMetrics | null, n: number): CellValue => (m ? { kind: 'count', n } : missing);
  const range = (m: RotaMetrics | null, r: [number, number] | undefined): CellValue => (m && r ? { kind: 'range', lo: r[0], hi: r[1] } : missing);

  const rows: MetricRow[] = [
    { key: 'empty', label: t('compare.row.emptySlots'), real: count(real, real?.empty ?? 0), engine: count(engine, engine?.empty ?? 0), better: 'lower' },
    {
      key: 'strictCost',
      label: t('compare.row.strictCost'),
      real: count(real, real?.strictCost ?? 0),
      engine: count(engine, engine?.strictCost ?? 0),
      better: 'lower',
    },
  ];

  // Rules appear as their Hard and Strict breaks do; new engine rules show
  // up here without any change to this page.
  const ruleKeys = [...new Set([...Object.keys(real?.breaksByRule ?? {}), ...Object.keys(engine?.breaksByRule ?? {})])];
  const strengthRank: Record<string, number> = { strict: 0, hard: 1 };
  ruleKeys.sort((a, b) => {
    const [sa, ra] = a.split(':') as [string, string];
    const [sb, rb] = b.split(':') as [string, string];
    return (strengthRank[sa] ?? 2) - (strengthRank[sb] ?? 2) || (ra < rb ? -1 : ra > rb ? 1 : 0);
  });
  for (const key of ruleKeys) {
    const [strength, ruleId] = key.split(':') as ['hard' | 'strict', RuleId];
    rows.push({
      key: `rule-${strength}-${ruleId}`,
      label: `${strength === 'hard' ? 'Hard' : 'Strict'} — ${ruleLabel(ruleId)}`,
      real: count(real, real?.breaksByRule[key] ?? 0),
      engine: count(engine, engine?.breaksByRule[key] ?? 0),
      better: 'lower',
    });
  }

  for (const grade of dept.grades) {
    rows.push({
      key: `calls-${grade.id}`,
      label: `${t('compare.row.calls')} — ${grade.name}`,
      real: range(real, real?.callsRange[grade.id]),
      engine: range(engine, engine?.callsRange[grade.id]),
      better: 'narrower',
    });
    rows.push({
      key: `weekends-${grade.id}`,
      label: `${t('compare.row.weekends')} — ${grade.name}`,
      real: range(real, real?.weekendsRange[grade.id]),
      engine: range(engine, engine?.weekendsRange[grade.id]),
      better: 'narrower',
    });
  }

  // The 221 measures (plan 221): one min–max row per Grade, exactly like
  // Calls and weekends, and one row per burden class. A department without
  // 221 configuration has no ranges on either side, so no rows appear.
  const measureRanges = [
    ['nights', 'nightsRange', t('compare.row.nights')],
    ['lateFinishes', 'lateFinishRange', t('compare.row.lateFinishes')],
    ['home', 'homeRange', t('compare.row.home')],
    ['backup', 'backupRange', t('compare.row.backup')],
  ] as const;
  for (const [key, field, label] of measureRanges) {
    if (Object.keys(real?.[field] ?? {}).length === 0 && Object.keys(engine?.[field] ?? {}).length === 0) continue;
    for (const grade of dept.grades) {
      if (real?.[field][grade.id] === undefined && engine?.[field][grade.id] === undefined) continue;
      rows.push({
        key: `${key}-${grade.id}`,
        label: `${label} — ${grade.name}`,
        real: range(real, real?.[field][grade.id]),
        engine: range(engine, engine?.[field][grade.id]),
        better: 'narrower',
      });
    }
  }
  for (const name of [...new Set([...Object.keys(real?.burdenRanges ?? {}), ...Object.keys(engine?.burdenRanges ?? {})])]) {
    rows.push({
      key: `burden-${name}`,
      label: t('compare.row.burden', { name }),
      real: range(real, real?.burdenRanges[name]),
      engine: range(engine, engine?.burdenRanges[name]),
      better: 'narrower',
    });
  }

  for (const [group, gap] of Object.entries(real?.balanceGap ?? {})) {
    rows.push({
      key: `balance-${group}`,
      label: t('compare.row.balanceGap', { group }),
      real: count(real, gap),
      engine: count(engine, engine?.balanceGap[group] ?? 0),
      better: 'lower',
    });
  }

  rows.push({
    key: 'shortestGap',
    label: t('compare.row.shortestGap'),
    real: real ? { kind: 'days', n: real.shortestGapDays } : missing,
    engine: engine ? { kind: 'days', n: engine.shortestGapDays } : missing,
    better: 'higher',
  });

  return rows;
}

/** Which side wins, given the metric's direction; a tie or a missing side highlights neither. */
function betterSide(real: CellValue, engine: CellValue, better: MetricRow['better']): 'real' | 'engine' | null {
  if (real.kind === 'missing' || engine.kind === 'missing') return null;
  if (better === 'narrower') {
    if (real.kind !== 'range' || engine.kind !== 'range') return null;
    const dw = real.hi - real.lo - (engine.hi - engine.lo);
    return dw < 0 ? 'real' : dw > 0 ? 'engine' : null;
  }
  if (real.kind !== 'count' && real.kind !== 'days') return null;
  if (engine.kind !== 'count' && engine.kind !== 'days') return null;
  if (real.n === null || engine.n === null) return null;
  if (real.n === engine.n) return null;
  const realWins = better === 'lower' ? real.n < engine.n : real.n > engine.n;
  return realWins ? 'real' : 'engine';
}

interface CellDiff {
  date: ISODate;
  slotId: string;
  real?: string[];
  engine?: string[];
}

function cellMap(calls: Call[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const c of calls) { const key = `${c.date}|${c.slotId}`; m.set(key, [...(m.get(key) ?? []), c.doctorId].sort()); }
  return m;
}

/** How many date × Slot cells either side occupies — the denominator of the Differences summary. */
function diffCellTotal(real: Call[], engine: Call[]): number {
  return new Set([...cellMap(real).keys(), ...cellMap(engine).keys()]).size;
}

/** The exact differing date × Slot cells, in calendar then Slot order. */
function diffCells(dept: Department, real: Call[], engine: Call[]): CellDiff[] {
  const a = cellMap(real);
  const b = cellMap(engine);
  const slotOrder = new Map(dept.slots.map((s, i) => [s.id, i]));
  const diffs: CellDiff[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const realDoctor = a.get(key);
    const engineDoctor = b.get(key);
    if (JSON.stringify(realDoctor) === JSON.stringify(engineDoctor)) continue;
    const [date, slotId] = key.split('|') as [ISODate, string];
    diffs.push({ date, slotId, real: realDoctor, engine: engineDoctor });
  }
  diffs.sort((x, y) => (x.date === y.date ? (slotOrder.get(x.slotId) ?? 0) - (slotOrder.get(y.slotId) ?? 0) : x.date < y.date ? -1 : 1));
  return diffs;
}

/** The doctor's name at presentation, with safe unknown-id handling. */
function doctorName(dept: Department, doctorId: string): string | null {
  return dept.doctors.find((d) => d.id === doctorId)?.name ?? null;
}

function slotName(dept: Department, slotId: string): string {
  return dept.slots.find((s) => s.id === slotId)?.name ?? slotId;
}
