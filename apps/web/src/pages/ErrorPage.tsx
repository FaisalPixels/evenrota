import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { House, RotateCcw, Settings, TriangleAlert } from 'lucide-react';
import { t } from '../i18n';
import { Button } from '../ui';
import { Logo } from '../components/Logo';

/**
 * Shown when a screen throws while rendering. Inside the app frame
 * (`inShell`) only the page area is replaced, so the sidebar and the save
 * status stay usable; at the root it is a standalone page. Either way the
 * Scheduler is told their data is safe and offered a way out, never the
 * framework's developer message.
 */
export function ErrorPage({ inShell = false }: { inShell?: boolean }) {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : String(error ?? '');

  const body = (
    <div role="alert" className="mx-auto flex max-w-lg flex-col items-center gap-4 rounded-2xl border border-line bg-surface p-8 text-center shadow-[var(--shadow-card)]">
      <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-2xl bg-hard/12 text-hard">
        <TriangleAlert className="h-6 w-6" />
      </span>
      <h2 className="font-display text-xl font-semibold tracking-tight">{t('design.error.title')}</h2>
      <p className="text-sm text-muted">{t('design.error.body')}</p>
      {message && (
        <p className="w-full rounded-lg bg-surface-2/70 px-3 py-2 text-start font-mono text-xs break-words text-muted" data-testid="error-message">
          {message}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => window.location.reload()} icon={<RotateCcw />}>
          {t('design.error.reload')}
        </Button>
        <Link to="/" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-sm font-medium hover:bg-surface-2">
          <House aria-hidden="true" className="h-4 w-4" />
          {t('design.error.home')}
        </Link>
        <Link to="/settings" className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text">
          <Settings aria-hidden="true" className="h-4 w-4" />
          {t('design.error.settings')}
        </Link>
      </div>
    </div>
  );

  if (inShell) return <div className="py-10">{body}</div>;
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-canvas p-6 text-text">
      <Logo className="h-10 w-10" />
      {body}
    </div>
  );
}

/** Any address the app does not have. */
export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center">
      <p className="font-display text-6xl font-semibold tracking-tight text-accent/70">404</p>
      <h2 className="font-display text-xl font-semibold tracking-tight">{t('design.notFound.title')}</h2>
      <p className="text-sm text-muted">{t('design.notFound.body')}</p>
      <Link to="/" className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-accent px-3.5 text-sm font-medium text-on-accent hover:bg-accent-strong">
        <House aria-hidden="true" className="h-4 w-4" />
        {t('design.error.home')}
      </Link>
    </div>
  );
}
