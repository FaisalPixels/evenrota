import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import type { FairnessRow, MonthKey, ValidateInput, ValidationResult } from '@rota/engine';
import { routes } from '../../routes';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';

const APRIL = '2026-04' as MonthKey;
const MAY = '2026-05' as MonthKey;

const GRADES = [
  { id: 'consultant', name: 'Consultant', isResident: false },
  { id: 'junior', name: 'Junior Resident', isResident: true },
];
const DOCTORS = [
  { id: 'c1', name: 'Consultant Carla', gradeId: 'consultant' },
  { id: 'c2', name: 'Consultant Chris', gradeId: 'consultant' },
  { id: 'j1', name: 'Junior Jade', gradeId: 'junior' },
  { id: 'j2', name: 'Junior Joe', gradeId: 'junior' },
  { id: 'j4', name: 'Junior Zero', gradeId: 'junior' },
  // Junior May is inactive: the engine returns no row for her, and the page
  // must not reinsert her.
  { id: 'j3', name: 'Junior May', gradeId: 'junior' },
];
const SLOTS = [
  { id: 'cons', name: 'Consultant', gradeIds: ['consultant'], hours: { weekday: { start: '07:00', hours: 24 } } },
  { id: 'ward', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'junior' },
  { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'junior' },
];

function row(partial: Partial<FairnessRow> & { doctorId: string }): FairnessRow {
  return {
    doctorName: DOCTORS.find((d) => d.id === partial.doctorId)!.name,
    gradeId: 'junior',
    total: 0,
    weekend: 0,
    holiday: 0,
    priorTotal: 0,
    priorWeekend: 0,
    priorHoliday: 0,
    targetTotal: 7.5,
    bySlot: {},
    availableDays: 30,
    ...partial,
  };
}

/**
 * Fixed engine answers. Consultant Carla is 3 above her band (hard), Chris 1
 * below (strict); Jade is within and even across the Balance Group; Joe is
 * within but uneven (Ward 5 vs ER 2); Junior Zero has exact zeros. Junior May
 * has no row at all.
 */
function rowsFor(month: MonthKey): FairnessRow[] {
  if (month === APRIL) {
    return [
      // priorTotal 21: the Opening Balance plus earlier Training Year months,
      // as the engine reports them for a carry-over department.
      row({ doctorId: 'c1', gradeId: 'consultant', total: 9, weekend: 2, holiday: 1, priorTotal: 21, priorWeekend: 3, priorHoliday: 1, targetTotal: 5.5, bySlot: { cons: 9 }, availableDays: 26 }),
      row({ doctorId: 'c2', gradeId: 'consultant', total: 4, weekend: 1, holiday: 0, priorTotal: 21, priorWeekend: 3, priorHoliday: 1, targetTotal: 5.5, bySlot: { cons: 4 }, availableDays: 30 }),
      row({ doctorId: 'j1', gradeId: 'junior', total: 8, weekend: 1, holiday: 0, priorTotal: 21, priorWeekend: 3, priorHoliday: 1, targetTotal: 7.5, bySlot: { ward: 4, er: 4 }, availableDays: 30 }),
      row({ doctorId: 'j2', gradeId: 'junior', total: 7, weekend: 1, holiday: 0, priorTotal: 21, priorWeekend: 3, priorHoliday: 1, targetTotal: 7.5, bySlot: { ward: 5, er: 2 }, availableDays: 28 }),
      row({ doctorId: 'j4', gradeId: 'junior', total: 0, weekend: 0, holiday: 0, priorTotal: 21, priorWeekend: 3, priorHoliday: 1, targetTotal: 7.5, bySlot: {}, availableDays: 30 }),
    ];
  }
  if (month === MAY) {
    return [row({ doctorId: 'j1', gradeId: 'junior', total: 6, weekend: 0, holiday: 0, targetTotal: 7.5, bySlot: { ward: 6 } })];
  }
  return [];
}

function resultFor(input: ValidateInput): ValidationResult {
  return { breaks: [], empty: [], fairness: rowsFor(input.month), strictCost: 0, softCost: 0 };
}

