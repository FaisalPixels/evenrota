import type { Department } from '@rota/engine';
import { sampleDepartment } from './sample';

/**
 * The doctor-facing demo department: the sample department's exact shape
 * (ids, Grades, Slots and rules) with invented display names, so a hosted
 * demo never opens on test-style doctor codes. The sample itself is left
 * untouched: every E2E spec seeds from it and asserts on its codes.
 *
 * Names are freshly invented for this file and were checked to appear
 * nowhere else in the repo, fixtures and goldens included. Never copy a
 * name from a fixture into this list.
 */
const DEMO_NAMES = [
  // Consultants (the sample's first four doctors, in order).
  'Layla Khoury',
  'Arjun Mehta',
  'Elena Petrova',
  'Kenji Sato',
  // Senior Residents.
  'Fatima Qureshi',
  'Priya Sharma',
  'Jonas Weber',
  'Mei Chen',
  // Junior Residents.
  'Hana Khalil',
  'Ananya Rao',
  'Sofia Rossi',
  'Hiro Nakamura',
  'Chidi Okafor',
  'Amara Diallo',
  'Lucas Silva',
  'Ingrid Larsen',
];

export function demoDepartment(): Department {
  const base = sampleDepartment();
  return {
    ...base,
    id: 'demo',
    name: 'Example General Hospital: General Surgery (invented)',
    doctors: base.doctors.map((d, i) => ({ ...d, name: DEMO_NAMES[i]! })),
  };
}
