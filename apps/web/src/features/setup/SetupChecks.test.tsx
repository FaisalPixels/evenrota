import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Department } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';

vi.mock('../../i18n', () => ({
  t: (key: string) => key === 'setup.department.weekendDays.error' ? 'translated weekend warning' : key,
}));

import { SetupChecks } from './SetupChecks';

describe('SetupChecks', () => {
  it('renders the translated catalogue message for a legacy all-seven Department', () => {
    const department = {
      ...newDepartmentRecord('Setup checks test', 'generic').department,
      weekendDays: [0, 1, 2, 3, 4, 5, 6] as Department['weekendDays'],
    };

    render(<SetupChecks dept={department} />);

    expect(screen.getByText('translated weekend warning')).not.toBeNull();
    expect(screen.queryByText('Weekend days must leave at least one non-weekend day.')).toBeNull();
    expect(screen.getByText('The department has no Slots.')).not.toBeNull();
  });
});
