/** Shared department fixture for the export feature tests (plan 012). */
import type { Call } from '@rota/engine';
import { emptyMonth, newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';

type Builder = (record: DepartmentRecord) => void;

function doctor(record: DepartmentRecord, name: string, gradeId: string, unitId?: string, phone?: string): string {
  const id = `id-${name.replace(/\W+/g, '-').toLowerCase()}`;
  record.department.doctors.push({ id, name, gradeId, ...(unitId ? { unitId } : {}), ...(phone ? { phone } : {}) });
  return id;
}

function slot(record: DepartmentRecord, name: string): string {
  const id = `slot-${name.replace(/\W+/g, '-').toLowerCase()}`;
  record.department.slots.push({ id, name, gradeIds: [], hours: { weekday: { start: '16:00', hours: 15 } } });
  return id;
}

function unit(record: DepartmentRecord, name: string): string {
  const id = `unit-${name.toLowerCase()}`;
  record.department.units.push({ id, name });
  return id;
}

/** A small two-Unit department with residents attached and a published May 2026. */
export function department(...builders: Builder[]): DepartmentRecord {
  const record = newDepartmentRecord('General Surgery', 'saudi-scfhs');
  record.department.holidays.push({ name: 'Eid Adha', from: '2026-05-27', to: '2026-05-30' });
  record.exportLayout = {
    organisation: 'TEST HEALTH NETWORK',
    title: 'GENERAL SURGERY ROTA',
    signatures: [{ name: 'Dr. A. B. Sample', title: 'Chairman' }],
    includePhonesInHtml: false,
  };

  const [consultant, assistant, senior, junior] = record.department.grades.map((grade) => grade.id);
  const u1 = unit(record, 'Alpha');
  const u2 = unit(record, 'Beta');
  const c1 = doctor(record, 'Dr. Cons One', consultant, u1);
  const c2 = doctor(record, 'Dr. Cons Two', consultant, u2);
  doctor(record, 'Dr. Ass One', assistant, u1);
  doctor(record, 'Dr. Sen One', senior, u1);
  doctor(record, 'Dr. Sen Two', senior, u2);
  const j1 = doctor(record, 'Dr. Jun One', junior, u1, '0500000001');
  const j2 = doctor(record, 'Dr. Jun Two', junior, u1);
  record.department.attachments.push(
    { residentId: record.department.doctors.find((d) => d.name === 'Dr. Sen One')!.id, consultantId: c1, from: '2026-01-01', to: '2026-07-31' },
    { residentId: record.department.doctors.find((d) => d.name === 'Dr. Sen Two')!.id, consultantId: c2, from: '2026-01-01', to: '2026-07-31' },
    { residentId: j1, consultantId: c1, from: '2026-01-01', to: '2026-07-31' },
    { residentId: j2, consultantId: c1, from: '2026-01-01', to: '2026-07-31' },
  );

  const clinic = slot(record, 'Consultant');
  const ward = slot(record, 'Junior Ward');
  const calls: Call[] = [
    { date: '2026-05-12', slotId: clinic, doctorId: c1 },
    { date: '2026-05-12', slotId: ward, doctorId: j1 },
  ];
  record.months['2026-05'] = {
    ...emptyMonth('2026-05'),
    draft: calls,
    revisions: [{ number: 1, publishedAt: '2026-05-04T12:00:00', calls, changes: [] }],
  };
  for (const build of builders) build(record);
  return record;
}
