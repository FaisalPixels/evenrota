import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  }
});

function renderSetup() {
  const router = createMemoryRouter(routes, { initialEntries: ['/setup?step=residents'] });
  render(<RouterProvider router={router} />);
}

describe('ImportDoctorsDialog', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Import Test Department', 'saudi-scfhs');
  });

  it('walks paste → columns → review and confirms two doctors', async () => {
    renderSetup();

    fireEvent.click(screen.getByRole('button', { name: 'Import doctors' }));
    fireEvent.change(screen.getByLabelText('Paste from a spreadsheet'), {
      target: { value: 'Name\tGrade\tLevel\tMobile\tUnit\nTest A\tJunior Resident\tR2\t0500000001\tUnit 1\nTest B\tJunior Resident\tR2\t0500000002\tUnit 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    // Paste parsing is async (papaparse loads on demand), so wait for it.
    await screen.findByText('First row is a header');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('2 doctors will be added, 1 new Units.')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByText('2 doctors added.')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.getByRole('row', { name: /Test A/ })).not.toBeNull();
  });

  it('counts new Unit names that differ only in case or spacing as one new Unit', async () => {
    renderSetup();

    fireEvent.click(screen.getByRole('button', { name: 'Import doctors' }));
    fireEvent.change(screen.getByLabelText('Paste from a spreadsheet'), {
      target: { value: 'Name\tGrade\tUnit\nTest A\tJunior Resident\tUnit New\nTest B\tJunior Resident\tunit  NEW' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('First row is a header');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('2 doctors will be added, 1 new Units.')).not.toBeNull();
  });

  it('marks the review table\'s header cells as column headers (plan 206y step 10)', async () => {
    renderSetup();

    fireEvent.click(screen.getByRole('button', { name: 'Import doctors' }));
    fireEvent.change(screen.getByLabelText('Paste from a spreadsheet'), {
      target: { value: 'Name\tGrade\nTest A\tJunior Resident' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('First row is a header');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const headers = screen.getAllByRole('columnheader');
    expect(headers.length).toBeGreaterThan(0);
    for (const header of headers) expect(header.getAttribute('scope')).toBe('col');
  });
});


it('218b refuses unsafe FTE until corrected in review and writes Arabic fractional digits', async () => {
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('FTE import', 'generic');
  renderSetup();
  fireEvent.click(screen.getByRole('button', {name: 'Import doctors'}));
  fireEvent.change(screen.getByLabelText('Paste from a spreadsheet'), {target: {value: 'Name\tGrade\tFTE\nسارة أحمد\tJunior Resident\t0'}});
  fireEvent.click(screen.getByRole('button', {name: 'Continue'}));
  await screen.findByText('First row is a header');
  fireEvent.click(screen.getByRole('button', {name: 'Continue'}));
  const input = screen.getByLabelText('FTE of سارة أحمد');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect((screen.getByRole('button', {name: 'Import'}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, {target: {value: '٠٫٦'}});
  expect(input.getAttribute('aria-invalid')).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: 'Import'}));
  const state = useAppStore.getState().state;
  const dept = state.departments.find(r => r.department.id === state.activeDepartmentId)!.department;
  expect(dept.doctors.at(-1)).toMatchObject({name: 'سارة أحمد', contractedFraction: 0.6});
});
