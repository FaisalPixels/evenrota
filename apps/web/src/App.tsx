import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { CalendarDays, ChevronRight, ClipboardList, GitCompareArrows, House, Phone, Scale, Settings, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { t } from './i18n';
import { currentMonth } from './lib/month';
import { useAppStore } from './state/store';
import { downloadBackup } from './state/backup';
import { Button } from './ui';
import { Logo } from './components/Logo';

/**
 * The layout route. One responsive frame: on wide screens a calm sidebar
 * (brand, department switcher, navigation, save and backup status); on
 * narrow screens the same elements become a top bar. Rendering one DOM for
 * both keeps every landmark, label and test id unique.
 */
/** The monthly sections, whose second path segment is the month being viewed. */
const MONTH_PATH = /^\/(?:inputs|rota|fairness|compare)\/(\d{4}-(?:0[1-9]|1[0-2]))(?:\/|$)/;

export function App() {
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

  // The monthly links follow the month being viewed, so moving from the Rota
  // for April to Fairness shows April's Fairness, not this calendar month's.
  const pathname = useLocation().pathname;
  // Only a real month is remembered: a stale "/rota/2026-13" must not trap
  // every monthly link on the error page. The ref is written after commit,
  // never during a render React may throw away.
  const lastMonth = useRef(currentMonth());
  const viewedMonth = MONTH_PATH.exec(pathname)?.[1];
  const month = viewedMonth ?? lastMonth.current;
  useEffect(() => {
    if (viewedMonth) lastMonth.current = viewedMonth;
  }, [viewedMonth]);

  const navItems: { to: string; label: string; end: boolean; icon: ReactNode }[] = [
    { to: '/', label: t('nav.home'), end: true, icon: <House /> },
    { to: '/setup', label: t('nav.setup'), end: false, icon: <SlidersHorizontal /> },
    { to: `/inputs/${month}`, label: t('nav.inputs'), end: false, icon: <ClipboardList /> },
    { to: `/rota/${month}`, label: t('nav.rota'), end: false, icon: <CalendarDays /> },
    { to: `/fairness/${month}`, label: t('nav.fairness'), end: false, icon: <Scale /> },
    { to: `/compare/${month}`, label: t('nav.compare'), end: false, icon: <GitCompareArrows /> },
    { to: '/extensions', label: t('nav.extensions'), end: false, icon: <Phone /> },
    { to: '/settings', label: t('nav.settings'), end: false, icon: <Settings /> },
  ];

  // Section links match on their first path segment, so /rota/2026-05 keeps "Rota" lit.
  const isActive = (to: string, end: boolean) => {
    if (end) return pathname === to;
    const section = to.split('/')[1];
    return pathname.split('/')[1] === section;
  };

  // On narrow screens the navigation scrolls sideways: keep the current
  // section in view instead of leaving it hidden past the edge.
  const navRef = useRef<HTMLElement>(null);
  const [showNavHint, setShowNavHint] = useState(false);
  useEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current || nav.scrollWidth <= nav.clientWidth) return;
    const navBox = nav.getBoundingClientRect();
    const box = current.getBoundingClientRect();
    if (box.left >= navBox.left && box.right <= navBox.right) return;
    nav.scrollBy({ left: box.left + box.width / 2 - (navBox.left + navBox.width / 2) });
  }, [pathname]);

  // The hint reflects actual remaining overflow in either text direction;
  // modern RTL scrollLeft is zero at the inline start and negative at the end.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => setShowNavHint(nav.scrollWidth - nav.clientWidth - Math.abs(nav.scrollLeft) > 8);
    measure();
    nav.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(nav);
    if (nav.firstElementChild) observer?.observe(nav.firstElementChild);
    return () => {
      nav.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, []);

  return (
    <div className="min-h-screen bg-canvas text-text lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <header
        data-print="hide"
        className="z-30 flex flex-col gap-2 bg-sidebar px-4 py-2 text-sidebar-text lg:sticky lg:top-0 lg:h-screen lg:gap-6 lg:px-4 lg:py-6"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:contents">
          <div className="flex shrink-0 items-center gap-3 lg:px-2">
            <Logo className="h-8 w-8 shrink-0" onDark />
            <div className="flex min-w-0 flex-col leading-tight">
              <h1 className="font-display text-lg font-semibold tracking-tight text-white">{t('app.title')}</h1>
              <span className="hidden text-xs text-sidebar-muted lg:block">{t('app.tagline')}</span>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 basis-44 flex-col gap-1.5 lg:flex-none lg:basis-auto lg:px-2">
            <span className="hidden text-[11px] font-semibold tracking-[0.08em] text-sidebar-muted uppercase lg:block">
              {t('nav.department')}
            </span>
            <div className="flex items-center gap-2">
              <select
                aria-label={t('header.switcherLabel')}
                value={activeDepartmentId ?? ''}
                onChange={(e) => {
                  if (e.target.value) setActiveDepartment(e.target.value);
                }}
                className="h-9 pointer-coarse:h-11 min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-white/8 px-2.5 text-sm text-white hover:bg-white/12 focus:border-white/30 focus:outline-none [&>option]:text-black"
              >
                <option value="">{t('header.noDepartment')}</option>
                {departments.map((r) => (
                  <option key={r.department.id} value={r.department.id}>
                    {r.department.name}
                  </option>
                ))}
              </select>
              <Link to="/" className="inline-flex shrink-0 items-center rounded-md px-1.5 py-1 pointer-coarse:min-h-11 text-xs font-medium text-sidebar-muted underline-offset-2 hover:text-white hover:underline">
                {t('header.manage')}
              </Link>
            </div>
          </div>
        </div>

        <div className="relative lg:contents">
          <nav ref={navRef} aria-label={t('nav.main')} className="-mx-1 overflow-x-auto [scrollbar-width:none] lg:mx-0 lg:overflow-visible">
            <ul className="flex gap-1 pe-6 lg:flex-col lg:pe-0">
            {navItems.map((item) => {
              const active = isActive(item.to, item.end);
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    aria-current={active ? 'page' : undefined}
                    className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm pointer-coarse:min-h-11 whitespace-nowrap transition-colors [&_svg]:h-[18px] [&_svg]:w-[18px] ${
                      active
                        ? 'bg-white/12 font-semibold text-white'
                        : 'text-sidebar-text/80 hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    <span aria-hidden="true" className={active ? 'text-sidebar-accent' : 'text-sidebar-muted group-hover:text-sidebar-text'}>
                      {item.icon}
                    </span>
                    {item.label}
                  </NavLink>
                </li>
              );
            })}
            </ul>
          </nav>
          {showNavHint && (
            <span
              aria-hidden="true"
              data-testid="mobile-nav-hint"
              className="pointer-events-none absolute inset-y-0 end-0 flex w-6 items-center justify-center bg-sidebar text-sidebar-muted lg:hidden"
            >
              <ChevronRight className="h-4 w-4 rtl:-scale-x-100" />
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs lg:mt-auto lg:flex-col lg:items-start lg:gap-2 lg:rounded-xl lg:border lg:border-white/8 lg:bg-white/4 lg:p-3">
          <SaveStatus status={status} pendingSave={pendingSave} />
          {lastBackupAt ? (
            <span className="text-sidebar-muted">{t('backup.last', { when: new Date(lastBackupAt).toLocaleString() })}</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-sidebar-warn">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-sidebar-warn" />
              {t('backup.none')}
            </span>
          )}
          <span className="hidden text-sidebar-muted lg:inline">{t('status.local')}</span>
        </div>
      </header>
      <div className="flex min-w-0 flex-col">
        {saveError && (
          <p role="alert" className="border-b border-hard/20 bg-hard/10 px-6 py-2.5 text-sm font-medium text-hard">
            {saveError}
          </p>
        )}
        <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
          {/*
            Another tab saved a newer version (review finding 3): this tab
            refuses to save, and nothing here can be edited until it reloads.
          */}
          {conflict && (
            <div
              role="alert"
              data-testid="tab-conflict"
              className="mx-auto flex max-w-xl flex-col items-start gap-3 rounded-2xl border border-strict/30 bg-surface p-6 shadow-[var(--shadow-card)]"
            >
              <p className="text-sm font-semibold">{t('state.otherTab')}</p>
              <p className="text-sm text-muted">{t('state.otherTab.keepCopy')}</p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => window.location.reload()}>{t('state.reload')}</Button>
                <Button variant="secondary" onClick={() => downloadBackup('manual')} data-testid="tab-conflict-backup">
                  {t('state.otherTab.download')}
                </Button>
              </div>
            </div>
          )}
          {!conflict && status === 'loading' && <p className="text-sm text-muted">{t('header.loading')}</p>}
          {!conflict && status === 'error' && (
            <div className="mb-4 flex flex-col items-start gap-2 rounded-xl border border-hard/20 bg-hard/8 p-4">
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
          {!conflict && (status === 'ready' || (status === 'error' && onSettings)) && (
            <div className="animate-rise">
              <Outlet />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

/** "Saving…" / "All changes saved", with a coloured dot. */
function SaveStatus({ status, pendingSave }: { status: string; pendingSave: boolean }) {
  if (status !== 'ready') return null;
  return (
    <span data-testid="save-status" aria-live="polite" className="inline-flex items-center gap-1.5 text-xs text-sidebar-text">
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${pendingSave ? 'bg-sidebar-warn' : 'bg-sidebar-accent'}`} />
      {pendingSave ? t('state.saving') : t('state.saved')}
    </span>
  );
}
