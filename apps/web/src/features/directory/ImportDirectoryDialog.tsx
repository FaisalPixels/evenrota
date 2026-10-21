import { useState } from 'react';
import { t } from '../../i18n';
import { localDate } from '../../lib/month';
import { Button, Dialog, Select } from '../../ui';
import { readPastedText, readTableFile, type Grid } from '../../import/table';
import { asciiDigits } from '../../import/names';
import { detectDirectoryColumnsInGrid, type DetectedDirectoryColumns } from '../../import/directory/detect';
import { buildDirectoryRows, type DirectoryImportRow } from '../../import/directory/rows';
import { applyDirectoryImport } from './ops';
import type { DirectoryOpDeps } from './ops';
import { CONTACT_TYPES } from './types';
import type { ContactType, HospitalRecord } from './types';
import { useAppStore } from '../../state/store';

type Stage = 'source' | 'columns' | 'review';

const deps: DirectoryOpDeps = { newId: () => crypto.randomUUID(), today: () => localDate() };

/**
 * The three-stage directory import (plan 230b): choose a source, confirm
 * the detected column pairs, review rows, then one updateHospital() writes
 * entries through applyDirectoryImport — hospitals only, never staff.
 * Nothing is saved before Confirm.
 */
export function ImportDirectoryDialog({ hospital, onClose }: { hospital: HospitalRecord; onClose(): void }) {
  const updateHospital = useAppStore((s) => s.updateHospital);
  const [stage, setStage] = useState<Stage>('source');
  const [pasteText, setPasteText] = useState('');
  const [sheets, setSheets] = useState<{ grid: Grid; sheetName?: string }[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [columns, setColumns] = useState<DetectedDirectoryColumns>({ pairs: [], headerRow: true });
  const [headerRow, setHeaderRow] = useState(true);
  const [rows, setRows] = useState<DirectoryImportRow[]>([]);
  const [markerSkips, setMarkerSkips] = useState(0);
  const [addedCount, setAddedCount] = useState<number | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  // The grid the column mapping was detected for: Back then Continue on the
  // same sheet keeps the user's mapping instead of re-detecting it.
  const [detectedFor, setDetectedFor] = useState<Grid | null>(null);

  const grid = sheets.length > 0 ? sheets[Math.min(sheetIndex, sheets.length - 1)]!.grid : [];

  async function loadPasted() {
    const grid_ = await readPastedText(pasteText);
    setSheets([{ grid: grid_ }]);
    setFileName(null);
    setSheetIndex(0);
    prepareColumns(grid_);
  }

  async function loadFile(file: File) {
    try {
      const parsed = await readTableFile(file);
      setSheets(parsed);
      setFileName(file.name);
      setSheetIndex(0);
      setPasteText('');
      prepareColumns(parsed[0]?.grid ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  function prepareColumns(grid_: Grid) {
    const detected = detectDirectoryColumnsInGrid(grid_);
    setDetectedFor(grid_);
    setColumns(detected);
    setHeaderRow(detected.headerRow);
    setError(null);
  }

  function toReview() {
    const extraction = buildDirectoryRows(grid, { ...columns, headerRow }, hospital.entries);
    setRows(extraction.rows);
    setMarkerSkips(extraction.markerSkips);
    setReviewError(null);
    setStage('review');
  }

  function patchRow(index: number, change: Partial<DirectoryImportRow>) {
    setRows((list) => list.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  function includedRows(): DirectoryImportRow[] {
    return rows.filter((row) => row.include);
  }

  function rowIsInvalid(row: DirectoryImportRow): boolean {
    // Arabic digits fold before the check: ٠١٢٣ is a perfectly diallable row.
    return row.include && (row.service.trim() === '' || !/\d/.test(asciiDigits(row.number)));
  }

  function confirm() {
    if (rows.some(rowIsInvalid)) {
      setReviewError(t('dirImport.rowInvalid'));
      return;
    }
    const included = includedRows();
    updateHospital(hospital.id, (h) => applyDirectoryImport(h, rows, deps));
    setAddedCount(included.length);
  }

  /** The post-import summary, with the singular spelled out. */
  const doneText = () => (addedCount === 1 ? t('dirImport.done.one') : t('dirImport.done', { n: addedCount ?? 0 }));

  const columnCount = Math.max(1, ...grid.slice(0, 20).map((row) => row.length));
  const columnOptions = [
    { value: '', label: t('dirImport.column.none') },
    ...Array.from({ length: columnCount }, (_, i) => ({ value: String(i), label: t('dirImport.column.n', { n: i + 1 }) })),
  ];
  const columnSelect = (label: string, value: number | undefined, onChange: (column: number | undefined) => void) => (
    <Select label={label} value={value === undefined ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} options={columnOptions} />
  );

  return (
    <Dialog open onClose={onClose}>
      <div className="flex max-h-[80vh] w-[46rem] max-w-[calc(100vw-4rem)] flex-col gap-3 overflow-y-auto">
        <h3 className="text-lg font-medium">{t('dirImport.heading')}</h3>

        {addedCount !== null ? (
          <>
            <p role="status" className="text-sm">{doneText()}</p>
            <div className="flex justify-end">
              <Button onClick={onClose}>{t('dirImport.close')}</Button>
            </div>
          </>
        ) : stage === 'source' ? (
          <>
            <label className="flex flex-col gap-1 text-start">
              <span className="text-sm font-medium text-text">{t('dirImport.paste')}</span>
              {/* A real textarea: an input would drop the newlines between rows. */}
              <textarea
                rows={8}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={t('dirImport.paste.hint')}
                className="rounded-md border border-surface-2 bg-surface px-3 py-2 font-mono text-sm text-text"
              />
            </label>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-start">
                <span className="text-sm font-medium text-text">{t('dirImport.file')}</span>
                <input
                  type="file"
                  accept=".csv,.txt,.xlsx"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void loadFile(file);
                  }}
                  className="text-sm"
                />
              </label>
              {sheets.length > 1 && (
                <Select
                  label={t('dirImport.sheet')}
                  value={String(sheetIndex)}
                  onChange={(e) => {
                    const index = Number(e.target.value);
                    setSheetIndex(index);
                    prepareColumns(sheets[index]?.grid ?? []);
                  }}
                  options={sheets.map((sheet, i) => ({ value: String(i), label: sheet.sheetName ?? t('dirImport.sheet.n', { n: i + 1 }) }))}
                />
              )}
            </div>
            {fileName && <p className="text-xs text-muted">{t('dirImport.fileLoaded', { name: fileName })}</p>}
            {error && <p className="text-sm text-hard">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                {t('dirImport.cancel')}
              </Button>
              <Button
                disabled={pasteText.trim() === '' && sheets.length === 0}
                onClick={async () => {
                  if (pasteText.trim()) {
                    // Do not show the Columns step until parsing is done, or
                    // an early click on Continue would review an empty grid.
                    await loadPasted();
                    setStage('columns');
                    return;
                  }
                  if (detectedFor !== grid) prepareColumns(grid);
                  setStage('columns');
                }}
              >
                {t('dirImport.continue')}
              </Button>
            </div>
          </>
        ) : stage === 'columns' ? (
          <>
            <p className="text-xs text-muted">{t('dirImport.columnsHint')}</p>
            {columns.pairs.length === 0 && (
              <p role="alert" className="text-sm text-hard">
                {t('dirImport.noPairs')}
              </p>
            )}
            <div className="flex flex-col gap-3">
              {columns.pairs.map((pair, index) => (
                <div key={index} className="flex flex-wrap items-end gap-3">
                  <Select
                    label={`${t('dirImport.pair.n', { n: index + 1 })}: ${t('dirImport.pair.service')}`}
                    value={String(pair.service)}
                    onChange={(e) => setColumns((prev) => ({ ...prev, pairs: prev.pairs.map((p, i) => (i === index ? { ...p, service: Number(e.target.value) } : p)) }))}
                    options={columnOptions.slice(1)}
                  />
                  <Select
                    label={`${t('dirImport.pair.n', { n: index + 1 })}: ${t('dirImport.pair.number')}`}
                    value={String(pair.number)}
                    onChange={(e) => setColumns((prev) => ({ ...prev, pairs: prev.pairs.map((p, i) => (i === index ? { ...p, number: Number(e.target.value) } : p)) }))}
                    options={columnOptions.slice(1)}
                  />
                  <Select
                    label={`${t('dirImport.pair.n', { n: index + 1 })}: ${t('dirImport.pair.type')}`}
                    value={pair.contactType}
                    onChange={(e) => setColumns((prev) => ({ ...prev, pairs: prev.pairs.map((p, i) => (i === index ? { ...p, contactType: e.target.value as ContactType } : p)) }))}
                    options={CONTACT_TYPES.map((value) => ({ value, label: t(`dir.type.${value}`) }))}
                  />
                  <Button variant="secondary" size="sm" onClick={() => setColumns((prev) => ({ ...prev, pairs: prev.pairs.filter((_, i) => i !== index) }))}>
                    {t('dirImport.pair.remove')}
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const used = new Set(columns.pairs.flatMap((p) => [p.service, p.number]));
                  const firstFree = Array.from({ length: columnCount }, (_, i) => i).find((i) => !used.has(i)) ?? 0;
                  const secondFree = Array.from({ length: columnCount }, (_, i) => i).find((i) => !used.has(i) && i !== firstFree) ?? Math.min(firstFree + 1, Math.max(columnCount - 1, 0));
                  setColumns((prev) => ({ ...prev, pairs: [...prev.pairs, { service: firstFree, number: secondFree, contactType: 'extension' }] }));
                }}
              >
                {t('dirImport.pair.add')}
              </Button>
              {columnSelect(t('dirImport.column.type'), columns.type, (type) => setColumns((prev) => ({ ...prev, type })))}
              {columnSelect(t('dirImport.column.hours'), columns.hours, (hours) => setColumns((prev) => ({ ...prev, hours })))}
              {columnSelect(t('dirImport.column.notes'), columns.notes, (notes) => setColumns((prev) => ({ ...prev, notes })))}
            </div>
            <label className="flex items-center gap-2 text-sm text-text">
              <input type="checkbox" checked={headerRow} onChange={(e) => setHeaderRow(e.target.checked)} />
              <span>{t('dirImport.headerRow')}</span>
            </label>
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('source')}>
                {t('dirImport.back')}
              </Button>
              <Button disabled={columns.pairs.length === 0} onClick={toReview}>
                {t('dirImport.continue')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-max border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="border-b border-surface-2 text-start">
                    <th scope="col" className="p-2 text-start">{t('dirImport.col.include')}</th>
                    <th scope="col" className="p-2 text-start">{t('dirImport.col.service')}</th>
                    <th scope="col" className="p-2 text-start">{t('dirImport.col.serviceAr')}</th>
                    <th scope="col" className="p-2 text-start">{t('dirImport.col.number')}</th>
                    <th scope="col" className="p-2 text-start">{t('dirImport.col.type')}</th>
                    {columns.hours !== undefined && <th scope="col" className="p-2 text-start">{t('dirImport.col.hours')}</th>}
                    {columns.notes !== undefined && <th scope="col" className="p-2 text-start">{t('dirImport.col.notes')}</th>}
                    <th scope="col" className="p-2 text-start">{t('dirImport.col.problems')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={index} className="border-b border-surface-2 align-top">
                      <td className="p-2">
                        <input
                          type="checkbox"
                          checked={row.include}
                          aria-label={t('dirImport.include', { service: row.service })}
                          onChange={(e) => patchRow(index, { include: e.target.checked })}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.service}
                          aria-label={t('dirImport.serviceOf', { n: index + 1 })}
                          onChange={(e) => patchRow(index, { service: e.target.value })}
                          className="w-36 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.serviceAr ?? ''}
                          aria-label={t('dirImport.serviceArOf', { n: index + 1 })}
                          onChange={(e) => patchRow(index, { serviceAr: e.target.value || undefined })}
                          className="w-32 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                        />
                        {row.aliases && row.aliases.length > 0 && <p className="mt-1 text-xs text-muted">{row.aliases.join(', ')}</p>}
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.number}
                          aria-label={t('dirImport.numberOf', { n: index + 1 })}
                          onChange={(e) => patchRow(index, { number: e.target.value })}
                          className="w-28 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text tabular-nums"
                        />
                      </td>
                      <td className="p-2">
                        <Select
                          aria-label={t('dirImport.typeOf', { n: index + 1 })}
                          value={row.contactType}
                          onChange={(e) => patchRow(index, { contactType: e.target.value as ContactType })}
                          options={CONTACT_TYPES.map((value) => ({ value, label: t(`dir.type.${value}`) }))}
                        />
                      </td>
                      {columns.hours !== undefined && <td className="p-2 text-xs text-muted">{row.hours ?? ''}</td>}
                      {columns.notes !== undefined && <td className="p-2 text-xs text-muted">{row.notes ?? ''}</td>}
                      <td className="p-2 text-xs text-muted">{row.problems.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {reviewError && (
              <p role="alert" className="text-sm text-hard">
                {reviewError}
              </p>
            )}
            <p className="text-sm">{includedRows().length === 1 ? t('dirImport.summary.one') : t('dirImport.summary', { n: includedRows().length })}</p>
            {markerSkips === 1 ? <p className="text-xs text-muted">{t('dirImport.markers.one')}</p> : markerSkips > 1 ? <p className="text-xs text-muted">{t('dirImport.markers', { n: markerSkips })}</p> : null}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('columns')}>
                {t('dirImport.back')}
              </Button>
              <Button disabled={includedRows().length === 0} onClick={confirm}>
                {t('dirImport.confirm')}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
