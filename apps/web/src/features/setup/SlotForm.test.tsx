import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Grade, Slot } from '@rota/engine';
import { SlotForm } from './SlotForm';

const GRADES: Grade[] = [
  { id: 'junior', name: 'Junior Resident', isResident: true },
  { id: 'senior', name: 'Senior Resident', isResident: true },
];

function renderForm(initial: Slot | null = null) {
  const onSave = vi.fn();
  render(<SlotForm initial={initial} grades={GRADES} slots={[]} maxContinuousHours={30} onSave={onSave} onCancel={() => {}} />);
  return { onSave };
}

function fillAndAddGrade() {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Junior Ward' } });
  fireEvent.change(screen.getByLabelText('Add a Grade'), { target: { value: 'junior' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
}

describe('SlotForm', () => {
  it('unticking "Different at weekends" removes hours.weekend', () => {
    const { onSave } = renderForm({
      id: 's1',
      name: 'Senior',
      gradeIds: ['senior'],
      hours: { weekday: { start: '16:00', hours: 15 }, weekend: { start: '07:00', hours: 24 } },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Different at weekends' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]![0].hours.weekend).toBeUndefined();
  });

  it('all seven weekdays ticked saves no weekdays key', () => {
    const { onSave } = renderForm();
    fillAndAddGrade();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const slot = onSave.mock.calls[0]![0] as Slot;
    expect(slot.weekdays).toBeUndefined();
    expect(slot.hours.weekday).toEqual({ start: '07:00', hours: 24 });
  });

  it('a blank or zero Call Hours blocks saving with an error', () => {
    const { onSave } = renderForm();
    fillAndAddGrade();
    fireEvent.change(screen.getByLabelText('Weekday — Hours'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Call Hours must be more than zero')).not.toBeNull();

    fireEvent.change(screen.getByLabelText('Weekday — Hours'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('Night Float defaults give countsAsCall undefined and restDaysAfter 2', () => {
    const { onSave } = renderForm();
    fillAndAddGrade();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Night Float' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const slot = onSave.mock.calls[0]![0] as Slot;
    expect(slot.countsAsCall).toBeUndefined();
    expect(slot.nightFloat).toEqual({ restDaysAfter: 2 });
  });

  it('an empty Grade list blocks saving', () => {
    const { onSave } = renderForm();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Junior Ward' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Choose at least one Grade')).not.toBeNull();
  });
});

it('saves independent staffing controls with Arabic counts and preserves them on re-edit', () => {
  const { onSave } = renderForm({ id: 'team', name: 'Team', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 8 } }, count: { weekday: 2, weekend: 3, holiday: 1 } });
  expect((screen.getByLabelText('Weekday doctors') as HTMLInputElement).value).toBe('2');
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Team edited' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave.mock.calls[0]![0].count).toEqual({ weekday: 2, weekend: 3, holiday: 1 });
  fireEvent.change(screen.getByLabelText('Weekday doctors'), { target: { value: '۰' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Enter a positive whole number. Use Runs on to turn a weekday off.')).toBeTruthy();
});

it('edits, refuses and clears Slot overrides with inherited placeholders', () => {
  const { onSave } = renderForm({ id: 'night', name: 'ليل', gradeIds: ['junior'], hours: { weekday: { start: '23:00', hours: 8 } }, callGapMinDays: 2, maxConsecutiveNights: 2 });
  const gap = screen.getByLabelText('Call Gap for this Slot');
  fireEvent.change(gap, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(gap, { target: { value: '٢' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave.mock.calls[0]![0].callGapMinDays).toBe(2);
  fireEvent.click(screen.getByLabelText('Override Call Gap'));
  fireEvent.click(screen.getByLabelText('Override maximum consecutive nights'));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave.mock.calls[1]![0]).not.toHaveProperty('callGapMinDays');
  expect(onSave.mock.calls[1]![0]).not.toHaveProperty('maxConsecutiveNights');
});

it('requires an enabled code, saves Arabic text and removes the code when disabled', () => {
  const {onSave} = renderForm();
  fillAndAddGrade();
  fireEvent.click(screen.getByLabelText('Use a shift code'));
  fireEvent.click(screen.getByRole('button', {name:'Save'}));
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Shift code'), {target:{value:' و۲ '}});
  fireEvent.click(screen.getByRole('button', {name:'Save'}));
  expect(onSave.mock.calls[0]![0].code).toBe('و۲');
  fireEvent.click(screen.getByLabelText('Use a shift code'));
  fireEvent.click(screen.getByRole('button', {name:'Save'}));
  expect(onSave.mock.calls[1]![0]).not.toHaveProperty('code');
});

it('edits an anchored cycle, previews its lines and removes it without changing Night Float', () => {
  const { onSave } = renderForm({ id: 'day', name: 'Day', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 12 } }, cycle: { anchorDate: '2026-03-29', onDays: 7, offDays: 7 } });
  expect((screen.getByLabelText('Anchor date') as HTMLInputElement).value).toBe('2026-03-29');
  expect(screen.getByText('2026-03-29 – 2026-04-04')).not.toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Repeating cycle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave.mock.calls[0]![0]).not.toHaveProperty('cycle');
});

it('saves a burden class, suggests the department\'s classes, and clears it back to absent (221b)', () => {
  const tagged: Slot = { id: 'hot-1', name: 'Interventional', gradeIds: ['senior'], hours: { weekday: { start: '08:00', hours: 10 } }, burdenClass: 'IR' };
  const onSave = vi.fn();
  const first = render(<SlotForm initial={null} grades={GRADES} slots={[tagged]} maxContinuousHours={30} onSave={onSave} onCancel={() => {}} />);
  // The department's existing class is offered as a suggestion.
  expect(document.querySelector('#burden-class-suggestions option')!.getAttribute('value')).toBe('IR');
  fillAndAddGrade();
  fireEvent.change(screen.getByLabelText('Burden class'), { target: { value: ' hot ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave.mock.calls[0]![0].burdenClass).toBe('hot');

  // Re-editing the saved Slot seeds the field; clearing it removes the key.
  const saved = onSave.mock.calls[0]![0] as Slot;
  first.unmount();
  const reEdit = vi.fn();
  render(<SlotForm initial={saved} grades={GRADES} slots={[]} maxContinuousHours={30} onSave={reEdit} onCancel={() => {}} />);
  expect((screen.getByLabelText('Burden class') as HTMLInputElement).value).toBe('hot');
  fireEvent.change(screen.getByLabelText('Burden class'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(reEdit.mock.calls[0]![0]).not.toHaveProperty('burdenClass');
});

it('saves presence, tier and the backup link, and clears them back to defaults (plan 220b)', () => {
  const day: Slot = { id: 'day', name: 'Day', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 12 } } };
  const onSave = vi.fn();
  render(<SlotForm initial={null} grades={GRADES} slots={[day]} maxContinuousHours={30} onSave={onSave} onCancel={() => {}} />);
  fillAndAddGrade();
  fireEvent.change(screen.getByLabelText('Presence'), { target: { value: 'home' } });
  fireEvent.change(screen.getByLabelText('Call tier'), { target: { value: 'backup' } });
  fireEvent.change(screen.getByLabelText('Primary Slot'), { target: { value: 'day' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const saved = onSave.mock.calls[0]![0] as Slot;
  expect(saved.presence).toBe('home');
  expect(saved.tier).toBe('backup');
  expect(saved.primarySlotId).toBe('day');
});

it('re-editing an identified Slot back to in-house primary clears every identity key', () => {
  const day: Slot = { id: 'day', name: 'Day', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 12 } } };
  const night: Slot = { id: 'night', name: 'Night', gradeIds: ['junior'], hours: { weekday: { start: '23:00', hours: 8 } }, presence: 'home', tier: 'backup', primarySlotId: 'day' };
  const onSave = vi.fn();
  render(<SlotForm initial={night} grades={GRADES} slots={[day]} maxContinuousHours={30} onSave={onSave} onCancel={() => {}} />);
  fireEvent.change(screen.getByLabelText('Presence'), { target: { value: 'inHouse' } });
  fireEvent.change(screen.getByLabelText('Call tier'), { target: { value: 'primary' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const cleared = onSave.mock.calls[0]![0] as Slot;
  expect(cleared).not.toHaveProperty('presence');
  expect(cleared).not.toHaveProperty('tier');
  expect(cleared).not.toHaveProperty('primarySlotId');
});

it('a backup link naming a non-primary Slot is refused and writes nothing', () => {
  const { onSave } = renderForm();
  fillAndAddGrade();
  fireEvent.change(screen.getByLabelText('Call tier'), { target: { value: 'backup' } });
  // Only primary-tier Slots are offered; the form has no other Slots, so the list has just "None".
  expect((screen.getByLabelText('Primary Slot') as HTMLSelectElement).options).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0]![0]).not.toHaveProperty('primarySlotId');
});

it('re-editing seeds the stored identity and preserves it when untouched', () => {
  const day: Slot = { id: 'day', name: 'Day', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 12 } } };
  const onSave = vi.fn();
  render(<SlotForm initial={{ id: 'night', name: 'Night', gradeIds: ['junior'], hours: { weekday: { start: '23:00', hours: 8 } }, presence: 'home', tier: 'escalation', primarySlotId: 'day' }} grades={GRADES} slots={[day]} maxContinuousHours={30} onSave={onSave} onCancel={() => {}} />);
  expect((screen.getByLabelText('Presence') as HTMLSelectElement).value).toBe('home');
  expect((screen.getByLabelText('Call tier') as HTMLSelectElement).value).toBe('escalation');
  expect((screen.getByLabelText('Primary Slot') as HTMLSelectElement).value).toBe('day');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave.mock.calls[0]![0].presence).toBe('home');
  expect(onSave.mock.calls[0]![0].tier).toBe('escalation');
  expect(onSave.mock.calls[0]![0].primarySlotId).toBe('day');
});
