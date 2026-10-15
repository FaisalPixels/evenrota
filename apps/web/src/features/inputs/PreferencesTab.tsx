import { useState } from 'react';
import type { Weekday } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Field, Select, Table } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import { WEEKDAY_NAMES } from '@rota/engine';
import type { DepartmentRecord } from '../../state/types';
import { isValidDate, shortDateOrNull } from '../../lib/validDates';
import { preferenceRows, removePreference, upsertPreference } from './ops';
import type { PreferenceDraftInput, PreferenceKind, PreferenceRow } from './ops';
import { webOpDeps } from './opDeps';

const WEIGHT_LABEL: Record<1 | 2 | 3, 'inputs.preferences.strength.light' | 'inputs.preferences.strength.normal' | 'inputs.preferences.strength.strong'> = {
  1: 'inputs.preferences.strength.light',
  2: 'inputs.preferences.strength.normal',
  3: 'inputs.preferences.strength.strong',
};

function kindLabel(kind: PreferenceKind): string {
  if (kind === 'want-date') return t('inputs.preferences.kind.wantDate');
  if (kind === 'avoid-date') return t('inputs.preferences.kind.avoidDate');
  if (kind === 'want-slot') return t('inputs.preferences.kind.wantSlot');
  if (kind === 'avoid-slot') return t('inputs.preferences.kind.avoidSlot');
  return t('inputs.preferences.kind.avoidWeekday');
}

/** The weekday or short date, or null when the stored value is not valid (shown as invalid, never a crash). */
function describe(row: PreferenceRow): string | null {
  if (row.kind === 'avoid-weekday') return row.invalid ? null : (WEEKDAY_NAMES[row.weekday!] ?? null);
  if (row.kind === 'want-slot' || row.kind === 'avoid-slot') return row.invalid ? null : row.slotName ?? null;
  return shortDateOrNull(row.date);
}

