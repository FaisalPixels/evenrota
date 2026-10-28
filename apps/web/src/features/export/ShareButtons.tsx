import { useState } from 'react';
import type { MonthKey } from '@rota/engine';
import { t } from '../../i18n';
import { FileDown, FileSpreadsheet, Share2 } from 'lucide-react';
import { Button, Card, Select } from '../../ui';
import { useActiveRecord } from '../../state/store';
import { buildExportModel, buildHtmlExportModel } from './model';
import { exportPdf } from './pdf';
import { exportExcel } from './excel';
import { exportHtml } from './html';
import {buildCodesExportModel} from './codesModel';
import {exportCodesExcel,exportCodesHtml,exportCodesPdf} from './codesRender';

/**
 * The Rota page's Share section (plan 012): the PDF and the Excel file are
 * always phone-free; the page file follows the single HTML phone toggle in
 * Settings. An unpublished month exports visibly marked as a Draft.
 */
export function ShareButtons({ month }: { month: MonthKey }) {
  const record = useActiveRecord();
  const [layout, setLayout] = useState<'names'|'codes'>('names');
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
    <Card id="rota-share" tabIndex={-1} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-testid="share">
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="text-sm font-semibold">{t('export.heading')}</h3>
        {!published && (
          <p className="text-xs text-muted" data-testid="share-draft-note">
            {t('export.draftNote')}
          </p>
        )}
      </div>
      <Select label={t('export.layout')} value={layout} onChange={e=>setLayout(e.target.value as 'names'|'codes')} options={[{value:'names',label:t('export.layout.names')},{value:'codes',label:t('export.layout.codes')}]} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          icon={<FileDown />}
          data-testid="export-pdf"
          onClick={() => void run(() => layout === 'codes' ? exportCodesPdf(buildCodesExportModel(record,month,{generatedAt:new Date().toISOString()})) : exportPdf(buildExportModel(record, month)))}
        >
          {t('export.pdf')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={<FileSpreadsheet />}
          data-testid="export-excel"
          onClick={() => void run(() => layout === 'codes' ? exportCodesExcel(buildCodesExportModel(record,month,{generatedAt:new Date().toISOString()})) : exportExcel(buildExportModel(record, month)))}
        >
          {t('export.excel')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={<Share2 />}
          data-testid="export-html"
          onClick={() => void run(() => layout === 'codes' ? exportCodesHtml(buildCodesExportModel(record,month,{generatedAt:new Date().toISOString()})) : exportHtml(buildHtmlExportModel(record, month, { includePhones: record.exportLayout.includePhonesInHtml })))}
        >
          {t('export.html')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="w-full text-sm text-hard" data-testid="share-error">
          {error}
        </p>
      )}
    </Card>
  );
}
