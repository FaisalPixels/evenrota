import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { validateRota } from '@rota/engine';
import type { Call, ISODate, MonthKey, RuleBreak, ValidationResult } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { emptyMonth, newDepartmentRecord } from '../../state/factory';
import { monthInput } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import type { RotaMonthState } from '../rota/useRotaMonth';
import { SwapDialog } from './SwapDialog';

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

const MONTH = '2026-04' as MonthKey;
const FIRST = { date: '2026-04-01' as ISODate, slotId: 'jr' };
const SECOND = { date: '2026-04-02' as ISODate, slotId: 'jr' };

function department(): DepartmentRecord {
  const record = newDepartmentRecord('Swap Test Department', 'saudi-scfhs');
  return {
    ...record,
    department: {
      ...record.department,
      doctors: [
        { id: 'dr-1', name: 'Alice One', gradeId: 'junior' },
        { id: 'dr-2', name: 'Bob Two', gradeId: 'junior' },
        { id: 'dr-3', name: 'Cara Three', gradeId: 'junior' },
      ],
      slots: [
        { id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } },
        { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 12 } } },
      ],
    },
  };
}

function boundaryDepartment(following: Call): DepartmentRecord {
  const record = department();
  record.department.rules.minRest = { ...record.department.rules.minRest, strength: 'hard', hours: 8 };
  record.department.rules.postCallOff = { ...record.department.rules.postCallOff, strength: 'off' };
  record.department.slots = [
    { id: 'night-old', name: 'Night', gradeIds: ['junior'], count: { weekday: 1, weekend: 1 }, hours: { weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } } },
    { id: 'night-new', name: 'Night', gradeIds: ['junior'], count: { weekday: 1, weekend: 1 }, hours: { weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } } },
    { id: 'day', name: 'Day', gradeIds: ['junior'], count: { weekday: 1, weekend: 1 }, hours: { weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } } },
  ];
  record.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [following] };
  return record;
}

function calls(): Call[] {
  return [
    { doctorId: 'dr-1', date: FIRST.date, slotId: 'jr' },
    { doctorId: 'dr-2', date: SECOND.date, slotId: 'jr' },
    { doctorId: 'dr-3', date: '2026-04-03' as ISODate, slotId: 'er' },
  ];
}

function validation(breaks: RuleBreak[]): ValidationResult {
  return { breaks, empty: [], fairness: [], strictCost: breaks.filter((b) => b.strength === 'strict').length, softCost: 0 };
}

function breakOf(strength: RuleBreak['strength'], message: string): RuleBreak {
  return { ruleId: 'callGap', strength, cost: 1, dates: [FIRST.date], slotIds: ['jr'], message };
}

function rotaWith(callsNow: Call[], overrides: Partial<RotaMonthState> = {}): RotaMonthState {
  return {
    record: null,
    monthRecord: {
      month: MONTH,
      draft: callsNow,
      pinned: [],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: calls(), changes: [] }],
    },
    published: true,
    editing: true,
    calls: callsNow,
    pinned: [],
    validation: validation([]),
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
    ...overrides,
  };
}

/** The validator distinguishes the current Calls from the swapped ones by who holds 1 and 2 April. */
function validateSides(baseline: RuleBreak[], swappedSides: RuleBreak[]): EngineClient['validate'] {
  return vi.fn(async (input: { calls: Call[] }) => {
    const first = input.calls.find((c) => c.date === FIRST.date);
    const swapped = first?.doctorId === 'dr-2';
    return validation(swapped ? swappedSides : baseline);
  });
}

