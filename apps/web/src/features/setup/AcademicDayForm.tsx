import { useState } from 'react';
import type { AcademicDay, Doctor, Id, Weekday } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Card, Select } from '../../ui';
import { useDepartmentEditor } from './useDepartment';
import { Checkbox } from './WeekdayPicker';
import { ALL_WEEKDAYS, weekdayLabel } from './labels';

const WEEKDAY_OPTIONS = ALL_WEEKDAYS.map((d) => ({ value: String(d), label: weekdayLabel(d) }));

function DoctorPicker({
  label,
  hint,
  doctors,
  selected,
  onAdd,
  onRemove,
}: {
  label: string;
  hint: string;
  doctors: Doctor[];
  selected: Id[];
  onAdd(id: Id): void;
  onRemove(id: Id): void;
}) {
  const [pick, setPick] = useState('');
  const remaining = doctors.filter((d) => !selected.includes(d.id));
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-text">{label}</span>
      <p className="text-xs text-muted">{hint}</p>
      <ul className="flex flex-col gap-1">
        {selected.map((id) => (
          <li key={id} className="flex items-center gap-2 text-sm">
            <span>{doctors.find((d) => d.id === id)?.name ?? id}</span>
            <Button variant="secondary" onClick={() => onRemove(id)}>
              {t('setup.academic.remove')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-end gap-2">
        <Select
          label={t('setup.academic.pickDoctor')}
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          options={[
            { value: '', label: t('setup.academic.pickDoctor') },
            ...remaining.map((d) => ({ value: d.id, label: d.name })),
          ]}
        />
        <Button
          variant="secondary"
          disabled={!pick}
          onClick={() => {
            onAdd(pick);
            setPick('');
          }}
        >
          {t('setup.academic.add')}
        </Button>
      </div>
    </div>
  );
}

/**
 * The Academic Day editor, shown in the Slots step below the Slots list
 * (plan 004 Step 3). Every change writes straight to the department, so the
 * step needs no Save button. Off means `dept.academicDay` is undefined.
 */
export function AcademicDayForm() {
  const { record, dept, update } = useDepartmentEditor();
  const [doctorTarget, setDoctorTarget] = useState<'also' | 'not'>('also');

  if (!record || !dept) return null;
  const academic = dept.academicDay;
  const residentGrades = dept.grades.filter((g) => g.isResident);
  const released = academic?.releasedGradeIds ?? residentGrades.map((g) => g.id);

  function setAcademic(next: AcademicDay | undefined) {
    update((d) => ({ ...d, academicDay: next }));
  }

  function patch(change: Partial<AcademicDay>) {
    setAcademic({ ...academic!, ...change });
  }

  function toggleEnabled(on: boolean) {
    setAcademic(on ? { weekday: 0, start: '12:00', end: '15:00' } : undefined);
  }

  function toggleGrade(gradeId: Id, on: boolean) {
    const next = on ? [...released, gradeId] : released.filter((id) => id !== gradeId);
    // Store the key only when it differs from "every resident Grade".
    const inGradeOrder = residentGrades
      .map((g) => g.id)
      .filter((id) => next.includes(id));
    patch({ releasedGradeIds: inGradeOrder.length === residentGrades.length ? undefined : inGradeOrder });
  }

  function addDoctor(list: 'alsoReleased' | 'notReleased', id: Id) {
    patch({ [list]: [...(academic?.[list] ?? []), id] } as Partial<AcademicDay>);
  }

  function removeDoctor(list: 'alsoReleased' | 'notReleased', id: Id) {
    patch({ [list]: academic?.[list]?.filter((d) => d !== id) } as Partial<AcademicDay>);
  }

  const doctorsForTarget =
    doctorTarget === 'also' ? dept.doctors : dept.doctors.filter((d) => !(academic?.alsoReleased ?? []).includes(d.id));

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">{t('setup.academic.heading')}</h4>
        <Checkbox label={t('setup.academic.toggle')} checked={!!academic} onChange={toggleEnabled} />
      </div>
      <p className="text-xs text-muted">{t('setup.academic.definition')}</p>
      <p className="text-xs text-muted">{t('setup.academic.holidayNote')}</p>
      {academic && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <Select
              label={t('setup.academic.weekday')}
              value={String(academic.weekday)}
              onChange={(e) => patch({ weekday: Number(e.target.value) as Weekday })}
              options={WEEKDAY_OPTIONS}
            />
            <label className="flex flex-col gap-1 text-start">
              <span className="text-sm font-medium text-text">{t('setup.academic.start')}</span>
              <input
                type="time"
                value={academic.start}
                onChange={(e) => patch({ start: e.target.value })}
                className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
              />
            </label>
            <label className="flex flex-col gap-1 text-start">
              <span className="text-sm font-medium text-text">{t('setup.academic.end')}</span>
              <input
                type="time"
                value={academic.end}
                onChange={(e) => patch({ end: e.target.value })}
                className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
              />
            </label>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-text">{t('setup.academic.releasedGrades')}</span>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {residentGrades.map((g) => (
                <Checkbox
                  key={g.id}
                  label={g.name}
                  checked={released.includes(g.id)}
                  onChange={(on) => toggleGrade(g.id, on)}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <div className="flex flex-col gap-2">
              <Select
                label={t('setup.academic.doctorList')}
                value={doctorTarget}
                onChange={(e) => setDoctorTarget(e.target.value as 'also' | 'not')}
                options={[
                  { value: 'also', label: t('setup.academic.alsoReleased') },
                  { value: 'not', label: t('setup.academic.notReleased') },
                ]}
              />
              <DoctorPicker
                label={doctorTarget === 'also' ? t('setup.academic.alsoReleased') : t('setup.academic.notReleased')}
                hint={t(doctorTarget === 'also' ? 'setup.academic.alsoReleased.hint' : 'setup.academic.notReleased.hint')}
                doctors={doctorsForTarget}
                selected={(doctorTarget === 'also' ? academic.alsoReleased : academic.notReleased) ?? []}
                onAdd={(id) => addDoctor(doctorTarget === 'also' ? 'alsoReleased' : 'notReleased', id)}
                onRemove={(id) => removeDoctor(doctorTarget === 'also' ? 'alsoReleased' : 'notReleased', id)}
              />
            </div>
          </div>

          <Checkbox
            label={t('setup.academic.noCallDayBefore')}
            checked={!!academic.noCallDayBefore}
            onChange={(on) => patch({ noCallDayBefore: on || undefined })}
          />
        </div>
      )}
    </Card>
  );
}
