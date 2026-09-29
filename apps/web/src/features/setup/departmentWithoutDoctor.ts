import type { Department, Id } from '@rota/engine';

/**
 * A department without the doctor: their Attachments go too, and the
 * Academic Day's Also released / Not released lists drop them. The one
 * deletion path, shared by the Units-and-consultants and Residents steps.
 */
export function departmentWithoutDoctor(dept: Department, id: Id): Department {
  return {
    ...dept,
    doctors: dept.doctors.filter((doc) => doc.id !== id),
    attachments: dept.attachments.filter((a) => a.residentId !== id && a.consultantId !== id),
    academicDay: dept.academicDay && {
      ...dept.academicDay,
      alsoReleased: dept.academicDay.alsoReleased?.filter((doctorId) => doctorId !== id),
      notReleased: dept.academicDay.notReleased?.filter((doctorId) => doctorId !== id),
    },
  };
}
