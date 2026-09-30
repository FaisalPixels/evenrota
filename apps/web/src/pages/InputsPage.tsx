import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import { t } from '../i18n';
import { useActiveRecord } from '../state/store';

/**
 * The monthly inputs screen (spec §4). The five-tab screen itself is a lazy
 * chunk: it is by far the heaviest main-navigation surface and the app's
 * established pattern keeps heavy surfaces out of the initial bundle.
 */
const InputsScreen = lazy(() => import('../features/inputs/InputsScreen'));

export function InputsPage() {
  const record = useActiveRecord();

  if (!record) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('page.inputs.title')}</h2>
        <p className="text-sm text-muted">{t('setup.noDepartment.description')}</p>
        <Link to="/" className="text-sm font-medium text-accent underline">
          {t('setup.noDepartment.goHome')}
        </Link>
      </div>
    );
  }

  return (
    <Suspense fallback={<p className="text-sm text-muted" data-testid="inputs-loading">{t('inputs.loading')}</p>}>
      <InputsScreen />
    </Suspense>
  );
}
