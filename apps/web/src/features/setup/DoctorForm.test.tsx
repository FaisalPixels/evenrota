import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { DoctorForm } from './DoctorForm';
import type { Doctor } from '@rota/engine';

const grades = [
  { id: 'attending', name: 'Attending', isResident: false },
  { id: 'junior', name: 'Junior Resident', isResident: true },
];

describe('DoctorForm', () => {
  it('ticking Sunday and adding Monday Afternoon saves the sessions', () => {
    const onSave = vi.fn();
    render(
      <DoctorForm initial={null} grades={grades} units={[]} slots={[]} unitName="Unit" onSave={onSave} onCancel={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test Consultant' } });
    const orDays = within(screen.getByRole('group', { name: 'OR Days' }));
    fireEvent.click(orDays.getByRole('checkbox', { name: 'Sunday' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add session' }));
    fireEvent.change(screen.getByLabelText('Weekday'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Part of day'), { target: { value: 'pm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const doctor = onSave.mock.calls[0]![0] as Doctor;
    expect(doctor.name).toBe('Test Consultant');
    expect(doctor.sessions).toEqual({ orWeekdays: [0], clinics: [{ weekday: 1, part: 'pm' }] });
  });

  it('a blank name blocks saving and shows the error', () => {
    const onSave = vi.fn();
    render(
      <DoctorForm initial={null} grades={grades} units={[]} slots={[]} unitName="Unit" onSave={onSave} onCancel={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Name is required')).not.toBeNull();
  });
});
