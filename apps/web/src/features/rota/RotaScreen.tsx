import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { ISODate, MonthKey } from '@rota/engine';
import { monthDates } from '@rota/engine';
import { t } from '../../i18n';
import { ChevronLeft, ChevronRight, ClipboardList, RotateCcw, Scale, Sparkles, Undo2, WandSparkles } from 'lucide-react';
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
import { useRunningJob } from './generationJobs';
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
  // The engine solves one month at a time (plan 206y step 11): while another
  // month generates, this month's generation actions wait.
  const runningJob = useRunningJob();
  const busyElsewhere = runningJob !== null && !generating;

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

  /**
   * No Draft yet: no Calls and never generated. A generated month that came
   * back empty, or a Draft cleared by hand, keeps the full toolbar instead
   * of flipping back to the introduction.
   */
  const noDraft = rota.calls.length === 0 && rota.monthRecord.lastGeneration === undefined;
  /** The first-Draft introduction is showing, which explains the empty month itself. */
  const firstDraftIntro = noDraft && !rota.published;

  /** The Revision being viewed read-only, whose Calls the grid shows instead of the working view. */
  const viewed = viewingRevision !== null ? (rota.monthRecord.revisions.find((r) => r.number === viewingRevision) ?? null) : null;

  const generatingIndicator =
    rota.generating !== null ? (
      <span
        className="flex min-w-0 flex-1 basis-80 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-accent/30 bg-accent-soft/60 px-3 py-1.5 text-sm"
        data-testid="generating-indicator"
      >
        <span aria-hidden="true" className="shimmer h-1.5 w-16 shrink-0 rounded-full" />
        <span className="tabular font-semibold text-accent-strong" data-testid="elapsed">
          {t('rota.elapsed', { seconds: (elapsedMs / 1000).toFixed(0) })}
        </span>
        <span className="min-w-48 flex-1 text-muted">{t('rota.stage')}</span>
        <Button variant="danger" size="sm" onClick={rota.cancel} data-testid="cancel-generate">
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
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Link
            to={`/rota/${shiftMonth(month, -1)}`}
            aria-label={t('rota.month.prev')}
            className="grid h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 place-items-center rounded-lg border border-line bg-surface text-muted shadow-[var(--shadow-card)] hover:bg-surface-2 hover:text-text"
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" />
          </Link>
          <Link
            to={`/rota/${shiftMonth(month, 1)}`}
            aria-label={t('rota.month.next')}
            className="grid h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 place-items-center rounded-lg border border-line bg-surface text-muted shadow-[var(--shadow-card)] hover:bg-surface-2 hover:text-text"
          >
            <ChevronRight aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" />
          </Link>
        </div>
        <div className="flex min-w-0 flex-col">
          <h2 className="font-display text-2xl leading-tight font-semibold tracking-tight">{monthTitle(month)}</h2>
          <p className="truncate text-xs text-muted">{record.department.name}</p>
        </div>
        <span className="flex-1" />
        <Link
          to={`/inputs/${month}`}
          className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text pointer-coarse:min-h-11"
        >
          <ClipboardList aria-hidden="true" className="h-4 w-4" />
          {t('rota.goToInputs')}
        </Link>
        <Link
          to={`/fairness/${month}`}
          className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text pointer-coarse:min-h-11"
        >
          <Scale aria-hidden="true" className="h-4 w-4" />
          {t('rota.goToFairness')}
        </Link>
      </div>

      <OpeningBalanceBanner record={record} month={month} />
      <DueDateBanner month={month} monthRecord={rota.monthRecord} />

      {/*
        A month with no Draft yet leads with one action and says what it
        does; the variations (Regenerate from…, Another version) appear once
        there is a Draft to vary.
      */}
      {!rota.published && !viewed && (
        <section
          aria-labelledby={noDraft ? 'first-draft-title' : undefined}
          data-testid={noDraft ? 'first-draft' : undefined}
          className={
            noDraft
              ? 'flex flex-col gap-4 rounded-2xl border border-accent/30 bg-accent-soft/40 p-5 sm:p-6'
              : 'flex flex-col rounded-xl border border-line bg-surface p-2 shadow-[var(--shadow-card)]'
          }
        >
          {noDraft && (
            <div className="flex max-w-2xl flex-col gap-1.5">
              <h3 id="first-draft-title" className="font-display text-lg font-semibold tracking-tight">
                {t('rota.firstDraft.title', { month: monthTitle(month) })}
              </h3>
              <p className="text-sm leading-relaxed text-muted">{t('rota.firstDraft.body')}</p>
            </div>
          )}
          {/*
            One button row for both states, so Generate is the same element
            before and after the first Draft: keyboard focus stays on it and
            the grid below does not jump when the variations appear.
          */}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={askGenerate} disabled={generating || busyElsewhere} data-testid="generate" icon={<WandSparkles />}>
              {t('rota.generate')}
            </Button>
            {!noDraft && (
              <>
                <Button variant="secondary" onClick={() => setRegenerateOpen(true)} disabled={generating || busyElsewhere} data-testid="regenerate" icon={<RotateCcw />}>
                  {t('rota.regenerate')}
                </Button>
                <Button variant="secondary" onClick={() => void rota.generate()} disabled={generating || busyElsewhere} data-testid="another-version" icon={<Sparkles />}>
                  {t('rota.anotherVersion')}
                </Button>
              </>
            )}
            {(!noDraft || (rota.canUndo && !generating)) && (
              <Button variant="ghost" onClick={rota.undo} disabled={!rota.canUndo || generating} data-testid="undo" icon={<Undo2 className="rtl:-scale-x-100" />}>
                {t('rota.undo')}
              </Button>
            )}
            {generatingIndicator}
            {busyElsewhereNote(runningJob, month)}
          </div>
        </section>
      )}

      {/*
        A published month offers only "Regenerate from…" while its working
        copy is edited: the official Calls before the chosen boundary are
        protected, and there is no whole-month regeneration after publishing.
      */}
      {rota.published && rota.editing && !viewed && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2 shadow-[var(--shadow-card)]">
          <Button variant="secondary" onClick={() => setRegenerateOpen(true)} disabled={generating || busyElsewhere} data-testid="regenerate" icon={<RotateCcw />}>
            {t('rota.regenerate')}
          </Button>
          <Button variant="ghost" onClick={rota.undo} disabled={!rota.canUndo || generating} data-testid="undo" icon={<Undo2 className="rtl:-scale-x-100" />}>
            {t('rota.undo')}
          </Button>
          {generatingIndicator}
          {busyElsewhereNote(runningJob, month)}
        </div>
      )}

      <PublishControls record={record} month={month} rota={rota} viewingRevision={viewingRevision} onViewRevision={setViewingRevision} />

      {viewed && (
        <div role="note" className="rounded-md border border-surface-2 bg-surface-2/50 p-3 text-sm" data-testid="viewing-banner">
          {t('publish.history.viewing', { label: revisionLabel(viewed.number) })}{' '}
          <Button variant="secondary" onClick={() => setViewingRevision(null)} data-testid="viewing-back">
            {t('publish.history.back')}
          </Button>
        </div>
      )}

      {!viewed && !firstDraftIntro && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="rota-status">
          <span data-testid="status-counts" className="tabular rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium shadow-[var(--shadow-card)]">
            {validation?.empty.some(e => e.required !== undefined) ? t('staffing.status', { places: validation.empty.reduce((n, e) => n + (e.missing ?? 1), 0), cells: validation.empty.length, s: strictCount, f: softCount, h: hardCount }) : t('rota.status', { n: validation?.empty.reduce((n, e) => n + (e.missing ?? 1), 0) ?? 0, s: strictCount, f: softCount, h: hardCount })}
          </span>
          {rota.validating && <span className="text-xs text-muted">{t('rota.status.validating')}</span>}
          {/* While a generate runs, the last result's marker would be stale. */}
          {rota.generating === null && rota.lastResult?.status === 'optimal' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ok/12 px-3 py-1 text-xs font-semibold text-ok">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-ok" />
              {t('rota.status.optimal')}
            </span>
          )}
          {rota.generating === null && rota.lastResult?.status === 'time-limit' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-strict/12 px-3 py-1 text-xs font-semibold text-strict">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-strict" />
              {t('rota.status.timeLimit')}
            </span>
          )}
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

      {/* Share sits below the grid; keyboard users skip its cells to reach it. */}
      <a
        href="#rota-share"
        data-testid="skip-to-share"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('rota-share')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:self-start focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-accent"
      >
        {t('rota.skipToShare')}
      </a>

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

      <ShareButtons month={month} />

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

/** A short note naming the month the engine is busy with, as a link to it (plan 206y step 11). */
function busyElsewhereNote(running: ReturnType<typeof useRunningJob>, month: MonthKey) {
  if (!running || running.month === month) return null;
  return (
    <Link
      to={`/rota/${running.month}`}
      data-testid="generating-elsewhere"
      className="min-w-0 truncate rounded-lg px-2 py-1 text-xs font-medium text-muted underline decoration-dotted hover:bg-surface-2 hover:text-text"
    >
      {t('rota.generate.elsewhere', { month: monthTitle(running.month) })}
    </Link>
  );
}
