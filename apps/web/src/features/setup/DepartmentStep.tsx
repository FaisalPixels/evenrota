import { useEffect, useState } from 'react';
import { weekendDaysProblem } from '@rota/engine';
import type { Grade } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Card, Dialog, Field, Select } from '../../ui';
import { ImportRotaWizard } from '../import-rota/ImportRotaWizard';
import { useDepartmentEditor } from './useDepartment';
import { UNIT_LABELS, unitLabel } from './labels';
import { Checkbox, WeekdayPicker } from './WeekdayPicker';
import {
  addGrade as addGradeOp,
  gradeUsers as gradeUsersOf,
  presetFor,
  reapplyPreset as reapplyPresetOp,
  removeGrade as removeGradeOp,
  renameGrade,
  setDepartmentName,
  setGradeResident,
  setTrainingYearStartMonth,
  setUnitLabel,
  setWeekendDays,
  setSessionHours,
  sessionHoursInputProblem,
  type SessionHoursKey,
} from './ops';
import { webOpDeps } from './opDeps';

/** The months of the year, January first, for the Training Year start. */
const MONTH_KEYS = [
  'month.january', 'month.february', 'month.march', 'month.april', 'month.may', 'month.june',
  'month.july', 'month.august', 'month.september', 'month.october', 'month.november', 'month.december',
] as const;

export function presetName(presetId: string): string {
  if (presetId === 'emergency-3x8h') return t('preset.emergency');
  if (presetId === 'medicine-2x12h') return t('preset.medicine');
  return presetId === 'saudi-scfhs' ? t('preset.saudiScfhs') : t('preset.generic');
}

/** Wizard step 1: department name, Preset, weekend, Training Year, {unit} label and Grades. */
export function DepartmentStep() {
  const { record, dept, updateRecord } = useDepartmentEditor();
  const [sessionDrafts, setSessionDrafts] = useState<Partial<Record<SessionHoursKey, string>>>({});
  const [sessionErrors, setSessionErrors] = useState<Partial<Record<SessionHoursKey, boolean>>>({});
  const [weekendDaysRejected, setWeekendDaysRejected] = useState(false);
  const [newGradeName, setNewGradeName] = useState('');
  const [reapplyOpen, setReapplyOpen] = useState(false);
  const [importRotaOpen, setImportRotaOpen] = useState(false);

  useEffect(() => {
    setSessionDrafts({});
    setSessionErrors({});
    setWeekendDaysRejected(false);
  }, [dept?.id]);

  if (!record || !dept) return null;

  function addGrade() {
    if (!newGradeName.trim()) return;
    updateRecord((r) => addGradeOp(r, { name: newGradeName }, webOpDeps));
    setNewGradeName('');
  }

  function removeGrade(grade: Grade) {
    updateRecord((r) => removeGradeOp(r, { gradeId: grade.id }, webOpDeps));
  }

  function gradeUsers(grade: Grade): string[] {
    return gradeUsersOf(dept!, grade.id);
  }

  function reapplyPreset() {
    updateRecord((r) => reapplyPresetOp(r, {}, webOpDeps));
    setReapplyOpen(false);
  }

  return (
    <div className="flex flex-col gap-6 [&_[role=group]]:flex-wrap">
      {importRotaOpen && <ImportRotaWizard onClose={() => setImportRotaOpen(false)} />}
      <Card className="flex flex-col gap-4">
        <Field
          label={t('setup.department.name')}
          value={dept.name}
          onChange={(e) => updateRecord((r) => setDepartmentName(r, { name: e.target.value }, webOpDeps))}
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
            onChange={(weekendDays) => {
              if (weekendDaysProblem(weekendDays)) {
                setWeekendDaysRejected(true);
                return;
              }
              setWeekendDaysRejected(false);
              updateRecord((r) => setWeekendDays(r, { weekendDays }, webOpDeps));
            }}
          />
          {(weekendDaysRejected || weekendDaysProblem(dept.weekendDays)) && (
            <p role="alert" className="text-xs text-hard">{t('setup.department.weekendDays.error')}</p>
          )}
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">{t('setup.department.sessionHours')}</legend>
          <p className="text-xs text-muted">{t('setup.department.sessionHours.hint')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['orDay', 'opdAm', 'opdPm', 'academicDay'] as const).map((key) => (
              <Field
                key={key}
                label={t(`setup.department.sessionHours.${key}`)}
                type="text"
                inputMode="decimal"
                value={sessionDrafts[key] ?? String(dept.sessionHours?.[key] ?? '')}
                placeholder="0"
                onChange={(e) => {
                  setSessionDrafts((drafts) => ({ ...drafts, [key]: e.target.value }));
                  setSessionErrors((errors) => ({ ...errors, [key]: false }));
                }}
                onBlur={(e) => {
                  const raw = e.target.value;
                  const invalid = !!sessionHoursInputProblem(raw);
                  setSessionErrors((errors) => ({ ...errors, [key]: invalid }));
                  if (!invalid) updateRecord((r) => setSessionHours(r, { key, raw }, webOpDeps));
                }}
                error={sessionErrors[key] ? t('setup.department.sessionHours.error') : undefined}
              />
            ))}
          </div>
        </fieldset>

        <Select
          label={t('setup.department.trainingYear')}
          value={String(dept.trainingYearStartMonth)}
          onChange={(e) => updateRecord((r) => setTrainingYearStartMonth(r, { month: Number(e.target.value) }, webOpDeps))}
          options={MONTH_KEYS.map((key, i) => ({ value: String(i + 1), label: t(key) }))}
        />

        <Select
          label={t('setup.department.unitLabel', { unit: unitLabel(record) })}
          value={record.unitLabel}
          onChange={(e) => updateRecord((r) => setUnitLabel(r, { unitLabel: e.target.value as typeof r.unitLabel }, webOpDeps))}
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
                  onChange={(e) => updateRecord((r) => renameGrade(r, { gradeId: grade.id, name: e.target.value }, webOpDeps))}
                />
                <Checkbox
                  label={t('setup.department.grade.resident')}
                  checked={grade.isResident}
                  onChange={(isResident) => updateRecord((r) => setGradeResident(r, { gradeId: grade.id, isResident }, webOpDeps))}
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
