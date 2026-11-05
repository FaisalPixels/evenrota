import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Call, ISODate, RuleBreak, ValidationResult } from '@rota/engine';
import type { DepartmentRecord } from '../../state/types';
import { newDepartmentRecord } from '../../state/factory';
import { RotaGrid, type SelectedCell } from './RotaGrid';

const MONTH = '2026-04' as const;

function departmentWith(parts: Partial<DepartmentRecord['department']> = {}): DepartmentRecord['department'] {
  const record = newDepartmentRecord('Grid Test Department', 'saudi-scfhs');
  return {
    ...record.department,
    weekendDays: [5, 6],
    doctors: [
      { id: 'dr-1', name: 'سالم الحربي', gradeId: 'junior' },
      { id: 'dr-2', name: 'Resident Two', gradeId: 'junior' },
    ],
    slots: [
      { id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } },
      { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, weekdays: [4] },
    ],
    ...parts,
  };
}

function recordWith(department: DepartmentRecord['department'], months: DepartmentRecord['months'] = {}): DepartmentRecord {
  const record = newDepartmentRecord('Grid Test Department', 'saudi-scfhs');
  return { ...record, setupComplete: true, firstMonth: MONTH, department, months };
}

function validationWith(breaks: RuleBreak[]): ValidationResult {
  return { breaks, empty: [], fairness: [], strictCost: 0, softCost: 0 };
}

function renderGrid(
  department: DepartmentRecord['department'],
  calls: Call[] = [],
  breaks: RuleBreak[] = [],
  onSelect = vi.fn(),
  pinned: Call[] = [],
  draftCalls: Call[] = calls,
) {
  const record = recordWith(department, { [MONTH]: { month: MONTH, draft: draftCalls, pinned, revisions: [] } });
  render(<RotaGrid record={record} month={MONTH} calls={calls} pinned={pinned} validation={validationWith(breaks)} selected={null} onSelect={onSelect} />);
  return onSelect;
}

function cell(date: string, slotId: string) {
  return screen.getByTestId(`cell-${date}-${slotId}`);
}

