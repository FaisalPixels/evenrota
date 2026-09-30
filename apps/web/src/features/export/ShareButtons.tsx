import { useState } from 'react';
import type { MonthKey } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Card } from '../../ui';
import { useActiveRecord } from '../../state/store';
import { buildExportModel, buildHtmlExportModel } from './model';
import { exportPdf } from './pdf';
import { exportExcel } from './excel';
import { exportHtml } from './html';

/**
 * The Rota page's Share section (plan 012): the PDF and the Excel file are
 * always phone-free; the page file follows the single HTML phone toggle in
 * Settings. An unpublished month exports visibly marked as a Draft.
 */
export function ShareButtons({ month }: { month: MonthKey }) {
  const record = useActiveRecord();
  const [error, setError] = useState<string | null>(null);
  if (!record) return null;
  const published = (record.months[month]?.revisions.length ?? 0) > 0;

  async function run(action: () => Promise<void>): Promise<void> {
    try {
      setError(null);
      await action();
    } catch (err) {
      setError(t('export.error', { message: err instanceof Error ? err.message : String(err) }));
    }
  }

  return (
    <Card className="flex flex-col gap-2" data-testid="share">
      <h3 className="text-lg font-medium">{t('export.heading')}</h3>
      {!published && (
        <p className="text-sm text-muted" data-testid="share-draft-note">
          {t('export.draftNote')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          data-testid="export-pdf"
          onClick={() => void run(() => exportPdf(buildExportModel(record, month)))}
        >
          {t('export.pdf')}
        </Button>
        <Button
          variant="secondary"
          data-testid="export-excel"
          onClick={() => void run(() => exportExcel(buildExportModel(record, month)))}
        >
          {t('export.excel')}
        </Button>
        <Button
          variant="secondary"
          data-testid="export-html"
          onClick={() => void run(() => exportHtml(buildHtmlExportModel(record, month, { includePhones: record.exportLayout.includePhonesInHtml })))}
        >
          {t('export.html')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-hard" data-testid="share-error">
          {error}
        </p>
      )}
    </Card>
  );
}
