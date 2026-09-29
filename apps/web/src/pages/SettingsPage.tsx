import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { Link } from 'react-router';
import { t } from '../i18n';
import { downloadBackup, parseBackup } from '../state/backup';
import { ImportRotaLink } from '../features/import-rota/ImportRotaLink';
import { useAppStore } from '../state/store';
import type { AppState } from '../state/types';
import { Button, Card, Dialog, Field } from '../ui';

interface PendingRestore {
  state: AppState;
  /** The backup file's own export time, from its envelope — not `state.lastBackupAt`. */
  exportedAt: string | null;
}

export function SettingsPage() {
  const replaceState = useAppStore((s) => s.replaceState);
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  async function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const state = parseBackup(text);
      let exportedAt: string | null = null;
      const envelope = JSON.parse(text) as { exportedAt?: unknown };
      if (typeof envelope.exportedAt === 'string') exportedAt = envelope.exportedAt;
      setPending({ state, exportedAt });
      setRestoreError(null);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : String(err));
    }
  }

  function confirmRestore() {
    if (!pending) return;
    replaceState(pending.state);
    setPending(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-xl font-semibold">{t('page.settings.title')}</h2>

      <Card className="flex flex-col gap-4">
        <h3 className="text-lg font-medium">{t('settings.backup.heading')}</h3>
        <div>
          <Button onClick={() => downloadBackup('manual')}>{t('settings.download.button')}</Button>
        </div>
        <div className="flex flex-col gap-2">
          <Field label={t('settings.restore.fileLabel')} type="file" accept="application/json" onChange={(e) => void onFileChange(e)} />
          {restoreError && <p className="text-sm text-hard">{t('settings.restore.error', { message: restoreError })}</p>}
        </div>
      </Card>

      <div className="flex flex-col gap-2">
        <ImportRotaLink />
        <Link to="/setup?step=opening" className="text-sm font-medium text-accent underline">
          {t('opening.settingsLink')}
        </Link>
        <Link to="/settings/diagnostics" className="text-sm font-medium text-accent underline">
          {t('settings.diagnosticsLink')}
        </Link>
      </div>

      <Dialog open={!!pending} onClose={() => setPending(null)}>
        {pending && (
          <div className="flex w-96 flex-col gap-3">
            <h3 className="text-lg font-medium">{t('settings.restore.confirmTitle')}</h3>
            <p className="text-sm text-muted">
              {t('settings.restore.summary', {
                count: pending.state.departments.length,
                when: pending.exportedAt ? new Date(pending.exportedAt).toLocaleString() : t('settings.restore.unknownTime'),
              })}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPending(null)}>
                {t('settings.restore.cancel')}
              </Button>
              <Button variant="danger" onClick={confirmRestore}>
                {t('settings.restore.confirm')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