describe('RotaGrid', () => {
  it('renders one column per Slot in the department order, one row per date', () => {
    renderGrid(departmentWith());
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Date', 'Junior Ward', 'Junior ER']);
    // April 2026 has 30 days.
    expect(screen.getAllByRole('row')).toHaveLength(31);
  });

  it('ignores Calls whose Slot no longer exists: no crash, no phantom column (plan 206y step 4)', () => {
    // A published Revision still names the removed Slot; the grid shows the view it is given.
    const dangling: Call[] = [
      { date: '2026-04-02', slotId: 'jr', doctorId: 'dr-1' },
      { date: '2026-04-02', slotId: 's-gone', doctorId: 'dr-2' },
    ];
    renderGrid(departmentWith(), dangling);
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Date', 'Junior Ward', 'Junior ER']);
    expect(screen.getByTestId('cell-2026-04-02-jr').textContent).toContain('سالم الحربي');
    expect(screen.queryByTestId('cell-2026-04-02-s-gone')).toBeNull();
  });

  it('shows the holder and maps a doctorId-less aggregate break to every cell in its slotIds on its dates', () => {
    const aggregate: RuleBreak = {
      ruleId: 'orDay',
      strength: 'strict',
      cost: 2,
      dates: ['2026-04-02'],
      slotIds: ['jr', 'er'],
      message: 'OR Day',
    };
    const calls: Call[] = [{ date: '2026-04-02', slotId: 'jr', doctorId: 'dr-1' }];
    renderGrid(departmentWith(), calls, [aggregate], vi.fn(), [calls[0]!]);

    // Both cells on 2 April carry the aggregate break badge, whichever Slot…
    expect(cell('2026-04-02', 'jr').textContent).toContain('1');
    expect(cell('2026-04-02', 'er').textContent).toContain('1');
    // …and no other date does.
    expect(cell('2026-04-03', 'jr').textContent).not.toContain('1');
    // The accessible label carries date, Slot, Doctor and break information.
    expect(cell('2026-04-02', 'jr').getAttribute('aria-label')).toBe('Junior Ward, Thu 2 Apr: سالم الحربي, pinned, 1 Strict break(s)');
  });

  it('shows Empty in the hard colour on unfilled cells', () => {
    renderGrid(departmentWith());
    const emptyCell = cell('2026-04-01', 'jr');
    expect(emptyCell.getAttribute('aria-label')).toBe('Junior Ward, Wed 1 Apr: Empty');
    expect(emptyCell.querySelector('span > span')!.className).toContain('text-hard');
  });

  it('marks pinned cells and counts breaks against the holder only', () => {
    const others: RuleBreak = {
      ruleId: 'callGap',
      strength: 'strict',
      cost: 1,
      doctorId: 'dr-2',
      dates: ['2026-04-02'],
      slotIds: ['er'],
      message: 'gap',
    };
    const calls: Call[] = [
      { date: '2026-04-02', slotId: 'jr', doctorId: 'dr-1' },
      { date: '2026-04-02', slotId: 'er', doctorId: 'dr-2' },
    ];
    renderGrid(departmentWith(), calls, [others], vi.fn(), [calls[0]!]);

    expect(cell('2026-04-02', 'jr').getAttribute('aria-label')).toContain('pinned');
    // The break belongs to dr-2, so dr-1's cell does not count it…
    expect(cell('2026-04-02', 'jr').getAttribute('aria-label')).not.toContain('break');
    // …and dr-2's own cell does.
    expect(cell('2026-04-02', 'er').getAttribute('aria-label')).toContain('1 Strict break(s)');
  });

  it('renders cells whose Slot does not run that day as greyed, non-interactive cells', () => {
    // The ER Slot runs only on Thursdays (weekday 4); 2 April 2026 is a Thursday, 3 April a Friday.
    renderGrid(departmentWith());
    expect(cell('2026-04-02', 'er').tagName).toBe('BUTTON');
    const off = cell('2026-04-03', 'er');
    expect(off.tagName).toBe('TD');
    expect(off.getAttribute('aria-label')).toBe('Junior ER does not run on Fri 3 Apr');
  });

  it('shades weekend rows', () => {
    // 3–4 April 2026 are Fri–Sat.
    renderGrid(departmentWith());
    const row = cell('2026-04-03', 'jr').closest('tr')!;
    expect(row.className).toContain('bg-surface-2');
    const weekdayRow = cell('2026-04-01', 'jr').closest('tr')!;
    expect(weekdayRow.className).not.toContain('bg-surface-2');
  });

  it('shows a Holiday name on rows the Holiday covers', () => {
    renderGrid(departmentWith({ holidays: [{ name: 'Arafah', from: '2026-04-03', to: '2026-04-04' }] }));
    expect(cell('2026-04-03', 'jr').closest('tr')!.firstElementChild!.textContent).toContain('Arafah');
    expect(cell('2026-04-01', 'jr').closest('tr')!.firstElementChild!.textContent).not.toContain('Arafah');
  });

  it('clicking a cell selects it', () => {
    const onSelect = vi.fn();
    renderGrid(departmentWith(), [], [], onSelect);
    fireEvent.click(cell('2026-04-14', 'jr'));
    expect(onSelect).toHaveBeenCalledWith({ date: '2026-04-14' as ISODate, slotId: 'jr' } satisfies SelectedCell);
  });

  it('shows recorded Call-back hours, including zero, from the displayed Calls in text and accessible labels', () => {
    const historical: Call[] = [
      { date: '2026-04-02', slotId: 'jr', doctorId: 'dr-1', callBackHours: 0 },
      { date: '2026-04-02', slotId: 'jr', doctorId: 'dr-2', callBackHours: 3 },
      { date: '2026-04-02', slotId: 'jr', doctorId: 'dr-3' },
    ];
    const currentDraft: Call[] = [{ date: '2026-04-02', slotId: 'jr', doctorId: 'dr-1', callBackHours: 9 }];
    const department = departmentWith({
      doctors: [
        { id: 'dr-1', name: 'Doctor One', gradeId: 'junior' },
        { id: 'dr-2', name: 'Doctor Two', gradeId: 'junior' },
        { id: 'dr-3', name: 'Doctor Three', gradeId: 'junior' },
      ],
    });

    renderGrid(department, historical, [], vi.fn(), [], currentDraft);

    const historicalCell = cell('2026-04-02', 'jr');
    expect(historicalCell.textContent).toContain('Call-back hours: 0 h');
    expect(historicalCell.textContent).toContain('Call-back hours: 3 h');
    expect(historicalCell.textContent).not.toContain('Call-back hours: 9 h');
    expect(historicalCell.getAttribute('aria-label')).toContain('Call-back hours: 0 h');
    expect(historicalCell.getAttribute('aria-label')).toContain('Call-back hours: 3 h');
    expect(historicalCell.getAttribute('aria-label')).not.toContain('Call-back hours: 9 h');
    expect(screen.getAllByText(/^Call-back hours:/)).toHaveLength(2);
    expect(historicalCell.textContent).toContain('Doctor Three');
  });
});

describe('call-type display (plan 220b)', () => {
  const night = { id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, presence: 'home' as const, tier: 'backup' as const, primarySlotId: 'er' };
  const department = () => departmentWith({ slots: [
    { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, weekdays: [4] },
    night,
  ] });

  it('headers show the bare name for an in-house primary and plain words otherwise, never a pill', () => {
    renderGrid(department());
    const headers = screen.getAllByRole('columnheader');
    expect(headers[1]!.textContent).toBe('Junior ER');
    expect(headers[2]!.textContent).toBe('Junior Ward · home, backup for Junior ER');
    // Plain text only: the suffix is a text node of the header, not a nested chip, badge or tile.
    expect(headers[2]!.querySelector('span, div, [data-testid*="chip"], [data-testid*="badge"]')).toBeNull();
    expect(screen.getByTestId('rota-grid-legend').textContent).toBe(
      'Junior Ward: home, backup for Junior ER · HC home call, PC post-call, NF night float',
    );
  });

  it('an all-default department shows no legend line', () => {
    renderGrid(departmentWith());
    expect(screen.queryByTestId('rota-grid-legend')).toBeNull();
  });

  it('aria labels carry the same words as the header', () => {
    renderGrid(department(), [{ date: '2026-04-02', slotId: 'jr', doctorId: 'dr-1' }]);
    expect(cell('2026-04-02', 'jr').getAttribute('aria-label')).toContain('Junior Ward · home, backup for Junior ER');
    expect(cell('2026-04-03', 'jr').getAttribute('aria-label')).toContain('Junior Ward · home, backup for Junior ER');
  });
});
