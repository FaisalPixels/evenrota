import { NavLink, Outlet } from 'react-router';
import { t } from './i18n';
import { currentMonth } from './lib/month';

/** The layout route: header with the app title and nav, and the active page below it. */
export function App() {
  const month = currentMonth();
  const navItems = [
    { to: '/', label: t('nav.home'), end: true },
    { to: '/setup', label: t('nav.setup'), end: false },
    { to: `/inputs/${month}`, label: t('nav.inputs'), end: false },
    { to: `/rota/${month}`, label: t('nav.rota'), end: false },
    { to: `/fairness/${month}`, label: t('nav.fairness'), end: false },
    { to: `/compare/${month}`, label: t('nav.compare'), end: false },
    { to: '/settings', label: t('nav.settings'), end: false },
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
      </header>
      <main className="flex-1 p-4">
        <Outlet />
      </main>
    </div>
  );
}
