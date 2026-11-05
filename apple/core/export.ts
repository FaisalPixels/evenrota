import { isISODate } from '@rota/engine';
import type { MonthKey } from '@rota/engine';
import type { AppState } from '../../apps/web/src/state/types';
import { buildExportModel, buildHtmlExportModel, modelFileName } from '../../apps/web/src/features/export/model';
import { buildCodesExportModel } from '../../apps/web/src/features/export/codesModel';
import { buildCodesHtmlPage, buildCodesPdfDefinition, buildCodesWorkbook } from '../../apps/web/src/features/export/codesRender';
import { buildHtmlPage } from '../../apps/web/src/features/export/html';
import { buildWorkbook } from '../../apps/web/src/features/export/excel';
import { buildPdfDefinition, loadPdfMake } from '../../apps/web/src/features/export/pdf';

export interface RotaExportRequest {
  state: AppState;
  departmentId: string;
  month: MonthKey;
  format: 'pdf' | 'xlsx' | 'html';
  layout: 'names' | 'codes';
  includePhones: boolean;
  now: string;
}

export interface RotaExportFile {
  name: string;
  contentType: string;
  base64: string;
  draft: boolean;
  revisionLabel?: string;
}

const MIME = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  html: 'text/html',
} as const;

function base64(bytes: Uint8Array): string {
  if (bytes.byteLength > 32 * 1024 * 1024) throw new Error('The export is too large to share on this device.');
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
  }
  return btoa(parts.join(''));
}

/** File bytes only: no browser download, filesystem write, or AppState mutation. */
export async function runRotaExport(payload: unknown): Promise<{ value: RotaExportFile; idsUsed: 0 }> {
  const request = payload as Partial<RotaExportRequest> | null;
  if (!request || !['pdf', 'xlsx', 'html'].includes(request.format ?? '') ||
      !['names', 'codes'].includes(request.layout ?? '') || typeof request.includePhones !== 'boolean') {
    throw new Error('Choose a valid export format and layout.');
  }
  if (typeof request.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(request.month) ||
      !isISODate(`${request.month}-01`)) throw new Error('Choose a valid Rota month.');
  if (typeof request.now !== 'string' || !Number.isFinite(Date.parse(request.now))) {
    throw new Error('The export requires a valid timestamp.');
  }
  const record = request.state?.departments?.find(item => item.department.id === request.departmentId);
  if (!record) throw new Error('The Department is no longer available.');
  const format = request.format as RotaExportRequest['format'];
  const layout = request.layout as RotaExportRequest['layout'];
  const model = buildExportModel(record, request.month);
  const codes = layout === 'codes' ? buildCodesExportModel(record, request.month, { generatedAt: request.now }) : null;
  let bytes: Uint8Array;
  switch (format) {
    case 'html': {
      const html = codes
        ? buildCodesHtmlPage(codes)
        : buildHtmlPage(buildHtmlExportModel(record, request.month, { includePhones: request.includePhones }), new Date(request.now));
      bytes = new TextEncoder().encode(html);
      break;
    }
    case 'xlsx': {
      const workbook = codes ? await buildCodesWorkbook(codes) : await buildWorkbook(model);
      bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
      break;
    }
    case 'pdf': {
      const definition = codes ? buildCodesPdfDefinition(codes) : buildPdfDefinition(model);
      const pdf = await loadPdfMake();
      bytes = new Uint8Array(await pdf.createPdf(definition).getBuffer());
      break;
    }
  }
  return {
    value: {
      name: modelFileName(model, format, layout),
      contentType: MIME[format],
      base64: base64(bytes),
      draft: model.draft,
      ...(model.revisionLabel ? { revisionLabel: model.revisionLabel } : {}),
    },
    idsUsed: 0,
  };
}
