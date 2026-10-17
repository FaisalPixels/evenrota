import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { OpeningBalanceBanner } from './OpeningBalanceBanner';
import { newDepartmentRecord } from '../state/factory';
import type { DepartmentRecord } from '../state/types';

function record(): DepartmentRecord {
  const r = newDepartmentRecord('Banner Test Department', 'generic');
  return { ...r, firstMonth: '2026-05', setupComplete: true };
}

function renderBanner(record: DepartmentRecord, month: string) {
  const router = createMemoryRouter(
    [{ path: '/rota/:month', element: <OpeningBalanceBanner record={record} month={month} /> }],
    { initialEntries: [`/rota/${month}`] },
  );
  render(<RouterProvider router={router} />);
}

describe('OpeningBalanceBanner', () => {
  it('shows the missing warning in the first month and links to the step', () => {
    renderBanner(record(), '2026-05');
    expect(screen.getByText(/The Opening Balance is not filled in yet/)).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Fill it in' }).getAttribute('href')).toBe('/setup?step=opening');
  });

  it('names the skipped state explicitly', () => {
    const r = record();
    r.openingBalanceSkipped = true;
    renderBanner(r, '2026-05');
    expect(screen.getByText(/start from zero in May 2026/)).not.toBeNull();
  });

  it('hides once the balance is resolved', () => {
    const r = record();
    r.history = [{ date: '2026-04-30', slotId: 's1', doctorId: 'dr-a' }];
    renderBanner(r, '2026-05');
    expect(screen.queryByText(/Opening Balance/)).toBeNull();
  });

  it('hides in months after the first', () => {
    renderBanner(record(), '2026-06');
    expect(screen.queryByText(/Opening Balance/)).toBeNull();
  });
});
