import { useState } from 'react';
import type { Attachment, Doctor } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Card, Dialog, Table } from '../../ui';
import { useDepartmentEditor } from './useDepartment';
import { unitLabel } from './labels';
import { dateRange } from './dates';
import { DoctorForm } from './DoctorForm';
import { DoctorDeleteDialog } from './DoctorDeleteDialog';
import { departmentWithoutDoctor } from './departmentWithoutDoctor';
import { ImportDoctorsDialog } from '../import-doctors/ImportDoctorsDialog';

/**
 * Wizard step 3: residents — their Grade, Training Level, phone and
 * Attachment to a consultant, whose OR Days and OPD Sessions they inherit.
 */
export function ResidentsStep() {
  const { record, dept, update } = useDepartmentEditor();
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<Doctor | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  if (!record || !dept) return null;

  const unitWord = unitLabel(record);
  const residentGradeIds = new Set(dept.grades.filter((g) => g.isResident).map((g) => g.id));
  const residents = dept.doctors.filter((doc) => residentGradeIds.has(doc.gradeId));
  const consultants = dept.doctors.filter((doc) => !residentGradeIds.has(doc.gradeId));

  /** The attachment covering today, else the earliest one, else nothing. */
  function currentAttachment(residentId: string): Attachment | undefined {
    const own = dept!.attachments.filter((a) => a.residentId === residentId);
    const today = new Date().toISOString().slice(0, 10);
    return own.find((a) => a.from <= today && today <= a.to) ?? [...own].sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  }

  function saveDoctor(doctor: Doctor, attachments: Attachment[]) {
    update((d) => ({
      ...d,
      doctors: d.doctors.some((doc) => doc.id === doctor.id) ? d.doctors.map((doc) => (doc.id === doctor.id ? doctor : doc)) : [...d.doctors, doctor],
      attachments: [...d.attachments.filter((a) => a.residentId !== doctor.id), ...attachments],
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium">{t('setup.residents.heading')}</h4>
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
              {t('setup.residents.add')}
            </Button>
          </div>
        </div>
        {residents.length === 0 ? (
          <p className="text-sm text-muted">{t('setup.residents.none')}</p>
        ) : (
          <Table>
            <thead>
              <tr className="border-b border-surface-2">
                <th className="p-2 text-start">{t('setup.col.name')}</th>
                <th className="p-2 text-start">{t('setup.col.grade')}</th>
                <th className="p-2 text-start">{t('setup.col.trainingLevel')}</th>
                <th className="p-2 text-start">{t('setup.col.unit', { unit: unitWord })}</th>
                <th className="p-2 text-start">{t('setup.col.phone')}</th>
                <th className="p-2 text-start">{t('setup.col.attachment')}</th>
                <th className="p-2 text-start">{t('setup.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {residents.map((doc) => {
                const grade = dept.grades.find((g) => g.id === doc.gradeId);
                const unit = dept.units.find((u) => u.id === doc.unitId);
                const attachment = currentAttachment(doc.id);
                return (
                  <tr key={doc.id} className="border-b border-surface-2">
                    <td className="p-2">{doc.name}</td>
                    <td className="p-2">{grade?.name ?? doc.gradeId}</td>
                    <td className="p-2">{doc.trainingLevel ? `R${doc.trainingLevel}` : '—'}</td>
                    <td className="p-2">{unit?.name ?? '—'}</td>
                    <td className="p-2">{doc.phone ?? '—'}</td>
                    <td className="p-2">
                      {attachment
                        ? t('setup.residents.attachmentCell', {
                            consultant: doctorName(attachment.consultantId),
                            range: dateRange(attachment.from, attachment.to),
                          })
                        : '—'}
                    </td>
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
          <h3 className="text-lg font-medium">{editing ? t('setup.residents.editTitle') : t('setup.residents.addTitle')}</h3>
          {/* Mounted only while open, so the form seeds its state from `editing` fresh each time. */}
          {formOpen && (
            <DoctorForm
              initial={editing}
              resident
              grades={dept.grades.filter((g) => g.isResident)}
              units={dept.units}
              slots={dept.slots}
              unitName={unitWord}
              consultants={consultants}
              attachments={editing ? dept.attachments.filter((a) => a.residentId === editing.id) : []}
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
    </div>
  );
}
