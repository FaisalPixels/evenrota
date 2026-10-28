import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import type { Call, GenerateInput, GenerateResult, MonthKey, ValidateInput, ValidationResult } from '@rota/engine';
import { routes } from '../../routes';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import type { DepartmentRecord } from '../../state/types';

const APRIL = '2026-04' as MonthKey;
const MAY = '2026-05' as MonthKey;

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

const GRADES = [
  { id: 'consultant', name: 'Consultant', isResident: false },
  { id: 'junior', name: 'Junior', isResident: true },
];
const DOCTORS = [
  { id: 'c1', name: 'Consultant Carla', gradeId: 'consultant' },
  { id: 'c2', name: 'Consultant Chris', gradeId: 'consultant' },
  { id: 'j1', name: 'Junior Jade', gradeId: 'junior' },
  { id: 'j2', name: 'Junior Joe', gradeId: 'junior' },
];
const SLOTS = [
  { id: 'cons', name: 'Consultant', gradeIds: ['consultant'], hours: { weekday: { start: '07:00', hours: 24 } } },
  { id: 'ward', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'jr' },
  { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'jr' },
];

const call = (doctorId: string, date: string, slotId: string): Call => ({ doctorId, date, slotId });

/** The official April Calls: Jade's two Ward Calls 2 days apart set the real shortest gap. */
const OFFICIAL: Call[] = [
  call('c1', '2026-04-01', 'cons'),
  call('c2', '2026-04-02', 'cons'),
  call('j1', '2026-04-10', 'ward'),
  call('j1', '2026-04-12', 'ward'),
  call('j2', '2026-04-02', 'er'),
];

/** The engine's April: same cells except Junior ER goes to Jade — one differing cell. */
const ENGINE_CALLS: Call[] = [
  call('c1', '2026-04-01', 'cons'),
  call('c2', '2026-04-02', 'cons'),
  call('j1', '2026-04-10', 'ward'),
  call('j1', '2026-04-12', 'ward'),
  call('j1', '2026-04-02', 'er'),
];

function fairness(gradeId: string, doctorId: string, total: number, bySlot: Record<string, number>): ValidationResult['fairness'][number] {
  return {
    doctorId,
    doctorName: DOCTORS.find((d) => d.id === doctorId)!.name,
    gradeId,
    total,
    weekend: 1,
    holiday: 0,
    priorTotal: 0,
    priorWeekend: 0,
    priorHoliday: 0,
    targetTotal: 7.5,
    bySlot,
    availableDays: 28,
  };
}

/** The real side: 2 empty Slots, the costlier rota, the wider ranges. */
const REAL_RESULT: ValidationResult = {
  breaks: [
    { ruleId: 'orDay', strength: 'hard', cost: 2, dates: ['2026-04-01'], slotIds: ['cons'], message: 'OR Day break' },
    { ruleId: 'callGap', strength: 'strict', cost: 1, dates: ['2026-04-10'], slotIds: ['ward'], message: 'Call Gap break' },
    { ruleId: 'balance', strength: 'soft', cost: 1, dates: [], slotIds: [], message: 'soft' },
  ],
  empty: [
    { date: '2026-04-03', slotId: 'cons', message: 'empty', candidates: [] },
    { date: '2026-04-04', slotId: 'ward', message: 'empty', candidates: [] },
  ],
  fairness: [
    fairness('consultant', 'c1', 9, { cons: 9 }),
    fairness('consultant', 'c2', 4, { cons: 4 }),
    fairness('junior', 'j1', 8, { ward: 8 }),
    fairness('junior', 'j2', 7, { er: 7 }),
  ],
  strictCost: 14,
  softCost: 1,
};

/** The engine side: nothing empty, cheaper, narrower ranges, wider shortest gap. */
const ENGINE_RESULT: ValidationResult = {
  breaks: [],
  empty: [],
  fairness: [
    fairness('consultant', 'c1', 6, { cons: 6 }),
    fairness('consultant', 'c2', 5, { cons: 5 }),
    fairness('junior', 'j1', 7, { ward: 4, er: 3 }),
    fairness('junior', 'j2', 6, { ward: 4, er: 2 }),
  ],
  strictCost: 2,
  softCost: 0,
};

