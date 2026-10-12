import type { EmptySlot, RuleBreak, ValidationResult } from '@rota/engine';
import { t } from '../../i18n';
import { Badge } from '../../ui';
import type { SelectedCell } from './RotaGrid';

interface BreaksPanelProps {
  /** The live ValidationResult; null while nothing has been checked yet. */
  validation: ValidationResult | null;
  onSelect: (cell: SelectedCell) => void;
}

function byCostDescending(a: RuleBreak, b: RuleBreak): number {
  return b.cost - a.cost;
}

/**
 * Every break and every empty Slot in one list: Strict first (cost
 * descending), then empty Slots, then Hard, then Soft (collapsed by
 * default). Clicking an entry selects the cell it is about — aggregate
 * breaks (which carry no doctorId and may carry no candidates) stay
 * clickable through their dates and Slots.
 */
export function BreaksPanel({ validation, onSelect }: BreaksPanelProps) {
  const breaks = validation?.breaks ?? [];
  const empty = validation?.empty ?? [];
  const strict = breaks.filter((b) => b.strength === 'strict').sort(byCostDescending);
  const hard = breaks.filter((b) => b.strength === 'hard');
  const soft = breaks.filter((b) => b.strength === 'soft');

  if (breaks.length === 0 && empty.length === 0) {
    return (
      <section data-testid="breaks-panel" className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-muted">
        {validation === null ? t('rota.status.validating') : t('rota.breaks.none')}
      </section>
    );
  }

  const breakButton = (b: RuleBreak) => (
    <button
      key={`${b.ruleId}-${b.dates.join(',')}-${b.slotIds.join(',')}-${b.message}`}
      type="button"
      onClick={() => onSelect({ date: b.dates[0]!, slotId: b.slotIds[0]! })}
      className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-start text-sm transition-colors hover:bg-surface-2"
    >
      <span className="text-xs font-semibold text-text">{t(b.strength === 'hard' ? 'rota.breaks.group.hard' : b.strength === 'strict' ? 'rota.breaks.group.strict' : 'rota.breaks.group.soft')}</span>
      <span className="min-w-0">{b.message}</span>
    </button>
  );

  const emptyButton = (e: EmptySlot) => (
    <button
      key={`${e.date}-${e.slotId}`}
      type="button"
      onClick={() => onSelect({ date: e.date, slotId: e.slotId })}
      className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-start text-sm transition-colors hover:bg-surface-2"
    >
      <Badge variant="hard">{t('rota.cell.empty')}</Badge>
      <span className="min-w-0">{e.message}</span>
    </button>
  );

  return (
    <section data-testid="breaks-panel" className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
      <h3 className="text-sm font-semibold">{t('rota.breaks.title')}</h3>
      {strict.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <h4 className="text-[11px] font-semibold tracking-wide text-muted uppercase">{t('rota.breaks.group.strict')}</h4>
          {strict.map(breakButton)}
        </div>
      )}
      {empty.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <h4 className="text-[11px] font-semibold tracking-wide text-muted uppercase">{empty.some(e => e.required !== undefined) ? t('staffing.missing', { places: empty.reduce((n, e) => n + (e.missing ?? 1), 0), cells: empty.length }) : t('rota.breaks.group.empty')}</h4>
          {empty.map(emptyButton)}
        </div>
      )}
      {hard.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <h4 className="text-[11px] font-semibold tracking-wide text-muted uppercase">{t('rota.breaks.group.hard')}</h4>
          {hard.map(breakButton)}
        </div>
      )}
      {soft.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[11px] font-semibold tracking-wide text-muted uppercase">
            {t('rota.breaks.group.soft')} ({soft.length})
          </summary>
          <div className="mt-1 flex flex-col gap-0.5">{soft.map(breakButton)}</div>
        </details>
      )}
    </section>
  );
}
