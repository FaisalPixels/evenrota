import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router';
import type { MonthKey } from '@rota/engine';
import { t } from '../i18n';
import { isPublished } from '../state/selectors';
import { useActiveRecord } from '../state/store';

/**
 * The Rota page behind /rota/:month (spec §6). The editor itself is a lazy
 * chunk, following the app's pattern of keeping heavy surfaces out of the
 * initial bundle.
 */
const RotaScreen = lazy(() => import('../features/rota/RotaScreen'));

export function RotaPage() {
  const { month = '' } = useParams();
  const record = useActiveRecord();

  if (!record) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('page.rota.title')}</h2>
        <p className="text-sm text-muted">{t('setup.noDepartment.description')}</p>
        <Link to="/" className="inline-flex items-center text-sm font-medium text-accent underline pointer-coarse:min-h-11">
          {t('setup.noDepartment.goHome')}
        </Link>
      </div>
    );
  }

  // Comparison needs official Calls: the link appears for published and
  // imported months only.
  const comparable = isPublished(record.months[month as MonthKey]);

  return (
    <div className="flex flex-col gap-4">
      {comparable && (
        <div>
          <Link to={`/compare/${month}`} data-testid="compare-link" className="inline-flex items-center text-sm font-medium text-accent underline pointer-coarse:min-h-11">
            {t('compare.link')}
          </Link>
        </div>
      )}
      <Suspense fallback={<p className="text-sm text-muted" data-testid="rota-loading">{t('rota.loading')}</p>}>
        <RotaScreen month={month as MonthKey} />
      </Suspense>
    </div>
  );
}
