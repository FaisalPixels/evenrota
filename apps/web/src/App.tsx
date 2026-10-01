import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { t } from './i18n';
import { currentMonth } from './lib/month';
import { useAppStore } from './state/store';
import { downloadBackup } from './state/backup';
import { Badge, Button, Card, Select } from './ui';

/** The layout route: header with the app title, nav, department switcher and backup status, and the active page below it. */
export function App() {
  const month = currentMonth();
  const status = useAppStore((s) => s.status);
  const error = useAppStore((s) => s.error);
  const saveError = useAppStore((s) => s.saveError);
  const pendingSave = useAppStore((s) => s.pendingSave);
  const conflict = useAppStore((s) => s.conflict);
  const onSettings = useLocation().pathname.startsWith('/settings');
  const departments = useAppStore((s) => s.state.departments);
  const activeDepartmentId = useAppStore((s) => s.state.activeDepartmentId);
  const lastBackupAt = useAppStore((s) => s.state.lastBackupAt);
  const setActiveDepartment = useAppStore((s) => s.setActiveDepartment);

  const navItems = [
    { to: '/', label: t('nav.home'), end: true },
    { to: '/setup', label: t('nav.setup'), end: false },
    { to: `/inputs/${month}`, label: t('nav.inputs'), end: false },
    { to: `/rota/${month}`, label: t('nav.rota'), end: false },
    { to: `/fairness/${month}`, label: t('nav.fairness'), end: false },
    { to: `/compare/${month}`, label: t('nav.compare'), end: false },
    { to: '/settings', label: t('nav.settings'), end: false },
  ];

  const switcherOptions = [
    { value: '', label: t('header.noDepartment') },
    ...departments.map((r) => ({ value: r.department.id, label: r.department.name })),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-surface text-text">
      <header className="flex flex-wrap items-center gap-4 border-b border-surface-2 px-4 py-3">
        <h1 className="text-lg font-semibold">{t('app.title')}</h1>
        <nav className="flex flex-wrap gap-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `text-sm ${isActive ? 'font-semibold text-accent' : 'text-muted hover:text-text'}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="ms-auto flex flex-wrap items-center gap-3">
          <Select
            aria-label={t('header.switcherLabel')}
            options={switcherOptions}
            value={activeDepartmentId ?? ''}
            onChange={(e) => {
              if (e.target.value) setActiveDepartment(e.target.value);
            }}
          />
          <Link to="/" className="text-sm font-medium text-accent underline">
            {t('header.manage')}
          </Link>
          {status === 'ready' && (
            <span data-testid="save-status" className="text-xs text-muted" aria-live="polite">
              {pendingSave ? t('state.saving') : t('state.saved')}
            </span>
          )}
          {lastBackupAt ? (
            <span className="text-xs text-muted">{t('backup.last', { when: new Date(lastBackupAt).toLocaleString() })}</span>
          ) : (
            <Badge variant="strict">{t('backup.none')}</Badge>
          )}
        </div>
      </header>
      {saveError && (
        <p role="alert" className="border-b border-surface-2 bg-hard/10 px-4 py-2 text-sm text-hard">
          {saveError}
        </p>
      )}
      <main className="flex-1 p-4">
        {/*
          Another tab saved a newer version (review finding 3): this tab
          refuses to save, and nothing here can be edited until it reloads.
        */}
        {conflict && (
          <Card role="alert" className="flex flex-col items-start gap-3" data-testid="tab-conflict">
            <p className="text-sm">{t('state.otherTab')}</p>
            <p className="text-sm text-muted">{t('state.otherTab.keepCopy')}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => window.location.reload()}>{t('state.reload')}</Button>
              <Button variant="secondary" onClick={() => downloadBackup('manual')} data-testid="tab-conflict-backup">
                {t('state.otherTab.download')}
              </Button>
            </div>
          </Card>
        )}
        {!conflict && status === 'loading' && <p className="text-sm text-muted">{t('header.loading')}</p>}
        {!conflict && status === 'error' && (
          <div className="mb-4 flex flex-col items-start gap-2">
            <p role="alert" className="text-sm text-hard">
              {error}
            </p>
            {!onSettings && (
              <Link to="/settings" className="text-sm font-medium text-accent underline">
                {t('header.goToSettings')}
              </Link>
            )}
          </div>
        )}
        {/* Settings stays usable after a failed load, so the Scheduler can restore a backup. */}
        {!conflict && (status === 'ready' || (status === 'error' && onSettings)) && <Outlet />}
      </main>
    </div>
  );
}
