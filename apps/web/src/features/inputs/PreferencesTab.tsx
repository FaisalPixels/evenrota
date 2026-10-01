import { useState } from 'react';
import type { ISODate, Weekday } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Field, Select, Table } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import { WEEKDAY_NAMES } from '@rota/engine';
import type { PreferenceRecord } from '../../state/types';
import type { DepartmentRecord } from '../../state/types';
import { isValidDate, shortDateOrNull } from '../../lib/validDates';

type Kind = 'want-date' | 'avoid-date' | 'avoid-weekday';

interface PreferenceDraft {
  id: string | null;
  doctorId: string;
  kind: Kind;
  date: ISODate;
  weekday: Weekday;
  weight: 1 | 2 | 3;
}

const WEIGHT_LABEL: Record<1 | 2 | 3, 'inputs.preferences.strength.light' | 'inputs.preferences.strength.normal' | 'inputs.preferences.strength.strong'> = {
  1: 'inputs.preferences.strength.light',
  2: 'inputs.preferences.strength.normal',
  3: 'inputs.preferences.strength.strong',
};

function kindLabel(kind: Kind): string {
  if (kind === 'want-date') return t('inputs.preferences.kind.wantDate');
  if (kind === 'avoid-date') return t('inputs.preferences.kind.avoidDate');
  return t('inputs.preferences.kind.avoidWeekday');
}

/** The weekday or short date, or null when the stored value is not valid (shown as invalid, never a crash). */
function describe(p: PreferenceRecord): string | null {
  if (p.kind === 'avoid-weekday') return WEEKDAY_NAMES[p.weekday] ?? null;
  return shortDateOrNull(p.date);
}

/** The Preferences tab: Soft wishes only; a Day-off Request is how a day off is guaranteed. */
export function PreferencesTab({ record }: { record: DepartmentRecord }) {
  const { updateRecord } = useDepartmentEditor();
  const [draft, setDraft] = useState<PreferenceDraft | null>(null);
  // Field errors show once the date was edited or a save was attempted.
  const [showErrors, setShowErrors] = useState(false);
  const dept = record.department;
  const dateError = draft && draft.kind !== 'avoid-weekday' && !isValidDate(draft.date) ? t('inputs.error.date') : undefined;

  /** Opens (or closes, with null) the form with fresh error state. */
  function openDraft(next: PreferenceDraft | null) {
    setShowErrors(false);
    setDraft(next);
  }
  const doctorName = (id: string) => dept.doctors.find((d) => d.id === id)?.name ?? id;

  function toDraft(p: PreferenceRecord): PreferenceDraft {
    const base: PreferenceDraft = { id: p.id, doctorId: p.doctorId, kind: p.kind, date: p.kind === 'avoid-weekday' ? '' : p.date, weekday: p.kind === 'avoid-weekday' ? p.weekday : 0, weight: (p.weight ?? 2) as 1 | 2 | 3 };
    return base;
  }

  function save() {
    if (!draft || !draft.doctorId) return;
    if (dateError) {
      setShowErrors(true);
      return;
    }
    const base = { id: draft.id ?? crypto.randomUUID(), doctorId: draft.doctorId, weight: draft.weight };
    const saved: PreferenceRecord =
      draft.kind === 'want-date'
        ? { ...base, kind: 'want-date', date: draft.date }
        : draft.kind === 'avoid-date'
          ? { ...base, kind: 'avoid-date', date: draft.date }
          : { ...base, kind: 'avoid-weekday', weekday: draft.weekday };
    updateRecord((r) => ({
      ...r,
      preferences: draft.id ? r.preferences.map((p) => (p.id === saved.id ? saved : p)) : [...r.preferences, saved],
    }));
    openDraft(null);
  }

  function remove(id: string) {
    updateRecord((r) => ({ ...r, preferences: r.preferences.filter((p) => p.id !== id) }));
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('inputs.preferences.explain')}</p>
      <div className="flex justify-end">
        <Button
          onClick={() =>
            openDraft({ id: null, doctorId: dept.doctors[0]?.id ?? '', kind: 'avoid-date', date: '', weekday: 0, weight: 2 })
          }
        >
          {t('inputs.preferences.add')}
        </Button>
      </div>

      {record.preferences.length === 0 ? (
        <p className="text-sm text-muted">{t('inputs.preferences.none')}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th className="text-start">{t('inputs.col.doctor')}</th>
              <th className="text-start">{t('inputs.preferences.kind')}</th>
              <th className="text-start">{t('inputs.col.date')}</th>
              <th className="text-start">{t('inputs.col.strength')}</th>
              <th className="text-start">{t('inputs.col.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {record.preferences.map((p) => (
              <tr key={p.id}>
                <td>{doctorName(p.doctorId)}</td>
                <td>{kindLabel(p.kind)}</td>
                <td>{describe(p) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                <td>
                  <Badge variant="soft">{t(WEIGHT_LABEL[(p.weight ?? 2) as 1 | 2 | 3])}</Badge>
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
              onChange={(e) => setDraft({ ...draft, kind: e.target.value as Kind })}
              options={[
                { value: 'want-date', label: t('inputs.preferences.kind.wantDate') },
                { value: 'avoid-date', label: t('inputs.preferences.kind.avoidDate') },
                { value: 'avoid-weekday', label: t('inputs.preferences.kind.avoidWeekday') },
              ]}
            />
            {draft.kind === 'avoid-weekday' ? (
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
