// Gate b (plan 010): doctor names and engine break messages render intact in
// Arabic — displayed exactly as the engine produced them, never normalised —
// in the grid cells, their accessible labels and the side panel.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Call, MonthKey, RuleBreak } from '@rota/engine';
import * as Engine from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import { RotaGrid } from './RotaGrid';
import { SlotPanel } from './SlotPanel';
import type { RotaMonthState } from './useRotaMonth';

const MONTH = '2026-04' as MonthKey;
const NAMES = ['د. سالم الحربي', 'د. نورة العتيبي', 'F. الغامدي'];

function department(): DepartmentRecord['department'] {
  const record = newDepartmentRecord('قسم التجربة', 'saudi-scfhs');
  return {
    ...record.department,
    weekendDays: [5, 6],
    doctors: NAMES.map((name, i) => ({ id: `dr-${i}`, name, gradeId: 'junior' })),
    slots: [{ id: 'jr', name: 'جناح النهاري', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
  };
}

function rotaWith(calls: Call[], breaks: RuleBreak[]): RotaMonthState {
  return {
    record: null,
    monthRecord: { month: MONTH, draft: calls, pinned: [], revisions: [] },
    published: false,
    editing: true,
    calls,
    pinned: [],
    validation: { breaks, empty: [], fairness: [], strictCost: 0, softCost: 0 },
    validating: false,
    validationError: null,
    generating: null,
    generateError: null,
    generateNotice: null,
    lastResult: null,
    generate: vi.fn(async () => {}),
    cancel: vi.fn(),
    assign: vi.fn(),
    togglePin: vi.fn(),
    applyCalls: vi.fn(),
    removeSlotCalls: vi.fn(),
    undo: vi.fn(),
    canUndo: false,
    makeChanges: vi.fn(),
    discardChanges: vi.fn(),
    kindOverrides: new Map(),
    commitSwap: vi.fn(),
    markCover: vi.fn(),
    recordCallBack: vi.fn(),
  };
}

describe('Arabic text in the editor', () => {
  it('renders Arabic doctor names in cells, accessible labels and the panel', () => {
    const calls: Call[] = [{ date: '2026-04-02', slotId: 'jr', doctorId: 'dr-0' }];
    const breaks: RuleBreak[] = [
      { ruleId: 'callGap', strength: 'strict', cost: 1, doctorId: 'dr-0', dates: ['2026-04-02'], slotIds: ['jr'], message: 'د. سالم الحربي has Calls on ١ Apr and ٤ Apr, 3 days apart (minimum ٣)' },
    ];
    const record: DepartmentRecord = {
      ...newDepartmentRecord('قسم التجربة', 'saudi-scfhs'),
      department: department(),
      months: { [MONTH]: { month: MONTH, draft: calls, pinned: [], revisions: [] } },
    };
    render(
      <div>
        <RotaGrid record={record} month={MONTH} calls={calls} pinned={[]} validation={{ breaks, empty: [] }} selected={null} onSelect={() => {}} />
        <SlotPanel
          record={record}
          month={MONTH}
          rota={rotaWith(calls, breaks)}
          selected={{ date: '2026-04-02', slotId: 'jr' }}
          onClose={() => {}}
        />
      </div>,
    );

    // The cell shows the Arabic name, and the accessible label carries date, Slot and Doctor.
    const cell = screen.getByTestId('cell-2026-04-02-jr');
    expect(cell.textContent).toContain('د. سالم الحربي');
    expect(cell.getAttribute('aria-label')).toBe('جناح النهاري, Thu 2 Apr: د. سالم الحربي, 1 Strict break(s)');
    // The break message renders verbatim, including Arabic-Indic digits in engine text.
    expect(screen.getByText('د. سالم الحربي has Calls on ١ Apr and ٤ Apr, 3 days apart (minimum ٣)')).not.toBeNull();
    // The panel's holder section shows the same name (the grid cell shows it too).
    const panel = screen.getByTestId('slot-panel');
    expect(panel.textContent).toContain('د. سالم الحربي');
  });

  it('lists and enables candidates with Arabic names, labels carrying the group and reasons', async () => {
    const engine: EngineClient = {
      generate: vi.fn(),
      validate: vi.fn(async () => ({ breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 })),
      whatWouldItTake: vi.fn(),
      candidates: vi.fn(async (): Promise<Engine.CandidateNote[]> => [
        { doctorId: 'dr-1', doctorName: 'د. نورة العتيبي', status: 'free', reasons: [] },
        { doctorId: 'dr-2', doctorName: 'F. الغامدي', status: 'blocked', reasons: ['في إجازة'] },
      ]),
      warmup: vi.fn(),
      cancel: vi.fn(),
    };
    setEngineForTests(engine);
    const record: DepartmentRecord = { ...newDepartmentRecord('قسم التجربة', 'saudi-scfhs'), department: department() };
    const rota = rotaWith([], []);
    render(<SlotPanel record={record} month={MONTH} rota={rota} selected={{ date: '2026-04-02', slotId: 'jr' }} onClose={() => {}} />);

    const free = await screen.findByRole<HTMLButtonElement>('button', { name: 'د. نورة العتيبي, Free' });
    expect(free.disabled).toBe(false);
    const blocked = screen.getByRole<HTMLButtonElement>('button', { name: 'F. الغامدي, Blocked: في إجازة' });
    expect(blocked.disabled).toBe(true);
    setEngineForTests(null);
  });
});