function generated(): GenerateResult {
  return { breaks: [], empty: [], fairness: ENGINE_RESULT.fairness, strictCost: 2, softCost: 0, status: 'optimal', calls: ENGINE_CALLS, stages: [], warnings: [] };
}

function fakeEngine(opts: { generate?: (input: GenerateInput) => Promise<GenerateResult>; validate?: (input: ValidateInput) => Promise<ValidationResult>; cancel?: () => void } = {}): EngineClient {
  return {
    generate: vi.fn(opts.generate ?? (async () => generated())),
    validate: vi.fn(
      opts.validate ??
        (async (input) => {
          if (input.calls === ENGINE_CALLS) return ENGINE_RESULT; // the engine side's own validation
          if (input.month === MAY) return { breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 };
          return REAL_RESULT;
        }),
    ),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(opts.cancel ?? (() => undefined)),
  };
}

async function setupStore(): Promise<string> {
  await clear();
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Compare Test Department', 'saudi-scfhs');
  const id = useAppStore.getState().state.activeDepartmentId!;
  useAppStore.getState().updateRecord(id, (r: DepartmentRecord) => ({
    ...r,
    department: { ...r.department, weekendDays: [5, 6], trainingYearStartMonth: 10, grades: GRADES, doctors: DOCTORS, slots: SLOTS },
    months: {
      [APRIL]: {
        month: APRIL,
        draft: OFFICIAL,
        pinned: [call('j1', '2026-04-10', 'ward'), call('c1', '2026-04-01', 'cons')],
        revisions: [{ number: 0, publishedAt: '2026-04-01T10:00:00.000Z', calls: OFFICIAL, changes: [] }],
      },
    },
  }));
  return id;
}

function renderCompare(month: MonthKey = APRIL) {
  const router = createMemoryRouter(routes, { initialEntries: [`/compare/${month}`] });
  render(<RouterProvider router={router} />);
  return router;
}

function recordOf(id: string): DepartmentRecord {
  return useAppStore.getState().state.departments.find((r) => r.department.id === id)!;
}

async function runEngine(): Promise<void> {
  await screen.findByTestId('compare-table');
  fireEvent.click(screen.getByTestId('compare-run'));
  await screen.findByTestId('compare-engine-meta');
}

