import { useState } from 'react';
import type { Holiday, ISODate } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Field, Table } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import type { DepartmentRecord } from '../../state/types';
import { shortDateOrNull } from '../../lib/validDates';
import { addSaudiHolidays, deleteHolidayAt, estimateKey, replaceHolidayAt } from './holidays';

interface HolidayDraft {
  /**
   * The Holiday being edited, as it was when Edit was pressed — null when
   * adding. At save time the row is resolved by its list index when that
   * index still holds this Holiday (two identical Holidays are two rows —
   * plan 206y step 17); when other rows were deleted while the form was
   * open, the name and start find it instead, so the save cannot hit a
   * shifted row (plan 018c finding 15).
   */
  original: Holiday | null;
  /** The row's index in department.holidays when Edit was pressed; null when adding. */
  index: number | null;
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
  const dept = record.department;
  const isSaudi = record.presetId === 'saudi-scfhs';
  const thisYear = Number(month.slice(0, 4));

  /** Resolves a row inside the update by its identity, so a stale index cannot hit the wrong holiday. */
  function indexOf(record: DepartmentRecord, holiday: Holiday): number {
    return record.department.holidays.findIndex((h) => h.name === holiday.name && h.from === holiday.from);
  }

  function save() {
    if (!draft || draft.name.trim() === '' || draft.from === '' || draft.to === '' || draft.from > draft.to) return;
    const next: Holiday = { name: draft.name.trim(), from: draft.from, to: draft.to };
    const original = draft.original;
    const index = draft.index;
    updateRecord((r) => {
      if (original === null || index === null) return { ...r, department: { ...r.department, holidays: [...r.department.holidays, next] } };
      // The row the user edited, by its index, while that index still holds
      // the Holiday as it was when Edit was pressed.
      const at = r.department.holidays[index];
      const unchanged = !!at && at.name === original.name && at.from === original.from && at.to === original.to;
      // Rows deleted while the form was open shift the index: fall back to
      // the identity. A Holiday deleted while its form was open stays deleted.
      const target = unchanged ? index : indexOf(r, original);
      return target < 0 ? r : replaceHolidayAt(r, target, next);
    });
    setDraft(null);
  }

  function remove(holiday: Holiday) {
    updateRecord((r) => deleteHolidayAt(r, indexOf(r, holiday)));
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
        <Button onClick={() => setDraft({ original: null, index: null, name: '', from: `${month}-01`, to: `${month}-01` })}>
          {t('inputs.holidays.add')}
        </Button>
      </div>

      {dept.holidays.length === 0 ? (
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
            {[...dept.holidays]
              .map((h) => ({ h, i: dept.holidays.indexOf(h) }))
              .sort((a, b) => (a.h.from < b.h.from ? -1 : 1))
              .map(({ h, i }) => (
                <tr key={estimateKey(h.name, h.from) + String(i)}>
                  <td>
                    {h.name}{' '}
                    {record.estimatedHolidays[estimateKey(h.name, h.from)] && (
                      <Badge variant="strict" title={t('inputs.holidays.estimatedHint')} data-testid={`estimated-${h.name}`}>
                        {t('inputs.holidays.estimated')}
                      </Badge>
                    )}
                  </td>
                  <td>{shortDateOrNull(h.from) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                  <td>{shortDateOrNull(h.to) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                  <td>
                    <div className="flex gap-2">
                      <Button variant="ghost" onClick={() => setDraft({ original: h, index: i, name: h.name, from: h.from, to: h.to })}>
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
