import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { ISODate, MonthKey } from '@rota/engine';
import { monthDates } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Card, Dialog } from '../../ui';
import { DueDateBanner } from '../../components/DueDateBanner';
import { OpeningBalanceBanner } from '../../components/OpeningBalanceBanner';
import { getEngine } from '../../engine/client';
import { monthTitle, shiftMonth } from '../inputs/months';
import { PublishControls } from '../publish/PublishControls';
import { ShareButtons } from '../export/ShareButtons';
import { revisionLabel } from '../../state/selectors';
import { BreaksPanel } from './BreaksPanel';
import { RotaGrid, type SelectedCell } from './RotaGrid';
import { SlotPanel } from './SlotPanel';
import { useRotaMonth } from './useRotaMonth';

/**
 * The Rota editor (spec §6): month header, banners, toolbar, publish
 * controls, status bar, the semantic grid and the side panel, and the full
 * break list. All engine work runs through the worker client; the state
 * lives in useRotaMonth.
 */
export default function RotaScreen({ month }: { month: MonthKey }) {
  const rota = useRotaMonth(month);
  const [selected, setSelected] = useState<SelectedCell | null>(null);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [regenerateFrom, setRegenerateFrom] = useState<ISODate | ''>('');
  const [regenerateAnother, setRegenerateAnother] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  /** A Revision viewed read-only in the grid, or null for the working view. */
  const [viewingRevision, setViewingRevision] = useState<number | null>(null);

  const generating = rota.generating !== null;

  // Start the engine worker (and its WebAssembly compile) while the
  // Scheduler is looking at the page, instead of on the first request.
  useEffect(() => {
    getEngine().warmup();
  }, []);

  // Another month starts in its own working view.
  useEffect(() => {
    setViewingRevision(null);
    setSelected(null);
  }, [month]);

  useEffect(() => {
    if (rota.generating === null) return;
    const startedAt = rota.generating.startedAt;
    const timer = setInterval(() => setElapsedMs(performance.now() - startedAt), 100);
    return () => clearInterval(timer);
  }, [rota.generating]);

  if (!rota.record) return null;
  const record = rota.record;
  const dates = monthDates(month);
  const firstDate = dates[0]!;
  const lastDate = dates[dates.length - 1]!;

  const validation = rota.validation;
  const hardCount = validation?.breaks.filter((b) => b.strength === 'hard').length ?? 0;
  const strictCount = validation?.breaks.filter((b) => b.strength === 'strict').length ?? 0;
  const softCount = validation?.breaks.filter((b) => b.strength === 'soft').length ?? 0;

  /** The Revision being viewed read-only, whose Calls the grid shows instead of the working view. */
  const viewed = viewingRevision !== null ? (rota.monthRecord.revisions.find((r) => r.number === viewingRevision) ?? null) : null;

  const generatingIndicator =
    rota.generating !== null ? (
      <span className="flex items-center gap-2 text-sm text-muted" data-testid="generating-indicator">
        <span data-testid="elapsed">{t('rota.elapsed', { seconds: (elapsedMs / 1000).toFixed(0) })}</span>
        <span>{t('rota.stage')}</span>
        <Button variant="danger" onClick={rota.cancel} data-testid="cancel-generate">
          {t('rota.cancel')}
        </Button>
      </span>
    ) : null;

  function askGenerate(): void {
    if (rota.calls.length > 0) setConfirmGenerate(true);
    else void rota.generate();
  }

  function runRegenerate(): void {
    if (!regenerateFrom) return;
    void rota.generate({ from: regenerateFrom, seed: regenerateAnother ? undefined : rota.monthRecord.lastGeneration?.seed });
    setRegenerateOpen(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={`/rota/${shiftMonth(month, -1)}`} aria-label={t('rota.month.prev')} className="text-sm text-accent underline">
          ←
        </Link>
        <h2 className="text-xl font-semibold">{monthTitle(month)}</h2>
        <Link to={`/rota/${shiftMonth(month, 1)}`} aria-label={t('rota.month.next')} className="text-sm text-accent underline">
          →
        </Link>
        <span className="flex-1" />
        <Link to={`/inputs/${month}`} className="text-sm text-accent underline">
          {t('rota.goToInputs')}
        </Link>
        <Link to={`/fairness/${month}`} className="text-sm text-accent underline">
          {t('rota.goToFairness')}
        </Link>
      </div>

      <OpeningBalanceBanner record={record} month={month} />
      <DueDateBanner month={month} monthRecord={rota.monthRecord} />

      {!rota.published && !viewed && (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={askGenerate} disabled={generating} data-testid="generate">
            {t('rota.generate')}
          </Button>
          <Button variant="secondary" onClick={() => setRegenerateOpen(true)} disabled={generating} data-testid="regenerate">
            {t('rota.regenerate')}
          </Button>
          <Button variant="secondary" onClick={() => void rota.generate()} disabled={generating} data-testid="another-version">
            {t('rota.anotherVersion')}
          </Button>
          <Button variant="secondary" onClick={rota.undo} disabled={!rota.canUndo || generating} data-testid="undo">
            {t('rota.undo')}
          </Button>
          {generatingIndicator}
        </div>
      )}

      {/*
        A published month offers only "Regenerate from…" while its working
        copy is edited: the official Calls before the chosen boundary are
        protected, and there is no whole-month regeneration after publishing.
      */}
      {rota.published && rota.editing && !viewed && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setRegenerateOpen(true)} disabled={generating} data-testid="regenerate">
            {t('rota.regenerate')}
          </Button>
          <Button variant="secondary" onClick={rota.undo} disabled={!rota.canUndo || generating} data-testid="undo">
            {t('rota.undo')}
          </Button>
          {generatingIndicator}
        </div>
      )}

      <PublishControls record={record} month={month} rota={rota} viewingRevision={viewingRevision} onViewRevision={setViewingRevision} />

      <ShareButtons month={month} />

      {viewed && (
        <div role="note" className="rounded-md border border-surface-2 bg-surface-2/50 p-3 text-sm" data-testid="viewing-banner">
          {t('publish.history.viewing', { label: revisionLabel(viewed.number) })}{' '}
          <Button variant="secondary" onClick={() => setViewingRevision(null)} data-testid="viewing-back">
            {t('publish.history.back')}
          </Button>
        </div>
      )}

      {!viewed && (
        <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="rota-status">
          <span data-testid="status-counts">
            {t('rota.status', { n: validation?.empty.length ?? 0, s: strictCount, f: softCount, h: hardCount })}
          </span>
          {rota.validating && <span className="text-muted">{t('rota.status.validating')}</span>}
          {/* While a generate runs, the last result's marker would be stale. */}
          {rota.generating === null && rota.lastResult?.status === 'optimal' && <span className="text-ok">{t('rota.status.optimal')}</span>}
          {rota.generating === null && rota.lastResult?.status === 'time-limit' && <span className="text-strict">{t('rota.status.timeLimit')}</span>}
          {rota.generating === null && rota.lastResult?.status === 'failed' && <span className="text-hard">{t('rota.status.failed')}</span>}
        </div>
      )}

      {!viewed && rota.generateError && (
        <p role="alert" className="text-sm text-hard" data-testid="generate-error">
          {t('rota.generateError', { message: rota.generateError })}
        </p>
      )}
      {!viewed && rota.generateNotice && (
        <p role="alert" className="text-sm text-hard" data-testid="generate-notice">
          {rota.generateNotice}
        </p>
      )}
      {!viewed && rota.validationError && (
        <p role="alert" className="text-sm text-hard">
          {t('rota.validationError', { message: rota.validationError })}
        </p>
      )}
      {!viewed && rota.lastResult && rota.lastResult.warnings.length > 0 && (
        <Card data-testid="warnings">
          <p className="mb-1 text-xs font-semibold text-muted">{t('rota.warnings')}</p>
          {rota.lastResult.warnings.map((w, i) => (
            <p key={i} className="text-sm">
              {w}
            </p>
          ))}
        </Card>
      )}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <RotaGrid
            record={record}
            month={month}
            calls={viewed ? viewed.calls : rota.calls}
            pinned={viewed ? [] : rota.pinned}
            validation={viewed ? null : validation}
            selected={viewed ? null : selected}
            onSelect={viewed ? () => undefined : setSelected}
          />
        </div>
        {!viewed && selected && <SlotPanel record={record} month={month} rota={rota} selected={selected} onClose={() => setSelected(null)} />}
      </div>

      {!viewed && <BreaksPanel validation={validation} onSelect={setSelected} />}

      <Dialog open={confirmGenerate} onClose={() => setConfirmGenerate(false)}>
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-semibold">{t('rota.generate.confirmTitle')}</h3>
          <p className="text-sm">{t('rota.generate.confirmBody')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmGenerate(false)}>
              {t('rota.cancel')}
            </Button>
            <Button
              onClick={() => {
                setConfirmGenerate(false);
                void rota.generate();
              }}
            >
              {t('rota.generate.confirm')}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={regenerateOpen} onClose={() => setRegenerateOpen(false)}>
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-semibold">{t('rota.regenerate.title')}</h3>
          <label className="flex flex-col gap-1 text-sm">
            {t('rota.regenerate.date')}
            <input
              type="date"
              min={firstDate}
              max={lastDate}
              value={regenerateFrom}
              onChange={(e) => setRegenerateFrom(e.target.value as ISODate)}
              data-testid="regenerate-date"
              className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm"
            />
          </label>
          <p className="text-xs text-muted">{t('rota.regenerate.hint')}</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={regenerateAnother} onChange={(e) => setRegenerateAnother(e.target.checked)} data-testid="regenerate-another" />
            {t('rota.regenerate.anotherVersion')}
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRegenerateOpen(false)}>
              {t('rota.cancel')}
            </Button>
            <Button onClick={runRegenerate} disabled={!regenerateFrom || regenerateFrom < firstDate || regenerateFrom > lastDate} data-testid="regenerate-run">
              {t('rota.regenerate.run')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
