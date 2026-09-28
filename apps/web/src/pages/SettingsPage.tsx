import { Link } from 'react-router';
import { t } from '../i18n';
import { EmptyState } from '../ui';

export function SettingsPage() {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('page.settings.title')}</h2>
      <EmptyState
        title={t('emptyState.comingSoon.title')}
        description={t('emptyState.comingSoon.description')}
        action={
          <Link to="/settings/diagnostics" className="text-sm font-medium text-accent underline">
            {t('settings.diagnosticsLink')}
          </Link>
        }
      />
    </div>
  );
}
