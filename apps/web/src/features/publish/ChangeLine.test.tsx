import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Department } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import type { RevisionChange } from '../../state/types';
import { ChangeLine } from './ChangeLine';

const department = (): Department => ({
  ...newDepartmentRecord('ChangeLine Test', 'generic').department,
  doctors: [{ id: 'dr-1', name: 'Doctor One', gradeId: 'junior' }],
  slots: [{ id: 's-1', name: 'Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
});

const change = (partial: Partial<RevisionChange> = {}): RevisionChange => ({
  date: '2026-04-02',
  slotId: 's-1',
  to: 'dr-1',
  kind: 'assign',
  ...partial,
});

describe('ChangeLine', () => {
  it('names the Slot and resolves the doctor', () => {
    render(<ChangeLine change={change()} department={department()} />);
    expect(screen.getByText('Ward on Thu 2 Apr: nobody → Doctor One')).toBeTruthy();
  });

  it('says "Removed Slot" for a change whose Slot no longer exists (plan 206y step 4)', () => {
    render(<ChangeLine change={change({ slotId: 's-gone', kind: 'cover' })} department={department()} />);
    expect(screen.getByText('Removed Slot on Thu 2 Apr: nobody → Doctor One')).toBeTruthy();
  });
});