/** The Preferences tab: Soft wishes only; a Day-off Request is how a day off is guaranteed. */
export function PreferencesTab({ record }: { record: DepartmentRecord }) {
  const { updateRecord } = useDepartmentEditor();
  const [draft, setDraft] = useState<PreferenceDraftInput | null>(null);
  // Field errors show once the date was edited or a save was attempted.
  const [showErrors, setShowErrors] = useState(false);
  const dept = record.department;
  const rows = preferenceRows(record);
  const dateError = draft && (draft.kind === 'want-date' || draft.kind === 'avoid-date') && !isValidDate(draft.date) ? t('inputs.error.date') : undefined;

  /** Opens (or closes, with null) the form with fresh error state. */
  function openDraft(next: PreferenceDraftInput | null) {
    setShowErrors(false);
    setDraft(next);
  }

  /** The row as the form holds it: both value fields, used per kind. */
  function toDraft(row: PreferenceRow): PreferenceDraftInput {
    return {
      id: row.id,
      doctorId: row.doctorId,
      kind: row.kind,
      date: row.date ?? '',
      slotId: row.slotId ?? dept.slots[0]?.id ?? '',
      weekday: (row.kind === 'avoid-weekday' ? row.weekday! : 0) as Weekday,
      weight: row.weight,
    };
  }

  function save() {
    if (!draft) return;
    const res = upsertPreference(record, { draft }, webOpDeps);
    if (!res.ok) {
      setShowErrors(true);
      return;
    }
    updateRecord(() => res.record);
    openDraft(null);
  }

  function remove(id: string) {
    updateRecord((r) => removePreference(r, { id }, webOpDeps));
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('inputs.preferences.explain')}</p>
      <div className="flex justify-end">
        <Button
          onClick={() =>
            openDraft({ id: null, doctorId: dept.doctors[0]?.id ?? '', kind: 'avoid-date', slotId:dept.slots[0]?.id ?? '', date: '', weekday: 0, weight: 2 })
          }
        >
          {t('inputs.preferences.add')}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t('inputs.preferences.none')}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th className="text-start">{t('inputs.col.doctor')}</th>
              <th className="text-start">{t('inputs.preferences.kind')}</th>
              <th className="text-start">{t('inputs.preferences.value')}</th>
              <th className="text-start">{t('inputs.col.strength')}</th>
              <th className="text-start">{t('inputs.col.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>{p.doctorName}</td>
                <td>{kindLabel(p.kind)}</td>
                <td>{describe(p) ?? <span className="text-hard">{t(p.kind === 'want-slot' || p.kind === 'avoid-slot' ? 'inputs.preferences.invalid' : 'inputs.invalidDate')}</span>}</td>
                <td>
                  <Badge variant="soft">{t(WEIGHT_LABEL[p.weight])}</Badge>
                </td>
                <td>
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => openDraft(toDraft(p))}>
                      {t('inputs.edit')}
                    </Button>
                    <Button variant="ghost" onClick={() => remove(p.id)}>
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
        <Card className="flex flex-col gap-3" aria-label={t(draft.id ? 'inputs.preferences.editTitle' : 'inputs.preferences.addTitle')}>
          <h4 className="font-medium">{t(draft.id ? 'inputs.preferences.editTitle' : 'inputs.preferences.addTitle')}</h4>
          <div className="flex flex-wrap items-start gap-3">
            <Select
              label={t('inputs.col.doctor')}
              value={draft.doctorId}
              onChange={(e) => setDraft({ ...draft, doctorId: e.target.value })}
              options={dept.doctors.map((d) => ({ value: d.id, label: d.name }))}
            />
            <Select
              label={t('inputs.preferences.kind')}
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value as PreferenceKind })}
              options={[
                { value: 'want-date', label: t('inputs.preferences.kind.wantDate') },
                { value: 'avoid-date', label: t('inputs.preferences.kind.avoidDate') },
                { value: 'avoid-weekday', label: t('inputs.preferences.kind.avoidWeekday') },
                { value: 'want-slot', label: t('inputs.preferences.kind.wantSlot') },
                { value: 'avoid-slot', label: t('inputs.preferences.kind.avoidSlot') },
              ]}
            />
            {draft.kind === 'want-slot' || draft.kind === 'avoid-slot' ? (
              <Select label={t('inputs.preferences.slot')} value={draft.slotId ?? ''} onChange={e => setDraft({...draft,slotId:e.target.value})} options={[{value:'',label:t('inputs.preferences.chooseSlot')},...dept.slots.map(slot => ({value:slot.id,label:slot.name + (slot.code ? ` (${slot.code})` : '')}))]} aria-invalid={showErrors && !dept.slots.some(slot => slot.id === draft.slotId)} />
            ) : draft.kind === 'avoid-weekday' ? (
              <Select
                label={t('inputs.preferences.weekday')}
                value={String(draft.weekday)}
                onChange={(e) => setDraft({ ...draft, weekday: Number(e.target.value) as Weekday })}
                options={WEEKDAY_NAMES.map((name, index) => ({ value: String(index), label: name }))}
              />
            ) : (
              <Field
                label={t('inputs.col.date')}
                type="date"
                value={draft.date}
                error={showErrors ? dateError : undefined}
                onChange={(e) => {
                  setShowErrors(true);
                  setDraft({ ...draft, date: e.target.value });
                }}
              />
            )}
            <Select
              label={t('inputs.preferences.strength')}
              value={String(draft.weight)}
              onChange={(e) => setDraft({ ...draft, weight: Number(e.target.value) as 1 | 2 | 3 })}
              options={([1, 2, 3] as const).map((w) => ({ value: String(w), label: t(WEIGHT_LABEL[w]) }))}
            />
          </div>
          {showErrors && (draft.kind === 'want-slot' || draft.kind === 'avoid-slot') && !dept.slots.some(slot => slot.id === draft.slotId) && <p role="alert" className="text-sm text-hard">{t('inputs.preferences.chooseSlot')}</p>}
          <div className="flex gap-2">
            <Button onClick={save}>{t('inputs.save')}</Button>
            <Button variant="secondary" onClick={() => openDraft(null)}>
              {t('inputs.cancel')}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