function fakeEngine(): EngineClient {
  return {
    generate: vi.fn(),
    validate: vi.fn(async (input: ValidateInput) => resultFor(input)),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

const call = (doctorId: string, date: string, slotId: string) => ({ doctorId, date, slotId });

async function setupFairness(carryOver: boolean): Promise<string> {
  await clear();
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Fairness Test Department', 'saudi-scfhs');
  const id = useAppStore.getState().state.activeDepartmentId!;
  useAppStore.getState().updateRecord(id, (r) => ({
    ...r,
    department: {
      ...r.department,
      weekendDays: [5, 6],
      trainingYearStartMonth: 10,
      grades: GRADES,
      doctors: DOCTORS,
      slots: SLOTS,
      rules: { ...r.department.rules, fairness: { ...r.department.rules.fairness, carryOver } },
    },
    months: {
      [APRIL]: { month: APRIL, draft: [call('j1', '2026-04-03', 'ward'), call('c1', '2026-04-03', 'cons')], pinned: [], revisions: [] },
      [MAY]: { month: MAY, draft: [call('j1', '2026-05-02', 'ward')], pinned: [], revisions: [] },
    },
  }));
  return id;
}

function renderFairness(month: MonthKey = APRIL) {
  const router = createMemoryRouter(routes, { initialEntries: [`/fairness/${month}`] });
  render(<RouterProvider router={router} />);
  return router;
}

describe('FairnessPage — month tab', () => {
  beforeEach(async () => {
    setEngineForTests(fakeEngine());
    await setupFairness(false);
  });

  afterEach(() => {
    setEngineForTests(null);
  });

  it('groups the rows into one card per Grade, in the department\u2019s configured order', async () => {
    renderFairness();
    await screen.findByTestId('fairness-calls-j1');
    const cards = screen.getAllByTestId(/^fairness-grade-/);
    expect(cards.map((card) => card.dataset.testid)).toEqual(['fairness-grade-consultant', 'fairness-grade-junior']);
    expect(screen.getByRole('heading', { name: 'Consultant' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Junior Resident' })).toBeTruthy();
  });

  it('shows the fair band next to each count and colours by distance', async () => {
    renderFairness();
    const jade = await screen.findByTestId('fairness-calls-j1');
    expect(jade.textContent).toBe('8 (7–8)');
    expect(jade.dataset.status).toBe('within');
    expect(jade.className).toContain('text-ok');
    // One outside the band: strict, either direction.
    const chris = screen.getByTestId('fairness-calls-c2');
    expect(chris.textContent).toBe('4 (5–6)');
    expect(chris.dataset.status).toBe('below');
    expect(chris.className).toContain('text-strict');
    // Two or more outside: hard.
    const carla = screen.getByTestId('fairness-calls-c1');
    expect(carla.dataset.status).toBe('above');
    expect(carla.className).toContain('text-hard');
  });

  it('a doctor with zero Calls shows exact zeros and a band-derived status, not a blank', async () => {
    renderFairness();
    const zero = await screen.findByTestId('fairness-calls-j4');
    expect(zero.textContent).toBe('0 (7–8)');
    expect(zero.dataset.status).toBe('below');
    expect(screen.getByTestId('fairness-weekends-j4').textContent).toBe('0');
    expect(screen.getByTestId('fairness-holidays-j4').textContent).toBe('0');
    // Slots missing from bySlot count 0 in the Slot columns too.
    expect(screen.getByTestId('fairness-slot-j4-ward').textContent).toBe('0');
    expect(screen.getByTestId('fairness-slot-j4-er').textContent).toBe('0');
  });

  it('does not reinsert a doctor the engine left out', async () => {
    renderFairness();
    await screen.findByTestId('fairness-calls-j1');
    expect(screen.queryByText('Junior May')).toBeNull();
    expect(screen.queryByTestId('fairness-calls-j3')).toBeNull();
  });

  it('shows the engine\u2019s weekend figure: a Weekend Block is one weekend, not two days', async () => {
    renderFairness();
    // Jade holds Ward and ER on one Friday–Saturday weekend: one weekend.
    expect((await screen.findByTestId('fairness-weekends-j1')).textContent).toBe('1');
    expect((await screen.findByTestId('fairness-weekends-c1')).textContent).toBe('2');
  });

  it('different Grades show different bands', async () => {
    renderFairness();
    await screen.findByTestId('fairness-calls-j1');
    expect(screen.getByTestId('fairness-calls-c1').textContent).toContain('(5–6)');
    expect(screen.getByTestId('fairness-calls-j1').textContent).toContain('(7–8)');
  });

  it('flags a Balance Group as uneven exactly past half a Call from the mean', async () => {
    renderFairness();
    await screen.findByTestId('fairness-calls-j1');
    // Jade: Ward 4 vs ER 4 — even, no badge.
    expect(screen.queryByTestId('fairness-uneven-j1-ward')).toBeNull();
    // Joe: Ward 5 vs ER 2 — 1.5 from the mean: one strict badge naming the group.
    const badge = screen.getByTestId('fairness-uneven-j2-ward');
    expect(badge.textContent).toBe('Uneven Junior Ward / Junior ER');
    expect(badge.className).toContain('text-strict');
  });

  it('hides the YTD columns when carry-over is off and says the Opening Balance does not count', async () => {
    renderFairness();
    await screen.findByTestId('fairness-calls-j1');
    expect(screen.queryByText('YTD Calls')).toBeNull();
    expect(screen.getByTestId('fairness-notes').textContent).toContain('the Opening Balance does not affect fairness');
    expect(screen.getByTestId('fairness-using').textContent).toBe('Using: Draft');
  });

  it('ignores a stale validation response after the route changed', async () => {
    const april = Promise.withResolvers<ValidationResult>();
    const slowEngine = fakeEngine();
    slowEngine.validate = vi.fn((input: ValidateInput) =>
      input.month === APRIL ? april.promise : Promise.resolve(resultFor(input)),
    );
    setEngineForTests(slowEngine);

    const router = renderFairness();
    await waitFor(() => expect(slowEngine.validate).toHaveBeenCalledWith(expect.objectContaining({ month: APRIL })));

    router.navigate(`/fairness/${MAY}`);
    const jadeMay = await screen.findByTestId('fairness-calls-j1');
    expect(jadeMay.textContent).toBe('6 (7–8)');

    // April's answer arrives late — it must not overwrite May's view, and no
    // third request goes out.
    april.resolve(resultFor({ month: APRIL } as ValidateInput));
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(slowEngine.validate).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('fairness-calls-j1').textContent).toBe('6 (7–8)');
  });
});

describe('FairnessPage — carry-over on', () => {
  beforeEach(async () => {
    setEngineForTests(fakeEngine());
    await setupFairness(true);
  });

  afterEach(() => {
    setEngineForTests(null);
  });

  it('shows the YTD columns once the Training Year is validated, with the Opening Balance counted once', async () => {
    renderFairness();
    // priorTotal 21 already holds the Opening Balance and earlier months;
    // YTD is that latest row's prior + current — 29, never a prior* sum.
    const ytd = await screen.findByTestId('fairness-ytd-calls-j1', {}, { timeout: 3000 });
    expect(ytd.textContent).toBe('29');
    expect(screen.getByTestId('fairness-ytd-calls-c1').textContent).toBe('30');
    expect(screen.getByTestId('fairness-notes').textContent).toContain('Year-to-date includes the Opening Balance');
  });
});


describe('218b hours returned by the engine', () => {
  afterEach(() => setEngineForTests(null));
  it('shows one-decimal hours/target beside Calls and sums monthly hours in YTD without scaling prior counts', async () => {
    await setupFairness(true);
    const engine = fakeEngine();
    engine.validate = vi.fn(async (input: ValidateInput) => ({...resultFor(input), fairness: rowsFor(input.month).map(r => ({...r, hours: input.month === APRIL ? 12.5 : 8.25, targetHours: 10.25}))}));
    setEngineForTests(engine);
    renderFairness(MAY);
    expect((await screen.findByTestId('fairness-hours-j1')).textContent).toBe('8.3 (10.3)');
    await waitFor(() => expect(screen.getByTestId('fairness-ytd-hours-j1').textContent).toBe('20.8'));
    screen.getByRole('tab', {name: 'Training Year'}).click();
    expect((await screen.findByTestId('fairness-year-ytd-hours-j1')).textContent).toBe('20.8');
  });
  it('preserves legacy rows and omits the hours column entirely', async () => {
    await setupFairness(false);
    setEngineForTests(fakeEngine());
    renderFairness();
    await screen.findByTestId('fairness-calls-j1');
    expect(screen.queryByRole('columnheader', {name: 'Hours'})).toBeNull();
    expect(screen.queryByTestId('fairness-hours-j1')).toBeNull();
  });
});

describe('FairnessPage — 221 measure columns', () => {
  /** Extended rows: measures counted, classes recorded, exposure per measure, night and hot priced. */
  function extendedRows(month: MonthKey): FairnessRow[] {
    if (month === APRIL) {
      return [
        row({
          doctorId: 'c1', gradeId: 'consultant', total: 9, targetTotal: 5.5,
          night: 6, lateFinish: 3, home: 1, backup: 2, byBurden: { hot: 2, take: 1 },
          priorNight: 4, priorLateFinish: 1, priorHome: 0, priorBackup: 1, priorByBurden: { hot: 3 },
          targetNight: 5, targetByBurden: { hot: 3 }, eligibleExposure: { night: 20, lateFinish: 26, home: 30, backup: 30, 'burden:hot': 10, 'burden:take': 8 },
        }),
        row({
          doctorId: 'j1', total: 8, targetTotal: 7.5,
          night: 4, lateFinish: 0, home: 0, backup: 0, byBurden: { hot: 4, take: 2 },
          priorNight: 2, priorLateFinish: 0, priorHome: 0, priorBackup: 0, priorByBurden: { hot: 1 },
          targetNight: 2.5, targetByBurden: { hot: 2.5 }, eligibleExposure: { night: 10, lateFinish: 26, home: 30, backup: 30, 'burden:hot': 12, 'burden:take': 8 },
        }),
      ];
    }
    return [];
  }

  function measureEngine(): EngineClient {
    return {
      generate: vi.fn(),
      validate: vi.fn(async (input: ValidateInput): Promise<ValidationResult> => ({ breaks: [], empty: [], fairness: extendedRows(input.month), strictCost: 0, softCost: 0 })),
      whatWouldItTake: vi.fn(),
      candidates: vi.fn(async () => []),
      warmup: vi.fn(),
      cancel: vi.fn(),
    };
  }

  async function setupMeasures(carryOver: boolean): Promise<void> {
    setEngineForTests(measureEngine());
    await clear();
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Measure Test Department', 'generic');
    const id = useAppStore.getState().state.activeDepartmentId!;
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      department: {
        ...r.department,
        grades: GRADES,
        doctors: DOCTORS.slice(0, 2),
        slots: [
          ...SLOTS.slice(0, 1),
          { id: 'hot', name: 'Interventional', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 10 } }, burdenClass: 'hot' },
          { id: 'take', name: 'Take', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 10 } }, burdenClass: 'take' },
        ],
        rules: {
          ...r.department.rules,
          fairness: { ...r.department.rules.fairness, carryOver, night: 10, burdenWeights: { hot: 5 } },
        },
      },
      months: { [APRIL]: { month: APRIL, draft: [call('j1', '2026-04-03', 'hot')], pinned: [], revisions: [] } },
    }));
  }

  afterEach(() => {
    setEngineForTests(null);
  });

  it('shows plain-text measure and burden-class columns with bands only where a weight prices them', async () => {
    await setupMeasures(false);
    renderFairness();
    const night = await screen.findByTestId('fairness-night-j1');
    expect(night.textContent).toContain('4 (2–3)');
    expect(night.dataset.status).toBe('above');
    // An unpriced measure still counts, with no band.
    expect(screen.getByTestId('fairness-lateFinish-j1').textContent).not.toContain('(');
    expect(screen.getByTestId('fairness-home-j1').textContent).not.toContain('(');
    expect(screen.getByTestId('fairness-backup-j1').textContent).not.toContain('(');
    // The priced burden class bands; the unpriced one is a plain count.
    expect(screen.getByTestId('fairness-burden-j1-hot').textContent).toContain('4 (2–3)');
    expect(screen.getByTestId('fairness-burden-j1-take').textContent).not.toContain('(');
    // Class headers are the class names as typed, once per Grade card.
    expect(screen.getAllByRole('columnheader', { name: 'hot' })).toHaveLength(2);
    expect(screen.getAllByRole('columnheader', { name: 'take' })).toHaveLength(2);
    // Per-measure eligible exposure rides beside each measure count as a plain second number.
    expect(screen.getByTestId('fairness-exposure-night-j1').textContent).toBe('10');
    expect(screen.getByTestId('fairness-exposure-burden-j1-hot').textContent).toBe('12');
  });

  it('adds YTD measure columns when carry-over is on, from the latest row\u2019s prior* + current', async () => {
    await setupMeasures(true);
    renderFairness();
    expect((await screen.findByTestId('fairness-ytd-night-j1')).textContent).toBe('6');
    expect(screen.getByTestId('fairness-ytd-burden-j1-hot').textContent).toBe('5');
  });

  it('shows no measure columns at all for legacy rows: the table stays byte-for-byte today\u2019s shape', async () => {
    setEngineForTests(fakeEngine());
    await clear();
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Legacy Fairness Department', 'generic');
    const id = useAppStore.getState().state.activeDepartmentId!;
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      department: { ...r.department, grades: GRADES, doctors: DOCTORS.slice(0, 2), slots: SLOTS },
      months: { [APRIL]: { month: APRIL, draft: [call('j1', '2026-04-03', 'ward')], pinned: [], revisions: [] } },
    }));
    renderFairness();
    await screen.findByTestId('fairness-calls-j1');
    expect(screen.queryByTestId('fairness-night-j1')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Nights' })).toBeNull();
  });
});
