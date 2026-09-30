import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router';
import type { MonthKey } from '@rota/engine';
import { t } from '../i18n';
import { useActiveRecord } from '../state/store';

/**
 * The Fairness page behind /fairness/:month (spec §9). The screen itself is
 * a lazy chunk, following the app's pattern of keeping heavy surfaces out of
 * the initial bundle.
 */
const FairnessScreen = lazy(() => import('../features/fairness/FairnessScreen'));

export function FairnessPage() {
  const { month = '' } = useParams();
  const record = useActiveRecord();

  if (!record) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('page.fairness.title')}</h2>
        <p className="text-sm text-muted">{t('setup.noDepartment.description')}</p>
        <Link to="/" className="text-sm font-medium text-accent underline">
          {t('setup.noDepartment.goHome')}
        </Link>
      </div>
    );
  }

  return (
    <Suspense fallback={<p className="text-sm text-muted" data-testid="fairness-page-loading">{t('fairness.loading')}</p>}>
      <FairnessScreen month={month as MonthKey} />
    </Suspense>
  );
}
