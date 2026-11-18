import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { validateRota } from '@rota/engine';
import type { Call, CandidateNote, ISODate, MonthKey, RuleBreak, ValidationResult, WhatWouldItTake } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { emptyMonth, newDepartmentRecord } from '../../state/factory';
import { monthInput } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import type { RotaMonthState } from './useRotaMonth';
import { SlotPanel } from './SlotPanel';
import type { SelectedCell } from './RotaGrid';
import { nextMonthBoundaryInputs } from './boundary';

if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
}

const MONTH = '2026-04' as MonthKey;
const CELL: SelectedCell = { date: '2026-04-10' as ISODate, slotId: 'jr' };

function department(): DepartmentRecord['department'] {
  const record = newDepartmentRecord('Panel Test Department', 'saudi-scfhs');
  return {
    ...record.department,
    weekendDays: [5, 6],
    doctors: [
      { id: 'dr-free', name: 'Free Doctor', gradeId: 'junior' },
      { id: 'dr-trade', name: 'Trade Doctor', gradeId: 'junior' },
      { id: 'dr-busy', name: 'Busy Doctor', gradeId: 'junior' },
      { id: 'dr-blocked', name: 'Blocked Doctor', gradeId: 'junior' },
      { id: 'dr-old', name: 'Holder Doctor', gradeId: 'junior' },
    ],
    slots: [{ id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
  };
}

function note(id: string, status: CandidateNote['status'], reasons: string[] = [], name?: string): CandidateNote {
  return { doctorId: id, doctorName: name ?? id.replace('dr-', '').replace(/^\w/, (c) => c.toUpperCase()), status, reasons };
}

function validation(breaks: RuleBreak[]): ValidationResult {
  return { breaks, empty: [], fairness: [], strictCost: breaks.filter((b) => b.strength === 'strict').length, softCost: 0 };
}

const strict = (message: string): RuleBreak => ({ ruleId: 'callGap', strength: 'strict', cost: 1, dates: [CELL.date], slotIds: ['jr'], message });
const hard = (message: string): RuleBreak => ({ ruleId: 'leave', strength: 'hard', cost: 0, dates: [CELL.date], slotIds: ['jr'], message });

function fakeRota(parts: Partial<RotaMonthState> = {}): RotaMonthState {
  const calls: Call[] = [{ date: '2026-04-01', slotId: 'jr', doctorId: 'dr-old' }];
  return {
    record: null,
    monthRecord: { month: MONTH, draft: calls, pinned: [calls[0]!], revisions: [] },
    published: false,
    editing: true,
    calls,
    pinned: [calls[0]!],
    validation: validation([strict('pre-existing Strict break')]),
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
    canUndo: true,
    makeChanges: vi.fn(),
    discardChanges: vi.fn(),
    kindOverrides: new Map(),
    commitSwap: vi.fn(),
    markCover: vi.fn(),
    recordCallBack: vi.fn(),
    ...parts,
  };
}

function engineWith(candidates: CandidateNote[], validate: EngineClient['validate'], whatItTakes?: WhatWouldItTake): EngineClient {
  return {
    generate: vi.fn(),
    validate,
    whatWouldItTake: vi.fn(async () => whatItTakes ?? { date: CELL.date, slotId: CELL.slotId, possible: false, message: '', addedBreaks: [], newlyEmpty: [] }),
    candidates: vi.fn(async () => candidates),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

/** The validator sees the current Draft (holder dr-old on 1 April); a proposed edit puts someone in the 10 April cell instead. */
function validateByProposed(baseline: RuleBreak[], proposed: RuleBreak[]): EngineClient['validate'] {
  return vi.fn(async (input: { calls: Call[] }) => validation(input.calls.some((c) => c.date === CELL.date && c.slotId === CELL.slotId) ? proposed : baseline));
}

describe('SlotPanel', () => {
  afterEach(() => setEngineForTests(null));

  it.each(['strict', 'off'] as const)('keeps a legacy missing postCallOff setting unchanged when minRest is %s', (strength) => {
    const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
    record.department.rules.minRest = { ...record.department.rules.minRest, strength };
    delete (record.department.rules as Partial<typeof record.department.rules>).postCallOff;
    expect(record.months['2026-05']).toBeUndefined();
    const following: Call = { doctorId: 'legacy-doctor', date: '2026-05-01', slotId: 'legacy-slot' };
    record.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [following] };
    const saved = structuredClone(record);

    const boundary = nextMonthBoundaryInputs(record, MONTH, [], []);
    expect(boundary?.snapshot.calls).toEqual([following]);
    expect(boundary?.before.allHardWindows).toBe(true);
    expect(record.department.rules).not.toHaveProperty('postCallOff');
    expect(record).toEqual(saved);
  });

  it('guards rendered candidate edits against a new Hard weeklyHours boundary', async () => {
    const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
    const gradeId = 'invented-grade';
    record.department.name = 'Example General Hospital: General Surgery (invented)';
    record.department.grades = [{ id: gradeId, name: 'Invented grade', isResident: true }];
    record.department.doctors = [
      { id: 'dr-free', name: 'Boundary Doctor', gradeId },
      { id: 'dr-other', name: 'Other Doctor', gradeId },
    ];
    record.department.slots = [{
      id: 'night', name: 'Night', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
      hours: { weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } },
    }];
    for (const rule of Object.values(record.department.rules)) {
      if ('strength' in rule) rule.strength = 'off';
    }
    record.department.rules.weeklyHours = {
      ...record.department.rules.weeklyHours,
      strength: 'hard',
      maxAverage: 8,
      windowDays: 7,
    };
    const following: Call = { doctorId: 'dr-free', date: '2026-05-01', slotId: 'night' };
    record.months[MONTH] = { ...emptyMonth(MONTH), draft: [], pinned: [] };
    record.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [following] };
    const weeklyBreak: RuleBreak = {
      ruleId: 'weeklyHours', strength: 'hard', cost: 0, doctorId: 'dr-free',
      dates: ['2026-04-30', '2026-05-01'], slotIds: ['night'], message: 'Weekly hours exceeded across the month boundary.',
    };
    const validate = vi.fn(async (input: Parameters<EngineClient['validate']>[0]) => {
      const crossesBoundary = input.month === '2026-05'
        && input.history?.some(call => call.doctorId === 'dr-free' && call.date === '2026-04-30');
      return validation(crossesBoundary ? [weeklyBreak] : []);
    });
    setEngineForTests(engineWith([note('dr-free', 'free', [], 'Boundary Doctor')], validate));
    const rota = fakeRota({ record, monthRecord: record.months[MONTH]!, calls: [], pinned: [] });
    const selected: SelectedCell = { date: '2026-04-30' as ISODate, slotId: 'night' };
    render(<SlotPanel record={record} month={MONTH} rota={rota} selected={selected} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Boundary Doctor/ }));
    await waitFor(() => expect(screen.getByTestId('guard-rejected')).toBeTruthy());
    expect(screen.getByTestId('guard-rejected').textContent).toContain(weeklyBreak.message);
    expect(rota.assign).not.toHaveBeenCalled();
    expect(validate.mock.calls.some(([input]) => input.month === '2026-05' && input.allHardWindows === true)).toBe(true);
  });

  it('rejects a rendered candidate that adds a Session-only Hard rolling-hours boundary', async () => {
    const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
    const gradeId = 'invented-grade';
    const proposed: Call = { doctorId: 'dr-free', date: '2026-04-30', slotId: 'night' };
    record.department.name = 'Example General Hospital: General Surgery (invented)';
    record.department.grades = [{ id: gradeId, name: 'Invented grade', isResident: true }];
    record.department.doctors = [
      {
        id: 'dr-free', name: 'Boundary Doctor', gradeId, activeFrom: '2026-04-30', activeTo: '2026-05-31',
        sessions: { orDates: ['2026-05-01'] },
      },
    ];
    record.department.slots = [{
      id: 'night', name: 'Night', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
      hours: { weekday: { start: '20:00', hours: 8 } },
    }];
    record.department.attachments = [];
    record.department.holidays = [];
    record.department.weekendDays = [0, 6];
    record.department.sessionHours = { orDay: 12 };
    for (const rule of Object.values(record.department.rules)) {
      if ('strength' in rule) rule.strength = 'off';
    }
    record.department.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 48 };
    record.months[MONTH] = { ...emptyMonth(MONTH), draft: [], pinned: [] };
    record.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [], pinned: [] };
    const virtualRecord = {
      ...record,
      months: { ...record.months, [MONTH]: { ...record.months[MONTH]!, draft: [proposed], revisions: [] } },
    };
    const expected = validateRota({
      ...monthInput(virtualRecord, '2026-05'),
      calls: [],
      allHardWindows: true,
    }).breaks.find(item => item.ruleId === 'rollingHours' && item.strength === 'hard');
    expect(expected?.message).toContain('20 h');
    const validate = vi.fn(async (input: Parameters<EngineClient['validate']>[0]) => validateRota(input));
    setEngineForTests(engineWith([note('dr-free', 'free', [], 'Boundary Doctor')], validate));
    const rota = fakeRota({ record, monthRecord: record.months[MONTH]!, calls: [], pinned: [] });

    render(
      <SlotPanel
        record={record}
        month={MONTH}
        rota={rota}
        selected={{ date: proposed.date as ISODate, slotId: proposed.slotId }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /^Boundary Doctor/ }));
    await waitFor(() => expect(screen.getByTestId('guard-rejected')).toBeTruthy());
    expect(screen.getByTestId('guard-rejected').textContent).toContain(expected!.message);
    expect(rota.assign).not.toHaveBeenCalled();
    expect(validate.mock.calls.some(([input]) => input.month === '2026-05' && input.allHardWindows === true)).toBe(true);
  });

  it('renders candidate groups in order: Free, Would break, On call elsewhere that day, Blocked', async () => {
    setEngineForTests(
      engineWith(
        [note('dr-blocked', 'blocked', ['on leave'], 'Blocked Doctor'), note('dr-free', 'free', [], 'Free Doctor'), note('dr-busy', 'busy', ['on call as Junior ER that day'], 'Busy Doctor'), note('dr-trade', 'would-break', ['2 days apart'], 'Trade Doctor')],
        validateByProposed([], []),
      ),
    );
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={fakeRota()} selected={CELL} onClose={vi.fn()} />);

    await screen.findByRole('button', { name: /^Free Doctor/ });
    const headings = screen.getAllByRole('heading', { level: 4 });
    expect(headings.map((h) => h.textContent)).toEqual(['Holder', 'Breaks concerning this cell', 'Choose someone else', 'Fill this cell']);
    // The groups follow each other in order.
    const groupLabels = ['Free', 'Would break', 'On call elsewhere that day', 'Blocked'].map((label) => screen.getByText(label, { selector: 'p' }));
    for (let i = 1; i < groupLabels.length; i++) {
      expect(groupLabels[i - 1]!.compareDocumentPosition(groupLabels[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('disables blocked and busy candidates, enables free and would-break ones', async () => {
    setEngineForTests(
      engineWith(
        [note('dr-free', 'free', [], 'Free Doctor'), note('dr-trade', 'would-break', [], 'Trade Doctor'), note('dr-busy', 'busy', [], 'Busy Doctor'), note('dr-blocked', 'blocked', ['on leave'], 'Blocked Doctor')],
        validateByProposed([], []),
      ),
    );
    const rota = fakeRota();
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Free Doctor/ }).disabled).toBe(false));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Trade Doctor/ }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Busy Doctor/ }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Blocked Doctor/ }).disabled).toBe(true);
  });

  it('removes all holders only after confirmation', async () => {
    const target: Call = { date: CELL.date, slotId: CELL.slotId, doctorId: 'dr-old' };
    const rota = fakeRota({ calls: [target], pinned: [target] });
    setEngineForTests(engineWith([], validateByProposed([], [])));
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByTestId('remove-slot-calls'));
    expect(rota.removeSlotCalls).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirmation'));
    expect(rota.removeSlotCalls).toHaveBeenCalledWith(CELL.date, CELL.slotId);
  });

  it('keeps the remove-all confirmation responsive and disabled while locked', async () => {
    const target: Call = { date: CELL.date, slotId: CELL.slotId, doctorId: 'dr-old' };
    const rota = fakeRota({ calls: [target], pinned: [target] });
    setEngineForTests(engineWith([], validateByProposed([], [])));
    const props = {
      record: { ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord,
      month: MONTH,
      selected: CELL,
      onClose: vi.fn(),
    };
    const view = render(<SlotPanel {...props} rota={rota} />);
    fireEvent.click(await screen.findByTestId('remove-slot-calls'));
    expect(screen.getByTestId('remove-slot-calls-confirmation').classList.contains('w-full')).toBe(true);
    expect(screen.getByTestId('remove-slot-calls-confirmation').classList.contains('max-w-96')).toBe(true);
    view.rerender(<SlotPanel {...props} rota={{ ...rota, generating: { startedAt: 1 } }} />);
    expect((screen.getByTestId('confirmation') as HTMLButtonElement).disabled).toBe(true);
    expect(rota.removeSlotCalls).not.toHaveBeenCalled();
  });

  it('rejects a candidate whose full validation introduces a new Hard break, without committing it', async () => {
    setEngineForTests(
      engineWith([note('dr-free', 'free', [], 'Free Doctor')], validateByProposed([strict('pre-existing Strict break')], [strict('pre-existing Strict break'), hard('Free Doctor is on call but on annual leave')])),
    );
    const rota = fakeRota();
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Free Doctor/ }));
    const rejected = await screen.findByTestId('guard-rejected');
    expect(rejected.textContent).toContain('Free Doctor is on call but on annual leave');
    expect(rota.assign).not.toHaveBeenCalled();
  });

  it('allows a Strict trade with its explanation, keeping pre-existing Hard violations out of the comparison', async () => {
    // Before: one pre-existing Hard violation (imported/Pinned) and one Strict.
    // After: the same Hard violation (preserved) plus one new Strict — the trade applies.
    setEngineForTests(
      engineWith(
        [note('dr-trade', 'would-break', ['2 days apart (minimum 3)'], 'Trade Doctor')],
        validateByProposed(
          [hard('Holder Doctor is on call but on approved rest'), strict('pre-existing Strict break')],
          [hard('Holder Doctor is on call but on approved rest'), strict('pre-existing Strict break'), strict('Trade Doctor has Calls 2 days apart (minimum 3)')],
        ),
      ),
    );
    const rota = fakeRota();
    // Like the real hook, an assign rebuilds the Draft with the new cell.
    rota.assign = vi.fn(((date: ISODate, slotId: string, doctorId: string | null) => {
      if (!doctorId) return;
      rota.calls = [...rota.calls.filter((c) => !(c.date === date && c.slotId === slotId)), { doctorId, date, slotId }];
    }) as RotaMonthState['assign']);
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Trade Doctor/ }));
    await waitFor(() => expect(rota.assign).toHaveBeenCalledWith(CELL.date, CELL.slotId, 'dr-trade'));
    const trades = await screen.findByTestId('guard-trades');
    expect(trades.textContent).toContain('Trade Doctor has Calls 2 days apart (minimum 3)');
  });

  it('applies "What would it take?" through the guard, replacing the Draft', async () => {
    const wwtCalls: Call[] = [
      { date: '2026-04-01', slotId: 'jr', doctorId: 'dr-old' },
      { date: '2026-04-10', slotId: 'jr', doctorId: 'dr-free' },
    ];
    setEngineForTests(
      engineWith(
        [],
        validateByProposed([strict('pre-existing Strict break')], [strict('pre-existing Strict break')]),
        { date: CELL.date, slotId: CELL.slotId, possible: true, message: 'Fill Junior Ward with Free Doctor.', addedBreaks: [], newlyEmpty: [], calls: wwtCalls },
      ),
    );
    const rota = fakeRota();
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'What would it take?' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply this' }));
    await waitFor(() => expect(rota.applyCalls).toHaveBeenCalledWith(wwtCalls));
    expect(screen.queryByTestId('guard-rejected')).toBeNull();
  });

  it('refuses What-would-it-take Apply when Pin metadata changes after the request', async () => {
    const wwtCalls: Call[] = [
      { date: '2026-04-01', slotId: 'jr', doctorId: 'dr-old' },
      { date: '2026-04-10', slotId: 'jr', doctorId: 'dr-free' },
    ];
    const validate = vi.fn(async () => validation([]));
    const engine = engineWith(
      [],
      validate,
      { date: CELL.date, slotId: CELL.slotId, possible: true, message: 'Fill Junior Ward with Free Doctor.', addedBreaks: [], newlyEmpty: [], calls: wwtCalls },
    );
    setEngineForTests(engine);
    const applyCalls = vi.fn();
    const before = fakeRota({ applyCalls });
    const dept = { ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord;
    const view = render(<SlotPanel record={dept} month={MONTH} rota={before} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'What would it take?' }));
    await screen.findByRole('button', { name: 'Apply this' });
    const changedPinned = before.pinned.map((item) => ({ ...item, pinPayload: { revision: 2 } } as Call));
    view.rerender(<SlotPanel record={dept} month={MONTH} rota={fakeRota({ applyCalls, calls: before.calls, pinned: changedPinned })} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Apply this' }));
    const aborted = await screen.findByTestId('guard-aborted');
    expect(aborted.textContent).toContain('The Draft changed while this change was being checked');
    expect(engine.whatWouldItTake).toHaveBeenCalledTimes(1);
    expect(validate).not.toHaveBeenCalled();
    expect(applyCalls).not.toHaveBeenCalled();
  });

  it('rejects What-would-it-take Apply when it adds a following-month Hard rest break', async () => {
    const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'saudi-scfhs');
    record.department.doctors = department().doctors;
    const night = { id: 'night', name: 'Night', gradeIds: ['junior'], count: { weekday: 1, weekend: 1 }, hours: { weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } } };
    const day = { id: 'day', name: 'Day', gradeIds: ['junior'], count: { weekday: 1, weekend: 1 }, hours: { weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } } };
    record.department.slots = [night, day];
    record.department.rules.minRest = { ...record.department.rules.minRest, strength: 'hard', hours: 8 };
    record.department.rules.postCallOff = { ...record.department.rules.postCallOff, strength: 'hard' };
    const current: Call = { date: '2026-04-01', slotId: 'night', doctorId: 'dr-old' };
    const proposed: Call = { date: '2026-04-30', slotId: 'night', doctorId: 'dr-old' };
    const following: Call = { date: '2026-05-01', slotId: 'day', doctorId: 'dr-old' };
    const workingCopy: Call = { date: '2026-05-01', slotId: 'day', doctorId: 'dr-free' };
    record.months['2026-04'] = { ...emptyMonth('2026-04'), draft: [current], pinned: [current] };
    record.months['2026-05'] = {
      ...emptyMonth('2026-05'), draft: [workingCopy], pinned: [workingCopy],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [following], changes: [] }],
    };
    const futureBreaks: RuleBreak[] = [
      { ruleId: 'minRest', strength: 'hard', cost: 1, doctorId: 'dr-old', dates: [proposed.date, following.date], slotIds: ['night', 'day'], message: 'Only four hours of rest remain.' },
      { ruleId: 'postCallOff', strength: 'hard', cost: 1, doctorId: 'dr-old', dates: [proposed.date, following.date], slotIds: ['night', 'day'], message: 'Post-call Day is required.' },
    ];
    const validate: EngineClient['validate'] = vi.fn(async (input: Parameters<EngineClient['validate']>[0]) => (
      input.month === '2026-05' && input.history?.some((item) => item.date === proposed.date)
        ? validation(futureBreaks)
        : validation([])
    ));
    const result: WhatWouldItTake = {
      date: proposed.date, slotId: proposed.slotId, possible: true, message: 'Fill Night with Holder Doctor.',
      addedBreaks: [], newlyEmpty: [], calls: [current, proposed],
    };
    setEngineForTests(engineWith([], validate, result));
    const applyCalls = vi.fn();
    const rota = fakeRota({ monthRecord: record.months['2026-04']!, calls: [current], pinned: [current], applyCalls });
    const recordBefore = structuredClone(record);
    render(<SlotPanel record={record} month={MONTH} rota={rota} selected={{ date: proposed.date, slotId: proposed.slotId }} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'What would it take?' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply this' }));
    const rejected = await screen.findByTestId('guard-rejected');
    expect(rejected.textContent).toContain('Only four hours of rest remain.');
    expect(rejected.textContent).toContain('Post-call Day is required.');
    expect(applyCalls).not.toHaveBeenCalled();
    expect(rota.calls).toEqual([current]);
    expect(rota.pinned).toEqual([current]);
    expect(record).toEqual(recordBefore);
  });

  it('discards a What-would-it-take result when next-month Calls change during the request', async () => {
    const record = { ...newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'saudi-scfhs'), department: department() } as DepartmentRecord;
    record.department.rules.minRest = { ...record.department.rules.minRest, strength: 'hard', hours: 8 };
    const future: Call = { date: '2026-05-01', slotId: 'jr', doctorId: 'dr-free' };
    record.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [future] };
    const wwtCalls: Call[] = [
      { date: '2026-04-01', slotId: 'jr', doctorId: 'dr-old' },
      { date: CELL.date, slotId: CELL.slotId, doctorId: 'dr-free' },
    ];
    let finish!: (result: WhatWouldItTake) => void;
    const whatWouldItTake = vi.fn(() => new Promise<WhatWouldItTake>((resolve) => { finish = resolve; }));
    setEngineForTests({
      ...engineWith([], validateByProposed([], [])),
      whatWouldItTake,
    });
    const applyCalls = vi.fn();
    const rota = fakeRota({ applyCalls });
    const view = render(<SlotPanel record={record} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'What would it take?' }));
    await waitFor(() => expect(whatWouldItTake).toHaveBeenCalledTimes(1));
    const changed = structuredClone(record);
    changed.months['2026-05']!.draft = [{ ...future, doctorId: 'dr-busy' }];
    view.rerender(<SlotPanel record={changed} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);
    await act(async () => {
      finish({ date: CELL.date, slotId: CELL.slotId, possible: true, message: 'Fill the cell.', addedBreaks: [], newlyEmpty: [], calls: wwtCalls });
    });
    expect(screen.queryByText('Fill the cell.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply this' })).toBeNull();
    expect(applyCalls).not.toHaveBeenCalled();
  });

  it('shows the concerning breaks with their message and the why-not-others list', async () => {
    const concerning: RuleBreak = {
      ...strict('Holder Doctor has Calls on Thu 9 Apr and Fri 10 Apr, 1 day apart (minimum 3)'),
      candidates: [note('dr-blocked', 'blocked', ['on leave'], 'Blocked Doctor'), note('dr-free', 'free', [], 'Free Doctor')],
    };
    const rota = fakeRota({ validation: validation([concerning]) });
    setEngineForTests(engineWith([], validateByProposed([], [])));
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    expect(screen.getByText('Holder Doctor has Calls on Thu 9 Apr and Fri 10 Apr, 1 day apart (minimum 3)')).not.toBeNull();
    fireEvent.click(screen.getByText('Why not someone else?'));
    const list = screen.getByText('Why not someone else?').closest('details')!.textContent ?? '';
    expect(list).toContain('Blocked Doctor');
    expect(list).toContain('blocked: on leave');
    expect(list).toContain('Free Doctor');
    expect(list).toContain('free');
  });

  it('disables every editing action while a generate runs', async () => {
    setEngineForTests(
      engineWith([note('dr-free', 'free', [], 'Free Doctor'), note('dr-trade', 'would-break', ['2 days apart'], 'Trade Doctor')], validateByProposed([], [])),
    );
    const dept = { ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord;
    const holderCell: SelectedCell = { date: '2026-04-01' as ISODate, slotId: 'jr' };

    // Unpublished Draft: the held cell's Pin/Clear and the candidates.
    const { unmount } = render(<SlotPanel record={dept} month={MONTH} rota={fakeRota({ generating: { startedAt: 0 } })} selected={holderCell} onClose={vi.fn()} />);
    await screen.findByRole('button', { name: /^Free Doctor/ });
    for (const name of [/^Free Doctor/, /^Trade Doctor/, /^Unpin$/, /^Clear$/]) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled, String(name)).toBe(true);
    }
    unmount();

    // An empty cell: "What would it take?".
    const empty = render(<SlotPanel record={dept} month={MONTH} rota={fakeRota({ generating: { startedAt: 0 } })} selected={CELL} onClose={vi.fn()} />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'What would it take?' }).disabled).toBe(true);
    empty.unmount();

    // A published month being changed: Swap and Find cover too.
    render(<SlotPanel record={dept} month={MONTH} rota={fakeRota({ published: true, editing: true, generating: { startedAt: 0 } })} selected={holderCell} onClose={vi.fn()} />);
    await screen.findByRole('button', { name: /^Free Doctor/ });
    for (const name of [/^Free Doctor/, /^Unpin$/, /^Clear$/, /^Swap with/]) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled, String(name)).toBe(true);
    }
  });

  it('an edit whose commit is refused (a generate started during the check) shows why instead of failing silently', async () => {
    setEngineForTests(engineWith([note('dr-free', 'free', [], 'Free Doctor')], validateByProposed([], [])));
    const rota = fakeRota();
    rota.assign = vi.fn(() => {
      throw new Error('A Draft is being generated. Wait for it to finish, or cancel it, before changing the Rota.');
    });
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Free Doctor/ }));
    const aborted = await screen.findByTestId('guard-aborted');
    expect(aborted.textContent).toContain('A Draft is being generated.');
  });

  it('never commits a Find cover checked against a Draft that changed before the commit (review finding 11)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const validate = vi.fn(async () => {
      await gate;
      return validation([]);
    });
    setEngineForTests(engineWith([note('dr-free', 'free', [], 'Free Doctor')], validate));
    const dept = { ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord;
    const assign = vi.fn();
    const before = fakeRota({ published: true, editing: true, assign });
    const view = render(<SlotPanel record={dept} month={MONTH} rota={before} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Free Doctor/ }));
    await waitFor(() => expect(validate).toHaveBeenCalledTimes(4));

    // While the whole-month check runs, the Draft changes elsewhere (another cell).
    const changedCalls: Call[] = [...before.calls, { date: '2026-04-20', slotId: 'jr', doctorId: 'dr-trade' }];
    view.rerender(<SlotPanel record={dept} month={MONTH} rota={fakeRota({ published: true, editing: true, assign, calls: changedCalls })} selected={CELL} onClose={vi.fn()} />);
    release();
    await waitFor(() => expect(screen.queryByText('Checking the whole month…')).toBeNull());

    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByTestId('guard-aborted').textContent).toContain('The Draft changed while this change was being checked');
  });

  it('refuses delayed Find cover when only Call metadata changes during validation', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const validate = vi.fn(async () => {
      await gate;
      return validation([]);
    });
    setEngineForTests(engineWith([note('dr-free', 'free', [], 'Free Doctor')], validate));
    const dept = { ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord;
    const assign = vi.fn();
    const checkedCall = { ...fakeRota().calls[0]!, callBackHours: 2 } as Call;
    const before = fakeRota({ published: true, editing: true, assign, calls: [checkedCall], pinned: [checkedCall] });
    const view = render(<SlotPanel record={dept} month={MONTH} rota={before} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Free Doctor/ }));
    await waitFor(() => expect(validate).toHaveBeenCalledTimes(4));

    const changedCall = { ...checkedCall, callBackHours: 9 } as Call;
    view.rerender(<SlotPanel record={dept} month={MONTH} rota={fakeRota({ published: true, editing: true, assign, calls: [changedCall], pinned: [checkedCall] })} selected={CELL} onClose={vi.fn()} />);
    release();
    await waitFor(() => expect(screen.queryByText('Checking the whole month…')).toBeNull());

    expect(assign).not.toHaveBeenCalled();
    expect([changedCall.date, changedCall.slotId, changedCall.doctorId]).toEqual([checkedCall.date, checkedCall.slotId, checkedCall.doctorId]);
    expect(screen.getByTestId('guard-aborted').textContent).toContain('The Draft changed while this change was being checked');
  });

  it('shows an error with Retry when the candidates check fails, and Retry recovers (plan 206y step 15)', async () => {
    const candidates = vi.fn<() => Promise<CandidateNote[]>>()
      .mockRejectedValueOnce(new Error('the worker crashed'))
      .mockResolvedValue([note('dr-free', 'free', [], 'Free Doctor')]);
    setEngineForTests({ ...engineWith([], validateByProposed([], [])), candidates });
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={fakeRota()} selected={CELL} onClose={vi.fn()} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The rules could not be checked. Try again.');
    // Not "Checking rules…" forever: the loading line is gone once the failure is known.
    expect(screen.queryByText('Checking rules…')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('button', { name: /^Free Doctor/ });
    expect(candidates).toHaveBeenCalledTimes(2);
  });

  it('shows an error with Retry when "What would it take?" fails, and Retry recovers (plan 206y step 15)', async () => {
    const whatWouldItTake = vi.fn<() => Promise<WhatWouldItTake>>()
      .mockRejectedValueOnce(new Error('the worker crashed'))
      .mockResolvedValue({ date: CELL.date, slotId: CELL.slotId, possible: false, message: 'Nothing fills it.', addedBreaks: [], newlyEmpty: [] });
    setEngineForTests({ ...engineWith([], validateByProposed([], [])), whatWouldItTake });
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={fakeRota()} selected={CELL} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'What would it take?' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The rules could not be checked. Try again.');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('Nothing fills it.')).not.toBeNull());
    expect(whatWouldItTake).toHaveBeenCalledTimes(2);
  });

  it('treats a cancelled engine request as still checking, not an error (plan 206y step 15)', async () => {
    const candidates = vi.fn(async () => Promise.reject(new Error('cancelled')));
    setEngineForTests({ ...engineWith([], validateByProposed([], [])), candidates });
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={fakeRota()} selected={CELL} onClose={vi.fn()} />);

    await waitFor(() => expect(candidates).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Checking rules…')).not.toBeNull();
  });

  it('hides mutating controls for a published month', () => {    setEngineForTests(engineWith([], validateByProposed([], [])));
    const concerning = strict('Holder Doctor has Calls on Thu 9 Apr and Fri 10 Apr, 1 day apart (minimum 3)');
    const rota = fakeRota({ published: true, validation: validation([concerning]) });
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);

    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pin' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unpin' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'What would it take?' })).toBeNull();
    // Breaks stay visible.
    expect(screen.getByText('Holder Doctor has Calls on Thu 9 Apr and Fri 10 Apr, 1 day apart (minimum 3)')).not.toBeNull();
  });
});

