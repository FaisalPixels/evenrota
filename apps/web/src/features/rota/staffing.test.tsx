import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { validateRota, type Call } from '@rota/engine';
import { sampleDepartmentRecord, emptyMonth } from '../../state/factory';
import { latestCalls, monthInput } from '../../state/selectors';
import { SCHEMA_VERSION } from '../../state/types';
import { useAppStore } from '../../state/store';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { OnCallToday } from '../../components/OnCallToday';
import { RotaGrid } from './RotaGrid';
import { useRotaMonth, type RotaMonthState } from './useRotaMonth';
import { SlotPanel } from './SlotPanel';
import { diffCalls, swapCalls } from '../publish/revisions';
import { transitionKey } from './ops';
import { newlyUnfillableSlots } from '../inputs/requests';

const date = '2026-04-01';
function fixture() {
  const record = sampleDepartmentRecord({ newId: () => 'staffing-ui' });
  record.department.slots = [record.department.slots[0]!];
  const slot = record.department.slots[0]!;
  slot.count = { weekday: 3 };
  const calls: Call[] = ['c1', 'c2'].map(doctorId => ({ date, slotId: slot.id, doctorId }));
  record.months['2026-04'] = { ...emptyMonth('2026-04'), draft: calls, pinned: calls };
  return { record, slot, calls };
}
const engine = (): EngineClient => ({ validate: vi.fn(async input => validateRota(input)), candidates: vi.fn(async () => [{ doctorId: 'c3', doctorName: 'Doctor C3', status: 'free' as const, reasons: [] }]), generate: vi.fn(), whatWouldItTake: vi.fn(), warmup: vi.fn(), cancel: vi.fn() });
afterEach(() => { setEngineForTests(null); });
describe('staffing product consumers', () => {
  it('shows every grid name, per-person Pin and partial demand accessibly', () => {
    const { record, slot, calls } = fixture();
    render(<RotaGrid record={record} month="2026-04" calls={calls} pinned={[calls[1]!]} validation={null} selected={null} onSelect={() => {}} />);
    const cell = screen.getByTestId(`cell-${date}-${slot.id}`);
    for (const id of ['c1', 'c2']) expect(cell.textContent).toContain(record.department.doctors.find(d => d.id === id)!.name);
    expect(cell.textContent).toContain('2 of 3 doctors');
    expect(cell.getAttribute('aria-label')).toContain('pinned');
  });
  it('shows every Home name, contact and remaining place', () => {
    const { record } = fixture();
    render(<MemoryRouter><OnCallToday record={record} date={date} /></MemoryRouter>);
    for (const id of ['c1', 'c2']) expect(screen.getByTestId('on-call-today').textContent).toContain(record.department.doctors.find(d => d.id === id)!.name);
    expect(screen.getByTestId('on-call-today').textContent).toContain('2 of 3 doctors');
  });
  it('preserves peers/Pins through replace, remove, Undo and whole-Draft replacement', async () => {
    const { record, slot, calls } = fixture();
    setEngineForTests(engine());
    useAppStore.getState().replaceState({ schemaVersion: SCHEMA_VERSION, departments: [record], hospitals: [], activeDepartmentId: record.department.id, lastBackupAt: null });
    let current: RotaMonthState;
    function Harness() { current = useRotaMonth('2026-04'); return null; }
    render(<Harness />);
    await act(async () => current!.assign(date, slot.id, 'c3', 'c2'));
    expect(current!.calls.map(c => c.doctorId)).toEqual(['c1', 'c3']);
    expect(current!.pinned.map(c => c.doctorId)).toEqual(['c1', 'c3']);
    await act(async () => current!.undo());
    expect(current!.calls).toEqual(calls);
    await act(async () => current!.applyCalls([calls[0]! ]));
    expect(current!.pinned).toEqual([calls[0]!]);
    await act(async () => current!.undo());
    expect(current!.pinned).toEqual(calls);
    await act(async () => current!.assign(date, slot.id, null, 'c2'));
    expect(current!.calls).toEqual([calls[0]!]);
    await act(async () => current!.assign(date, slot.id, 'c3', undefined, 'add'));
    expect(current!.calls.map(c => c.doctorId)).toEqual(['c1', 'c3']);
    await waitFor(() => expect(current!.validating).toBe(false));
  });
  it('swaps two published team Calls, restores pending kinds with Undo and discards without rewriting history', async () => {
    const { record, slot, calls } = fixture();
    const later: Call[] = ['c3', 'c4'].map(doctorId => ({ date: '2026-04-02', slotId: slot.id, doctorId }));
    const official = [...calls, ...later];
    record.months['2026-04'] = { ...emptyMonth('2026-04'), draft: official, pinned: official, revisions: [{ number: 0, publishedAt: '2026-03-30T12:00:00Z', calls: official, changes: [] }] };
    setEngineForTests(engine());
    useAppStore.getState().replaceState({ schemaVersion: SCHEMA_VERSION, departments: [record], hospitals: [], activeDepartmentId: record.department.id, lastBackupAt: null });
    let current: RotaMonthState;
    function Harness() { current = useRotaMonth('2026-04'); return null; }
    render(<Harness />);
    await act(async () => current!.makeChanges());
    const swapped = swapCalls(official, calls[0]!, later[0]!);
    await act(async () => current!.commitSwap(swapped, [calls[0]!, later[0]!]));
    const changes = diffCalls(official, current!.calls, 'assign', current!.kindOverrides);
    expect(changes.map(c => c.kind)).toEqual(['swap', 'swap']);
    expect(current!.pinned).toContainEqual(calls[1]);
    expect(current!.pinned).toContainEqual(later[1]);
    const otherKey = transitionKey(changes[1]!);
    await act(async () => current!.assign(date, slot.id, 'c5', 'c3'));
    expect(current!.kindOverrides.get(otherKey)).toBe('swap');
    await act(async () => current!.undo());
    expect(diffCalls(official, current!.calls, 'assign', current!.kindOverrides).map(c => c.kind)).toEqual(['swap', 'swap']);
    await act(async () => current!.discardChanges());
    expect(current!.calls).toEqual(official);
    expect(current!.pinned).toEqual([]);
    expect(current!.monthRecord.revisions[0]!.calls).toEqual(official);
    await waitFor(() => expect(current!.validating).toBe(false));
  });
  it('adds a panel vacancy without replacing peers and rejects delayed count changes', async () => {
    const { record, slot, calls } = fixture();
    const client = engine();
    setEngineForTests(client);
    const assign = vi.fn();
    const rota = { calls, pinned: calls, published: false, editing: true, validation: null, generating: null, monthRecord: record.months['2026-04'], assign, togglePin: vi.fn(), markCover: vi.fn() } as unknown as RotaMonthState;
    const { rerender } = render(<SlotPanel record={record} month="2026-04" rota={rota} selected={{ date, slotId: slot.id }} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add doctor' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Doctor C3,/ })).toBeTruthy());
    const resolvers: ((v: ReturnType<typeof validateRota>) => void)[] = [];
    client.validate = vi.fn(() => new Promise<ReturnType<typeof validateRota>>(r => { resolvers.push(r); }));
    fireEvent.click(screen.getByRole('button', { name: /^Doctor C3,/ }));
    await waitFor(() => expect(resolvers).toHaveLength(2));
    const smaller = structuredClone(record); smaller.department.slots[0]!.count = { weekday: 2 };
    rerender(<SlotPanel record={smaller} month="2026-04" rota={rota} selected={{ date, slotId: slot.id }} onClose={() => {}} />);
    await act(async () => { for (const resolve of resolvers) resolve({ breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 }); });
    await waitFor(() => expect(screen.getByTestId('guard-aborted')).toBeTruthy());
    expect(assign).not.toHaveBeenCalled();
  });
  it('rejects a candidate edit that creates a following-month Hard rest conflict', async () => {
    const { record, slot } = fixture();
    const night = { ...slot, id: 'night', name: 'Night', count: { weekday: 1, weekend: 1 }, hours: { ...slot.hours, weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } } };
    const day = { ...slot, id: 'day', name: 'Day', count: { weekday: 1, weekend: 1 }, hours: { ...slot.hours, weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } } };
    record.department.slots = [night, day];
    record.department.rules.postCallOff = { ...record.department.rules.postCallOff, strength: 'hard' };
    record.department.rules.minRest = { ...record.department.rules.minRest, strength: 'hard', hours: 8 };
    const followingCall: Call = { date: '2026-05-01', slotId: 'day', doctorId: 'c3' };
    const workingCopyCall: Call = { date: '2026-05-01', slotId: 'day', doctorId: 'c2' };
    record.months['2026-04'] = emptyMonth('2026-04');
    record.months['2026-05'] = {
      ...emptyMonth('2026-05'), draft: [workingCopyCall], pinned: [workingCopyCall],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [followingCall], changes: [] }],
    };
    setEngineForTests(engine());
    useAppStore.getState().replaceState({ schemaVersion: SCHEMA_VERSION, departments: [record], hospitals: [], activeDepartmentId: record.department.id, lastBackupAt: null });
    const beforeState = structuredClone(useAppStore.getState().state);
    const baseline = validateRota({ ...monthInput(record, '2026-05'), calls: latestCalls(record.months['2026-05']) });
    const hardRules = (result: ReturnType<typeof validateRota>) => result.breaks
      .filter(item => item.strength === 'hard')
      .map(item => item.ruleId)
      .sort();
    expect(hardRules(baseline)).toEqual([]);

    function Harness() {
      const rota = useRotaMonth('2026-04');
      const liveRecord = useAppStore.getState().state.departments[0]!;
      return <SlotPanel record={liveRecord} month="2026-04" rota={rota} selected={{ date: '2026-04-30', slotId: 'night' }} onClose={() => {}} />;
    }
    render(<Harness />);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Doctor C3,/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /^Doctor C3,/ }));
    await waitFor(() => {
      const live = useAppStore.getState().state.departments[0]!;
      const applied = latestCalls(live.months['2026-04']).some(call => call.date === '2026-04-30' && call.slotId === 'night' && call.doctorId === 'c3');
      expect(screen.queryByTestId('guard-rejected') || applied).toBeTruthy();
    });

    const afterState = useAppStore.getState().state;
    const afterRecord = afterState.departments[0]!;
    const applied = latestCalls(afterRecord.months['2026-04']).some(call => call.date === '2026-04-30' && call.slotId === 'night' && call.doctorId === 'c3');
    const following = validateRota({ ...monthInput(afterRecord, '2026-05'), calls: latestCalls(afterRecord.months['2026-05']) });
    console.info('Rendered web cross-month edit diagnostic:', JSON.stringify({ baselineHardRules: hardRules(baseline), applied, followingHardRules: hardRules(following) }));

    const rejected = screen.queryByTestId('guard-rejected');
    expect(rejected).toBeTruthy();
    expect(rejected?.textContent).toContain('4 h rest');
    expect(rejected?.textContent).toContain('Post-call Day');
    expect(afterState).toEqual(beforeState);
    expect(applied).toBe(false);
  });
  it('aborts a candidate edit when authoritative next-month Calls change during validation', async () => {
    const { record, slot } = fixture();
    const night = { ...slot, id: 'night', name: 'Night', count: { weekday: 1, weekend: 1 }, hours: { ...slot.hours, weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } } };
    const day = { ...slot, id: 'day', name: 'Day', count: { weekday: 1, weekend: 1 }, hours: { ...slot.hours, weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } } };
    record.department.slots = [night, day];
    record.department.rules.postCallOff = { ...record.department.rules.postCallOff, strength: 'hard' };
    record.department.rules.minRest = { ...record.department.rules.minRest, strength: 'hard', hours: 8 };
    const followingCall: Call = { date: '2026-05-01', slotId: 'day', doctorId: 'c3' };
    const workingCopyCall: Call = { date: '2026-05-01', slotId: 'day', doctorId: 'c2' };
    record.months['2026-04'] = emptyMonth('2026-04');
    record.months['2026-05'] = {
      ...emptyMonth('2026-05'), draft: [workingCopyCall], pinned: [workingCopyCall],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [followingCall], changes: [] }],
    };
    const client = engine();
    setEngineForTests(client);
    useAppStore.getState().replaceState({ schemaVersion: SCHEMA_VERSION, departments: [record], hospitals: [], activeDepartmentId: record.department.id, lastBackupAt: null });

    function Harness() {
      const rota = useRotaMonth('2026-04');
      const liveRecord = useAppStore.getState().state.departments[0]!;
      return <SlotPanel record={liveRecord} month="2026-04" rota={rota} selected={{ date: '2026-04-30', slotId: 'night' }} onClose={() => {}} />;
    }
    render(<Harness />);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Doctor C3,/ })).toBeTruthy());
    const resolvers: ((result: ReturnType<typeof validateRota>) => void)[] = [];
    client.validate = vi.fn(() => new Promise<ReturnType<typeof validateRota>>(resolve => { resolvers.push(resolve); }));
    fireEvent.click(screen.getByRole('button', { name: /^Doctor C3,/ }));
    await waitFor(() => expect(resolvers).toHaveLength(4));

    const changed = structuredClone(useAppStore.getState().state);
    changed.departments[0]!.months['2026-05']!.revisions[0]!.calls = [workingCopyCall];
    useAppStore.getState().replaceState(changed);
    const expectedState = structuredClone(changed);
    await act(async () => {
      for (const resolve of resolvers) resolve({ breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 });
    });

    await waitFor(() => expect(screen.getByTestId('guard-aborted')).toBeTruthy());
    expect(useAppStore.getState().state).toEqual(expectedState);
    expect(latestCalls(useAppStore.getState().state.departments[0]!.months['2026-04'])).toEqual([]);
  });
  it('warns on increased count-2 capacity shortage with one remaining candidate', () => {
    const empty = { date, slotId: 's', message: 'Staffing short', required: 2, assigned: 0, missing: 2, candidates: ['a', 'b'].map(doctorId => ({ doctorId, doctorName: doctorId, status: 'free' as const, reasons: [] })) };
    const baseline = { breaks: [], empty: [empty], fairness: [], strictCost: 0, softCost: 0 };
    const proposed = { ...baseline, empty: [{ ...empty, candidates: [empty.candidates[0]!, { ...empty.candidates[1]!, status: 'blocked' as const, reasons: ['Day off'] }] }] };
    expect(newlyUnfillableSlots(baseline, proposed, date)).toHaveLength(1);
  });
});