function engine(validate: EngineClient['validate']): EngineClient {
  return {
    generate: vi.fn(),
    validate,
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

function renderDialog(rota: RotaMonthState): { commitSwap: ReturnType<typeof vi.fn>; onClose: ReturnType<typeof vi.fn> } {
  const commitSwap = vi.fn();
  const onClose = vi.fn();
  render(<SwapDialog record={department()} month={MONTH} rota={{ ...rota, commitSwap }} first={FIRST} onClose={onClose} />);
  return { commitSwap, onClose };
}

describe('SwapDialog', () => {
  afterEach(() => setEngineForTests(null));

  it('lists every other filled cell, excludes the selected cell, and filters by doctor name', () => {
    setEngineForTests(engine(validateSides([], [])));
    const rota = rotaWith(calls());
    renderDialog(rota);

    // The first cell itself is never offered (a same-cell swap cannot be picked).
    expect(screen.queryByTestId(`swap-option-${FIRST.date}-jr`)).toBeNull();
    expect(screen.getByTestId(`swap-option-${SECOND.date}-jr`)).toBeTruthy();
    expect(screen.getByTestId('swap-option-2026-04-03-er')).toBeTruthy();

    fireEvent.change(screen.getByTestId('swap-filter'), { target: { value: 'cara' } });
    expect(screen.queryByTestId(`swap-option-${SECOND.date}-jr`)).toBeNull();
    expect(screen.getByTestId('swap-option-2026-04-03-er')).toBeTruthy();
  });

  it('previews added and removed Strict breaks and applies a confirmed swap to both cells', async () => {
    setEngineForTests(engine(validateSides([breakOf('strict', 'old gap stays here')], [breakOf('strict', 'new gap appears')])));
    const rota = rotaWith(calls());
    const { commitSwap, onClose } = renderDialog(rota);

    fireEvent.click(screen.getByTestId(`swap-option-${SECOND.date}-jr`));

    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());
    expect(screen.getByText('New breaks')).toBeTruthy();
    expect(screen.getByText('new gap appears')).toBeTruthy();
    expect(screen.getByText('Breaks removed')).toBeTruthy();
    expect(screen.getByText('old gap stays here')).toBeTruthy();

    const confirm = screen.getByTestId('swap-confirm');
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirm);

    expect(commitSwap).toHaveBeenCalledTimes(1);
    const [newCalls, swapCells] = commitSwap.mock.calls[0]!;
    expect(newCalls).toEqual([
      { doctorId: 'dr-2', date: FIRST.date, slotId: 'jr' },
      { doctorId: 'dr-1', date: SECOND.date, slotId: 'jr' },
      { doctorId: 'dr-3', date: '2026-04-03', slotId: 'er' },
    ]);
    expect(swapCells).toEqual([FIRST, SECOND]);
    expect(onClose).toHaveBeenCalled();
  });

  it('rejects a swap that introduces a new Hard break, showing the engine message, and applies nothing', async () => {
    setEngineForTests(engine(validateSides([], [breakOf('hard', 'Alice One is on Leave that day')])));
    const rota = rotaWith(calls());
    const { commitSwap } = renderDialog(rota);

    fireEvent.click(screen.getByTestId(`swap-option-${SECOND.date}-jr`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());

    expect(screen.getByText('Not possible — it would add Hard breaks:')).toBeTruthy();
    expect(screen.getByText('Alice One is on Leave that day')).toBeTruthy();
    expect((screen.getByTestId('swap-confirm') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId('swap-confirm'));
    expect(commitSwap).not.toHaveBeenCalled();
  });

  it('detects a new boundary pair when same-named Slots have distinct identities', async () => {
    const first = { date: '2026-04-30' as ISODate, slotId: 'night-old' };
    const second = { date: '2026-04-30' as ISODate, slotId: 'night-new' };
    const currentCalls: Call[] = [
      { doctorId: 'dr-1', ...first },
      { doctorId: 'dr-2', ...second },
    ];
    const record = boundaryDepartment({ doctorId: 'dr-1', date: '2026-05-01' as ISODate, slotId: 'day' });
    const boundaryValidate: EngineClient['validate'] = vi.fn(async (input: Parameters<EngineClient['validate']>[0]) => {
      if (input.month !== '2026-05') return validation([]);
      const previous = input.history?.find((item) => item.doctorId === 'dr-1' && item.date === first.date);
      const previousSlot = previous?.slotId ?? 'night-old';
      const item: RuleBreak = {
        ruleId: 'minRest', strength: 'hard', cost: 1, doctorId: 'dr-1',
        dates: [first.date, '2026-05-01'], slotIds: [previousSlot, 'day'],
        message: 'Amina Example has a 4-hour rest gap between Night and Day',
      };
      return validation([item]);
    });
    setEngineForTests(engine(boundaryValidate));
    const commitSwap = vi.fn();
    render(
      <SwapDialog
        record={record}
        month={MONTH}
        rota={rotaWith(currentCalls, { commitSwap })}
        first={first}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId(`swap-option-${second.date}-${second.slotId}`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());
    expect(screen.getByText('Not possible — it would add Hard breaks:')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Amina Example has a 4-hour rest gap between Night and Day');
    expect((screen.getByTestId('swap-confirm') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('swap-confirm'));
    expect(commitSwap).not.toHaveBeenCalled();
  });

  it('guards a rendered Swap that introduces a Hard weeklyHours boundary', async () => {
    const first = { date: '2026-04-30' as ISODate, slotId: 'night-old' };
    const second = { date: '2026-04-20' as ISODate, slotId: 'day' };
    const currentCalls: Call[] = [
      { doctorId: 'dr-2', ...first },
      { doctorId: 'dr-1', ...second },
    ];
    const record = boundaryDepartment({ doctorId: 'dr-1', date: '2026-05-01' as ISODate, slotId: 'day' });
    record.department.name = 'Example General Hospital: General Surgery (invented)';
    record.department.rules.minRest = { ...record.department.rules.minRest, strength: 'off' };
    record.department.rules.weeklyHours = {
      ...record.department.rules.weeklyHours,
      strength: 'hard',
      maxAverage: 8,
      windowDays: 7,
    };
    const weeklyBreak: RuleBreak = {
      ruleId: 'weeklyHours', strength: 'hard', cost: 0, doctorId: 'dr-1',
      dates: ['2026-04-30', '2026-05-01'], slotIds: ['night-old', 'day'],
      message: 'Weekly hours exceeded across the month boundary.',
    };
    const boundaryValidate = vi.fn(async (input: Parameters<EngineClient['validate']>[0]) => {
      if (input.month !== '2026-05') return validation([]);
      const crossedBoundary = input.history?.some(call => call.doctorId === 'dr-1' && call.date === '2026-04-30');
      return validation(crossedBoundary ? [weeklyBreak] : []);
    });
    setEngineForTests(engine(boundaryValidate));
    const commitSwap = vi.fn();
    render(
      <SwapDialog
        record={record}
        month={MONTH}
        rota={rotaWith(currentCalls, { commitSwap })}
        first={first}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId(`swap-option-${second.date}-${second.slotId}`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());
    expect(screen.getByText('Not possible — it would add Hard breaks:')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(weeklyBreak.message);
    expect((screen.getByTestId('swap-confirm') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('swap-confirm'));
    expect(commitSwap).not.toHaveBeenCalled();
    expect(boundaryValidate.mock.calls.some(([input]) => input.month === '2026-05' && input.allHardWindows === true)).toBe(true);
  });

  it('refuses a rendered Swap that adds a Session-only Hard rolling-hours boundary with no May Calls', async () => {
    const first = { date: '2026-04-30' as ISODate, slotId: 'night-old' };
    const second = { date: '2026-04-20' as ISODate, slotId: 'day' };
    const currentCalls: Call[] = [
      { doctorId: 'dr-2', ...first },
      { doctorId: 'dr-1', ...second },
    ];
    const swapped: Call[] = [
      { doctorId: 'dr-1', ...first },
      { doctorId: 'dr-2', ...second },
    ];
    const record = boundaryDepartment({ doctorId: 'dr-1', date: '2026-05-01' as ISODate, slotId: 'day' });
    record.department.name = 'Example General Hospital: General Surgery (invented)';
    record.department.doctors = record.department.doctors.map(doctor => doctor.id === 'dr-1'
      ? { ...doctor, activeFrom: '2026-04-20', activeTo: '2026-05-31', sessions: { orDates: ['2026-05-01'] } }
      : doctor);
    record.department.sessionHours = { orDay: 12 };
    for (const rule of Object.values(record.department.rules)) {
      if ('strength' in rule) rule.strength = 'off';
    }
    record.department.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 48 };
    record.months[MONTH] = { ...emptyMonth(MONTH), draft: currentCalls };
    record.months['2026-05'] = emptyMonth('2026-05');
    const virtualRecord = {
      ...record,
      months: { ...record.months, [MONTH]: { ...record.months[MONTH]!, draft: swapped, revisions: [] } },
    };
    const expected = validateRota({
      ...monthInput(virtualRecord, '2026-05'),
      calls: [],
      allHardWindows: true,
    }).breaks.find(item => item.ruleId === 'rollingHours' && item.strength === 'hard');
    expect(expected?.message).toContain('20 h');
    const validate = vi.fn(async (input: Parameters<EngineClient['validate']>[0]) => validateRota(input));
    setEngineForTests(engine(validate));
    const commitSwap = vi.fn();
    render(
      <SwapDialog
        record={record}
        month={MONTH}
        rota={rotaWith(currentCalls, { commitSwap })}
        first={first}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId(`swap-option-${second.date}-${second.slotId}`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());

    expect(screen.getByText('Not possible — it would add Hard breaks:')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(expected!.message);
    expect((screen.getByTestId('swap-confirm') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('swap-confirm'));
    expect(commitSwap).not.toHaveBeenCalled();
    expect(validate.mock.calls.some(([input]) => input.month === '2026-05' && input.allHardWindows === true)).toBe(true);
  });

  it('discards a Swap preview if the authoritative next-month Calls change during validation', async () => {
    const first = { date: '2026-04-30' as ISODate, slotId: 'night-old' };
    const second = { date: '2026-04-30' as ISODate, slotId: 'night-new' };
    const currentCalls: Call[] = [
      { doctorId: 'dr-1', ...first },
      { doctorId: 'dr-2', ...second },
    ];
    const record = boundaryDepartment({ doctorId: 'dr-1', date: '2026-05-01' as ISODate, slotId: 'day' });
    let finishBoundary!: (result: ValidationResult) => void;
    const pendingBoundary = new Promise<ValidationResult>((resolve) => { finishBoundary = resolve; });
    const validate: EngineClient['validate'] = vi.fn(async (input) => (
      input.month === '2026-05' ? pendingBoundary : validation([])
    ));
    setEngineForTests(engine(validate));
    const commitSwap = vi.fn();
    const onClose = vi.fn();
    const rota = rotaWith(currentCalls, { commitSwap });
    const view = render(<SwapDialog record={record} month={MONTH} rota={rota} first={first} onClose={onClose} />);

    fireEvent.click(screen.getByTestId(`swap-option-${second.date}-${second.slotId}`));
    await waitFor(() => expect(validate).toHaveBeenCalledTimes(4));
    const changed = structuredClone(record);
    changed.months['2026-05']!.draft = [{ doctorId: 'dr-3', date: '2026-05-01' as ISODate, slotId: 'day' }];
    view.rerender(<SwapDialog record={changed} month={MONTH} rota={rota} first={first} onClose={onClose} />);
    finishBoundary(validation([]));

    await waitFor(() => expect(screen.getByTestId('swap-error').textContent).toContain('The Draft changed while this swap was being checked'));
    expect(screen.queryByTestId('swap-preview')).toBeNull();
    expect(commitSwap).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('refuses Confirm when the authoritative next-month Calls changed after Swap preview', async () => {
    const first = { date: '2026-04-30' as ISODate, slotId: 'night-old' };
    const second = { date: '2026-04-30' as ISODate, slotId: 'night-new' };
    const currentCalls: Call[] = [
      { doctorId: 'dr-1', ...first },
      { doctorId: 'dr-2', ...second },
    ];
    const record = boundaryDepartment({ doctorId: 'dr-1', date: '2026-05-01' as ISODate, slotId: 'day' });
    const validate: EngineClient['validate'] = vi.fn(async () => validation([]));
    setEngineForTests(engine(validate));
    const commitSwap = vi.fn();
    const onClose = vi.fn();
    const rota = rotaWith(currentCalls, { commitSwap });
    const view = render(<SwapDialog record={record} month={MONTH} rota={rota} first={first} onClose={onClose} />);

    fireEvent.click(screen.getByTestId(`swap-option-${second.date}-${second.slotId}`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());
    const changed = structuredClone(record);
    changed.months['2026-05']!.draft = [{ doctorId: 'dr-3', date: '2026-05-01' as ISODate, slotId: 'day' }];
    view.rerender(<SwapDialog record={changed} month={MONTH} rota={rota} first={first} onClose={onClose} />);

    fireEvent.click(screen.getByTestId('swap-confirm'));
    await waitFor(() => expect(screen.getByTestId('swap-error').textContent).toContain('The Draft changed while this swap was being checked'));
    expect(commitSwap).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('fails clearly when the chosen second cell no longer holds a Call', async () => {
    setEngineForTests(engine(validateSides([], [])));
    const rota = rotaWith(calls());
    const commitSwap = vi.fn();
    const onClose = vi.fn();
    const view = render(<SwapDialog record={department()} month={MONTH} rota={{ ...rota, commitSwap }} first={FIRST} onClose={onClose} />);

    fireEvent.click(screen.getByTestId(`swap-option-${SECOND.date}-jr`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());

    // The second cell emptied after the preview (a concurrent edit).
    const emptied = calls().filter((c) => !(c.date === SECOND.date && c.slotId === 'jr'));
    view.rerender(<SwapDialog record={department()} month={MONTH} rota={rotaWith(emptied, { commitSwap })} first={FIRST} onClose={onClose} />);

    fireEvent.click(screen.getByTestId('swap-confirm'));
    await waitFor(() => expect(screen.getByTestId('swap-error').textContent).toContain('That cell is empty, so there is nothing to swap with.'));
    expect(commitSwap).not.toHaveBeenCalled();
  });

  it('never commits a swap previewed against a Draft that changed before Confirm (review finding 11)', async () => {
    setEngineForTests(engine(validateSides([], [])));
    const commitSwap = vi.fn();
    const onClose = vi.fn();
    const view = render(<SwapDialog record={department()} month={MONTH} rota={rotaWith(calls(), { commitSwap })} first={FIRST} onClose={onClose} />);

    fireEvent.click(screen.getByTestId(`swap-option-${SECOND.date}-jr`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());

    // Another cell changed after the preview: the checked Calls are not the current Draft.
    const changed = calls().map((c) => (c.slotId === 'er' ? { ...c, doctorId: 'dr-1' } : c));
    view.rerender(<SwapDialog record={department()} month={MONTH} rota={rotaWith(changed, { commitSwap })} first={FIRST} onClose={onClose} />);

    fireEvent.click(screen.getByTestId('swap-confirm'));
    expect(commitSwap).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('swap-error').textContent).toContain('The Draft changed while this swap was being checked'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('refuses a swap preview when only Call metadata changes before Confirm', async () => {
    setEngineForTests(engine(validateSides([], [])));
    const commitSwap = vi.fn();
    const onClose = vi.fn();
    const dept = department();
    const checkedCalls = calls().map((item) => item.date === SECOND.date ? { ...item, callBackHours: 2 } as Call : item);
    const view = render(<SwapDialog record={dept} month={MONTH} rota={rotaWith(checkedCalls, { commitSwap })} first={FIRST} onClose={onClose} />);

    fireEvent.click(screen.getByTestId(`swap-option-${SECOND.date}-jr`));
    await waitFor(() => expect(screen.getByTestId('swap-preview')).toBeTruthy());

    const changedCalls = checkedCalls.map((item) => item.date === SECOND.date ? { ...item, callBackHours: 9 } as Call : item);
    view.rerender(<SwapDialog record={dept} month={MONTH} rota={rotaWith(changedCalls, { commitSwap })} first={FIRST} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('swap-confirm'));

    await waitFor(() => expect(screen.getByTestId('swap-error').textContent).toContain('The Draft changed while this swap was being checked'));
    expect(commitSwap).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(changedCalls.map((item) => [item.date, item.slotId, item.doctorId])).toEqual(checkedCalls.map((item) => [item.date, item.slotId, item.doctorId]));
  });
});