describe('ComparePage', () => {
  beforeEach(() => setEngineForTests(fakeEngine()));
  afterEach(() => setEngineForTests(null));

  it('is only available for published and imported months', async () => {
    await setupStore();
    renderCompare(MAY);
    await screen.findByTestId('compare-not-eligible');
    expect(screen.queryByTestId('compare-run')).toBeNull();
  });

  it('renders both columns with the better value highlighted, and dashes for empty eligible groups and unrun engine', async () => {
    await setupStore();
    renderCompare();
    await screen.findByTestId('compare-table');

    // Before the engine runs, its column is dashes — never invented numbers.
    expect(screen.getByTestId('compare-engine-empty').textContent).toBe('—');
    expect(screen.getByTestId('compare-engine-empty').getAttribute('data-better')).toBeNull();

    // The real side's numbers are the engine's own values, passed through.
    expect(screen.getByTestId('compare-real-empty').textContent).toBe('2');
    expect(screen.getByTestId('compare-real-strictCost').textContent).toBe('14');
    expect(screen.getByTestId('compare-real-rule-hard-orDay').textContent).toBe('1');
    expect(screen.getByTestId('compare-real-rule-strict-callGap').textContent).toBe('1');
    expect(screen.queryByTestId('compare-real-rule-soft-balance')).toBeNull();
    expect(screen.getByTestId('compare-real-calls-consultant').textContent).toBe('4–9');
    expect(screen.getByTestId('compare-real-calls-junior').textContent).toBe('7–8');
    expect(screen.getByTestId('compare-real-balance-jr').textContent).toBe('8');
    expect(screen.getByTestId('compare-real-shortestGap').textContent).toBe('2');

    await runEngine();

    // Lower is better: the engine's 0 empty Slots and 2 Strict cost win.
    expect(screen.getByTestId('compare-engine-empty').textContent).toBe('0');
    expect(screen.getByTestId('compare-engine-empty').getAttribute('data-better')).toBe('true');
    expect(screen.getByTestId('compare-engine-empty').getAttribute('aria-label')).toBe('0 — Better');
    expect(screen.getByTestId('compare-engine-empty').querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('compare-real-empty').getAttribute('data-better')).toBeNull();
    expect(screen.getByTestId('compare-engine-strictCost').getAttribute('data-better')).toBe('true');
    // Narrower ranges are better; the real rule row is not highlighted against 0 breaks…
    expect(screen.getByTestId('compare-engine-rule-hard-orDay').textContent).toBe('0');
    expect(screen.getByTestId('compare-engine-rule-hard-orDay').getAttribute('data-better')).toBe('true');
    expect(screen.getByTestId('compare-engine-calls-consultant').textContent).toBe('5–6');
    expect(screen.getByTestId('compare-engine-calls-consultant').getAttribute('data-better')).toBe('true');
    expect(screen.getByTestId('compare-real-calls-consultant').getAttribute('data-better')).toBeNull();
    // …and a higher minimum spacing is better.
    expect(screen.getByTestId('compare-engine-shortestGap').textContent).toBe('2');
    // Lower is better here too: the real Ward-only junior spreads 8 across the
    // group, the engine's even juniors only 2.
    expect(screen.getByTestId('compare-real-balance-jr').textContent).toBe('8');
    expect(screen.getByTestId('compare-real-balance-jr').getAttribute('data-better')).toBeNull();
    expect(screen.getByTestId('compare-engine-balance-jr').textContent).toBe('2');
    expect(screen.getByTestId('compare-engine-balance-jr').getAttribute('data-better')).toBe('true');
  });

  it('translates rule labels at presentation', async () => {
    await setupStore();
    renderCompare();
    await screen.findByTestId('compare-table');
    expect(screen.getByText('Hard — OR Day')).toBeTruthy();
    expect(screen.getByText('Strict — Call Gap')).toBeTruthy();
  });

  it('lists the exact differing cells and the equal-cell count, and never mutates storage by running', async () => {
    const id = await setupStore();
    const before = structuredClone(recordOf(id));
    renderCompare();
    await runEngine();

    await screen.findByTestId('compare-differences');
    expect(screen.getByTestId('compare-differences-summary').textContent).toBe('4 cells are the same; 1 differ.');
    expect(screen.getByTestId('compare-diff-2026-04-02-er').textContent).toContain('Junior Joe → Junior Jade');
    // Running a comparison never mutates storage.
    expect(recordOf(id)).toEqual(before);
  });

  it('cancelling a running comparison writes nothing and leaves the page usable', async () => {
    const id = await setupStore();
    const before = structuredClone(recordOf(id));
    let rejectRun: ((err: Error) => void) | null = null;
    setEngineForTests(
      fakeEngine({
        generate: () =>
          new Promise<GenerateResult>((_, reject) => {
            rejectRun = reject;
          }),
        cancel: () => rejectRun?.(new Error('cancelled')),
      }),
    );
    renderCompare();
    await screen.findByTestId('compare-table');
    fireEvent.click(screen.getByTestId('compare-run'));
    await screen.findByTestId('compare-cancel');
    fireEvent.click(screen.getByTestId('compare-cancel'));

    // Back to idle, no error, storage untouched — and a later run still works.
    await waitFor(() => expect(screen.queryByTestId('compare-cancel')).toBeNull());
    expect(screen.queryByTestId('compare-engine-error')).toBeNull();
    expect(recordOf(id)).toEqual(before);
    setEngineForTests(fakeEngine());
    await runEngine();
    await screen.findByTestId('compare-differences');
  });

  it('the confirmation gate stands between the button and the store', async () => {
    const id = await setupStore();
    const before = structuredClone(recordOf(id));
    renderCompare();
    await runEngine();

    fireEvent.click(screen.getByTestId('compare-use-draft'));
    const dialog = await screen.findByTestId('compare-use-draft-dialog');
    expect(dialog.textContent).toContain('This replaces the working copy. The Published Rota and its Revisions stay as they are.');

    fireEvent.click(screen.getByTestId('compare-use-draft-cancel'));
    expect(screen.getByTestId('compare-use-draft-dialog').closest('dialog')!.open).toBe(false);
    // Cancelling the confirmation writes nothing at all.
    expect(recordOf(id)).toEqual(before);
  });

  it('a confirmed "Use as Draft" replaces the working copy, clears obsolete Pins, and leaves Revisions byte-identical', async () => {
    const id = await setupStore();
    const before = structuredClone(recordOf(id));
    renderCompare();
    await runEngine();

    fireEvent.click(screen.getByTestId('compare-use-draft'));
    fireEvent.click(screen.getByTestId('compare-use-draft-confirm'));
    expect(screen.getByTestId('compare-use-draft-dialog').closest('dialog')!.open).toBe(false);

    const month = recordOf(id).months[APRIL]!;
    expect(month.draft).toEqual(ENGINE_CALLS);
    // The Draft was replaced, so every Pin is obsolete and cleared.
    expect(month.pinned).toEqual([]);
    // Revisions and official Calls: byte-identical to before the click.
    expect(month.revisions).toEqual(before.months[APRIL]!.revisions);
    expect(month.revisions[0]!.calls).toEqual(OFFICIAL);
    // Nothing else on the record changed either.
    const afterMonths = recordOf(id).months;
    const beforeMonths = before.months;
    expect(Object.keys(afterMonths)).toEqual(Object.keys(beforeMonths));
    expect({ ...recordOf(id), months: undefined }).toEqual({ ...before, months: undefined });
  });

  it('changing month drops the engine result, so "Use as Draft" cannot write it into the new month', async () => {
    const id = await setupStore();
    // May is published too, so both months are eligible for comparison.
    const MAY_CALLS: Call[] = [call('c2', '2026-05-04', 'cons')];
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: {
        ...r.months,
        [MAY]: { month: MAY, draft: MAY_CALLS, pinned: [], revisions: [{ number: 0, publishedAt: '2026-05-01T10:00:00.000Z', calls: MAY_CALLS, changes: [] }] },
      },
    }));
    const router = renderCompare();
    await runEngine();
    expect(screen.getByTestId('compare-use-draft')).toBeTruthy();

    await router.navigate(`/compare/${MAY}`);
    await waitFor(() => expect(screen.getByTestId('compare-month-title').textContent).toBe('May 2026'));
    await screen.findByTestId('compare-table');
    // April's engine run belongs to April: May starts with an empty engine column.
    expect(screen.queryByTestId('compare-engine-meta')).toBeNull();
    expect(screen.queryByTestId('compare-use-draft')).toBeNull();
    expect(screen.queryByTestId('compare-differences')).toBeNull();
    expect(screen.getByTestId('compare-engine-empty').textContent).toBe('—');
    expect(recordOf(id).months[MAY]!.draft).toEqual(MAY_CALLS);
  });

  it('"Use as Draft" refuses Calls whose dates are outside the shown month', async () => {
    const id = await setupStore();
    const before = structuredClone(recordOf(id));
    // An engine answer that strays outside April must never become April's Draft.
    const stray: Call[] = [...ENGINE_CALLS, call('j2', '2026-05-01', 'ward')];
    setEngineForTests(
      fakeEngine({
        generate: async () => ({ ...generated(), calls: stray }),
        validate: async (input) => (input.calls === stray ? ENGINE_RESULT : REAL_RESULT),
      }),
    );
    renderCompare();
    await runEngine();
    fireEvent.click(screen.getByTestId('compare-use-draft'));
    fireEvent.click(screen.getByTestId('compare-use-draft-confirm'));

    expect((await screen.findByTestId('compare-use-draft-refused')).textContent).toContain('outside April 2026');
    expect(recordOf(id)).toEqual(before);
  });

  it('the Rota page links to Compare for published months only', async () => {
    await setupStore();
    const router = createMemoryRouter(routes, { initialEntries: ['/rota/2026-04'] });
    render(<RouterProvider router={router} />);
    const link = await screen.findByTestId('compare-link');
    expect(link.getAttribute('href')).toBe('/compare/2026-04');

    await router.navigate('/rota/2026-05');
    await waitFor(() => expect(screen.queryByTestId('compare-link')).toBeNull());
  });
});