it('keeps cross-month staffing, Opening Balance and imported Call dates identical under each TZ', async () => {
  const { slotStaffingCount } = await import('@rota/engine');
  const { setOpeningCell } = await import('../setup/ops');
  const { parseRotaGrid } = await import('../../import/rota/parse');
  const { collectPeople } = await import('../../import/rota/identity');
  const { applyRotaImport } = await import('../../import/rota/apply');
  let { record, slot } = fixture();
  record.firstMonth = '2026-05';
  record.department.doctors.find(d => d.id === 'c1')!.name = 'Count Alpha';
  record.department.doctors.find(d => d.id === 'c2')!.name = 'Count Beta';
  slot.count = { weekday: 3, weekend: 2 };
  const deps = { newId: () => 'tz-id', today: () => '2026-05-01' };
  for (const doctorId of ['c1', 'c2']) record = setOpeningCell(record, { date: '2026-04-30', slotId: slot.id, doctorId, mode: 'add' }, deps);
  expect(record.history.map(c => `${c.date}|${c.slotId}|${c.doctorId}`)).toEqual(['2026-04-30|cons|c1', '2026-04-30|cons|c2']);
  expect(slotStaffingCount(slot, '2026-05-01', record.department.weekendDays)).toBe(2);
  const rota = { ...parseRotaGrid([['Date', 'Day', 'Consultant'], ['1-May-26', 'Fri', 'Count Alpha / Count Beta']]), nameModes: ['list' as const] };
  const people = collectPeople([rota]);
  const choice = { include: true, name: slot.name, gradeId: 'consultant', gradeHint: 'consultant' as const, hours: slot.hours, count: slot.count, nameMode: 'list' as const };
  const next = applyRotaImport(record, { firstMonth: '2026-06', slots: [choice], people: people.map(p => ({ ...p, gradeId: 'consultant' })), units: [], months: [{ month: '2026-05', fileName: 'invented.csv', rows: rota.rows, replaceExisting: false, slotChoices: [{ col: 0, slot: choice }] }] });
  expect(next.months['2026-05']!.draft.map(c => `${c.date}|${c.slotId}|${c.doctorId}`)).toEqual(['2026-05-01|cons|c1', '2026-05-01|cons|c2']);
  expect(next.history).toEqual(record.history);
});

