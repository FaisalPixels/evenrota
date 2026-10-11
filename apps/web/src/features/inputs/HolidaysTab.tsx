import { useState } from 'react';
import type { Holiday, ISODate } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Field, Table } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import type { DepartmentRecord } from '../../state/types';
import { shortDateOrNull } from '../../lib/validDates';
import { addSaudiHolidays, estimateKey } from './holidays';
import { addHoliday, editHolidayAt, holidayRows, removeHolidayAt } from './ops';
import type { UpsertHolidayResult } from './ops';
import { webOpDeps } from './opDeps';

interface HolidayDraft {
  /**
   * The Holiday being edited, as it was when Edit was pressed — null when
   * adding. At save time the row is resolved by its list index while that
   * index still holds this Holiday (two identical Holidays are two rows —
   * plan 206y step 17); when the rows before the index changed while the
   * form was open, the name and start find it instead (plan 018c finding
   * 15), and when they did not, the row was deleted and stays deleted —
   * never an identical twin in its place (plan 209w edge case).
   */
  original: Holiday | null;
  /** The row's index in department.holidays when Edit was pressed; null when adding. */
  index: number | null;
  /** The rows before the index, as they were when Edit was pressed: the save's proof of whether the list shifted. */
  prefix: Holiday[] | null;
  name: string;
  from: ISODate;
  to: ISODate;
}

/**
 * The Holidays tab. Holidays are department-wide and named without a year,
 * so holiday equity can compare them across years. The Saudi-holiday helper
 * (Saudi Preset only) adds Founding Day, National Day and the estimated
 * Eids for a year, skipping same-name/same-year duplicates and maintaining
 * the `${name}|${from}` estimate keys on later edits and deletes.
 */
export function HolidaysTab({ record, month }: { record: DepartmentRecord; month: string }) {
  const { updateRecord } = useDepartmentEditor();
  const [draft, setDraft] = useState<HolidayDraft | null>(null);
  const rows = holidayRows(record);
  const isSaudi = record.presetId === 'saudi-scfhs';
  const thisYear = Number(month.slice(0, 4));

  function save() {
    if (!draft) return;
    const res: UpsertHolidayResult =
      draft.original === null || draft.index === null
        ? addHoliday(record, { name: draft.name, from: draft.from, to: draft.to }, webOpDeps)
        : editHolidayAt(
            record,
            { original: draft.original, index: draft.index, prefix: draft.prefix ?? [], name: draft.name, from: draft.from, to: draft.to },
            webOpDeps,
          );
    if (!res.ok) return;
    updateRecord(() => res.record);
    setDraft(null);
  }

  function remove(holiday: Holiday) {
    updateRecord((r) => removeHolidayAt(r, { name: holiday.name, from: holiday.from }, webOpDeps));
  }

  function addSaudi(year: number) {
    updateRecord((r) => addSaudiHolidays(r, year));
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('inputs.holidays.explain')}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {isSaudi && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => addSaudi(thisYear)}>
              {t('inputs.holidays.addSaudi', { year: thisYear })}
            </Button>
            <Button variant="secondary" onClick={() => addSaudi(thisYear + 1)}>
              {t('inputs.holidays.addSaudi', { year: thisYear + 1 })}
            </Button>
          </div>
        )}
        <Button onClick={() => setDraft({ original: null, index: null, prefix: null, name: '', from: `${month}-01`, to: `${month}-01` })}>
          {t('inputs.holidays.add')}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t('inputs.holidays.none')}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th className="text-start">{t('inputs.holidays.name')}</th>
              <th className="text-start">{t('inputs.col.from')}</th>
              <th className="text-start">{t('inputs.col.to')}</th>
              <th className="text-start">{t('inputs.col.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ holiday: h, index: i, estimated }) => (
              <tr key={estimateKey(h.name, h.from) + String(i)}>
                <td>
                  {h.name}{' '}
                  {estimated && (
                    <Badge variant="strict" title={t('inputs.holidays.estimatedHint')} data-testid={`estimated-${h.name}`}>
                      {t('inputs.holidays.estimated')}
                    </Badge>
                  )}
                </td>
                <td>{shortDateOrNull(h.from) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                <td>{shortDateOrNull(h.to) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                <td>
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => setDraft({ original: h, index: i, prefix: record.department.holidays.slice(0, i), name: h.name, from: h.from, to: h.to })}>
                      {t('inputs.edit')}
                    </Button>
                    <Button variant="ghost" onClick={() => remove(h)}>
                      {t('inputs.delete')}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {draft && (
        <Card className="flex flex-col gap-3" aria-label={t(draft.index === null ? 'inputs.holidays.addTitle' : 'inputs.holidays.editTitle')}>
          <h4 className="font-medium">{t(draft.index === null ? 'inputs.holidays.addTitle' : 'inputs.holidays.editTitle')}</h4>
          <div className="flex flex-wrap items-start gap-3">
            <Field
              label={t('inputs.holidays.name')}
              type="text"
              value={draft.name}
              hint={t('inputs.holidays.explain')}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <Field label={t('inputs.col.from')} type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
            <Field label={t('inputs.col.to')} type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <Button onClick={save}>{t('inputs.save')}</Button>
            <Button variant="secondary" onClick={() => setDraft(null)}>
              {t('inputs.cancel')}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
