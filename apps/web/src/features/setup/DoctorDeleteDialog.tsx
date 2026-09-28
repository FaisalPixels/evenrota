import { t } from '../../i18n';
import { Button, Dialog } from '../../ui';
import { dateRange } from './dates';
import type { Attachment, Doctor } from '@rota/engine';

export interface DoctorDeleteDialogProps {
  doctor: Doctor | null;
  /** All of the department's Attachments. */
  attachments: Attachment[];
  /** Resident → consultant name lookup, for the "what goes" list. */
  doctorName(id: string): string;
  onConfirm(): void;
  onClose(): void;
}

/**
 * Deleting a Doctor also deletes their Attachments (as resident or as
 * consultant); this confirmation lists what goes before anything happens.
 */
export function DoctorDeleteDialog({ doctor, attachments, doctorName, onConfirm, onClose }: DoctorDeleteDialogProps) {
  if (!doctor) return null;
  const asResident = attachments.filter((a) => a.residentId === doctor.id);
  const asConsultant = attachments.filter((a) => a.consultantId === doctor.id);
  const lines = [
    ...asResident.map((a) => t('setup.doctor.delete.asResident', { consultant: doctorName(a.consultantId), range: dateRange(a.from, a.to) })),
    ...asConsultant.map((a) => t('setup.doctor.delete.asConsultant', { resident: doctorName(a.residentId), range: dateRange(a.from, a.to) })),
  ];
  return (
    <Dialog open={!!doctor} onClose={onClose}>
      <div className="flex w-96 flex-col gap-3">
        <h3 className="text-lg font-medium">{t('setup.doctor.delete.title', { name: doctor.name })}</h3>
        {lines.length > 0 ? (
          <div className="text-sm text-muted">
            <p>{t('setup.doctor.delete.prompt')}</p>
            <ul className="mt-1 flex list-disc flex-col gap-1 ps-5">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-muted">{t('setup.doctor.delete.noAttachments')}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('setup.doctor.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {t('setup.doctor.delete.confirm')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