it('passes the selected team doctor into a Swap and preserves both teammates', async () => {
  // jsdom has no native modal methods, matching the existing dialog harness.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  const { record, slot, calls } = fixture();
  const later: Call[] = ['c3', 'c4'].map(doctorId => ({ date: '2026-04-03', slotId: slot.id, doctorId }));
  const official = [...calls, ...later];
  record.months['2026-04'] = { ...emptyMonth('2026-04'), draft: official, pinned: [], revisions: [{ number: 0, publishedAt: '2026-03-30T12:00:00Z', calls: official, changes: [] }] };
  const client = engine();
  setEngineForTests(client);
  const commitSwap = vi.fn();
  const rota = { calls: official, pinned: [], published: true, editing: true, validation: null, generating: null, monthRecord: record.months['2026-04'], commitSwap, togglePin: vi.fn(), markCover: vi.fn() } as unknown as RotaMonthState;
  render(<SlotPanel record={record} month="2026-04" rota={rota} selected={{ date, slotId: slot.id }} onClose={() => {}} />);
  const name = record.department.doctors.find(d => d.id === 'c2')!.name;
  fireEvent.click(screen.getByRole('button', { name: `Swap with… ${name}` }));
  fireEvent.click(screen.getByTestId('swap-option-2026-04-03-cons-c3'));
  await waitFor(() => expect((screen.getByTestId('swap-confirm') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByTestId('swap-confirm'));
  expect(commitSwap).toHaveBeenCalledWith([
    calls[0], { ...calls[1]!, doctorId: 'c3' }, { ...later[0]!, doctorId: 'c2' }, later[1],
  ], [calls[1], later[0]]);
});
