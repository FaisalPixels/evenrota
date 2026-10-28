import { Link } from 'react-router';
import type { MonthKey } from '@rota/engine';
import { t } from '../i18n';
import type { DepartmentRecord } from '../state/types';
import { openingBalanceState } from '../features/setup/openingBalance';
import { monthTitle } from '../features/inputs/months';

/**
 * The Rota page's Opening Balance banner (plan 006): shows the skipped or
 * missing warning when the month being viewed is the department's first
 * scheduled month and the balance is not resolved. Plan 010 places it.
 */
export function OpeningBalanceBanner({ record, month }: { record: DepartmentRecord; month: string }) {
  const state = openingBalanceState(record);
  if (state === 'ok' || month !== record.firstMonth) return null;
  return (
    <div
      role="note"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-strict/30 bg-strict/10 px-4 py-3 text-sm text-text"
    >
      <span>{t(state === 'skipped' ? 'opening.banner.skipped' : 'opening.banner.missing', { month: monthTitle(month as MonthKey) })}</span>
      <Link to="/setup?step=opening" className="inline-flex items-center font-medium text-accent underline pointer-coarse:min-h-11">
        {t('opening.banner.fix')}
      </Link>
    </div>
  );
}
