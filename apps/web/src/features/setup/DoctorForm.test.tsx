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

  it('unticking the only OR Day removes sessions entirely', () => {
    const onSave = vi.fn();
    render(
      <DoctorForm
        initial={{ id: 'dr-1', name: 'Test Consultant', gradeId: 'attending', sessions: { orWeekdays: [0] } }}
        grades={grades}
        units={[]}
        slots={[]}
        unitName="Unit"
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    const orDays = within(screen.getByRole('group', { name: 'OR Days' }));
    expect((orDays.getByRole('checkbox', { name: 'Sunday' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(orDays.getByRole('checkbox', { name: 'Sunday' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const doctor = onSave.mock.calls[0]![0] as Doctor;
    expect(doctor.sessions).toBeUndefined();
  });

  it('clearing the only Exception removes it entirely', () => {
    const onSave = vi.fn();
    render(
      <DoctorForm
        initial={{ id: 'dr-1', name: 'Test Consultant', gradeId: 'attending', exception: { maxCallsPerMonth: 5 } }}
        grades={grades}
        units={[]}
        slots={[]}
        unitName="Unit"
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    const input = screen.getByLabelText('Maximum Calls per month') as HTMLInputElement;
    expect(input.value).toBe('5');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const doctor = onSave.mock.calls[0]![0] as Doctor;
    expect(doctor.exception).toBeUndefined();
  });

  it('an Exception of 0 survives re-editing', () => {
    const onSave = vi.fn();
    render(
      <DoctorForm
        initial={{
          id: 'dr-1',
          name: 'Test Consultant',
          gradeId: 'attending',
          exception: { maxWeekendsPerMonth: 0, maxCallsPerMonth: 5 },
        }}
        grades={grades}
        units={[]}
        slots={[]}
        unitName="Unit"
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    expect((screen.getByLabelText('Maximum weekends on call per month') as HTMLInputElement).value).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const doctor = onSave.mock.calls[0]![0] as Doctor;
    expect(doctor.exception).toEqual({ maxWeekendsPerMonth: 0, maxCallsPerMonth: 5 });
  });
});


describe('218b FTE control', () => {
  it('saves a fraction, refuses blank, and removes full-time from JSON', () => {
    const onSave = vi.fn();
    render(<DoctorForm initial={{ id: 'd', name: 'Doctor A', gradeId: 'attending' }} grades={grades} units={[]} slots={[]} unitName="Unit" onSave={onSave} onCancel={vi.fn()} />);
    const field = screen.getByLabelText('Contracted fraction (FTE)');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(field, { target: { value: '0.6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave.mock.calls[0]![0].contractedFraction).toBe(0.6);
    fireEvent.change(field, { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(JSON.stringify(onSave.mock.calls[1]![0])).not.toContain('contractedFraction');
  });
});
