import { useState } from 'react';
import type { Doctor } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Dialog, Select } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import { readPastedText, readTableFile, type Grid } from '../../import/table';
import { buildRows, detectColumns, type DetectedColumns, type ImportRow } from './model';

type Stage = 'source' | 'columns' | 'review';

const COLUMN_FIELDS = ['name', 'grade', 'level', 'phone', 'unit'] as const;
type ColumnField = (typeof COLUMN_FIELDS)[number];

const COLUMN_LABELS: Record<ColumnField, 'importDoctors.column.name' | 'importDoctors.column.grade' | 'importDoctors.column.level' | 'importDoctors.column.phone' | 'importDoctors.column.unit'> = {
  name: 'importDoctors.column.name',
  grade: 'importDoctors.column.grade',
  level: 'importDoctors.column.level',
  phone: 'importDoctors.column.phone',
  unit: 'importDoctors.column.unit',
};

/**
 * The three-stage doctor import (plan 005): choose a source, confirm the
 * column mapping, review rows, then one update() creates Units and Doctors.
 * Nothing is saved before Confirm.
 */
export function ImportDoctorsDialog({ onClose }: { onClose(): void }) {
  const { record, dept, update } = useDepartmentEditor();
  const [stage, setStage] = useState<Stage>('source');
  const [pasteText, setPasteText] = useState('');
  const [sheets, setSheets] = useState<{ grid: Grid; sheetName?: string }[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [columns, setColumns] = useState<DetectedColumns>({ headerRow: false });
  const [headerRow, setHeaderRow] = useState(true);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [addedCount, setAddedCount] = useState<number | null>(null);

  if (!record || !dept) return null;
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
    const detected = detectColumns(grid_[0] ?? []);
    setColumns(detected);
    setHeaderRow(detected.headerRow);
    setError(null);
  }

  function toReview() {
    setRows(buildRows(grid, { ...columns, headerRow }, dept!));
    setStage('review');
  }

  function patchRow(index: number, change: Partial<ImportRow>) {
    setRows((list) => list.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  function confirm() {
    const included = rows.filter((row) => row.include && row.gradeId);
    const newUnitNames = [...new Set(included.filter((row) => row.unitName && !row.unitId).map((row) => row.unitName!))];
    update((d) => {
      const createdUnits = newUnitNames.map((name) => ({ id: crypto.randomUUID(), name }));
      const unitIdByName = new Map([...d.units, ...createdUnits].map((unit) => [unit.name.toLowerCase(), unit.id]));
      const doctors: Doctor[] = included.map((row) => {
        const grade = d.grades.find((g) => g.id === row.gradeId);
        return {
          id: crypto.randomUUID(),
          name: row.name,
          gradeId: row.gradeId!,
          unitId: row.unitName ? unitIdByName.get(row.unitName.toLowerCase()) : undefined,
          phone: row.phone,
          // Training Level applies to resident Grades only.
          ...(grade?.isResident && row.trainingLevel !== undefined ? { trainingLevel: row.trainingLevel } : {}),
        };
      });
      return { ...d, units: [...d.units, ...createdUnits], doctors: [...d.doctors, ...doctors] };
    });
    setAddedCount(included.length);
  }

  const columnCount = Math.max(1, ...grid.slice(0, 20).map((row) => row.length));
  const columnOptions = [
    { value: '', label: t('importDoctors.column.none') },
    ...Array.from({ length: columnCount }, (_, i) => ({ value: String(i), label: t('importDoctors.column.n', { n: i + 1 }) })),
  ];
  const includedRows = rows.filter((row) => row.include && row.gradeId);
  const newUnitCount = new Set(includedRows.filter((row) => row.unitName && !row.unitId).map((row) => row.unitName)).size;

  return (
    <Dialog open onClose={onClose}>
      <div className="flex max-h-[80vh] w-[42rem] flex-col gap-3 overflow-y-auto">
        <h3 className="text-lg font-medium">{t('importDoctors.heading')}</h3>

        {addedCount !== null ? (
          <>
            <p className="text-sm">{t('importDoctors.done', { n: addedCount })}</p>
            <div className="flex justify-end">
              <Button onClick={onClose}>{t('importDoctors.close')}</Button>
            </div>
          </>
        ) : stage === 'source' ? (
          <>
            <label className="flex flex-col gap-1 text-start">
              <span className="text-sm font-medium text-text">{t('importDoctors.paste')}</span>
              {/* A real textarea: an input would drop the newlines between rows. */}
              <textarea
                rows={8}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={t('importDoctors.paste.hint')}
                className="rounded-md border border-surface-2 bg-surface px-3 py-2 font-mono text-sm text-text"
              />
            </label>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-start">
                <span className="text-sm font-medium text-text">{t('importDoctors.file')}</span>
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
                  label={t('importDoctors.sheet')}
                  value={String(sheetIndex)}
                  onChange={(e) => {
                    const index = Number(e.target.value);
                    setSheetIndex(index);
                    prepareColumns(sheets[index]?.grid ?? []);
                  }}
                  options={sheets.map((sheet, i) => ({ value: String(i), label: sheet.sheetName ?? t('importDoctors.sheet.n', { n: i + 1 }) }))}
                />
              )}
            </div>
            {fileName && <p className="text-xs text-muted">{t('importDoctors.fileLoaded', { name: fileName })}</p>}
            {error && <p className="text-sm text-hard">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                {t('importDoctors.cancel')}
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
                  prepareColumns(grid);
                  setStage('columns');
                }}
              >
                {t('importDoctors.continue')}
              </Button>
            </div>
          </>
        ) : stage === 'columns' ? (
          <>
            <p className="text-xs text-muted">{t('importDoctors.columnsHint')}</p>
            <div className="flex flex-wrap gap-3">
              {COLUMN_FIELDS.map((field) => (
                <Select
                  key={field}
                  label={t(COLUMN_LABELS[field])}
                  value={columns[field] === undefined ? '' : String(columns[field])}
                  onChange={(e) => {
                    const value = e.target.value;
                    setColumns((prev) => ({ ...prev, [field]: value === '' ? undefined : Number(value) }));
                  }}
                  options={columnOptions}
                />
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-text">
              <input type="checkbox" checked={headerRow} onChange={(e) => setHeaderRow(e.target.checked)} />
              <span>{t('importDoctors.headerRow')}</span>
            </label>
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('source')}>
                {t('importDoctors.back')}
              </Button>
              <Button onClick={toReview}>{t('importDoctors.continue')}</Button>
            </div>
          </>
        ) : (
          <>
            <table>
              <thead>
                <tr className="border-b border-surface-2 text-start">
                  <th className="p-2 text-start">{t('importDoctors.col.include')}</th>
                  <th className="p-2 text-start">{t('setup.col.name')}</th>
                  <th className="p-2 text-start">{t('setup.col.grade')}</th>
                  <th className="p-2 text-start">{t('setup.col.trainingLevel')}</th>
                  <th className="p-2 text-start">{t('setup.col.phone')}</th>
                  <th className="p-2 text-start">{t('importDoctors.col.unit')}</th>
                  <th className="p-2 text-start">{t('importDoctors.col.problems')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const needsCheck = row.include && (!row.gradeId || row.gradeConfidence === 'low');
                  const unitOptions = [
                    { value: '', label: t('importDoctors.unit.none') },
                    ...dept.units.map((unit) => ({ value: unit.id, label: unit.name })),
                    ...(row.unitName && !row.unitId ? [{ value: row.unitName, label: t('importDoctors.unit.new', { name: row.unitName }) }] : []),
                  ];
                  return (
                    <tr key={`${row.name}-${index}`} className="border-b border-surface-2 align-top">
                      <td className="p-2">
                        <input
                          type="checkbox"
                          checked={row.include}
                          aria-label={t('importDoctors.include', { name: row.name })}
                          onChange={(e) => patchRow(index, { include: e.target.checked })}
                        />
                      </td>
                      <td className="p-2">{row.name}</td>
                      <td className="p-2">
                        <div className="flex flex-col gap-1">
                          <Select
                            aria-label={t('importDoctors.gradeOf', { name: row.name })}
                            value={row.gradeId ?? ''}
                            onChange={(e) => {
                              const gradeId = e.target.value || undefined;
                              patchRow(index, {
                                gradeId,
                                gradeConfidence: gradeId ? 'high' : undefined,
                                problems: gradeId ? row.problems.filter((p) => p !== t('importDoctors.problem.noGrade')) : [...new Set([...row.problems, t('importDoctors.problem.noGrade')])],
                              });
                            }}
                            options={[{ value: '', label: t('importDoctors.grade.none') }, ...dept.grades.map((g) => ({ value: g.id, label: g.name }))]}
                          />
                          {needsCheck && <Badge variant="strict">{t('importDoctors.check')}</Badge>}
                        </div>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={row.trainingLevel ?? ''}
                          aria-label={t('importDoctors.levelOf', { name: row.name })}
                          onChange={(e) => patchRow(index, { trainingLevel: e.target.value === '' ? undefined : Number(e.target.value) })}
                          className="w-16 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.phone ?? ''}
                          aria-label={t('importDoctors.phoneOf', { name: row.name })}
                          onChange={(e) => patchRow(index, { phone: e.target.value.trim() || undefined })}
                          className="w-28 rounded-md border border-surface-2 bg-surface px-2 py-1 text-sm text-text"
                        />
                      </td>
                      <td className="p-2">
                        <Select
                          aria-label={t('importDoctors.unitOf', { name: row.name })}
                          value={row.unitId ?? row.unitName ?? ''}
                          onChange={(e) => {
                            const value = e.target.value;
                            const existing = dept.units.find((unit) => unit.id === value);
                            patchRow(index, existing ? { unitId: existing.id, unitName: existing.name } : { unitId: undefined, unitName: value || undefined });
                          }}
                          options={unitOptions}
                        />
                      </td>
                      <td className="p-2 text-xs text-muted">{row.problems.join('; ')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-sm">{t('importDoctors.summary', { n: includedRows.length, m: newUnitCount })}</p>
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStage('columns')}>
                {t('importDoctors.back')}
              </Button>
              <Button disabled={includedRows.length === 0} onClick={confirm}>
                {t('importDoctors.confirm')}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
