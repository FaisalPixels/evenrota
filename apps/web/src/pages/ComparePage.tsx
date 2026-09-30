import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router';
import type { MonthKey } from '@rota/engine';
import { t } from '../i18n';
import { useActiveRecord } from '../state/store';

/**
 * The Compare page behind /compare/:month (spec §8). The screen itself is a
 * lazy chunk, following the app's pattern of keeping heavy surfaces out of
 * the initial bundle.
 */
const CompareScreen = lazy(() => import('../features/compare/CompareScreen'));

export function ComparePage() {
  const { month = '' } = useParams();
  const record = useActiveRecord();

  if (!record) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('page.compare.title')}</h2>
        <p className="text-sm text-muted">{t('setup.noDepartment.description')}</p>
        <Link to="/" className="text-sm font-medium text-accent underline">
          {t('setup.noDepartment.goHome')}
        </Link>
      </div>
    );
  }

  // Keyed by department and month: an engine result and every other piece of
  // per-month state belong to the month they were made for, so a route change
  // starts a fresh screen instead of carrying them into another month.
  return (
    <Suspense fallback={<p className="text-sm text-muted" data-testid="compare-page-loading">{t('compare.loading')}</p>}>
      <CompareScreen key={`${record.department.id}|${month}`} month={month as MonthKey} />
    </Suspense>
  );
}
