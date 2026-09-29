import { useState } from 'react';
import { genericPreset, saudiScfhsPreset } from '@rota/engine';
import type { Grade, Preset } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Card, Dialog, Field, Select } from '../../ui';
import { ImportRotaWizard } from '../import-rota/ImportRotaWizard';
import { useDepartmentEditor } from './useDepartment';
import { UNIT_LABELS, unitLabel } from './labels';
import { Checkbox, WeekdayPicker } from './WeekdayPicker';

/** The months of the year, January first, for the Training Year start. */
const MONTH_KEYS = [
  'month.january', 'month.february', 'month.march', 'month.april', 'month.may', 'month.june',
  'month.july', 'month.august', 'month.september', 'month.october', 'month.november', 'month.december',
] as const;

export function presetFor(presetId: string): Preset {
  return presetId === 'saudi-scfhs' ? saudiScfhsPreset() : genericPreset();
}

export function presetName(presetId: string): string {
  return presetId === 'saudi-scfhs' ? t('preset.saudiScfhs') : t('preset.generic');
}

/** A new Grade's id is a slug of its name, unless that clashes, when a random id is used. */
export function newGradeId(name: string, existing: Grade[]): string {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!slug) return crypto.randomUUID();
  return existing.some((g) => g.id === slug) ? crypto.randomUUID() : slug;
}

/** Wizard step 1: department name, Preset, weekend, Training Year, {unit} label and Grades. */
export function DepartmentStep() {
  const { record, dept, update, updateRecord } = useDepartmentEditor();
  const [newGradeName, setNewGradeName] = useState('');
  const [reapplyOpen, setReapplyOpen] = useState(false);
  const [importRotaOpen, setImportRotaOpen] = useState(false);

  if (!record || !dept) return null;

  function addGrade() {
    const name = newGradeName.trim();
    if (!name) return;
    update((d) => ({ ...d, grades: [...d.grades, { id: newGradeId(name, d.grades), name, isResident: false }] }));
    setNewGradeName('');
  }

  function removeGrade(grade: Grade) {
    update((d) => ({ ...d, grades: d.grades.filter((g) => g.id !== grade.id) }));
  }

  function gradeUsers(grade: Grade): string[] {
    const users = dept!.doctors.filter((doc) => doc.gradeId === grade.id).map((doc) => doc.name);
    const slots = dept!.slots.filter((slot) => slot.gradeIds.includes(grade.id)).map((slot) => slot.name);
    return [...users, ...slots];
  }

  function reapplyPreset() {
    const preset = presetFor(record!.presetId);
    update((d) => ({
      ...d,
      grades: preset.grades,
      rules: preset.rules,
      weekendDays: preset.weekendDays,
      academicDay: preset.academicDay,
    }));
    setReapplyOpen(false);
  }

  return (
    <div className="flex flex-col gap-6">
      {importRotaOpen && <ImportRotaWizard onClose={() => setImportRotaOpen(false)} />}
      <Card className="flex flex-col gap-4">
        <Field
          label={t('setup.department.name')}
          value={dept.name}
          onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
        />

        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('setup.department.preset')} value={presetName(record.presetId)} readOnly />
          <Button variant="secondary" onClick={() => setReapplyOpen(true)}>
            {t('setup.department.reapply')}
          </Button>
          <Button variant="secondary" onClick={() => setImportRotaOpen(true)}>
            {t('importRota.button')}
          </Button>
        </div>

        {presetFor(record.presetId).notes.length > 0 && (
          <div className="rounded-md border border-surface-2 bg-surface-2 p-3 text-sm text-muted">
            <h4 className="font-medium text-text">{t('setup.department.notesHeading')}</h4>
            <ul className="mt-1 flex list-disc flex-col gap-1 ps-5">
              {presetFor(record.presetId).notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text">{t('setup.department.weekend')}</span>
          <WeekdayPicker
            inline
            ariaLabel={t('setup.department.weekend')}
            value={dept.weekendDays}
            onChange={(weekendDays) => update((d) => ({ ...d, weekendDays }))}
          />
        </div>

        <Select
          label={t('setup.department.trainingYear')}
          value={String(dept.trainingYearStartMonth)}
          onChange={(e) => update((d) => ({ ...d, trainingYearStartMonth: Number(e.target.value) }))}
          options={MONTH_KEYS.map((key, i) => ({ value: String(i + 1), label: t(key) }))}
        />

        <Select
          label={t('setup.department.unitLabel', { unit: unitLabel(record) })}
          value={record.unitLabel}
          onChange={(e) => updateRecord((r) => ({ ...r, unitLabel: e.target.value as typeof r.unitLabel }))}
          options={UNIT_LABELS.map((label) => ({ value: label, label }))}
        />
      </Card>

      <Card className="flex flex-col gap-3">
        <h4 className="font-medium">{t('setup.department.grades')}</h4>
        <div className="flex flex-col gap-2">
          {dept.grades.map((grade) => {
            const users = gradeUsers(grade);
            return (
              <div key={grade.id} className="flex flex-wrap items-center gap-3 rounded-md border border-surface-2 p-2">
                <Field
                  label={t('setup.department.grade.name')}
                  value={grade.name}
                  className="w-48"
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      grades: d.grades.map((g) => (g.id === grade.id ? { ...g, name: e.target.value } : g)),
                    }))
                  }
                />
                <Checkbox
                  label={t('setup.department.grade.resident')}
                  checked={grade.isResident}
                  onChange={(isResident) =>
                    update((d) => ({
                      ...d,
                      grades: d.grades.map((g) => (g.id === grade.id ? { ...g, isResident } : g)),
                    }))
                  }
                />
                <Button variant="danger" disabled={users.length > 0} onClick={() => removeGrade(grade)}>
                  {t('setup.department.grade.remove')}
                </Button>
                {users.length > 0 && (
                  <span className="text-xs text-muted">{t('setup.department.grade.usedBy', { users: users.join(', ') })}</span>
                )}
              </div>
            );
          })}
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addGrade();
          }}
        >
          <Field
            label={t('setup.department.grade.name')}
            value={newGradeName}
            onChange={(e) => setNewGradeName(e.target.value)}
          />
          <Button type="submit">{t('setup.department.grade.add')}</Button>
        </form>
      </Card>

      <Dialog open={reapplyOpen} onClose={() => setReapplyOpen(false)}>
        <div className="flex w-96 flex-col gap-3">
          <h3 className="text-lg font-medium">{t('setup.department.reapply.title')}</h3>
          <p className="text-sm text-muted">
            {t('setup.department.reapply.prompt', { preset: presetName(record.presetId) })}
          </p>
          {(() => {
            const preset = presetFor(record.presetId);
            const presetGradeIds = new Set(preset.grades.map((g) => g.id));
            const losingGrade = dept.doctors.filter((doc) => !presetGradeIds.has(doc.gradeId));
            if (losingGrade.length === 0) return null;
            return (
              <div className="text-sm">
                <p className="font-medium text-text">{t('setup.department.reapply.losing')}</p>
                <ul className="mt-1 flex list-disc flex-col gap-1 ps-5">
                  {losingGrade.map((doc) => (
                    <li key={doc.id}>{doc.name}</li>
                  ))}
                </ul>
              </div>
            );
          })()}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReapplyOpen(false)}>
              {t('setup.department.reapply.cancel')}
            </Button>
            <Button variant="danger" onClick={reapplyPreset}>
              {t('setup.department.reapply.confirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
