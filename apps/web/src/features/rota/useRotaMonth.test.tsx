import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import type { Call, GenerateResult, MonthKey, ValidateInput, ValidationResult } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { t } from '../../i18n';
import { useAppStore } from '../../state/store';
import type { MonthRecord } from '../../state/types';
import { useRotaMonth, type RotaMonthState } from './useRotaMonth';
import { useGenerationJobs } from './generationJobs';
import { createEditorParityScenario, runEditorParityScenarios } from './editor-parity.shared';
import { publish } from '../publish/revisions';

const MONTH = '2026-04' as MonthKey;

beforeAll(() => {
  // jsdom may lack crypto.getRandomValues, which newSeed() uses.
  if (!globalThis.crypto?.getRandomValues) {
    Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: (b: Uint32Array) => b } });
  }
});

function emptyValidation(): ValidationResult {
  return { breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 };
}

function generateResult(calls: Call[]): GenerateResult {
  return { ...emptyValidation(), status: 'optimal', calls, stages: [], warnings: [] };
}

function call(doctorId: string, date: string): Call {
  return { doctorId, date, slotId: 'jr' };
}

function monthRecordOf(id: string, month: MonthKey): MonthRecord {
  const m = useAppStore.getState().state.departments.find((r) => r.department.id === id)!.months[month];
  if (!m) throw new Error(`no MonthRecord for ${month}`);
  return m;
}

