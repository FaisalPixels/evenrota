import { useState } from 'react';
import type { Doctor, Unit, Weekday } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Dialog, Field, Table } from '../../ui';
import { useDepartmentEditor } from './useDepartment';
import { unitLabel, unitLabelPlural, weekdayShortLabel } from './labels';
import { DoctorForm } from './DoctorForm';
import { DoctorDeleteDialog } from './DoctorDeleteDialog';
import { departmentWithoutDoctor } from './departmentWithoutDoctor';
import { ImportDoctorsDialog } from '../import-doctors/ImportDoctorsDialog';

/** "Mon PM" — a clinic's weekday and part. */
function clinicText(clinic: { weekday: Weekday; part: 'am' | 'pm' }): string {
  return `${weekdayShortLabel(clinic.weekday)} ${t(clinic.part === 'am' ? 'setup.doctor.clinic.am' : 'setup.doctor.clinic.pm')}`;
}

/**
 * Wizard step 2: the department's Units and its non-resident Doctors
 * (consultants and any other non-resident Grades), with OR Days and OPD
 * Sessions.
 */
export function PeopleStep() {
  const { record, dept, update } = useDepartmentEditor();
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<Doctor | null>(null);
  const [unitToRemove, setUnitToRemove] = useState<Unit | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  if (!record || !dept) return null;

  const units = unitLabelPlural(record);
  const unitWord = unitLabel(record);
  const nonResidentGrades = dept.grades.filter((g) => !g.isResident);
  const nonResidentGradesIds = new Set(nonResidentGrades.map((g) => g.id));
  const gradeIds = new Set(dept.grades.map((g) => g.id));
  // Non-resident doctors, plus anyone whose Grade no longer exists (e.g.
  // after Re-apply Preset removed a custom Grade) — they must stay editable.
  const doctors = dept.doctors.filter((doc) => nonResidentGradesIds.has(doc.gradeId) || !gradeIds.has(doc.gradeId));

  function addUnit() {
    update((d) => ({ ...d, units: [...d.units, { id: crypto.randomUUID(), name: `${unitWord} ${d.units.length + 1}` }] }));
  }

  function removeUnitConfirmed() {
    if (!unitToRemove) return;
    update((d) => ({
      ...d,
      units: d.units.filter((u) => u.id !== unitToRemove.id),
      doctors: d.doctors.map((doc) => (doc.unitId === unitToRemove.id ? { ...doc, unitId: undefined } : doc)),
    }));
    setUnitToRemove(null);
  }

  function saveDoctor(doctor: Doctor) {
    update((d) => ({
      ...d,
      doctors: d.doctors.some((doc) => doc.id === doctor.id) ? d.doctors.map((doc) => (doc.id === doctor.id ? doctor : doc)) : [...d.doctors, doctor],
    }));
    setFormOpen(false);
    setEditing(null);
  }

  function deleteDoctorConfirmed() {
    if (!deleting) return;
    const id = deleting.id;
    update((d) => departmentWithoutDoctor(d, id));
  }

  function doctorName(id: string): string {
    return dept!.doctors.find((doc) => doc.id === id)?.name ?? id;
  }

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-3">
        <h4 className="font-medium">{t('setup.people.units', { units })}</h4>
        <p className="text-xs text-muted">{t('setup.people.units.hint')}</p>
        <div className="flex flex-col gap-2">
          {dept.units.map((unit) => (
            <div key={unit.id} className="flex flex-wrap items-center gap-2">
              <Field
                label={unitWord}
                value={unit.name}
                className="w-56"
                onChange={(e) =>
                  update((d) => ({ ...d, units: d.units.map((u) => (u.id === unit.id ? { ...u, name: e.target.value } : u)) }))
                }
              />
              <Button variant="danger" onClick={() => setUnitToRemove(unit)}>
                {t('setup.people.removeUnit')}
              </Button>
            </div>
          ))}
        </div>
        <div>
          <Button variant="secondary" onClick={addUnit}>
            {t('setup.people.addUnit', { unit: unitWord })}
          </Button>
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium">{t('setup.people.doctors')}</h4>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              {t('importDoctors.button')}
            </Button>
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              {t('setup.people.addDoctor')}
            </Button>
          </div>
        </div>
        {doctors.length === 0 ? (
          <p className="text-sm text-muted">{t('setup.people.noDoctors')}</p>
        ) : (
          <Table>
            <thead>
              <tr className="border-b border-surface-2 text-start">
                <th className="p-2 text-start">{t('setup.col.name')}</th>
                <th className="p-2 text-start">{t('setup.col.grade')}</th>
                <th className="p-2 text-start">{t('setup.col.unit', { unit: unitWord })}</th>
                <th className="p-2 text-start">{t('setup.col.phone')}</th>
                <th className="p-2 text-start">{t('setup.col.orDays')}</th>
                <th className="p-2 text-start">{t('setup.col.clinics')}</th>
                <th className="p-2 text-start">{t('setup.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {doctors.map((doc) => {
                const grade = dept.grades.find((g) => g.id === doc.gradeId);
                const unit = dept.units.find((u) => u.id === doc.unitId);
                return (
                  <tr key={doc.id} className="border-b border-surface-2">
                    <td className="p-2">{doc.name}</td>
                    <td className="p-2">{grade ? grade.name : <Badge variant="strict">{t('setup.doctor.gradeMissing')}</Badge>}</td>
                    <td className="p-2">{unit?.name ?? '—'}</td>
                    <td className="p-2">{doc.phone ?? '—'}</td>
                    <td className="p-2">{(doc.sessions?.orWeekdays ?? []).map(weekdayShortLabel).join(', ') || '—'}</td>
                    <td className="p-2">{(doc.sessions?.clinics ?? []).map(clinicText).join(', ') || '—'}</td>
                    <td className="flex gap-2 p-2">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEditing(doc);
                          setFormOpen(true);
                        }}
                      >
                        {t('setup.people.editDoctor')}
                      </Button>
                      <Button variant="danger" onClick={() => setDeleting(doc)}>
                        {t('setup.people.deleteDoctor')}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      {importOpen && <ImportDoctorsDialog onClose={() => setImportOpen(false)} />}

      <Dialog open={formOpen} onClose={() => setFormOpen(false)}>
        <div className="flex max-h-[80vh] w-[36rem] flex-col gap-3 overflow-y-auto">
          <h3 className="text-lg font-medium">{editing ? t('setup.people.editDoctorTitle') : t('setup.people.addDoctorTitle')}</h3>
          {/* Mounted only while open, so the form seeds its state from `editing` fresh each time. */}
          {formOpen && (
            <DoctorForm
              initial={editing}
              grades={nonResidentGrades}
              units={dept.units}
              slots={dept.slots}
              unitName={unitWord}
              onSave={saveDoctor}
              onCancel={() => {
                setFormOpen(false);
                setEditing(null);
              }}
            />
          )}
        </div>
      </Dialog>

      <DoctorDeleteDialog
        doctor={deleting}
        attachments={dept.attachments}
        doctorName={doctorName}
        onConfirm={deleteDoctorConfirmed}
        onClose={() => setDeleting(null)}
      />

      <Dialog open={!!unitToRemove} onClose={() => setUnitToRemove(null)}>
        <div className="flex w-96 flex-col gap-3">
          <h3 className="text-lg font-medium">{t('setup.people.removeUnit.title', { unit: unitWord })}</h3>
          <p className="text-sm text-muted">
            {t('setup.people.removeUnit.prompt', {
              unit: unitWord,
              count: dept.doctors.filter((doc) => doc.unitId === unitToRemove?.id).length,
            })}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setUnitToRemove(null)}>
              {t('setup.doctor.cancel')}
            </Button>
            <Button variant="danger" onClick={removeUnitConfirmed}>
              {t('setup.people.removeUnit.confirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
