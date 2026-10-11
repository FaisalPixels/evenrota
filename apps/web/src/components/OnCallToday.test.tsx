import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { sampleDepartment } from '../engine/sample';
import { defaultDepartmentRecordFields } from '../state/factory';
import type { DepartmentRecord } from '../state/types';
import { doctorHue } from './doctorColor';
import { OnCallToday } from './OnCallToday';

function recordWith(calls: { date: string; slotId: string; doctorId: string }[]): DepartmentRecord {
  const department = sampleDepartment();
  department.doctors = department.doctors.map((d, i) => (i === 0 ? { ...d, phone: '0500000001' } : d));
  return {
    department,
    presetId: 'generic',
    ...defaultDepartmentRecordFields(department.name),
    setupComplete: true,
    firstMonth: '2026-04',
    months: { '2026-04': { month: '2026-04', draft: calls as never, pinned: [], revisions: [] } },
  } as DepartmentRecord;
}

function show(record: DepartmentRecord, date: string) {
  const router = createMemoryRouter([{ path: '/', element: <OnCallToday record={record} date={date as never} /> }]);
  render(<RouterProvider router={router} />);
}

describe('OnCallToday', () => {
  it('lists the day’s On-call Team in Slot order, with a call link for doctors who have a phone', () => {
    const dept = sampleDepartment();
    const [first, second] = dept.slots;
    const doctor = dept.doctors[0]!;
    show(recordWith([
      { date: '2026-04-02', slotId: first!.id, doctorId: doctor.id },
      { date: '2026-04-03', slotId: second!.id, doctorId: dept.doctors[1]!.id },
    ]), '2026-04-02');

    expect(screen.getByRole('heading', { name: 'On call today' })).not.toBeNull();
    expect(screen.getAllByText(doctor.name).length).toBeGreaterThan(0);
    const call = screen.getByRole('link', { name: `Call ${doctor.name}` });
    expect(call.getAttribute('href')).toBe('tel:0500000001');
    // Slots with nobody today read Empty; another day's Calls are not shown.
    expect(screen.getAllByText('Empty').length).toBe(dept.slots.length - 1);
    expect(screen.queryByText(dept.doctors[1]!.name)).toBeNull();
  });

  it('draws the initials in the identity avatar colour, white text on oklch(0.53 0.13 hue) (DECISIONS §34)', () => {
    const dept = sampleDepartment();
    const doctor = dept.doctors[0]!;
    show(recordWith([{ date: '2026-04-02', slotId: dept.slots[0]!.id, doctorId: doctor.id }]), '2026-04-02');
    const initials = document.querySelector<HTMLElement>('li > span[aria-hidden="true"]')!;
    expect(initials.textContent).toBe(doctor.name.slice(0, 2).toUpperCase());
    expect(initials.getAttribute('style')).toContain(`background-color: oklch(0.53 0.13 ${doctorHue(doctor.id)})`);
    expect(initials.style.color).toBe('rgb(255, 255, 255)');
  });

  it('draws the empty-Slot badge with the on-hard token pair, which passes AA on the hard colour in both modes (plan 206d)', () => {
    const dept = sampleDepartment();
    show(recordWith([{ date: '2026-04-02', slotId: dept.slots[0]!.id, doctorId: dept.doctors[0]!.id }]), '2026-04-02');
    const badges = [...document.querySelectorAll<HTMLElement>('li > span[aria-hidden="true"]')];
    const empty = badges.filter((el) => el.style.backgroundColor === 'var(--color-hard)');
    expect(empty.length).toBe(dept.slots.length - 1);
    for (const badge of empty) expect(badge.style.color).toBe('var(--color-on-hard)');
  });

  it('says so when no rota covers the day', () => {
    show(recordWith([]), '2026-04-02');
    expect(screen.getByText('No rota covers today (Thu 2 Apr) yet.')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Open the Rota' }).getAttribute('href')).toBe('/rota/2026-04');
  });
});