/** Sets up one department with two junior doctors and one Slot; returns its record id. */
async function seedDepartment(): Promise<string> {
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Rota Hook Test Department', 'saudi-scfhs');
  const id = useAppStore.getState().state.activeDepartmentId!;
  useAppStore.getState().updateRecord(id, (r) => ({
    ...r,
    department: {
      ...r.department,
      doctors: [
        { id: 'dr-1', name: 'Resident One', gradeId: 'junior' },
        { id: 'dr-2', name: 'Resident Two', gradeId: 'junior' },
      ],
      slots: [{ id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    },
  }));
  return id;
}

function fakeEngine(overrides: Partial<EngineClient> = {}): EngineClient {
  return {
    generate: vi.fn(async (input: { pinned?: Call[] }) => generateResult(input.pinned ?? [])),
    validate: vi.fn(async () => emptyValidation()),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
    ...overrides,
  };
}

describe('useRotaMonth', () => {
  let ref: { current: RotaMonthState | null };
  ref = { current: null };

  function Harness({ month }: { month: MonthKey }) {
    ref.current = useRotaMonth(month);
    return null;
  }

  function mount(month: MonthKey = MONTH): void {
    render(<Harness month={month} />);
  }

  afterEach(() => {
    setEngineForTests(null);
    useAppStore.getState().replaceState({ schemaVersion: 1, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null });
    useGenerationJobs.setState({ months: {}, viewers: {} });
  });

  it('creates the MonthRecord when missing, and validates the empty Draft on first load', async () => {
    const id = await seedDepartment();
    setEngineForTests(fakeEngine());
    mount();
    await waitFor(() => expect(useAppStore.getState().state.departments.find((r) => r.department.id === id)!.months[MONTH]).toBeDefined());
    await waitFor(() => expect(ref.current!.validation).not.toBeNull());
  });

  it('generate saves the Draft and lastGeneration, and Pinned Calls survive it', async () => {
    const id = await seedDepartment();
    setEngineForTests(fakeEngine());
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    rota().assign('2026-04-02', 'jr', 'dr-1');
    await waitFor(() => expect(monthRecordOf(id, MONTH).pinned).toHaveLength(1));

    await rota().generate();
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toHaveLength(1));
    expect(monthRecordOf(id, MONTH).lastGeneration).toMatchObject({ status: 'optimal', seed: expect.any(Number) });
    // The generated result (the pinned Calls) became the Draft; the Pin survives.
    expect(monthRecordOf(id, MONTH).pinned.map((c) => [c.date, c.doctorId])).toEqual([['2026-04-02', 'dr-1']]);
  });

  it('manual assign pins, clear removes the Call and its Pin, and undo restores both', async () => {
    const id = await seedDepartment();
    setEngineForTests(fakeEngine());
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    rota().assign('2026-04-05', 'jr', 'dr-2');
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-2', '2026-04-05')]));
    expect(monthRecordOf(id, MONTH).pinned).toEqual([call('dr-2', '2026-04-05')]);

    rota().assign('2026-04-05', 'jr', null);
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([]));
    expect(monthRecordOf(id, MONTH).pinned).toEqual([]);

    await waitFor(() => expect(rota().canUndo).toBe(true));
    rota().undo();
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-2', '2026-04-05')]));
    expect(monthRecordOf(id, MONTH).pinned).toEqual([call('dr-2', '2026-04-05')]);
  });

  it('matches the shared editor scenario through the hook and undoes remove-all exactly once', async () => {
    const scenario = createEditorParityScenario();
    const expected = runEditorParityScenarios();
    const id = await seedDepartment();
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      department: {
        ...r.department,
        doctors: ['dr-first', 'dr-second', 'dr-replacement', 'dr-peer'].map((doctorId) => ({
          id: doctorId,
          name: doctorId,
          gradeId: 'junior',
        })),
      },
      months: { ...r.months, [MONTH]: scenario.initial },
    }));
    setEngineForTests(fakeEngine());
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    const expectState = (state: MonthRecord) => {
      const current = monthRecordOf(id, MONTH);
      expect(current.draft).toEqual(state.draft);
      expect(current.pinned).toEqual(state.pinned);
      expect(current.pendingKinds).toEqual(state.pendingKinds);
      expect(rota().kindOverrides).toEqual(new Map(Object.entries(state.pendingKinds ?? {})));
    };
    expectState(expected.states[0]!);

    const replace = scenario.actions[0]!;
    if (replace.type !== 'replace-holder') throw new Error('expected replace-holder scenario action');
    rota().assign(replace.date, replace.slotId, replace.replacementDoctorId, replace.sourceDoctorId);
    await waitFor(() => expectState(expected.states[1]!));

    const remove = scenario.actions[1]!;
    if (remove.type !== 'remove-all') throw new Error('expected remove-all scenario action');
    rota().removeSlotCalls(remove.date, remove.slotId);
    await waitFor(() => expectState(expected.states[2]!));
    rota().removeSlotCalls(remove.date, remove.slotId);
    expectState(expected.states[2]!);

    rota().undo();
    await waitFor(() => expectState(expected.states[1]!));
    expect(rota().canUndo).toBe(true);
  });

  it('partial regeneration passes keep and regenerateFrom, and the engine keeps the earlier cells', async () => {
    const id = await seedDepartment();
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: { ...r.months, [MONTH]: { month: MONTH, draft: [call('dr-2', '2026-04-05'), call('dr-1', '2026-04-10')], pinned: [], revisions: [] } },
    }));
    const generate = vi.fn(async (input: { keep?: Call[]; regenerateFrom?: string }) => {
      expect(input.regenerateFrom).toBe('2026-04-15');
      expect(input.keep!.map((c) => c.date)).toEqual(expect.arrayContaining(['2026-04-05', '2026-04-10']));
      return generateResult([...(input.keep ?? []), call('dr-2', '2026-04-16')]);
    });
    setEngineForTests(fakeEngine({ generate }));

    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(rota().calls).toHaveLength(2));
    await rota().generate({ from: '2026-04-15' });
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft.map((c) => c.date)).toEqual(['2026-04-05', '2026-04-10', '2026-04-16']));
  });

  it('pins inside the regenerated interval survive only by being pinned; earlier cells are untouched', async () => {
    const id = await seedDepartment();
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: { ...r.months, [MONTH]: { month: MONTH, draft: [call('dr-1', '2026-04-10'), call('dr-2', '2026-04-20')], pinned: [call('dr-1', '2026-04-10')], revisions: [] } },
    }));
    // A partial generate keeps pinned Calls (wherever they fall) and Draft Calls before `from`.
    const generate = vi.fn(async (input: { pinned?: Call[]; keep?: Call[]; regenerateFrom?: string }) => {
      const from = input.regenerateFrom!;
      const fixed = [...(input.pinned ?? [])];
      for (const c of input.keep ?? []) {
        if (c.date >= from) continue;
        if (!fixed.some((p) => p.date === c.date && p.slotId === c.slotId)) fixed.push(c);
      }
      return generateResult([...fixed, call('dr-2', '2026-04-25')]);
    });
    setEngineForTests(fakeEngine({ generate }));

    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(rota().calls).toHaveLength(2));
    await rota().generate({ from: '2026-04-15' });
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft.map((c) => c.date)).toEqual(['2026-04-10', '2026-04-25']));
    expect(monthRecordOf(id, MONTH).pinned.map((c) => c.date)).toEqual(['2026-04-10']);
  });

  it('ignores stale validation responses and keeps the latest', async () => {
    const id = await seedDepartment();
    const seen: number[] = [];
    let releaseFirst!: (v: ValidationResult) => void;
    setEngineForTests(
      fakeEngine({
        validate: vi.fn((input: ValidateInput) => {
          seen.push(input.calls.length);
          if (seen.length === 1) return new Promise<ValidationResult>((resolve) => (releaseFirst = resolve));
          return Promise.resolve({ ...emptyValidation(), softCost: input.calls.length });
        }),
      }),
    );
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(seen).toEqual([0]));

    rota().assign('2026-04-05', 'jr', 'dr-1');
    await waitFor(() => expect(seen).toEqual([0, 1]));
    await waitFor(() => expect(rota().validation?.softCost).toBe(1));

    // The first response (for the empty Draft) arrives late: it must be ignored.
    releaseFirst(emptyValidation());
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toHaveLength(1));
    expect(rota().validation?.softCost).toBe(1);
  });

  it('a cancelled solve leaves the Draft unchanged, and the next generate works', async () => {
    const id = await seedDepartment();
    let rejectFirst!: (e: Error) => void;
    let calls = 0;
    setEngineForTests(
      fakeEngine({
        generate: vi.fn(() => {
          calls++;
          if (calls === 1) return new Promise<GenerateResult>((_resolve, reject) => (rejectFirst = reject));
          return Promise.resolve(generateResult([call('dr-2', '2026-04-08')]));
        }),
      }),
    );
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    const running = rota().generate();
    await waitFor(() => expect(rota().generating).not.toBeNull());
    rota().cancel();
    rejectFirst(new Error('cancelled'));
    await running;
    await waitFor(() => expect(rota().generating).toBeNull());
    expect(rota().generateError).toBeNull();
    expect(monthRecordOf(id, MONTH).draft).toEqual([]);

    await rota().generate();
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toHaveLength(1));
    expect(rota().lastResult?.status).toBe('optimal');
  });

  it('a failed generate shows the error and leaves the Draft unchanged', async () => {
    const id = await seedDepartment();
    setEngineForTests(fakeEngine({ generate: vi.fn(async () => { throw new Error('the solver failed'); }) }));
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());
    await rota().generate();
    await waitFor(() => expect(rota().generateError).toBe('the solver failed'));
    expect(rota().generating).toBeNull();
    expect(monthRecordOf(id, MONTH).draft).toEqual([]);
  });

  it('localizes a Session-only following-month refusal without inventing Calls and keeps the Draft', async () => {
    const id = await seedDepartment();
    const currentDraft = [call('dr-1', '2026-04-30')];
    useAppStore.getState().updateRecord(id, r => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: { month: MONTH, draft: currentDraft, pinned: [], revisions: [] },
      },
    }));
    const breakMessage = 'Resident One has 16 h rest between Junior Ward on Thu 30 Apr and Junior Ward on Fri 1 May (minimum 24 h)';
    const currentCalls = 'Resident One: Junior Ward [jr] on Thu 30 Apr';
    const followingCalls = 'No following-month Calls; existing Sessions count toward duty hours.';
    const refusal: NonNullable<GenerateResult['followingMonthRefusal']> = {
      month: '2026-05',
      breaks: [{
        ruleId: 'minRest',
        strength: 'hard',
        cost: 0,
        doctorId: 'dr-1',
        dates: ['2026-04-30', '2026-05-01'],
        slotIds: ['jr'],
        message: breakMessage,
      }],
      currentCalls: [currentCalls],
      followingCalls: [],
      message: 'raw engine refusal message',
    };
    setEngineForTests(fakeEngine({
      generate: vi.fn(async () => ({ ...generateResult([]), status: 'failed' as const, followingMonthRefusal: refusal })),
    }));
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    await rota().generate();

    const expected = t('rota.generate.followingMonthRefusal', {
      rules: breakMessage,
      currentCalls,
      followingCalls,
    });
    await waitFor(() => expect(rota().generateError).toBe(expected));
    expect(rota().generateError).not.toContain('Following-month Calls: .');
    expect(rota().lastResult?.followingMonthRefusal?.message).toBe('raw engine refusal message');
    expect(monthRecordOf(id, MONTH).draft).toEqual(currentDraft);
  });

  it('catalogizes populated following-month refusal Call descriptions and keeps the Draft', async () => {
    const id = await seedDepartment();
    const currentDraft = [call('dr-1', '2026-04-30')];
    useAppStore.getState().updateRecord(id, r => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: { month: MONTH, draft: currentDraft, pinned: [], revisions: [] },
      },
    }));
    const breakMessage = 'Resident One has 16 h rest between Junior Ward on Thu 30 Apr and Junior Ward on Fri 1 May (minimum 24 h)';
    const currentCalls = 'Resident One: Junior Ward [jr] on Thu 30 Apr';
    const followingCalls = ['Resident Two: Junior Ward [jr] on Fri 1 May'];
    const refusal: NonNullable<GenerateResult['followingMonthRefusal']> = {
      month: '2026-05',
      breaks: [{
        ruleId: 'minRest',
        strength: 'hard',
        cost: 0,
        doctorId: 'dr-1',
        dates: ['2026-04-30', '2026-05-01'],
        slotIds: ['jr'],
        message: breakMessage,
      }],
      currentCalls: [currentCalls],
      followingCalls,
      message: 'raw engine refusal message',
    };
    setEngineForTests(fakeEngine({
      generate: vi.fn(async () => ({ ...generateResult([]), status: 'failed' as const, followingMonthRefusal: refusal })),
    }));
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    await rota().generate();

    const expected = t('rota.generate.followingMonthRefusal', {
      rules: breakMessage,
      currentCalls,
      followingCalls: t('rota.generate.followingMonthCalls', { calls: followingCalls.join('; ') }),
    });
    await waitFor(() => expect(rota().generateError).toBe(expected));
    expect(rota().generateError).toContain('Current-month Calls:');
    expect(rota().generateError).toContain('Following-month Calls:');
    expect(rota().lastResult?.followingMonthRefusal?.message).toBe('raw engine refusal message');
    expect(monthRecordOf(id, MONTH).draft).toEqual(currentDraft);
  });

  it('a timed-out generate shows the timeout message, not a hang, and leaves the Draft unchanged', async () => {
    const id = await seedDepartment();
    setEngineForTests(fakeEngine({ generate: vi.fn(async () => { throw new Error('timeout'); }) }));
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());
    await rota().generate();
    await waitFor(() => expect(rota().generateError).toBe(t('rota.generate.timeout')));
    expect(rota().generating).toBeNull();
    expect(monthRecordOf(id, MONTH).draft).toEqual([]);
    // The timed-out job frees the engine (206e's timeout with 206y's one
    // job at a time): otherwise no month could ever generate again.
    expect(useGenerationJobs.getState().running).toBeNull();
  });

  it('every generate pushes an undo snapshot: Another version and partial regeneration can be undone', async () => {
    const id = await seedDepartment();
    const versions: Call[][] = [
      [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-20')],
      [call('dr-2', '2026-04-01'), call('dr-1', '2026-04-20')],
      [call('dr-2', '2026-04-01'), call('dr-2', '2026-04-20')],
    ];
    let n = 0;
    setEngineForTests(fakeEngine({ generate: vi.fn(async () => generateResult(versions[n++]!)) }));
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());
    expect(rota().canUndo).toBe(false);

    await rota().generate();
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual(versions[0]));
    await rota().generate(); // "Another version"
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual(versions[1]));
    await rota().generate({ from: '2026-04-15' }); // partial regeneration
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual(versions[2]));

    await waitFor(() => expect(rota().canUndo).toBe(true));
    rota().undo();
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual(versions[1]));
    rota().undo();
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual(versions[0]));
    rota().undo();
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([]));
    await waitFor(() => expect(rota().canUndo).toBe(false));
  });

  it('a cancelled or failed generate leaves no empty undo step behind', async () => {
    const id = await seedDepartment();
    let rejectFirst!: (e: Error) => void;
    let n = 0;
    setEngineForTests(
      fakeEngine({
        generate: vi.fn(() => {
          n++;
          if (n === 1) return new Promise<GenerateResult>((_resolve, reject) => (rejectFirst = reject));
          return Promise.resolve({ ...generateResult([]), status: 'failed' as const });
        }),
      }),
    );
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    const running = rota().generate();
    await waitFor(() => expect(rota().generating).not.toBeNull());
    rota().cancel();
    rejectFirst(new Error('cancelled'));
    await running;
    await waitFor(() => expect(rota().generating).toBeNull());
    expect(rota().canUndo).toBe(false);

    await rota().generate(); // the engine reports 'failed'
    await waitFor(() => expect(rota().lastResult?.status).toBe('failed'));
    expect(rota().canUndo).toBe(false);
  });

  it('switching month mid-generate: the new month is not stuck generating, and the old result never lands in it', async () => {
    const id = await seedDepartment();
    const MAY = '2026-05' as MonthKey;
    let resolveApril!: (r: GenerateResult) => void;
    setEngineForTests(fakeEngine({ generate: vi.fn(() => new Promise<GenerateResult>((resolve) => (resolveApril = resolve))) }));
    const { rerender } = render(<Harness month={MONTH} />);
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());
    const running = ref.current!.generate();
    await waitFor(() => expect(ref.current!.generating).not.toBeNull());

    rerender(<Harness month={MAY} />);
    await waitFor(() => expect(monthRecordOf(id, MAY)).toBeDefined());
    expect(ref.current!.generating).toBeNull();
    ref.current!.assign('2026-05-03', 'jr', 'dr-1');
    await waitFor(() => expect(monthRecordOf(id, MAY).draft).toEqual([{ doctorId: 'dr-1', date: '2026-05-03', slotId: 'jr' }]));

    // April's job finishes while May is shown: its Calls never reach May.
    resolveApril(generateResult([call('dr-2', '2026-04-09')]));
    await running;
    expect(monthRecordOf(id, MAY).draft).toEqual([{ doctorId: 'dr-1', date: '2026-05-03', slotId: 'jr' }]);
    expect(ref.current!.generating).toBeNull();
  });

  it('clears stale kinds atomically when generation finishes after navigation', async () => {
    const id = await seedDepartment();
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: { month: MONTH, draft: [], pinned: [], revisions: [], pendingKinds: { '2026-04-01|jr': 'cover' } },
      },
    }));
    const MAY = '2026-05' as MonthKey;
    let resolveApril!: (result: GenerateResult) => void;
    setEngineForTests(fakeEngine({ generate: vi.fn(() => new Promise<GenerateResult>((resolve) => (resolveApril = resolve))) }));
    const { rerender } = render(<Harness month={MONTH} />);
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());
    const running = ref.current!.generate();
    await waitFor(() => expect(ref.current!.generating).not.toBeNull());
    rerender(<Harness month={MAY} />);
    await waitFor(() => expect(monthRecordOf(id, MAY)).toBeDefined());
    resolveApril(generateResult([call('dr-2', '2026-04-09')]));
    await running;
    expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-2', '2026-04-09')]);
    expect(monthRecordOf(id, MONTH).pendingKinds).toBeUndefined();
  });

  it('Swap and Cover kinds survive a reload, and the next Revision records them; publish and Discard clear them (plan 206y step 13)', async () => {
    const id = await seedDepartment();
    setEngineForTests(fakeEngine());
    // A published month whose Draft still equals the official Calls: the
    // Swap/Cover world starts with "Make changes".
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: {
          month: MONTH,
          draft: [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')],
          pinned: [],
          revisions: [{ number: 0, publishedAt: '2026-03-31T10:00:00.000Z', calls: [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')], changes: [] }],
        },
      },
    }));
    const first = render(<Harness month={MONTH} />);
    await waitFor(() => expect(ref.current!.calls).toHaveLength(2));
    ref.current!.makeChanges();
    await waitFor(() => expect(ref.current!.editing).toBe(true));

    // A Swap of the two junior cells…
    ref.current!.commitSwap([call('dr-2', '2026-04-01'), call('dr-1', '2026-04-02')], [
      { date: '2026-04-01', slotId: 'jr' },
      { date: '2026-04-02', slotId: 'jr' },
    ]);
    await waitFor(() => expect(monthRecordOf(id, MONTH).pendingKinds).toEqual({ '2026-04-01|jr': 'swap', '2026-04-02|jr': 'swap' }));

    // …a reload (the editor unmounts and remounts; the kinds come back from the record)…
    first.unmount();
    render(<Harness month={MONTH} />);
    await waitFor(() => expect(ref.current!.kindOverrides.get('2026-04-01|jr')).toBe('swap'));

    // …then publish, exactly as PublishDialog does: the Revision's changes are Swaps.
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: { ...r.months, [MONTH]: publish(r.months[MONTH]!, '2026-04-05T10:00:00.000Z', undefined, ref.current!.kindOverrides) },
    }));
    ref.current!.kindOverrides.clear();
    const revision = monthRecordOf(id, MONTH).revisions[1]!;
    expect(revision.changes.map((c) => [c.date, c.kind])).toEqual([
      ['2026-04-01', 'swap'],
      ['2026-04-02', 'swap'],
    ]);
    expect('pendingKinds' in monthRecordOf(id, MONTH)).toBe(false);
    expect(ref.current!.kindOverrides.size).toBe(0);

    // A later Cover-kind edit persists again, and Discard changes clears it.
    ref.current!.makeChanges();
    await waitFor(() => expect(ref.current!.editing).toBe(true));
    ref.current!.markCover('2026-04-01', 'jr');
    await waitFor(() => expect(monthRecordOf(id, MONTH).pendingKinds).toEqual({ '2026-04-01|jr': 'cover' }));
    ref.current!.discardChanges();
    await waitFor(() => expect('pendingKinds' in monthRecordOf(id, MONTH)).toBe(false));
  });

  it('one generation job at a time: May cannot start while April runs; cancelling April frees May (plan 206y step 11)', async () => {
    const id = await seedDepartment();
    const MAY = '2026-05' as MonthKey;
    const resolvers: ((r: GenerateResult) => void)[] = [];
    const generate = vi.fn(() => new Promise<GenerateResult>((resolve) => resolvers.push(resolve)));
    const cancel = vi.fn();
    setEngineForTests(fakeEngine({ generate, cancel }));

    const states: Partial<Record<MonthKey, RotaMonthState>> = {};
    function TwoMonths() {
      return (
        <>
          <Harness month={MONTH} />
          <Harness month={MAY} />
        </>
      );
    }
    function Harness({ month }: { month: MonthKey }) {
      states[month] = useRotaMonth(month);
      return null;
    }
    render(<TwoMonths />);
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());
    await waitFor(() => expect(monthRecordOf(id, MAY)).toBeDefined());
    const april = () => states[MONTH]!;
    const may = () => states[MAY]!;

    // Start April and let it run.
    const aprilRun = april().generate();
    await waitFor(() => expect(april().generating).not.toBeNull());
    await waitFor(() => expect(useGenerationJobs.getState().running?.month).toBe(MONTH));

    // May cannot start: no engine call, no job, nothing written.
    await may().generate();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(may().generating).toBeNull();
    expect(useGenerationJobs.getState().running?.month).toBe(MONTH);
    expect(monthRecordOf(id, MAY).draft).toEqual([]);
    expect(monthRecordOf(id, MAY).lastGeneration).toBeUndefined();

    // Cancel April: only that job ends, and May can generate now.
    april().cancel();
    expect(cancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(useGenerationJobs.getState().running).toBeNull());
    await waitFor(() => expect(april().generating).toBeNull());

    const mayRun = may().generate();
    await waitFor(() => expect(may().generating).not.toBeNull());
    await waitFor(() => expect(resolvers.length).toBe(2));
    resolvers[1]!(generateResult([call('dr-1', '2026-05-02')]));
    await mayRun;
    await waitFor(() => expect(monthRecordOf(id, MAY).draft).toEqual([call('dr-1', '2026-05-02')]));
    // April's cancelled promise never lands anywhere.
    expect(monthRecordOf(id, MONTH).draft).toEqual([]);
    resolvers[0]!(generateResult([call('dr-2', '2026-04-02')]));
    await aprilRun;
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([]));
  });

  describe('a generate and edits made while it runs (review finding 1)', () => {
    const DISCARDED = 'The Draft changed while generating, so the result was not applied. Generate again.';

    /** Seeds a Draft holding dr-1 on 1 April and an engine whose generate waits to be released. */
    async function seedWithPendingGenerate(): Promise<{ id: string; release: (calls: Call[]) => void }> {
      const id = await seedDepartment();
      useAppStore.getState().updateRecord(id, (r) => ({
        ...r,
        months: { ...r.months, [MONTH]: { month: MONTH, draft: [call('dr-1', '2026-04-01')], pinned: [], revisions: [] } },
      }));
      let resolve!: (r: GenerateResult) => void;
      setEngineForTests(fakeEngine({ generate: vi.fn(() => new Promise<GenerateResult>((r) => (resolve = r))) }));
      return { id, release: (calls) => resolve(generateResult(calls)) };
    }

    it('refuses every editing action while generating, and a Draft edited meanwhile is kept, with a notice', async () => {
      const { id, release } = await seedWithPendingGenerate();
      mount();
      const rota = () => ref.current!;
      await waitFor(() => expect(rota().calls).toHaveLength(1));

      const running = rota().generate();
      await waitFor(() => expect(rota().generating).not.toBeNull());
      // Every editing action is refused while the generate runs.
      expect(() => rota().assign('2026-04-02', 'jr', 'dr-2')).toThrow(/being generated/);
      expect(() => rota().togglePin('2026-04-01', 'jr')).toThrow(/being generated/);
      expect(() => rota().applyCalls([])).toThrow(/being generated/);
      expect(() => rota().commitSwap([], [])).toThrow(/being generated/);
      expect(() => rota().undo()).toThrow(/being generated/);
      await expect(rota().generate()).rejects.toThrow(/being generated/);

      // The Draft changes anyway (any path that reaches the store) while the solve runs.
      useAppStore.getState().updateRecord(id, (r) => ({ ...r, months: { ...r.months, [MONTH]: { ...r.months[MONTH]!, draft: [call('dr-2', '2026-04-03')] } } }));
      release([call('dr-1', '2026-04-10'), call('dr-2', '2026-04-11')]);
      await running;

      await waitFor(() => expect(rota().generating).toBeNull());
      expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-2', '2026-04-03')]);
      expect(monthRecordOf(id, MONTH).lastGeneration).toBeUndefined();
      expect(rota().generateNotice).toBe(DISCARDED);
    });

    it('coming back to the month while it generates shows it running, and an edit made meanwhile is kept', async () => {
      const { id, release } = await seedWithPendingGenerate();
      const first = render(<Harness month={MONTH} />);
      await waitFor(() => expect(ref.current!.calls).toHaveLength(1));
      const running = ref.current!.generate();
      await waitFor(() => expect(ref.current!.generating).not.toBeNull());

      // Navigate away (the editor unmounts), the Draft is edited, and the Scheduler comes back.
      first.unmount();
      useAppStore.getState().updateRecord(id, (r) => ({ ...r, months: { ...r.months, [MONTH]: { ...r.months[MONTH]!, draft: [call('dr-2', '2026-04-03')] } } }));
      mount();
      await waitFor(() => expect(ref.current!.calls).toEqual([call('dr-2', '2026-04-03')]));
      expect(ref.current!.generating).not.toBeNull();
      expect(() => ref.current!.assign('2026-04-04', 'jr', 'dr-1')).toThrow(/being generated/);

      release([call('dr-1', '2026-04-10')]);
      await running;
      await waitFor(() => expect(ref.current!.generating).toBeNull());
      expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-2', '2026-04-03')]);
      expect(ref.current!.generateNotice).toBe(DISCARDED);
    });

    it('a result for a month the Scheduler left is still applied when nothing changed meanwhile', async () => {
      const { id, release } = await seedWithPendingGenerate();
      const first = render(<Harness month={MONTH} />);
      await waitFor(() => expect(ref.current!.calls).toHaveLength(1));
      const running = ref.current!.generate();
      await waitFor(() => expect(ref.current!.generating).not.toBeNull());

      first.unmount();
      release([call('dr-1', '2026-04-10')]);
      await running;
      expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-1', '2026-04-10')]);

      mount();
      await waitFor(() => expect(ref.current!.calls).toEqual([call('dr-1', '2026-04-10')]));
      expect(ref.current!.generateNotice).toBeNull();
      expect(ref.current!.generating).toBeNull();
    });

    it('a result is discarded when the month\'s inputs changed while generating, with a notice saying so (plan 206y step 12)', async () => {
      const INPUTS_CHANGED = "The month's inputs changed while generating, so the result was not applied. Generate again.";
      const { id, release } = await seedWithPendingGenerate();
      mount();
      const rota = () => ref.current!;
      await waitFor(() => expect(rota().calls).toHaveLength(1));

      const running = rota().generate();
      await waitFor(() => expect(rota().generating).not.toBeNull());

      // A Leave is added on the Inputs page while the slow solve runs. The
      // Draft and its Pins are untouched, so only the new fingerprint catches it.
      useAppStore.getState().updateRecord(id, (r) => ({
        ...r,
        leaves: [{ id: 'l-1', doctorId: 'dr-1', from: '2026-04-10', to: '2026-04-12', type: 'annual' }],
      }));
      release([call('dr-1', '2026-04-10'), call('dr-2', '2026-04-11')]);
      await running;

      await waitFor(() => expect(rota().generating).toBeNull());
      expect(rota().generateNotice).toBe(INPUTS_CHANGED);
      expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-1', '2026-04-01')]);
      expect(monthRecordOf(id, MONTH).lastGeneration).toBeUndefined();
    });

    it('a whole-month generate never lands on a month that was published while it ran (review finding 2)', async () => {
      const { id, release } = await seedWithPendingGenerate();
      mount();
      const rota = () => ref.current!;
      await waitFor(() => expect(rota().calls).toHaveLength(1));
      const running = rota().generate();
      await waitFor(() => expect(rota().generating).not.toBeNull());

      // Publish lands while the solve runs (what PublishDialog's Confirm does).
      useAppStore.getState().updateRecord(id, (r) => ({ ...r, months: { ...r.months, [MONTH]: publish(r.months[MONTH]!, '2026-04-02T08:00:00Z') } }));
      release([call('dr-2', '2026-04-01'), call('dr-1', '2026-04-10')]);
      await running;

      await waitFor(() => expect(rota().generating).toBeNull());
      const m = monthRecordOf(id, MONTH);
      expect(m.draft).toEqual(m.revisions[0]!.calls);
      expect(m.draft).toEqual([call('dr-1', '2026-04-01')]);
      expect(m.lastGeneration).toBeUndefined();
      expect(rota().generateNotice).toBe('This month was published while generating, so the result was not applied.');
    });

    it('coming back while it generates, with the Draft untouched, applies the result', async () => {
      const { id, release } = await seedWithPendingGenerate();
      const first = render(<Harness month={MONTH} />);
      await waitFor(() => expect(ref.current!.calls).toHaveLength(1));
      const running = ref.current!.generate();
      await waitFor(() => expect(ref.current!.generating).not.toBeNull());

      first.unmount();
      mount();
      await waitFor(() => expect(ref.current!.generating).not.toBeNull());
      release([call('dr-2', '2026-04-10')]);
      await running;
      await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-2', '2026-04-10')]));
      await waitFor(() => expect(ref.current!.generating).toBeNull());
      expect(ref.current!.generateNotice).toBeNull();
    });
  });

  it('a generate the engine reports as failed never replaces the Draft, and says so', async () => {
    const id = await seedDepartment();
    const draft = [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')];
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: { ...r.months, [MONTH]: { month: MONTH, draft, pinned: [call('dr-1', '2026-04-01')], revisions: [] } },
    }));
    // The engine's failure shape: status 'failed' with only the fixed (Pinned) Calls.
    setEngineForTests(
      fakeEngine({
        generate: vi.fn(async (input: { pinned?: Call[] }) => ({
          ...generateResult(input.pinned ?? []),
          status: 'failed' as const,
          warnings: ['The solver could not produce a Rota (infeasible).'],
        })),
      }),
    );
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(rota().calls).toHaveLength(2));

    await rota().generate();
    await waitFor(() => expect(rota().lastResult?.status).toBe('failed'));
    expect(monthRecordOf(id, MONTH).draft).toEqual(draft);
    expect(monthRecordOf(id, MONTH).lastGeneration).toBeUndefined();
    expect(rota().generateError).toBe('The Draft was left as it was.');
    expect(rota().generating).toBeNull();
  });

  it('a published month rejects mutations until "Make changes", then edits the Draft', async () => {
    const id = await seedDepartment();
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: {
          month: MONTH,
          draft: [call('dr-1', '2026-04-01')],
          pinned: [],
          revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-1', '2026-04-01')], changes: [] }],
        },
      },
    }));
    setEngineForTests(fakeEngine());
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(rota().published).toBe(true));
    expect(rota().editing).toBe(false);
    expect(rota().calls).toEqual([call('dr-1', '2026-04-01')]);

    // Read-only: every mutation refuses, naming the "Make changes" way out.
    expect(() => rota().assign('2026-04-02', 'jr', 'dr-2')).toThrow(/Make changes/);
    expect(() => rota().togglePin('2026-04-01', 'jr')).toThrow(/Make changes/);
    expect(() => rota().applyCalls([])).toThrow(/Make changes/);
    expect(() => rota().undo()).toThrow(/Make changes/);
    await expect(rota().generate()).rejects.toThrow(/Make changes/);
    expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-1', '2026-04-01')]);

    // "Make changes" enables the persisted Draft working copy.
    rota().makeChanges();
    await waitFor(() => expect(rota().editing).toBe(true));
    rota().assign('2026-04-02', 'jr', 'dr-2');
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')]));
    // The published Revision is untouched; the change is unpublished.
    expect(monthRecordOf(id, MONTH).revisions[0]!.calls).toEqual([call('dr-1', '2026-04-01')]);
  });

  it('a published month regenerates only from a date, never the whole month', async () => {
    const id = await seedDepartment();
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: {
          month: MONTH,
          draft: [call('dr-1', '2026-04-01')],
          pinned: [],
          revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-1', '2026-04-01')], changes: [] }],
        },
      },
    }));
    setEngineForTests(
      fakeEngine({
        generate: vi.fn(async (input: { keep?: Call[]; regenerateFrom?: string }) => {
          expect(input.regenerateFrom).toBe('2026-04-02');
          expect(input.keep).toEqual([call('dr-1', '2026-04-01')]);
          return generateResult([...(input.keep ?? []), call('dr-2', '2026-04-16')]);
        }),
      }),
    );
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(rota().published).toBe(true));
    rota().makeChanges();
    await waitFor(() => expect(rota().editing).toBe(true));

    await expect(rota().generate()).rejects.toThrow(/only from a date/);
    await rota().generate({ from: '2026-04-02' });
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-1', '2026-04-01'), call('dr-2', '2026-04-16')]));
  });

  it('applyCalls replaces the Draft and keeps only Pins still present', async () => {
    const id = await seedDepartment();
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: { month: MONTH, draft: [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')], pinned: [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')], revisions: [], pendingKinds: { '2026-04-01|jr': 'cover', unrelated: 'swap' } },
      },
    }));
    setEngineForTests(fakeEngine());
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(rota().pinned).toHaveLength(2));

    rota().applyCalls([call('dr-1', '2026-04-01'), call('dr-2', '2026-04-05')]);
    await waitFor(() => expect(monthRecordOf(id, MONTH).draft.map((c) => c.date)).toEqual(['2026-04-01', '2026-04-05']));
    // The Pin on the replaced 2 April Call is gone; the 1 April Pin stays.
    expect(monthRecordOf(id, MONTH).pinned.map((c) => c.date)).toEqual(['2026-04-01']);
    expect(monthRecordOf(id, MONTH).pendingKinds).toBeUndefined();
    expect(rota().canUndo).toBe(true);
  });

  it('publishing clears the undo stack, so undo never reaches back across a publish (review finding 7)', async () => {
    const id = await seedDepartment();
    setEngineForTests(fakeEngine());
    mount();
    const rota = () => ref.current!;
    await waitFor(() => expect(monthRecordOf(id, MONTH)).toBeDefined());

    rota().assign('2026-04-05', 'jr', 'dr-1');
    rota().assign('2026-04-06', 'jr', 'dr-2');
    await waitFor(() => expect(monthRecordOf(id, MONTH).pinned).toHaveLength(2));
    await waitFor(() => expect(rota().canUndo).toBe(true));

    // Publish (what PublishDialog's Confirm does): the Pins are cleared.
    useAppStore.getState().updateRecord(id, (r) => ({ ...r, months: { ...r.months, [MONTH]: publish(r.months[MONTH]!, '2026-04-02T08:00:00Z') } }));
    await waitFor(() => expect(rota().published).toBe(true));
    await waitFor(() => expect(rota().canUndo).toBe(false));

    rota().makeChanges();
    await waitFor(() => expect(rota().editing).toBe(true));
    rota().undo();
    const m = monthRecordOf(id, MONTH);
    expect(m.pinned).toEqual([]);
    expect(m.draft).toEqual(m.revisions[0]!.calls);
  });

  describe('after publishing (plan 011)', () => {
    /** Seeds a published month whose Revision 0 holds dr-1 on 1 April, and mounts the hook in edit mode. */
    async function seedPublishedAndEdit(): Promise<string> {
      const id = await seedDepartment();
      useAppStore.getState().updateRecord(id, (r) => ({
        ...r,
        months: {
          ...r.months,
          [MONTH]: {
            month: MONTH,
            draft: [call('dr-1', '2026-04-01')],
            pinned: [],
            revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-1', '2026-04-01')], changes: [] }],
          },
        },
      }));
      setEngineForTests(fakeEngine());
      mount();
      const rota = () => ref.current!;
      await waitFor(() => expect(rota().published).toBe(true));
      rota().makeChanges();
      await waitFor(() => expect(rota().editing).toBe(true));
      return id;
    }

    it('"Discard changes" restores the latest Revision exactly and forgets session change kinds', async () => {
      const id = await seedPublishedAndEdit();
      const rota = () => ref.current!;

      rota().assign('2026-04-02', 'jr', 'dr-2');
      await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')]));
      rota().kindOverrides.set('2026-04-02|jr', 'cover');

      rota().discardChanges();
      await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual([call('dr-1', '2026-04-01')]));
      expect(monthRecordOf(id, MONTH).draft).toEqual(monthRecordOf(id, MONTH).revisions[0]!.calls);
      expect(rota().kindOverrides.size).toBe(0);
      await waitFor(() => expect(rota().editing).toBe(false));
      // The Revision itself is untouched (append-only history).
      expect(monthRecordOf(id, MONTH).revisions).toHaveLength(1);
    });

    it('"Discard changes" restores the whole working state: no Pins, no undo, and Regenerate from a date cannot bring a discarded cover back (review finding 4)', async () => {
      const id = await seedPublishedAndEdit();
      const rota = () => ref.current!;

      // A cover (a manual edit pins its Call), then Discard.
      rota().assign('2026-04-20', 'jr', 'dr-2');
      await waitFor(() => expect(monthRecordOf(id, MONTH).pinned).toEqual([call('dr-2', '2026-04-20')]));
      rota().discardChanges();
      await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toEqual(monthRecordOf(id, MONTH).revisions[0]!.calls));
      expect(monthRecordOf(id, MONTH).pinned).toEqual([]);
      await waitFor(() => expect(rota().canUndo).toBe(false));

      // Make changes again and regenerate from the 15th: the discarded cover is not a Pin any more.
      const generate = vi.fn(async (input: { pinned?: Call[]; keep?: Call[] }) => generateResult([...(input.keep ?? []), ...(input.pinned ?? [])]));
      setEngineForTests(fakeEngine({ generate }));
      rota().makeChanges();
      await waitFor(() => expect(rota().editing).toBe(true));
      await rota().generate({ from: '2026-04-15' });
      expect(generate).toHaveBeenCalledTimes(1);
      expect(generate.mock.calls[0]![0].pinned).toEqual([]);
      expect(monthRecordOf(id, MONTH).draft.some((c) => c.date === '2026-04-20' && c.doctorId === 'dr-2')).toBe(false);
    });

    it('a direct later edit clears a cell’s stale change kind, and commitSwap marks both cells', async () => {
      const id = await seedPublishedAndEdit();
      const rota = () => ref.current!;

      // Find cover marks its cell; Swap (through commitSwap) marks both of its cells.
      rota().kindOverrides.set('2026-04-01|jr', 'cover');
      const swapped = [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')];
      rota().commitSwap([...monthRecordOf(id, MONTH).draft.filter((c) => !(c.date === '2026-04-01' && c.slotId === 'jr')), ...swapped], [
        { date: '2026-04-01', slotId: 'jr' },
        { date: '2026-04-02', slotId: 'jr' },
      ]);
      await waitFor(() => expect(rota().kindOverrides.get('2026-04-01|jr')).toBe('swap'));
      expect(rota().kindOverrides.get('2026-04-02|jr')).toBe('swap');
      // Both swapped cells' Pins were replaced in the same commit.
      expect(monthRecordOf(id, MONTH).pinned).toEqual(swapped);

      // A direct later edit of one cell clears exactly its stale kind.
      rota().assign('2026-04-01', 'jr', 'dr-2');
      await waitFor(() => expect(rota().kindOverrides.has('2026-04-01|jr')).toBe(false));
      expect(rota().kindOverrides.get('2026-04-02|jr')).toBe('swap');
    });

    it('commitSwap pushes one undo snapshot that restores the Draft and both replaced Pins', async () => {
      await seedPublishedAndEdit();
      const rota = () => ref.current!;
      await waitFor(() => expect(rota().canUndo).toBe(false));

      const swapped = [call('dr-2', '2026-04-01'), call('dr-1', '2026-04-02')];
      rota().commitSwap(swapped, [
        { date: '2026-04-01', slotId: 'jr' },
        { date: '2026-04-02', slotId: 'jr' },
      ]);
      await waitFor(() => expect(monthRecordOf(id(), MONTH).draft).toEqual(swapped));

      rota().undo();
      await waitFor(() => expect(monthRecordOf(id(), MONTH).draft).toEqual([call('dr-1', '2026-04-01')]));
      expect(monthRecordOf(id(), MONTH).pinned).toEqual([]);
      expect(rota().canUndo).toBe(false); // exactly one snapshot was pushed
    });

    function id(): string {
      return useAppStore.getState().state.activeDepartmentId!;
    }

    it('an edited published month counts as having unpublished changes through the whole hook', async () => {
      const id = await seedPublishedAndEdit();
      const rota = () => ref.current!;
      expect(rota().calls).toEqual([call('dr-1', '2026-04-01')]);

      rota().assign('2026-04-03', 'jr', 'dr-2');
      await waitFor(() => expect(monthRecordOf(id, MONTH).draft).toHaveLength(2));
      // Editing continues even without editMode, because the Draft now differs.
      expect(rota().editing).toBe(true);
      expect(rota().calls).toEqual(monthRecordOf(id, MONTH).draft);
    });
  });
});
