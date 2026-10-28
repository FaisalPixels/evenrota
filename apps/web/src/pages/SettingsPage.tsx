import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { Link } from 'react-router';
import { t } from '../i18n';
import { downloadBackup, parseBackup } from '../state/backup';
import { ImportRotaLink } from '../features/import-rota/ImportRotaLink';
import { useActiveRecord, useAppStore } from '../state/store';
import type { AppState, ExportLayout } from '../state/types';
import { Button, Card, Dialog, Field } from '../ui';
import { Checkbox } from '../features/setup/WeekdayPicker';

interface PendingRestore {
  state: AppState;
  /** The backup file's own export time, from its envelope — not `state.lastBackupAt`. */
  exportedAt: string | null;
}

/**
 * The department's export layout (plan 012): heading lines, the signature
 * blocks, and the single HTML phone toggle — the only toggle that exists,
 * after schema v2 removed the PDF one.
 */
function ExportLayoutCard() {
  const record = useActiveRecord();
  const updateRecord = useAppStore((s) => s.updateRecord);
  if (!record) return null;
  const layout = record.exportLayout;
  const patch = (change: Partial<ExportLayout>): void => {
    updateRecord(record.department.id, (r) => ({ ...r, exportLayout: { ...r.exportLayout, ...change } }));
  };
  const moveSignature = (index: number, delta: -1 | 1): void => {
    const signatures = [...layout.signatures];
    const [moved] = signatures.splice(index, 1);
    signatures.splice(index + delta, 0, moved!);
    patch({ signatures });
  };
  return (
    <Card className="flex flex-col gap-3" data-testid="export-layout">
      <h3 className="text-lg font-medium">{t('settings.export.heading')}</h3>
      <div className="flex flex-wrap gap-3">
        <Field label={t('settings.export.organisation')} value={layout.organisation} data-testid="export-organisation" onChange={(e) => patch({ organisation: e.target.value })} />
        <Field label={t('settings.export.title')} value={layout.title} data-testid="export-title" onChange={(e) => patch({ title: e.target.value })} />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-text">{t('settings.export.signatures')}</p>
        {layout.signatures.map((signature, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2" data-testid={`signature-${index}`}>
            <Field label={t('settings.export.signatureName')} value={signature.name} data-testid={`signature-name-${index}`} onChange={(e) => patch({ signatures: layout.signatures.map((s, i) => (i === index ? { ...s, name: e.target.value } : s)) })} />
            <Field label={t('settings.export.signatureTitle')} value={signature.title} data-testid={`signature-title-${index}`} onChange={(e) => patch({ signatures: layout.signatures.map((s, i) => (i === index ? { ...s, title: e.target.value } : s)) })} />
            <Button variant="secondary" data-testid={`signature-up-${index}`} disabled={index === 0} aria-label={t('settings.export.moveUp')} onClick={() => moveSignature(index, -1)}>
              ↑
            </Button>
            <Button variant="secondary" data-testid={`signature-down-${index}`} disabled={index === layout.signatures.length - 1} aria-label={t('settings.export.moveDown')} onClick={() => moveSignature(index, 1)}>
              ↓
            </Button>
            <Button
              variant="danger"
              data-testid={`signature-remove-${index}`}
              onClick={() => patch({ signatures: layout.signatures.filter((_, i) => i !== index) })}
            >
              {t('settings.export.remove')}
            </Button>
          </div>
        ))}
        <div>
          <Button variant="secondary" data-testid="signature-add" onClick={() => patch({ signatures: [...layout.signatures, { name: '', title: '' }] })}>
            {t('settings.export.addSignature')}
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <span data-testid="export-phones">
          <Checkbox label={t('settings.export.phones')} checked={layout.includePhonesInHtml} onChange={(on) => patch({ includePhonesInHtml: on })} />
        </span>
        <p className="text-xs text-muted">{t('settings.export.phonesWarning')}</p>
      </div>
    </Card>
  );
}

export function SettingsPage() {
  const replaceState = useAppStore((s) => s.replaceState);
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [downloadFailed, setDownloadFailed] = useState(false);

  /** downloadBackup refuses (false) before the data has loaded, and the browser can throw while creating the file: either way, say so. */
  function downloadNow() {
    let produced = false;
    try {
      produced = downloadBackup('manual');
    } catch {
      produced = false;
    }
    setDownloadFailed(!produced);
  }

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
          <Button onClick={downloadNow}>{t('settings.download.button')}</Button>
        </div>
        {downloadFailed && (
          <p role="alert" className="text-sm text-hard">
            {t('settings.download.failed')}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <Field label={t('settings.restore.fileLabel')} type="file" accept="application/json" onChange={(e) => void onFileChange(e)} />
          {restoreError && <p className="text-sm text-hard">{t('settings.restore.error', { message: restoreError })}</p>}
        </div>
      </Card>

      <ExportLayoutCard />

      <div className="flex flex-col gap-2">
        <ImportRotaLink />
        <Link to="/setup?step=opening" className="inline-flex items-center text-sm font-medium text-accent underline pointer-coarse:min-h-11">
          {t('opening.settingsLink')}
        </Link>
        <Link to="/settings/diagnostics" className="inline-flex items-center text-sm font-medium text-accent underline pointer-coarse:min-h-11">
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
