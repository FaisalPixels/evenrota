import { t } from '../i18n';
import { EmptyState } from '../ui';

export function DiagnosticsPage() {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('page.diagnostics.title')}</h2>
      <EmptyState title={t('emptyState.comingSoon.title')} description={t('emptyState.comingSoon.description')} />
    </div>
  );
}