describe('call-type identity and call-back recording (plan 220b)', () => {
  function homeRecord(): DepartmentRecord {
    const base = newDepartmentRecord('D', 'saudi-scfhs');
    return { ...base, department: { ...department(), slots: [
      { id: 'day', name: 'Day Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 12 } } },
      { id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, presence: 'home', tier: 'backup', primarySlotId: 'day' },
    ] } } as DepartmentRecord;
  }
  function heldRota(overrides: Partial<RotaMonthState> = {}): RotaMonthState {
    const call: Call = { date: CELL.date, slotId: 'jr', doctorId: 'dr-old' };
    return { ...fakeRota(), monthRecord: { month: MONTH, draft: [call], pinned: [call], revisions: [] }, calls: [call], pinned: [call], ...overrides };
  }

  it('shows the plain-text identity line for a home backup cell', async () => {
    const record = homeRecord();
    render(<SlotPanel record={record} month={MONTH} rota={heldRota()} selected={CELL} onClose={vi.fn()} />);
    expect(screen.getByTestId('slot-identity').textContent).toBe('home · backup for Day Ward');
    expect(screen.getByText('Call-back hours')).not.toBeNull();
  });

  it('records call-back hours, and an invalid draft writes nothing and restores the stored value', async () => {
    const record = homeRecord();
    const rota = heldRota();
    render(<SlotPanel record={record} month={MONTH} rota={rota} selected={CELL} onClose={vi.fn()} />);
    const field = screen.getByLabelText('Call-back hours, Holder Doctor') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '3.5' } });
    fireEvent.blur(field);
    expect(rota.recordCallBack).toHaveBeenCalledWith('2026-04-10', 'jr', 3.5, undefined);
    // Over the 24 h availability: refused, nothing recorded, the stored value returns.
    fireEvent.change(field, { target: { value: '30' } });
    fireEvent.blur(field);
    expect(rota.recordCallBack).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Enter a number from 0 to 24, or leave it empty to clear.')).not.toBeNull();
    expect((screen.getByLabelText('Call-back hours, Holder Doctor') as HTMLInputElement).value).toBe('');
  });

  it('shows no identity line or call-back field for an in-house primary cell', () => {
    render(<SlotPanel record={{ ...newDepartmentRecord('D', 'saudi-scfhs'), department: department() } as DepartmentRecord} month={MONTH} rota={heldRota()} selected={CELL} onClose={vi.fn()} />);
    expect(screen.queryByTestId('slot-identity')).toBeNull();
    expect(screen.queryByText('Call-back hours')).toBeNull();
  });
});
