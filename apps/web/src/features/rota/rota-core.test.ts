import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateRota } from '@rota/engine';
import type { Call, GenerateResult, MonthKey, Slot, WhatWouldItTake } from '@rota/engine';
import { emptyMonth, newDepartmentRecord } from '../../state/factory';
import type { AppState, DayOffRequestRecord, DepartmentRecord, MonthRecord } from '../../state/types';
import { transitionKey } from './ops';
import { latestCalls, monthInput } from '../../state/selectors';
import { nextMonthBoundaryInputs } from './boundary';
import { prepareGeneration, commitGeneration, inputFingerprint } from './generation';
import { runCompare } from '../../../../../apple/core/compare';
import { runFairnessView } from '../../../../../apple/core/fairness';
import { runInputs } from '../../../../../apple/core/inputs';
import { ROTA_KINDS, runRota } from '../../../../../apple/core/rota';
import type { RotaKind } from '../../../../../apple/core/rota';

const MONTH = '2026-04';
const DATE = '2026-04-01';
const PUBLISH_MONTH = '2026-04' as MonthKey;
const PUBLISH_NEXT_MONTH = '2026-05' as MonthKey;
const cell = (date: string, slotId = 'day', doctorId?: string) => ({
  date,
  slotId,
  ...(doctorId === undefined ? {} : { doctorId }),
});
const call = (doctorId: string, date: string, slotId = 'day', extra: Record<string, unknown> = {}) =>
  ({ doctorId, date, slotId, ...extra }) as Call;

interface FixtureOptions {
  count?: number;
  slots?: Slot[];
  draft?: Call[];
  pinned?: Call[];
  revisions?: MonthRecord['revisions'];
  pendingKinds?: MonthRecord['pendingKinds'];
}

function fixture(options: FixtureOptions = {}) {
  const record = newDepartmentRecord('Invented Rota Department', 'generic');
  const gradeId = 'grade-invented';
  const doctors = [
    { id: 'dr-a', name: 'Amina Example', gradeId },
    { id: 'dr-b', name: 'Bashir Example', gradeId },
    { id: 'dr-c', name: 'Celine Example', gradeId },
    { id: 'dr-d', name: 'Dawud Example', gradeId },
  ];
  const slot = (id: string, count = 1): Slot => ({
    id,
    name: id === 'day' ? 'Day' : 'Night',
    gradeIds: [gradeId],
    count: { weekday: count, weekend: count },
    hours: { weekday: { start: '08:00', hours: 8 } },
  });
  const slots = options.slots ?? [slot('day', options.count ?? 1)];
  const sourceMonth: MonthRecord = {
    month: MONTH,
    draft: options.draft ?? [],
    pinned: options.pinned ?? [],
    revisions: options.revisions ?? [],
    ...(options.pendingKinds === undefined ? {} : { pendingKinds: options.pendingKinds }),
    monthMetadata: { keep: true },
  } as MonthRecord;
  const recordWithOpaqueData = {
    ...record,
    recordMetadata: { keep: true },
    department: {
      ...record.department,
      id: 'dept-invented',
      grades: [{ id: gradeId, name: 'Resident', isResident: true }],
      doctors,
      slots,
      weekendDays: [0, 6],
      holidays: [],
    },
    firstMonth: MONTH,
    openingBalanceSkipped: true,
    months: { [MONTH]: sourceMonth },
  } as DepartmentRecord & { recordMetadata: { keep: boolean } };
  const state = {
    schemaVersion: 11,
    departments: [recordWithOpaqueData],
    hospitals: [],
    activeDepartmentId: 'dept-invented',
    lastBackupAt: null,
    documentMetadata: { keep: true },
  } as AppState & { documentMetadata: { keep: boolean } };
  return { state, record: recordWithOpaqueData, month: sourceMonth, slot };
}

function publishBoundaryFixture() {
  const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
  const departmentId = 'dept-invented';
  const monthCall: Call = { doctorId: 'invented-a', date: '2026-04-30', slotId: 'night' };
  const nextCall: Call = { ...monthCall, date: '2026-05-01' };
  const workingCopy: Call = { ...nextCall, date: '2026-05-02' };
  record.department.id = departmentId;
  record.department.grades = [{ id: 'g', name: 'Invented grade', isResident: true }];
  record.department.doctors = [{
    id: 'invented-a', name: 'Invented Doctor', gradeId: 'g',
    activeFrom: '2026-04-30', activeTo: '2026-05-02',
  }];
  record.department.slots = [{
    id: 'night', name: 'Night', gradeIds: ['g'], count: { weekday: 1, weekend: 1 },
    hours: { weekday: { start: '20:00', hours: 8 } },
  }];
  record.department.attachments = [];
  record.department.holidays = [];
  record.department.weekendDays = [0, 6];
  delete record.department.academicDay;
  for (const rule of Object.values(record.department.rules)) {
    if ('strength' in rule) rule.strength = 'off';
  }
  record.department.rules.minRest = { strength: 'hard', weight: 1, hours: 24 };
  record.department.rules.postCallOff = { strength: 'hard', weight: 1 };
  record.department.rules.weeklyHours = { strength: 'hard', weight: 1, maxAverage: 1, windowDays: 7 };
  record.firstMonth = PUBLISH_MONTH;
  record.openingBalanceSkipped = true;
  record.history = [{ doctorId: 'invented-a', date: '2026-03-01', slotId: 'night' }];
  record.months = {
    [PUBLISH_MONTH]: { month: PUBLISH_MONTH, draft: [monthCall], pinned: [], revisions: [] },
    [PUBLISH_NEXT_MONTH]: {
      month: PUBLISH_NEXT_MONTH,
      draft: [workingCopy],
      pinned: [],
      revisions: [{
        number: 0, publishedAt: '2026-05-01T10:00:00.000Z', calls: [nextCall], changes: [],
      }],
    },
  };
  const state: AppState = {
    schemaVersion: 11, departments: [record], hospitals: [],
    activeDepartmentId: departmentId, lastBackupAt: null,
  };
  return { state, record, monthCall, nextCall, workingCopy };
}

const request = (state: AppState, editing = true) => ({
  state,
  departmentId: 'dept-invented',
  month: MONTH,
  editing,
  today: '2026-04-15',
});
const requestAt = (state: AppState, month: MonthKey, editing = true) => ({
  ...request(state, editing),
  month,
  today: `${month}-15`,
});

function boundaryFixture(options: {
  month?: MonthKey;
  nextMonth?: MonthKey;
  currentCalls?: Call[];
  currentPinned?: Call[];
  futureCalls?: Call[];
  futureDraft?: Call[];
  futurePinned?: Call[];
  futureRevisions?: MonthRecord['revisions'];
  minRestStrength?: 'off' | 'soft' | 'strict' | 'hard';
  postCallStrength?: 'off' | 'soft' | 'strict' | 'hard';
} = {}) {
  const month = options.month ?? MONTH as MonthKey;
  const nextMonth = options.nextMonth ?? '2026-05' as MonthKey;
  const gradeId = 'grade-invented';
  const night: Slot = {
    id: 'night', name: 'Night', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
    hours: { weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } },
  };
  const day: Slot = {
    id: 'day', name: 'Day', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
    hours: { weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } },
  };
  const currentCalls = options.currentCalls ?? [];
  const f = fixture({ slots: [night, day], draft: currentCalls, pinned: options.currentPinned ?? currentCalls });
  const record = f.record;
  record.department.rules.minRest = { ...record.department.rules.minRest, strength: options.minRestStrength ?? 'hard', hours: 8 };
  record.department.rules.postCallOff = { ...record.department.rules.postCallOff, strength: options.postCallStrength ?? 'hard' };
  const current = { ...record.months[MONTH]!, month, draft: currentCalls, pinned: options.currentPinned ?? currentCalls, revisions: [] };
  if (month !== MONTH) delete record.months[MONTH];
  record.months[month] = current;
  const futureCalls = options.futureCalls ?? [];
  const futureDraft = options.futureDraft ?? futureCalls;
  record.months[nextMonth] = {
    ...emptyMonth(nextMonth),
    draft: futureDraft,
    pinned: options.futurePinned ?? futureDraft,
    revisions: options.futureRevisions ?? [],
  };
  record.firstMonth = month;
  return { ...f, record, month: current, currentMonth: month, nextMonth };
}

function configureHardWeeklyHoursOnly(record: DepartmentRecord): void {
  record.department.name = 'Example General Hospital: General Surgery (invented)';
  for (const rule of Object.values(record.department.rules)) {
    if ('strength' in rule) rule.strength = 'off';
  }
  record.department.rules.weeklyHours = {
    ...record.department.rules.weeklyHours,
    strength: 'hard',
    maxAverage: 8,
    windowDays: 7,
  };
}

async function value(kind: (typeof ROTA_KINDS)[number], payload: unknown) {
  const reply = await runRota(kind, payload);
  return reply.value as Record<string, any>;
}

describe('Hard weeklyHours immediate-next-month boundary', () => {
  it('refuses violations through native Swap and explanation apply', async () => {
    const first = call('dr-a', '2026-04-20', 'day');
    const second = call('dr-b', '2026-04-30', 'night');
    const following = call('dr-a', '2026-05-01', 'day');
    const swapped = boundaryFixture({ currentCalls: [first, second], currentPinned: [], futureCalls: [following] });
    configureHardWeeklyHoursOnly(swapped.record);
    const cleanBaseline = await value('rotaView', requestAt(swapped.state, swapped.nextMonth, false));
    expect(cleanBaseline.validation.breaks.filter((item: { ruleId: string; strength: string }) => item.ruleId === 'weeklyHours' && item.strength === 'hard')).toEqual([]);

    const action = { type: 'swap', a: cell(first.date, first.slotId), b: cell(second.date, second.slotId) };
    const beforeSwap = structuredClone(swapped.state);
    const swapPreview = await value('rotaPreviewEdit', { ...requestAt(swapped.state, swapped.currentMonth), action });
    expect(swapPreview.accepted).toBe(false);
    expect(swapPreview.addedBreaks.some((item: { ruleId: string; strength: string }) => item.ruleId === 'weeklyHours' && item.strength === 'hard')).toBe(true);
    const swapCommit = await value('rotaCommitEdit', { ...requestAt(swapped.state, swapped.currentMonth), action, token: swapPreview.token });
    expect(swapCommit).toMatchObject({ ok: false, refusal: { code: 'new-hard' } });
    expect(swapped.state).toEqual(beforeSwap);

    const explained = boundaryFixture({ futureCalls: [following] });
    configureHardWeeklyHoursOnly(explained.record);
    const target = { date: '2026-04-30', slotId: 'night' };
    const prepared = await value('rotaPrepareExplanation', { ...requestAt(explained.state, explained.currentMonth), target });
    expect(prepared.ok).toBe(true);
    const explanation = {
      possible: true,
      date: target.date,
      slotId: target.slotId,
      calls: [call('dr-a', target.date, target.slotId)],
      message: 'Invented completed Schedule',
      addedBreaks: [],
      newlyEmpty: [],
    };
    const explanationPayload = { ...requestAt(explained.state, explained.currentMonth), target, token: prepared.token, explanation };
    const beforeExplanation = structuredClone(explained.state);
    const explanationPreview = await value('rotaPreviewExplanation', explanationPayload);
    expect(explanationPreview).toMatchObject({ accepted: false, refusal: { code: 'new-hard' } });
    expect(explanationPreview.addedBreaks.some((item: { ruleId: string; strength: string }) => item.ruleId === 'weeklyHours' && item.strength === 'hard')).toBe(true);
    expect(await value('rotaCommitExplanation', explanationPayload)).toMatchObject({ ok: false, refusal: { code: 'new-hard' } });

    const applyAction = { type: 'apply-explanation', target, token: prepared.token, explanation };
    const applyPreview = await value('rotaPreviewEdit', { ...requestAt(explained.state, explained.currentMonth), action: applyAction });
    expect(applyPreview).toMatchObject({ accepted: false, refusal: { code: 'new-hard' } });
    const applyCommit = await value('rotaCommitEdit', { ...requestAt(explained.state, explained.currentMonth), action: applyAction, token: applyPreview.token });
    expect(applyCommit).toMatchObject({ ok: false, refusal: { code: 'new-hard' } });
    expect(explained.state).toEqual(beforeExplanation);
  });

  it('detects a new early Hard window when a worse late-May violation remains unchanged', async () => {
    const futureCalls = [
      call('dr-a', '2026-05-01', 'day'),
      call('dr-a', '2026-05-20', 'day'),
      call('dr-a', '2026-05-21', 'day'),
      call('dr-a', '2026-05-22', 'day'),
    ];
    const f = boundaryFixture({ futureCalls });
    configureHardWeeklyHoursOnly(f.record);
    const proposed = call('dr-a', '2026-04-30', 'night');
    const boundary = nextMonthBoundaryInputs(f.record, f.currentMonth, [], [proposed])!;
    expect(boundary.before.allHardWindows).toBe(true);
    expect(boundary.after.allHardWindows).toBe(true);

    const beforeBreaks = validateRota(boundary.before).breaks.filter(item => item.ruleId === 'weeklyHours' && item.strength === 'hard');
    const afterBreaks = validateRota(boundary.after).breaks.filter(item => item.ruleId === 'weeklyHours' && item.strength === 'hard');
    const lateBefore = beforeBreaks.find(item => item.dates.includes('2026-05-22'));
    const lateAfter = afterBreaks.find(item => item.dates.includes('2026-05-22'));
    const earlyAfter = afterBreaks.find(item => item.dates.includes('2026-05-01'));
    expect(lateBefore).toBeDefined();
    expect(lateBefore!.message).toMatch(/24(?:\.0)?/);
    expect(lateAfter).toEqual(lateBefore);
    expect(earlyAfter).toBeDefined();
    expect(earlyAfter!.message).toMatch(/16(?:\.0)?/);

    const action = { type: 'add', cell: cell(proposed.date, proposed.slotId), doctorId: proposed.doctorId };
    const before = structuredClone(f.state);
    const preview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(preview).toMatchObject({ accepted: false, refusal: { code: 'new-hard' } });
    expect(preview.addedBreaks.some((item: { ruleId: string; strength: string; dates: string[] }) => item.ruleId === 'weeklyHours' && item.strength === 'hard' && item.dates.includes('2026-05-01'))).toBe(true);
    const committed = await value('rotaCommitEdit', { ...requestAt(f.state, f.currentMonth), action, token: preview.token });
    expect(committed).toMatchObject({ ok: false, refusal: { code: 'new-hard' } });
    expect(f.state).toEqual(before);
  });
});

const WEEKEND_DAYS_ERROR = 'Weekend days must leave at least one non-weekend day.';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as unknown as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function legacyAllSeven(state: AppState): AppState {
  const copy = structuredClone(state);
  copy.departments[0]!.department.weekendDays = [0, 1, 2, 3, 4, 5, 6] as DepartmentRecord['department']['weekendDays'];
  return deepFreeze(copy);
}

function captureError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

async function captureAsyncError(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectWeekendError(error: unknown, route: string) {
  expect(error, route).toBeInstanceOf(Error);
  expect((error as Error).message, route).toBe(WEEKEND_DAYS_ERROR);
}

describe('210a Rota bridge protocol', () => {
  it.each(['strict', 'off'] as const)('serves a legacy Department without postCallOff when minRest is %s', async (strength) => {
    const f = fixture();
    f.record.department.rules.minRest = { ...f.record.department.rules.minRest, strength };
    delete (f.record.department.rules as Partial<typeof f.record.department.rules>).postCallOff;
    expect(f.record.months['2026-05']).toBeUndefined();

    const view = await value('rotaView', request(f.state, false));

    expect(view.validation).toBeDefined();
    expect(f.record.department.rules).not.toHaveProperty('postCallOff');
  });

  it('refuses an earlier-month edit that creates a Hard conflict with a following-month Call', async () => {
    const gradeId = 'grade-invented';
    const f = fixture({ slots: [
      {
        id: 'night', name: 'Night', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
        hours: { weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } },
      },
      {
        id: 'day', name: 'Day', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
        hours: { weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } },
      },
    ] });
    f.record.department.rules.postCallOff.strength = 'hard';
    f.record.department.rules.minRest.strength = 'hard';
    f.record.department.rules.minRest.hours = 8;
    const followingCall = call('dr-a', '2026-05-01', 'day');
    const workingCopyCall = call('dr-b', '2026-05-01', 'day');
    f.record.months['2026-05'] = {
      month: '2026-05', draft: [workingCopyCall], pinned: [workingCopyCall],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [followingCall], changes: [] }],
    };
    expect(f.record.months['2026-05']!.draft).toEqual([workingCopyCall]);
    expect(f.record.months['2026-05']!.revisions[0]!.calls).toEqual([followingCall]);
    const state = f.state;
    const previousMonthInput = monthInput(f.record, MONTH);
    expect(previousMonthInput.history).not.toContain(followingCall);

    const action = { type: 'add', cell: cell('2026-04-30', 'night'), doctorId: 'dr-a' };
    const before = structuredClone(state);
    const followingRequest = { ...request(state), month: '2026-05', today: '2026-05-15', editing: false };
    const baselineFollowingView = await value('rotaView', followingRequest);
    const hardRules = (view: Record<string, any>) => view.validation.breaks
      .filter((item: { strength: string }) => item.strength === 'hard')
      .map((item: { ruleId: string }) => item.ruleId);
    const baselineHardRules = hardRules(baselineFollowingView);
    expect(baselineHardRules).toEqual([]);

    const preview = await value('rotaPreviewEdit', { ...request(state), action });
    expect(preview.token).toEqual(expect.any(String));
    const committed = await value('rotaCommitEdit', { ...request(state), action, token: preview.token });
    const followingView = await value('rotaView', {
      ...request(committed.state ?? state), month: '2026-05', today: '2026-05-15', editing: false,
    });
    const followingHardRules = hardRules(followingView);
    console.info('Backward cross-month edit diagnostic:', JSON.stringify({
      baselineHardRules,
      previewAccepted: preview.accepted,
      commitOk: committed.ok,
      followingHardRules,
    }));

    expect(preview.accepted).toBe(false);
    expect(committed.ok).toBe(false);
    expect(committed.state).toBeUndefined();
    expect(state).toEqual(before);
  });

  it.each([
    ['minimum rest only', 'hard', 'off', ['minRest']],
    ['Post-call only', 'off', 'hard', ['postCallOff']],
  ] as const)('refuses a new following-month %s break', async (_label, minRestStrength, postCallStrength, expected) => {
    const followingCall = call('dr-a', '2026-05-01', 'day');
    const f = boundaryFixture({ futureCalls: [followingCall], minRestStrength, postCallStrength });
    const action = { type: 'add', cell: cell('2026-04-30', 'night'), doctorId: 'dr-a' };
    const baseline = await value('rotaView', requestAt(f.state, f.nextMonth, false));
    expect(baseline.validation.breaks.filter((item: { strength: string }) => item.strength === 'hard')).toEqual([]);

    const preview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(preview.accepted).toBe(false);
    expect(preview.addedBreaks.filter((item: { strength: string }) => item.strength === 'hard').map((item: { ruleId: string }) => item.ruleId)).toEqual(expected);
    const before = structuredClone(f.state);
    const committed = await value('rotaCommitEdit', { ...requestAt(f.state, f.currentMonth), action, token: preview.token });
    expect(committed).toMatchObject({ ok: false, refusal: { code: 'new-hard' } });
    expect(committed.state).toBeUndefined();
    expect(f.state).toEqual(before);
  });

  it.each([
    ['Strict', 'strict', 'strict'],
    ['off', 'off', 'off'],
  ] as const)('keeps %s next-month recovery rules advisory or disabled', async (_label, minRestStrength, postCallStrength) => {
    const followingCall = call('dr-a', '2026-05-01', 'day');
    const f = boundaryFixture({ futureCalls: [followingCall], minRestStrength, postCallStrength });
    const action = { type: 'add', cell: cell('2026-04-30', 'night'), doctorId: 'dr-a' };
    const preview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(preview.accepted).toBe(true);
    expect(preview.addedBreaks.filter((item: { strength: string }) => item.strength === 'hard')).toEqual([]);
    const committed = await value('rotaCommitEdit', { ...requestAt(f.state, f.currentMonth), action, token: preview.token });
    expect(committed.ok).toBe(true);
  });

  it('skips the boundary check when the authoritative next month has no Calls', async () => {
    const f = boundaryFixture({ futureCalls: [] });
    const action = { type: 'add', cell: cell('2026-04-30', 'night'), doctorId: 'dr-a' };
    const preview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(preview.accepted).toBe(true);
    expect(preview.addedBreaks.filter((item: { ruleId: string }) => item.ruleId === 'minRest' || item.ruleId === 'postCallOff')).toEqual([]);
  });

  it('allows a harmless edit when an unrelated future Hard break already exists', async () => {
    const previous = call('dr-a', '2026-04-30', 'night');
    const following = call('dr-a', '2026-05-01', 'day');
    const f = boundaryFixture({ currentCalls: [previous], futureCalls: [following] });
    const baseline = await value('rotaView', requestAt(f.state, f.nextMonth, false));
    expect(baseline.validation.breaks.filter((item: { strength: string }) => item.strength === 'hard').map((item: { ruleId: string }) => item.ruleId).sort())
      .toEqual(['minRest', 'postCallOff']);

    const action = { type: 'add', cell: cell('2026-04-10', 'day'), doctorId: 'dr-b' };
    const preview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(preview.accepted).toBe(true);
    expect(preview.addedBreaks.filter((item: { strength: string }) => item.strength === 'hard')).toEqual([]);
    expect((await value('rotaCommitEdit', { ...requestAt(f.state, f.currentMonth), action, token: preview.token })).ok).toBe(true);
  });

  it('compares full boundary pair identity when same-named Slots change in a Swap', async () => {
    const gradeId = 'grade-invented';
    const night = (id: string): Slot => ({
      id, name: 'Night', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
      hours: { weekday: { start: '20:00', hours: 8 }, weekend: { start: '20:00', hours: 8 } },
    });
    const day: Slot = {
      id: 'day', name: 'Day', gradeIds: [gradeId], count: { weekday: 1, weekend: 1 },
      hours: { weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } },
    };
    const first = call('dr-a', '2026-04-30', 'night-old');
    const second = call('dr-b', '2026-04-30', 'night-new');
    const following = call('dr-a', '2026-05-01', 'day');
    const f = fixture({ slots: [night('night-old'), night('night-new'), day], draft: [first, second] });
    f.record.department.rules.minRest = { ...f.record.department.rules.minRest, strength: 'hard', hours: 8 };
    f.record.department.rules.postCallOff = { ...f.record.department.rules.postCallOff, strength: 'off' };
    f.record.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [following] };
    const swapped = [
      { ...first, doctorId: 'dr-b' },
      { ...second, doctorId: 'dr-a' },
    ];
    const boundary = nextMonthBoundaryInputs(f.record, MONTH, [first, second], swapped)!;
    const beforeBreak = validateRota(boundary.before).breaks.find((item) => item.ruleId === 'minRest')!;
    const afterBreak = validateRota(boundary.after).breaks.find((item) => item.ruleId === 'minRest')!;
    expect(afterBreak.message).toBe(beforeBreak.message);
    expect(afterBreak.dates).toEqual(beforeBreak.dates);
    expect(afterBreak.doctorId).toBe(beforeBreak.doctorId);
    expect(afterBreak.slotIds).not.toEqual(beforeBreak.slotIds);

    const action = { type: 'swap', a: cell('2026-04-30', 'night-old'), b: cell('2026-04-30', 'night-new') };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(preview.accepted).toBe(false);
    expect(preview.addedBreaks).toContainEqual(expect.objectContaining({ ruleId: 'minRest', slotIds: afterBreak.slotIds }));
  });

  it('uses calendar next-month arithmetic over the December-to-January boundary', async () => {
    const following = call('dr-a', '2027-01-01', 'day');
    const f = boundaryFixture({ month: '2026-12', nextMonth: '2027-01', futureCalls: [following] });
    const baseline = await value('rotaView', requestAt(f.state, f.nextMonth, false));
    expect(baseline.validation.breaks.filter((item: { strength: string }) => item.strength === 'hard')).toEqual([]);
    const action = { type: 'add', cell: cell('2026-12-31', 'night'), doctorId: 'dr-a' };
    const preview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(preview.accepted).toBe(false);
    expect(preview.addedBreaks.map((item: { ruleId: string }) => item.ruleId).sort()).toEqual(['minRest', 'postCallOff']);
  });

  it('keeps raw history untouched in virtual next-month inputs', () => {
    const following = call('dr-a', '2026-05-01', 'day');
    const proposed = call('dr-a', '2026-04-30', 'night');
    const rawHistory = call('dr-d', '2026-05-12', 'day');
    const f = boundaryFixture({ futureCalls: [following] });
    f.record.history = [rawHistory];
    const historyReference = f.record.history;
    const historyBefore = structuredClone(f.record.history);
    const monthsBefore = structuredClone(f.record.months);
    const inputs = nextMonthBoundaryInputs(f.record, f.currentMonth, [], [proposed])!;
    expect(inputs.before.history).toContainEqual(rawHistory);
    expect(inputs.after.history).toContainEqual(rawHistory);
    expect(inputs.before.history).not.toContainEqual(proposed);
    expect(inputs.after.history).toContainEqual(proposed);
    expect(f.record.history).toBe(historyReference);
    expect(f.record.history).toEqual(historyBefore);
    expect(f.record.months).toEqual(monthsBefore);
  });

  it('stales edit tokens only when authoritative next-month Calls change', async () => {
    const following = call('dr-a', '2026-05-01', 'day');
    const workingCopy = call('dr-b', '2026-05-01', 'day');
    const f = boundaryFixture({
      futureCalls: [following],
      futureDraft: [workingCopy],
      futureRevisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [following], changes: [] }],
    });
    const action = { type: 'add', cell: cell('2026-04-30', 'night'), doctorId: 'dr-a' };
    const original = structuredClone(f.state);
    const preview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(preview.accepted).toBe(false);

    const draftOnly = structuredClone(f.state);
    draftOnly.departments[0]!.months['2026-05']!.draft = [call('dr-c', '2026-05-01', 'day')];
    const draftBefore = structuredClone(draftOnly);
    const stillCurrent = await value('rotaCommitEdit', { ...requestAt(draftOnly, f.currentMonth), action, token: preview.token });
    expect(stillCurrent.refusal.code).toBe('new-hard');
    expect(draftOnly).toEqual(draftBefore);

    const changedAuthority = structuredClone(f.state);
    changedAuthority.departments[0]!.months['2026-05']!.revisions[0]!.calls = [call('dr-c', '2026-05-02', 'day')];
    const authorityBefore = structuredClone(changedAuthority);
    const stale = await value('rotaCommitEdit', { ...requestAt(changedAuthority, f.currentMonth), action, token: preview.token });
    expect(stale).toMatchObject({ ok: false, refusal: { code: 'stale' } });
    expect(changedAuthority).toEqual(authorityBefore);
    expect(f.state).toEqual(original);
  });

  it('stales publication tokens when the authoritative following-month Draft changes', async () => {
    const f = boundaryFixture({ futureCalls: [call('dr-a', '2026-05-01', 'day')] });
    const review = await value('rotaPreviewPublish', requestAt(f.state, f.currentMonth));
    expect(review.accepted).toBe(true);
    const changed = structuredClone(f.state);
    changed.departments[0]!.months['2026-05']!.draft = [call('dr-b', '2026-05-01', 'day')];
    const changedBefore = structuredClone(changed);
    const committed = await value('rotaCommitPublish', {
      ...requestAt(changed, f.currentMonth), token: review.token, now: '2026-04-15T12:00:00Z',
    });
    expect(committed).toMatchObject({ ok: false, refusal: { code: 'stale' } });
    expect(changed).toEqual(changedBefore);
  });

  it('refuses explanation previews and apply actions that create a following-month Hard break', async () => {
    const following = call('dr-a', '2026-05-01', 'day');
    const f = boundaryFixture({ futureCalls: [following] });
    const target = { date: '2026-04-30', slotId: 'night' };
    const prepared = await value('rotaPrepareExplanation', { ...requestAt(f.state, f.currentMonth), target });
    expect(prepared.ok).toBe(true);
    const explanation = {
      possible: true,
      date: target.date,
      slotId: target.slotId,
      calls: [call('dr-a', target.date, target.slotId)],
      message: 'Invented completed Schedule',
      addedBreaks: [],
      newlyEmpty: [],
    };
    const payload = { ...requestAt(f.state, f.currentMonth), target, token: prepared.token, explanation };
    const before = structuredClone(f.state);
    const preview = await value('rotaPreviewExplanation', payload);
    expect(preview.accepted).toBe(false);
    expect(preview.addedBreaks.map((item: { ruleId: string }) => item.ruleId).sort()).toEqual(['minRest', 'postCallOff']);
    expect((await value('rotaCommitExplanation', payload)).ok).toBe(false);

    const action = { type: 'apply-explanation', target, token: prepared.token, explanation };
    const editPreview = await value('rotaPreviewEdit', { ...requestAt(f.state, f.currentMonth), action });
    expect(editPreview.accepted).toBe(false);
    expect((await value('rotaCommitEdit', { ...requestAt(f.state, f.currentMonth), action, token: editPreview.token })).ok).toBe(false);
    expect(f.state).toEqual(before);
  });

  it('publishes the reviewed Draft once, preserving opaque data and clearing Pins and pending kinds', async () => {
    const source = call('dr-a', DATE, 'day', { callBackHours: 2, opaque: { keep: true } });
    const f = fixture({ draft: [source], pinned: [source], pendingKinds: { [`${DATE}|day`]: 'cover' } });
    const original = structuredClone(f.state);
    const review = await value('rotaPreviewPublish', request(f.state));
    expect(review).toMatchObject({ accepted: true, first: true, number: 0, changes: [], missingPlaces: 29 });
    const payload = { ...request(f.state), token: review.token, now: '2026-04-15T12:00:00Z', note: '  Reviewed  ' };
    const committed = await value('rotaCommitPublish', payload);
    expect(committed.ok).toBe(true);
    const month = committed.state.departments[0].months[MONTH];
    expect(month.revisions).toEqual([{
      number: 0, publishedAt: payload.now, note: 'Reviewed', calls: [source], changes: [],
    }]);
    expect(month.draft).toEqual([source]);
    expect(month.pinned).toEqual([]);
    expect(month.pendingKinds).toBeUndefined();
    expect(month.monthMetadata).toEqual({ keep: true });
    expect(committed.state.documentMetadata).toEqual({ keep: true });
    expect(f.state).toEqual(original);
    expect(await value('rotaCommitPublish', { ...payload, state: committed.state }))
      .toMatchObject({ ok: false, refusal: { code: 'stale' } });
    expect(await value('rotaPreviewPublish', request(committed.state)))
      .toMatchObject({ accepted: false, refusal: { code: 'unchanged' } });
  });

  it('appends a team Revision with transition-specific attribution and read-only history', async () => {
    const before = [call('dr-a', DATE), call('dr-b', DATE)];
    const revisions = [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: before, changes: [], importedFrom: 'Invented source' }];
    const key = transitionKey({ date: DATE, slotId: 'day', from: 'dr-a', to: 'dr-c' });
    const f = fixture({ count: 2, draft: [call('dr-c', DATE), before[1]!], revisions, pendingKinds: { [key]: 'cover' } });
    const review = await value('rotaPreviewPublish', request(f.state));
    expect(review).toMatchObject({ accepted: true, first: false, number: 1 });
    expect(review.changes).toEqual([expect.objectContaining({ from: 'dr-a', to: 'dr-c', kind: 'cover', slotName: 'Day' })]);
    expect(review.affectedDoctors.map((doctor: { id: string }) => doctor.id)).toEqual(['dr-a', 'dr-c']);
    const published = await value('rotaCommitPublish', { ...request(f.state), token: review.token, now: '2026-04-15T12:00:00Z' });
    expect(published.state.departments[0].months[MONTH].revisions[0]).toEqual(revisions[0]);
    const frozen = structuredClone(published.state);
    const history = await value('rotaRevisionHistory', request(published.state, false));
    expect(history.revisions.map((revision: { number: number }) => revision.number)).toEqual([1, 0]);
    expect(history.revisions[0].holders.map((holder: { doctorId: string }) => holder.doctorId)).toEqual(['dr-c', 'dr-b']);
    expect(history.revisions[1].importedFrom).toBe('Invented source');
    expect(published.state).toEqual(frozen);
    expect(await value('rotaPreviewPublish', request(f.state, false)))
      .toMatchObject({ accepted: false, refusal: { code: 'read-only' } });
  });

  it('returns transient callback-hour deltas by Call identity without mutating stored revisions', async () => {
    const before = [
      call('dr-a', '2026-04-01', 'day', { callBackHours: 0 }),
      call('dr-b', '2026-04-02', 'day', { callBackHours: 4 }),
      call('dr-c', '2026-04-03', 'day'),
      call('dr-d', '2026-04-04', 'day', { callBackHours: 7 }),
      call('dr-a', '2026-04-05', 'day', { callBackHours: 2 }),
      call('dr-d', '2026-04-06', 'day', { callBackHours: 5 }),
    ];
    const after = [
      call('dr-d', '2026-04-06', 'day', { callBackHours: 5 }),
      call('dr-a', '2026-04-05', 'day', { callBackHours: 3 }),
      call('dr-b', '2026-04-04', 'day', { callBackHours: 5 }),
      call('dr-c', '2026-04-03', 'day', { callBackHours: 0 }),
      call('dr-b', '2026-04-02', 'day', { callBackHours: 4 }),
      call('dr-a', '2026-04-01', 'day', { callBackHours: undefined }),
    ];
    const revisions = [
      { number: 0, publishedAt: '2026-04-01T00:00:00Z', importedFrom: 'Invented initial import', calls: before, changes: [] },
      {
        number: 1,
        publishedAt: '2026-04-15T12:00:00Z',
        calls: after,
        changes: [{ date: '2026-04-04', slotId: 'day', from: 'dr-d', to: 'dr-b', kind: 'assign' as const }],
      },
    ];
    const f = fixture({ draft: after, revisions });
    const frozen = structuredClone(f.state);
    const history = await value('rotaRevisionHistory', request(f.state, false));

    expect(history.revisions[0].callBackHoursChanges).toEqual([
      { date: '2026-04-01', slotId: 'day', doctorId: 'dr-a', doctorName: 'Amina Example', slotName: 'Day', before: 0 },
      { date: '2026-04-03', slotId: 'day', doctorId: 'dr-c', doctorName: 'Celine Example', slotName: 'Day', after: 0 },
      { date: '2026-04-04', slotId: 'day', doctorId: 'dr-b', doctorName: 'Bashir Example', slotName: 'Day', after: 5 },
      { date: '2026-04-04', slotId: 'day', doctorId: 'dr-d', doctorName: 'Dawud Example', slotName: 'Day', before: 7 },
      { date: '2026-04-05', slotId: 'day', doctorId: 'dr-a', doctorName: 'Amina Example', slotName: 'Day', before: 2, after: 3 },
    ]);
    expect(history.revisions[0].changes).toEqual([
      expect.objectContaining({ fromName: 'Dawud Example', toName: 'Bashir Example', slotName: 'Day' }),
    ]);
    expect(history.revisions[0].holders).toHaveLength(after.length);
    expect(history.revisions[1].callBackHoursChanges).toEqual([]);
    expect(history.revisions[1].importedFrom).toBe('Invented initial import');
    expect(f.state).toEqual(frozen);
    expect(f.state.departments[0].months[MONTH].revisions).toEqual(revisions);
    expect(f.state.departments[0].months[MONTH].revisions[1]).not.toHaveProperty('callBackHoursChanges');
  });

  it('refuses stale publication after rule changes or route changes and malformed publication details', async () => {
    const f = fixture({ draft: [call('dr-a', DATE)] });
    const review = await value('rotaPreviewPublish', request(f.state));
    const payload = { ...request(f.state), token: review.token, now: '2026-04-15T12:00:00Z' };
    const changed = structuredClone(f.state);
    changed.departments[0]!.department.doctors[0]!.gradeId = 'other';
    expect(await value('rotaCommitPublish', { ...payload, state: changed }))
      .toMatchObject({ ok: false, refusal: { code: 'stale' } });
    expect(await value('rotaCommitPublish', { ...payload, month: '2026-05' }))
      .toMatchObject({ ok: false, refusal: { code: 'stale' } });
    expect(await value('rotaCommitPublish', { ...payload, now: 'invalid' }))
      .toMatchObject({ ok: false, refusal: { code: 'invalid-publication' } });
    expect(await value('rotaCommitPublish', { ...payload, note: 1 }))
      .toMatchObject({ ok: false, refusal: { code: 'invalid-publication' } });
    expect(f.month.revisions).toEqual([]);
  });

  it('reviews existing Hard breaks without silently changing the shared publish policy', async () => {
    const f = fixture({ draft: [call('dr-a', DATE), call('dr-a', DATE)] });
    const review = await value('rotaPreviewPublish', request(f.state));
    expect(review.accepted).toBe(true);
    expect(review.hardCount).toBeGreaterThan(0);
    expect(review.breaks.some((item: { strength: string }) => item.strength === 'hard')).toBe(true);
  });

  it('reviews every authoritative next-month Hard break and publishes without changing future Calls or history', async () => {
    const f = publishBoundaryFixture();
    const currentValidation = validateRota({
      ...monthInput(f.record, PUBLISH_MONTH),
      calls: f.record.months[PUBLISH_MONTH]!.draft,
    });
    const nextValidation = validateRota({
      ...monthInput(f.record, PUBLISH_NEXT_MONTH),
      calls: latestCalls(f.record.months[PUBLISH_NEXT_MONTH]),
      allHardWindows: true,
    });
    const currentHard = currentValidation.breaks.filter((item) => item.strength === 'hard');
    const nextHard = nextValidation.breaks.filter((item) => item.strength === 'hard');
    const review = await value('rotaPreviewPublish', request(f.state));
    expect(nextHard.map((item) => item.ruleId)).toEqual(expect.arrayContaining([
      'minRest', 'postCallOff', 'weeklyHours',
    ]));
    expect(review.accepted).toBe(true);
    expect(review.hardCount).toBe(currentHard.length + nextHard.length);
    expect(review.breaks.filter((item: { strength: string }) => item.strength === 'hard')).toHaveLength(currentHard.length);
    expect(review.followingMonth).toMatchObject({
      month: PUBLISH_NEXT_MONTH,
      breaks: nextHard.map(({ ruleId, strength, message }: { ruleId: string; strength: string; message: string }) =>
        expect.objectContaining({ ruleId, strength, message })),
    });

    const before = structuredClone(f.state);
    const committed = await value('rotaCommitPublish', {
      ...request(f.state), token: review.token, now: '2026-04-15T12:00:00Z',
    });
    expect(committed.ok).toBe(true);
    expect(committed.state.departments[0]!.months[PUBLISH_MONTH]!.revisions.at(-1)!.calls).toEqual([f.monthCall]);
    expect(committed.state.departments[0]!.months[PUBLISH_NEXT_MONTH]).toEqual(before.departments[0]!.months[PUBLISH_NEXT_MONTH]);
    expect(committed.state.departments[0]!.history).toEqual(before.departments[0]!.history);
  });

  it('warns about Session-only May rolling-hours breaks and still publishes without writing May', async () => {
    const f = publishBoundaryFixture();
    for (const rule of Object.values(f.record.department.rules)) {
      if ('strength' in rule) rule.strength = 'off';
    }
    f.record.department.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 48 };
    f.record.department.sessionHours = { orDay: 12 };
    f.record.department.doctors[0] = {
      ...f.record.department.doctors[0]!,
      activeTo: '2026-05-31',
      sessions: { orDates: ['2026-05-01'] },
    };
    f.record.months[PUBLISH_NEXT_MONTH] = emptyMonth(PUBLISH_NEXT_MONTH);
    const before = structuredClone(f.state);
    const nextInput = { ...monthInput(f.record, PUBLISH_NEXT_MONTH), calls: [], allHardWindows: true };
    const exact = validateRota(nextInput).breaks.find(item => item.ruleId === 'rollingHours' && item.strength === 'hard');
    expect(exact?.message).toContain('20 h');

    const review = await value('rotaPreviewPublish', request(f.state));
    expect(review.accepted).toBe(true);
    expect(review.hardCount).toBe(1);
    expect(review.followingMonth).toMatchObject({
      month: PUBLISH_NEXT_MONTH,
      breaks: [expect.objectContaining({ ruleId: 'rollingHours', strength: 'hard', message: exact!.message })],
    });

    const committed = await value('rotaCommitPublish', {
      ...request(f.state), token: review.token, now: '2026-04-15T12:00:00Z',
    });
    expect(committed.ok).toBe(true);
    expect(committed.state.departments[0]!.months[PUBLISH_NEXT_MONTH]).toEqual(before.departments[0]!.months[PUBLISH_NEXT_MONTH]);
    expect(committed.state.departments[0]!.history).toEqual(before.departments[0]!.history);
  });

  it('binds the Publish token to authoritative next-month Calls, not a published month working copy', async () => {
    const f = publishBoundaryFixture();
    const review = await value('rotaPreviewPublish', request(f.state));
    const workingCopyChanged = structuredClone(f.state);
    workingCopyChanged.departments[0]!.months[PUBLISH_NEXT_MONTH]!.draft = [
      { ...f.workingCopy, date: '2026-05-03' },
    ];
    const stillCurrent = await value('rotaCommitPublish', {
      ...request(workingCopyChanged), token: review.token, now: '2026-04-15T12:00:00Z',
    });
    expect(stillCurrent.ok).toBe(true);

    const authoritativeChanged = structuredClone(f.state);
    authoritativeChanged.departments[0]!.months[PUBLISH_NEXT_MONTH]!.revisions[0]!.calls = [
      { ...f.nextCall, date: '2026-05-03' },
    ];
    const stale = await value('rotaCommitPublish', {
      ...request(authoritativeChanged), token: review.token, now: '2026-04-15T12:00:00Z',
    });
    expect(stale).toMatchObject({ ok: false, refusal: { code: 'stale' } });
    expect(stale.state).toBeUndefined();
  });

  it.each([['', undefined], ['٠', 0], ['۲٫۵', 2.5], ['2.5', 2.5]] as const)(
    'records home Call-back input %s on only the selected Call and Pin, with exact Undo', async (raw, hours) => {
      const source = call('dr-a', DATE, 'day', { callBackHours: 1, metadata: { keep: true } });
      const peer = call('dr-b', DATE, 'day', { callBackHours: 4 });
      const base = fixture();
      const f = fixture({ slots: [{ ...base.slot('day', 2), presence: 'home' }], draft: [source, peer], pinned: [source] });
      const original = structuredClone(f.state);
      const action = { type: 'set-call-back', cell: cell(DATE, 'day', 'dr-a'), raw };
      const proposed = await value('rotaPreviewEdit', { ...request(f.state), action });
      expect(proposed.accepted).toBe(true);
      const changed = await value('rotaCommitEdit', { ...request(f.state), action, token: proposed.token });
      expect(changed.ok).toBe(true);
      const expected = call('dr-a', DATE, 'day', { metadata: { keep: true }, ...(hours === undefined ? {} : { callBackHours: hours }) });
      expect(changed.state.departments[0].months[MONTH].draft).toEqual([expected, peer]);
      expect(changed.state.departments[0].months[MONTH].pinned).toEqual([expected]);
      const restored = await value('rotaRestoreSnapshot', { ...request(changed.state), snapshot: changed.snapshot });
      expect(restored.ok).toBe(true);
      expect(restored.state).toEqual(original);
      expect(f.state).toEqual(original);
    });

  it('publishes callback-hours-only edits to later Revisions', async () => {
    const source = call('dr-a', DATE, 'day', { opaqueCallData: { keep: true } });
    const firstRevision = {
      number: 0,
      publishedAt: '2026-04-01T00:00:00Z',
      calls: [source],
      changes: [],
      importedFrom: 'Invented source',
    };
    const base = fixture();
    const f = fixture({
      slots: [{ ...base.slot('day'), presence: 'home' }],
      draft: [source],
      revisions: [firstRevision],
    });

    const editHours = async (state: AppState, raw: string): Promise<AppState> => {
      const action = { type: 'set-call-back', cell: cell(DATE, 'day', 'dr-a'), raw };
      const preview = await value('rotaPreviewEdit', { ...request(state), action });
      expect(preview.accepted).toBe(true);
      const committed = await value('rotaCommitEdit', { ...request(state), action, token: preview.token });
      expect(committed.ok).toBe(true);
      return committed.state as AppState;
    };

    let revisionNumber = 1;
    const publishHours = async (state: AppState, expected: Call): Promise<AppState> => {
      const view = await value('rotaView', request(state));
      expect(view.dirty).toBe(true);
      expect(view.actions.canPublish).toBe(true);

      const review = await value('rotaPreviewPublish', request(state));
      expect(review.accepted).toBe(true);
      expect(review.first).toBe(false);
      expect(review.changes).toEqual([]);

      const before = structuredClone(state.departments[0]!.months[MONTH]!.revisions);
      const committed = await value('rotaCommitPublish', {
        ...request(state),
        token: review.token,
        now: `2026-04-0${revisionNumber + 1}T12:00:00Z`,
      });
      expect(committed.ok).toBe(true);
      const publishedMonth = committed.state.departments[0].months[MONTH];
      expect(publishedMonth.revisions.slice(0, -1)).toEqual(before);
      expect(publishedMonth.revisions.at(-1)!.calls).toEqual([expected]);
      expect((publishedMonth as MonthRecord & { monthMetadata: { keep: boolean } }).monthMetadata).toEqual({ keep: true });
      revisionNumber++;
      return committed.state as AppState;
    };

    let state = await editHours(f.state, '2');
    state = await publishHours(state, { ...source, callBackHours: 2 });
    state = await editHours(state, '4');
    state = await publishHours(state, { ...source, callBackHours: 4 });
    state = await editHours(state, '');
    state = await publishHours(state, source);

    const month = state.departments[0]!.months[MONTH]!;
    expect(month.revisions).toHaveLength(4);
    expect(month.revisions[0]).toEqual(firstRevision);
    expect(month.revisions[1]!.calls).toEqual([{ ...source, callBackHours: 2 }]);
    expect(month.revisions[2]!.calls).toEqual([{ ...source, callBackHours: 4 }]);
    expect(month.revisions[3]!.calls).toEqual([source]);
    expect(month.draft).toEqual([source]);
    expect(await value('rotaPreviewPublish', request(state)))
      .toMatchObject({ accepted: false, refusal: { code: 'unchanged' } });
    expect((f.month as MonthRecord & { monthMetadata: { keep: boolean } }).monthMetadata).toEqual({ keep: true });
    expect(f.month.revisions).toEqual([firstRevision]);
  });

  it.each(['-1', '9', 'NaN', 'Infinity', '0x2', '2,5'])('refuses invalid home Call-back input %s without writing', async raw => {
    const base = fixture();
    const f = fixture({ slots: [{ ...base.slot('day'), presence: 'home' }], draft: [call('dr-a', DATE)] });
    const original = structuredClone(f.state);
    const action = { type: 'set-call-back', cell: cell(DATE, 'day', 'dr-a'), raw };
    const proposed = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(proposed.accepted).toBe(false);
    const changed = await value('rotaCommitEdit', { ...request(f.state), action, token: proposed.token });
    expect(changed.ok).toBe(false);
    expect(changed.state).toBeUndefined();
    expect(f.state).toEqual(original);
  });

  it('guards Call-back entry against non-home Slots, read-only Revisions and changed availability hours', async () => {
    const source = call('dr-a', DATE);
    const f = fixture({ draft: [source] });
    const action = { type: 'set-call-back', cell: cell(DATE, 'day', 'dr-a'), raw: '2' };
    expect((await value('rotaPreviewEdit', { ...request(f.state), action })).refusal.code).toBe('not-home-call');
    f.record.department.slots[0]!.presence = 'home';
    const proposed = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(proposed.accepted).toBe(true);
    f.record.department.slots[0]!.hours.weekday.hours = 1;
    expect((await value('rotaCommitEdit', { ...request(f.state), action, token: proposed.token })).refusal.code).toBe('stale');
    expect((await value('rotaPreviewEdit', { ...request(f.state), action })).accepted).toBe(false);
    f.month.revisions.push({ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [source], changes: [] });
    expect((await value('rotaPreviewEdit', { ...request(f.state, false), action })).refusal.code).toBe('read-only');
  });

  it('replays the independent native parity scripts with full state and view data', () => {
    const fixtureJSON = (name: string) => JSON.parse(readFileSync(
      `../../apple/EvenrotaTests/Fixtures/${name}.json`, 'utf8'));
    const script = fixtureJSON('rota-script');
    const goldens = fixtureJSON('rota-goldens');
    expect(script.scenarios).toHaveLength(goldens.scenarios.length);
    for (const [scenarioIndex, scenario] of script.scenarios.entries()) {
      let state = JSON.parse(scenario.initialState);
      let snapshot: unknown;
      const expectedScenario = goldens.scenarios[scenarioIndex];
      expect(scenario.name).toBe(expectedScenario.name);
      expect(scenario.steps).toHaveLength(expectedScenario.steps.length);
      for (const [stepIndex, step] of scenario.steps.entries()) {
        const label = `${scenario.name} step ${stepIndex}`;
        const payload = { ...request(state, step.editing ?? true), action: step.action };
        const invoke = (kind: (typeof ROTA_KINDS)[number], extra = {}) => {
          const reply = runRota(kind, { ...payload, ...extra });
          expect(reply.idsUsed, label).toBe(0);
          return reply.value as Record<string, any>;
        };
        let result: Record<string, any> | undefined;
        switch (step.kind) {
          case 'edit':
          case 'refuse':
          case 'stale': {
            const preview = invoke('rotaPreviewEdit');
            expect(preview.accepted, label).toBe(step.kind !== 'refuse');
            if (step.kind === 'refuse') expect(preview.refusal?.code, label).toBe(step.refusal);
            result = invoke('rotaCommitEdit', { token: step.kind === 'stale' ? 'deliberately-stale' : preview.token });
            break;
          }
          case 'restore':
            result = invoke('rotaRestoreSnapshot', { snapshot });
            break;
          case 'stale-restore':
            result = invoke('rotaRestoreSnapshot', { snapshot: { ...(snapshot as object), expectedToken: 'stale' } });
            break;
          case 'wrong-context':
            result = invoke('rotaRestoreSnapshot', { snapshot: { ...(snapshot as object), month: '2026-05' } });
            break;
          case 'discard':
            result = invoke('rotaDiscardChanges');
            break;
          case 'reload':
            state = JSON.parse(JSON.stringify(state));
            break;
          case 'view':
            break;
          default:
            throw new Error(`Unknown step ${step.kind}`);
        }
        if (result) {
          expect(result.ok, label).toBe(!step.refusal);
          expect(result.refusal?.code, label).toBe(step.refusal);
          if (result.ok) {
            state = result.state;
            snapshot = result.snapshot;
          } else {
            expect(result.state, label).toBeUndefined();
            expect(result.snapshot, label).toBeUndefined();
          }
        }
        const expected = expectedScenario.steps[stepIndex];
        expect(state, label).toEqual(JSON.parse(expected.state));
        const view = invoke('rotaView', { state });
        expect(view.validation, label).toEqual(expected.validation);
        expect(view.capacity, label).toEqual(expected.capacity);
        expect(view.slots[0].holders, label).toEqual(expected.holders);
        expect(new Set(view.breaks.map((item: { id: string }) => item.id)).size, label).toBe(view.breaks.length);
        expect(view.token, label).toEqual(expect.any(String));
        const { token: _token, ...viewFields } = view;
        expect(viewFields, label).toEqual(expected.view);
      }
    }
  });

  it('keeps the existing-Draft toolbar for manually assigned Calls', async () => {
    const empty = fixture();
    expect((await value('rotaView', request(empty.state))).neverGenerated).toBe(true);
    const assigned = fixture({ draft: [call('dr-a', DATE)] });
    expect((await value('rotaView', request(assigned.state))).neverGenerated).toBe(false);
  });

  it('hides working-copy Pins in a read-only Published Rota without erasing them', async () => {
    const source = call('dr-a', DATE);
    const f = fixture({ draft: [source], pinned: [source],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [source], changes: [] }] });
    const readonly = await value('rotaView', { ...request(f.state), editing: false });
    expect(readonly.slots[0].holders[0].pinned).toBe(false);
    expect(readonly.slots[0].cells[0].holders[0].pinned).toBe(false);
    expect(readonly.actions.canDiscardChanges).toBe(false);
    expect((await value('rotaView', request(f.state))).actions.canDiscardChanges).toBe(true);
    expect((await value('rotaView', request(f.state))).slots[0].holders[0].pinned).toBe(true);
    expect(f.state.departments[0]!.months[MONTH]!.pinned).toEqual([source]);
  });

  it('keeps legacy all-seven Rota data visible while reporting refusal and gating unsafe actions', async () => {
    const held = call('dr-a', DATE, 'day', { callBackHours: 1.5, opaqueCallData: { keep: true } });
    const publishedCall = call('dr-b', DATE, 'day');
    const f = fixture({ count: 2, draft: [held], pinned: [held], revisions: [
      { number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [publishedCall], changes: [] },
    ] });
    f.state.departments[0]!.department.weekendDays = [0, 1, 2, 3, 4, 5, 6];

    const view = await value('rotaView', request(f.state));

    expect(view.validation).toEqual({ breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 });
    expect(view.validationError).toBe('Weekend days must leave at least one non-weekend day.');
    expect(view.slots[0].holders[0]).toMatchObject({
      date: DATE,
      slotId: 'day',
      doctorId: 'dr-a',
      callBackHours: 1.5,
      opaqueCallData: { keep: true },
      pinned: true,
    });
    expect(view.capacity).toEqual({ required: 60, assigned: 1, missingPlaces: 59, affectedCells: 30 });
    expect(view.actions).toEqual({
      canEdit: false,
      canMakeChanges: false,
      canDiscardChanges: true,
      canPublish: false,
      canUndo: false,
    });
  });

  it('registers the non-solving Rota bridge kinds', () => {
    expect(ROTA_KINDS).toEqual([
      'rotaView',
      'rotaCandidates',
      'rotaPreviewEdit',
      'rotaCommitEdit',
      'rotaRestoreSnapshot',
      'rotaDiscardChanges',
      'rotaPrepareGeneration',
      'rotaCommitGeneration',
      'rotaPrepareExplanation',
      'rotaPreviewExplanation',
      'rotaCommitExplanation',
      'rotaPreviewPublish',
      'rotaCommitPublish',
      'rotaRevisionHistory',
    ]);
  });

  it('views ordered dates, every individual holder, Pins, shortages and stable duplicate-break ids', async () => {
    const first = call('dr-a', DATE, 'day', { opaqueCallData: { keep: 'first' } });
    const second = call('dr-b', DATE, 'day', { callBackHours: 2.5, opaqueCallData: { keep: 'second' } });
    const overCapacity = call('dr-c', DATE, 'day');
    const f = fixture({ count: 2, draft: [first, second, overCapacity], pinned: [second] });

    const view = await value('rotaView', { ...request(f.state), editing: false });
    expect(view.dates[0].date).toBe('2026-04-01');
    expect(view.dates.at(-1).date).toBe('2026-04-30');
    expect(view.slots[0]).toMatchObject({ id: 'day', presence: 'inHouse', identityParts: [] });
    expect(view.slots[0].holders).toEqual([
      expect.objectContaining({ date: DATE, slotId: 'day', doctorId: 'dr-a', doctorName: 'Amina Example', pinned: false, opaqueCallData: { keep: 'first' } }),
      expect.objectContaining({ date: DATE, slotId: 'day', doctorId: 'dr-b', doctorName: 'Bashir Example', pinned: true, callBackHours: 2.5 }),
      expect.objectContaining({ date: DATE, slotId: 'day', doctorId: 'dr-c' }),
    ]);
    expect(view.capacity.affectedCells).toBe(29);
    expect(view.capacity.missingPlaces).toBeGreaterThanOrEqual(1);
    expect(new Set(view.breaks.map((item: { id: string }) => item.id).filter(Boolean)).size).toBe(view.breaks.length);
  });

  it('supplies the shared home and backup Slot identity to native readers', async () => {
    const base = fixture();
    const primary = base.state.departments[0]!.department.slots[0]!;
    const backup: Slot = { ...primary, id: 'backup', name: 'Backup', presence: 'home',
      tier: 'backup', primarySlotId: primary.id };
    const f = fixture({ slots: [primary, backup] });
    const view = await value('rotaView', request(f.state));
    expect(view.slots[1].identityParts).toEqual(['home', `backup for ${primary.name}`]);
  });

  it('prepares and guards a whole-Draft explanation, preserving retained hours, Pins and exact Undo', async () => {
    const base = fixture();
    const retained = call('dr-a', DATE, 'day', { callBackHours: 2, metadata: { keep: true } });
    const f = fixture({ slots: [{ ...base.slot('day', 2), presence: 'home' }], draft: [retained], pinned: [retained],
      pendingKinds: { 'unrelated|legacy': 'cover' } });
    const original = structuredClone(f.state);
    const target = { date: DATE, slotId: 'day' };
    const prepared = await value('rotaPrepareExplanation', { ...request(f.state), target });
    expect(prepared.ok).toBe(true);
    expect(prepared.input.current).toEqual([retained]);
    expect(prepared.input.input.pinned).toEqual([retained]);
    const explanation = { ...target, possible: true, calls: [call('dr-a', DATE), call('dr-b', DATE)],
      message: 'Invented proposal', addedBreaks: [], newlyEmpty: [] };
    const payload = { ...request(f.state), target, token: prepared.token, explanation };
    const proposed = await value('rotaPreviewExplanation', payload);
    expect(proposed.accepted).toBe(true);
    expect(proposed.message).toBe('Invented proposal');
    expect(proposed.newlyEmpty).toEqual([]);
    expect(proposed.changes).toEqual([expect.objectContaining({ date: DATE, slotId: 'day', to: 'dr-b', toName: 'Bashir Example' })]);
    const committed = await value('rotaCommitExplanation', payload);
    const action = { type: 'apply-explanation', target, token: prepared.token, explanation };
    const editorPreview = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(editorPreview.accepted).toBe(true);
    const editorCommit = await value('rotaCommitEdit', { ...request(f.state), action, token: editorPreview.token });
    expect(editorCommit).toEqual(committed);
    const droppedPin = { ...action, explanation: { ...explanation, calls: [call('dr-c', DATE), call('dr-b', DATE)] } };
    expect((await value('rotaPreviewEdit', { ...request(f.state), action: droppedPin })).refusal.code).toBe('pinned');
    expect(committed.ok).toBe(true);
    expect(committed.state.departments[0].months[MONTH].draft).toEqual([retained, call('dr-b', DATE)]);
    expect(committed.state.departments[0].months[MONTH].pinned).toEqual([retained]);
    expect(committed.state.departments[0].months[MONTH].pendingKinds).toBeUndefined();
    const restored = await value('rotaRestoreSnapshot', { ...request(committed.state), snapshot: committed.snapshot });
    expect(restored.ok).toBe(true);
    expect(restored.state).toEqual(original);
    f.record.department.slots[0]!.count = { weekday: 3 };
    expect((await value('rotaCommitExplanation', payload)).refusal.code).toBe('stale');
    expect((await value('rotaCommitEdit', { ...request(f.state), action, token: editorPreview.token })).refusal.code).toBe('stale');
  });

  it('derives new and worsened shortages from the whole Draft rather than trusting the explanation summary', async () => {
    const otherDate = '2026-04-15';
    const partialDate = '2026-04-20';
    const f = fixture({ count: 2, draft: [
      call('dr-a', otherDate), call('dr-b', otherDate), call('dr-c', partialDate),
    ] });
    const original = structuredClone(f.state);
    const target = { date: DATE, slotId: 'day' };
    const prepared = await value('rotaPrepareExplanation', { ...request(f.state), target });
    const explanation = { ...target, possible: true,
      calls: [call('dr-a', DATE), call('dr-c', DATE), call('dr-b', otherDate)],
      message: 'Moves Calls to fill the selected Slot.', addedBreaks: [], newlyEmpty: [] };
    const preview = await value('rotaPreviewExplanation', {
      ...request(f.state), target, token: prepared.token, explanation,
    });
    expect(preview.accepted).toBe(true);
    expect(preview.newlyEmpty).toEqual([
      { date: otherDate, slotId: 'day', slotName: 'Day', missing: 1, additionalMissing: 1 },
      { date: partialDate, slotId: 'day', slotName: 'Day', missing: 2, additionalMissing: 1 },
    ]);
    expect(f.state).toEqual(original);
  });

  it('preserves an impossible explanation reason without offering changes or saving', async () => {
    const f = fixture();
    const target = { date: DATE, slotId: 'day' };
    const prepared = await value('rotaPrepareExplanation', { ...request(f.state), target });
    const preview = await value('rotaPreviewExplanation', {
      ...request(f.state), target, token: prepared.token,
      explanation: { ...target, possible: false, message: 'No eligible Doctor is available.',
        addedBreaks: [], newlyEmpty: [] },
    });
    expect(preview).toMatchObject({ accepted: false, refusal: { code: 'impossible' },
      message: 'No eligible Doctor is available.', changes: [], newlyEmpty: [] });
  });

  it('refuses impossible, wrong-target, incomplete, newly Hard and Published explanation proposals', async () => {
    const f = fixture();
    const target = { date: DATE, slotId: 'day' };
    const prepared = await value('rotaPrepareExplanation', { ...request(f.state), target });
    expect(prepared.ok).toBe(true);
    const explanation = { ...target, possible: true, calls: [call('dr-a', DATE)],
      message: 'Invented proposal', addedBreaks: [], newlyEmpty: [] };
    const payload = { ...request(f.state), target, token: prepared.token, explanation };
    for (const [replacement, code] of [
      [{ ...explanation, possible: false }, 'impossible'],
      [{ ...explanation, slotId: 'elsewhere' }, 'invalid-result'],
      [{ ...explanation, calls: [] }, 'not-filled'],
      [{ ...explanation, calls: [call('missing-doctor', DATE)] }, 'new-hard'],
    ] as const) {
      const result = await value('rotaCommitExplanation', { ...payload, explanation: replacement });
      expect(result.ok).toBe(false);
      expect(result.refusal.code).toBe(code);
      expect(result.state).toBeUndefined();
    }
    f.month.revisions.push({ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [], changes: [] });
    expect((await value('rotaPrepareExplanation', { ...request(f.state), target })).refusal.code).toBe('published');
  });

  it('commits an ordinary edit and restores one token-bound Undo snapshot', async () => {
    const old = call('dr-a', DATE, 'day', { callBackHours: 2, opaqueCallData: { keep: true } });
    const f = fixture({ draft: [old], pinned: [old], pendingKinds: { 'legacy|kind': 'cover' } });
    const action = { type: 'replace', cell: cell(DATE, 'day', 'dr-a'), doctorId: 'dr-b' };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(preview.accepted).toBe(true);
    const committed = await value('rotaCommitEdit', { ...request(f.state), action, token: preview.token });
    expect(committed.ok).toBe(true);
    const changed = committed.state.departments[0].months[MONTH];
    expect(changed.draft).toEqual([{ doctorId: 'dr-b', date: DATE, slotId: 'day', opaqueCallData: { keep: true } }]);
    expect(changed.pinned).toEqual(changed.draft);
    expect(committed.snapshot).toMatchObject({ departmentId: 'dept-invented', month: MONTH, expectedToken: expect.any(String) });
    const restored = await value('rotaRestoreSnapshot', {
      ...request(committed.state),
      snapshot: committed.snapshot,
    });
    expect(restored.ok).toBe(true);
    expect(restored.state.departments[0].months[MONTH]).toMatchObject({
      draft: [old],
      pinned: [old],
      pendingKinds: { 'legacy|kind': 'cover' },
      monthMetadata: { keep: true },
    });
  });

  it('preserves peer cover transitions when adding to a published team cell', async () => {
    const first = call('dr-a', DATE);
    const second = call('dr-b', DATE);
    const peerTransition = transitionKey({ date: DATE, slotId: 'day', from: 'dr-a', to: 'dr-b' });
    const f = fixture({
      count: 3,
      draft: [first, second],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [first, second], changes: [] }],
      pendingKinds: { [peerTransition]: 'cover' },
    });
    const before = structuredClone(f.state);
    const action = { type: 'add', cell: cell(DATE), doctorId: 'dr-c' };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(preview.accepted).toBe(true);
    const committed = await value('rotaCommitEdit', { ...request(f.state), action, token: preview.token });
    expect(committed.ok).toBe(true);
    expect(committed.state.departments[0].months[MONTH].pendingKinds).toEqual({
      [peerTransition]: 'cover',
      [transitionKey({ date: DATE, slotId: 'day', to: 'dr-c' })]: 'cover',
    });
    expect(f.state).toEqual(before);
  });

  it('removes and undoes an excess Call on a Slot that no longer runs', async () => {
    const holder = call('dr-a', DATE);
    const offDaySlot = { ...fSlot(), weekdays: [1, 2, 4, 5, 6] as Slot['weekdays'] };
    const f = fixture({ slots: [offDaySlot], draft: [holder], pinned: [holder] });
    const view = await value('rotaView', request(f.state));
    expect(view.slots[0].cells.find((item: { date: string }) => item.date === DATE)).toMatchObject({
      required: 0,
      holders: [expect.objectContaining({ doctorId: 'dr-a', pinned: true })],
    });
    const action = { type: 'remove-one', cell: cell(DATE, 'day', 'dr-a') };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(preview.accepted).toBe(true);
    const committed = await value('rotaCommitEdit', { ...request(f.state), action, token: preview.token });
    expect(committed.ok).toBe(true);
    expect(committed.state.departments[0].months[MONTH].draft).toEqual([]);
    expect(committed.state.departments[0].months[MONTH].pinned).toEqual([]);
    const restored = await value('rotaRestoreSnapshot', {
      ...request(committed.state),
      snapshot: committed.snapshot,
    });
    expect(restored.ok).toBe(true);
    expect(restored.state.departments[0].months[MONTH].draft).toEqual([holder]);
    expect(restored.state.departments[0].months[MONTH].pinned).toEqual([holder]);
  });

  it('refuses malformed action discriminators explicitly', async () => {
    const f = fixture();
    const malformed = { type: 'not-a-rota-action', cell: cell(DATE), doctorId: 'dr-b' };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action: malformed });
    expect(preview.accepted).toBe(false);
    expect(preview.refusal.code).toBe('invalid-action');
    const committed = await value('rotaCommitEdit', { ...request(f.state), action: malformed, token: preview.token });
    expect(committed.ok).toBe(false);
    expect(committed.refusal.code).toBe('invalid-action');
  });

  it('discards only a published working copy and preserves revision history', async () => {
    const official = call('dr-a', DATE);
    const revision = { number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [official], changes: [] };
    const working = call('dr-b', DATE);
    const f = fixture({ draft: [working], pinned: [working], revisions: [revision], pendingKinds: { [`${DATE}|day`]: 'cover' } });
    const discarded = await value('rotaDiscardChanges', request(f.state));
    expect(discarded.ok).toBe(true);
    expect(discarded.state.departments[0].months[MONTH]).toMatchObject({
      draft: [official],
      pinned: [],
      revisions: [revision],
    });
    expect(discarded.state.departments[0].months[MONTH]).not.toHaveProperty('pendingKinds');
    expect(discarded.state.departments[0].recordMetadata).toEqual({ keep: true });
    expect((await value('rotaDiscardChanges', request(fixture().state))).refusal.code).toBe('unpublished');
  });

  it.each([
    ['Call metadata', (state: AppState) => {
      const target = state.departments[0]!.months[MONTH]!.draft[0] as Call & { opaqueCallData: unknown };
      target.opaqueCallData = { version: 2 };
    }],
    ['Slot count', (state: AppState) => {
      (state.departments[0]!.department.slots[0]!.count as { weekday: number }).weekday = 2;
    }],
    ['month input', (state: AppState) => { state.departments[0]!.leaves.push({ id: 'leave', doctorId: 'dr-c', from: DATE, to: DATE, type: 'annual' }); }],
    ['Pin content', (state: AppState) => {
      const target = state.departments[0]!.months[MONTH]!.pinned[0] as Call & { pinMetadata: string };
      target.pinMetadata = 'changed';
    }],
    ['Revision content', (state: AppState) => {
      state.departments[0]!.months[MONTH]!.revisions[0]!.note = 'changed';
    }],
  ])('rejects a stale preview after %s changes', async (_label, mutate) => {
    const old = call('dr-a', DATE, 'day', { opaqueCallData: { version: 1 } });
    const revision = { number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [old], changes: [] };
    const f = fixture({ draft: [old], pinned: [old], revisions: [revision] });
    const action = { type: 'replace', cell: cell(DATE, 'day', 'dr-a'), doctorId: 'dr-b' };
    const tokenized = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(tokenized.token).toEqual(expect.any(String));
    const changed = structuredClone(f.state);
    mutate(changed);
    const refusal = await value('rotaCommitEdit', {
      ...request(changed),
      action,
      token: tokenized.token,
    });
    expect(refusal.ok).toBe(false);
    expect(refusal.refusal.code).toBe('stale');
    expect(refusal.state).toBeUndefined();
    expect(changed.departments[0]!.months[MONTH]!.draft[0]!.doctorId).toBe('dr-a');
  });

  it('swaps the selected team holders only and retains peer Pins', async () => {
    const a = call('dr-a', '2026-04-01');
    const peerA = call('dr-c', '2026-04-01');
    const b = call('dr-b', '2026-04-02');
    const peerB = call('dr-d', '2026-04-02');
    const f = fixture({ count: 2, draft: [a, peerA, b, peerB], pinned: [peerA, peerB] });
    const action = {
      type: 'swap',
      a: cell('2026-04-01', 'day', 'dr-a'),
      b: cell('2026-04-02', 'day', 'dr-b'),
    };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    const committed = await value('rotaCommitEdit', { ...request(f.state), action, token: preview.token });
    expect(committed.ok).toBe(true);
    const next = committed.state.departments[0].months[MONTH];
    expect(next.draft.map((item: Call) => item.doctorId)).toEqual(['dr-b', 'dr-c', 'dr-a', 'dr-d']);
    expect(next.pinned.map((item: Call) => item.doctorId)).toEqual(['dr-c', 'dr-d', 'dr-b', 'dr-a']);
  });

  it('does not accept client-injected Calls as a commit proposal', async () => {
    const f = fixture({ draft: [call('dr-a', DATE)] });
    const action = { type: 'replace', cell: cell(DATE, 'day', 'dr-a'), doctorId: 'dr-b' };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    const injected = call('dr-d', DATE, 'day', { injected: true });
    const committed = await value('rotaCommitEdit', {
      ...request(f.state),
      action,
      token: preview.token,
      proposedCalls: [injected],
      previewSucceeded: true,
    });
    expect(committed.ok).toBe(true);
    expect(committed.state.departments[0].months[MONTH].draft).toEqual([call('dr-b', DATE)]);
    expect(committed.state.departments[0].months[MONTH].draft).not.toContainEqual(injected);
  });

  it('rejects a newly introduced Hard break and leaves the full state unchanged', async () => {
    const first = call('dr-a', DATE, 'day');
    const secondSlot = { id: 'night', name: 'Night', gradeIds: ['grade-invented'], hours: { weekday: { start: '18:00', hours: 8 } } } as Slot;
    const f = fixture({ slots: [fSlot(), secondSlot], draft: [first] });
    const action = { type: 'add', cell: cell(DATE, 'night'), doctorId: 'dr-a' };
    const before = structuredClone(f.state);
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    expect(preview.accepted).toBe(false);
    expect(preview.refusal.code).toBe('new-hard');
    const committed = await value('rotaCommitEdit', { ...request(f.state), action, token: preview.token });
    expect(committed.ok).toBe(false);
    expect(committed.refusal.code).toBe('new-hard');
    expect(committed.state).toBeUndefined();
    expect(f.state).toEqual(before);
  });

  it('preserves full state metadata and reports partial shortage places separately from affected cells', async () => {
    const only = call('dr-a', DATE, 'day', { opaqueCallData: { preserve: [1, 2] } });
    const f = fixture({ count: 3, draft: [only], pinned: [only] });
    const view = await value('rotaView', request(f.state));
    expect(view.capacity.affectedCells).toBe(30);
    expect(view.capacity.missingPlaces).toBeGreaterThan(view.capacity.affectedCells);

    const action = { type: 'replace', cell: cell(DATE, 'day', 'dr-a'), doctorId: 'dr-b' };
    const preview = await value('rotaPreviewEdit', { ...request(f.state), action });
    const committed = await value('rotaCommitEdit', { ...request(f.state), action, token: preview.token });
    expect(committed.ok).toBe(true);
    expect(committed.state.documentMetadata).toEqual({ keep: true });
    expect(committed.state.departments[0].recordMetadata).toEqual({ keep: true });
    expect(committed.state.departments[0].months[MONTH].monthMetadata).toEqual({ keep: true });
    expect(committed.state.departments[0].months[MONTH].draft[0].opaqueCallData).toEqual({ preserve: [1, 2] });
  });
});

function fSlot(): Slot {
  return {
    id: 'day',
    name: 'Day',
    gradeIds: ['grade-invented'],
    count: { weekday: 1, weekend: 1 },
    hours: { weekday: { start: '08:00', hours: 8 } },
  };
}

describe('native generation preparation and commit', () => {
  const now = '2026-04-15T10:00:00.000Z';
  const generation = { mode: 'full', seed: 7 } as const;
  const result: GenerateResult = {
    status: 'optimal', calls: [call('dr-b', DATE)], breaks: [], empty: [], fairness: [],
    strictCost: 0, softCost: 0, stages: [], warnings: [],
  };

  it.each(['full', 'partial'] as const)('matches shared %s preparation and commit without mutating source state', async mode => {
    const before = transitionKey({ date: '2026-04-01', slotId: 'day', from: 'dr-a', to: 'dr-b' });
    const after = transitionKey({ date: '2026-04-03', slotId: 'day', from: 'dr-a', to: 'dr-b' });
    const f = fixture({
      draft: [call('dr-a', DATE, 'day', { metadata: { keep: true } })],
      pinned: [call('dr-a', DATE)], pendingKinds: { [before]: 'swap', [after]: 'cover' },
    });
    const source = structuredClone(f.state);
    const from = mode === 'partial' ? '2026-04-02' : undefined;
    const options = { stageTimeLimitSeconds: 20, softGap: 0.001 };
    const args = { input: monthInput(f.record, MONTH), draft: f.month.draft, pinned: f.month.pinned,
      revisions: 0, seed: 7, from, options };
    const shared = prepareGeneration(args);
    const prepared = await value('rotaPrepareGeneration', { ...request(f.state), generation: { mode, seed: 7, from, options } });
    expect(prepared.ok).toBe(true);
    expect(prepared.input).toEqual({ ...shared.input, followingMonth: { month: '2026-05', calls: [], published: false } });
    expect(prepared.budgetMilliseconds).toBe(90_000);
    expect(prepared.snapshot.editor).toEqual({ draft: f.month.draft, pinned: f.month.pinned, kinds: f.month.pendingKinds });
    const committed = await value('rotaCommitGeneration', { ...request(f.state), preparation: prepared.preparation, result, now });
    const expected = commitGeneration({ record: f.record, month: MONTH, plan: shared, result, now,
      currentInputFingerprint: inputFingerprint(args.input) });
    expect(expected.outcome).toBe('applied');
    if (expected.outcome !== 'applied') throw new Error('Expected shared commit to apply');
    const expectedState = structuredClone(source);
    expectedState.departments[0]!.months[MONTH] = expected.month;
    expect(committed.ok).toBe(true);
    expect(committed.state).toEqual(expectedState);
    const restored = await value('rotaRestoreSnapshot', { ...request(committed.state), snapshot: committed.snapshot });
    expect(restored.ok).toBe(true);
    expect(restored.state.departments[0].months[MONTH]).toEqual({ ...f.month, lastGeneration: expected.month.lastGeneration });
    expect(f.state).toEqual(source);
  });

  it.each([
    { mode: 'partial', seed: 7 },
    { mode: 'partial', seed: 7, from: '2026-05-01' },
    { mode: 'partial', seed: 7, from: '2026-04-31' },
    { mode: 'full', seed: 7, from: DATE },
    { mode: 'unknown', seed: 7 },
    { mode: 'full', seed: 1.5 },
    { mode: 'full', seed: 7, options: { seed: 8 } },
    { mode: 'full', seed: 7, options: { stageTimeLimitSeconds: 0 } },
  ])('refuses malformed generation configuration %j without state output', async invalid => {
    const f = fixture();
    const prepared = await value('rotaPrepareGeneration', { ...request(f.state), generation: invalid });
    expect(prepared.ok).toBe(false);
    expect(prepared.state).toBeUndefined();
    expect(prepared.input).toBeUndefined();
  });

  it('allows only editable partial regeneration of a Published Rota', async () => {
    const official = call('dr-a', DATE);
    const f = fixture({ draft: [official], revisions: [{ number: 0, publishedAt: now, calls: [official], changes: [] }] });
    expect((await value('rotaPrepareGeneration', { ...request(f.state, false), generation })).refusal.code).toBe('read-only');
    expect((await value('rotaPrepareGeneration', { ...request(f.state), generation })).refusal.code).toBe('published');
    const prepared = await value('rotaPrepareGeneration', { ...request(f.state), generation: { mode: 'partial', seed: 7, from: DATE } });
    expect(prepared.ok).toBe(true);
    expect(prepared.input.keep).toEqual([official]);
    expect(prepared.input.regenerateFrom).toBe(DATE);
  });

  it('binds preparation to full Call content, input, Revision contents and seed', async () => {
    const f = fixture({ draft: [call('dr-a', DATE, 'day', { callBackHours: 2 })] });
    const prepared = await value('rotaPrepareGeneration', { ...request(f.state), generation });
    const changes = [
      (s: AppState) => { s.departments[0]!.months[MONTH]!.draft[0]!.callBackHours = 3; },
      (s: AppState) => { s.departments[0]!.department.slots[0]!.name = 'Changed'; },
      (s: AppState) => { s.departments[0]!.months[MONTH]!.pendingKinds = { [`${DATE}|day`]: 'swap' }; },
    ];
    for (const change of changes) {
      const changed = structuredClone(f.state);
      change(changed);
      const refused = await value('rotaCommitGeneration', { ...request(changed), preparation: prepared.preparation, result, now });
      expect(refused.refusal.code).toBe('stale');
      expect(refused.state).toBeUndefined();
    }
    const changedSeed = await value('rotaCommitGeneration', { ...request(f.state),
      preparation: { ...prepared.preparation, seed: 8 }, result, now });
    expect(changedSeed.refusal.code).toBe('stale');

    const official = call('dr-a', DATE);
    const published = fixture({ draft: [official], revisions: [{ number: 0, publishedAt: now, calls: [official], changes: [] }] });
    const partial = await value('rotaPrepareGeneration', { ...request(published.state),
      generation: { mode: 'partial', seed: 7, from: DATE } });
    published.month.revisions[0]!.note = 'Updated without changing Revision count';
    expect((await value('rotaCommitGeneration', { ...request(published.state),
      preparation: partial.preparation, result, now })).refusal.code).toBe('stale');
  });

  it('keeps cancelled, failed, wrong-context and removed-Department results unwritten', async () => {
    const f = fixture();
    const prepared = await value('rotaPrepareGeneration', { ...request(f.state), generation });
    const args = { ...request(f.state), preparation: prepared.preparation, result, now };
    for (const [extra, code] of [
      [{ cancelled: true }, 'cancelled'],
      [{ result: { ...result, status: 'failed' } }, 'failed'],
      [{ preparation: { ...prepared.preparation, month: '2026-05' } }, 'wrong-context'],
      [{ state: { ...f.state, departments: [] } }, 'not-shown'],
      [{ now: 'not-a-time' }, 'invalid-time'],
      [{ result: { ...result, calls: null } }, 'invalid-result'],
    ] as const) {
      const refused = await value('rotaCommitGeneration', { ...args, ...extra });
      expect(refused.refusal.code).toBe(code);
      expect(refused.state).toBeUndefined();
      expect(refused.snapshot).toBeUndefined();
    }
  });

  it('retains a time-limit status and preserves unrelated changes made while solving', async () => {
    const f = fixture();
    const prepared = await value('rotaPrepareGeneration', { ...request(f.state), generation });
    f.state.lastBackupAt = now;
    const committed = await value('rotaCommitGeneration', { ...request(f.state), preparation: prepared.preparation,
      result: { ...result, status: 'time-limit' }, now });
    expect(committed.ok).toBe(true);
    expect(committed.state.lastBackupAt).toBe(now);
    expect(committed.state.departments[0].months[MONTH].lastGeneration).toEqual({ at: now, seed: 7, status: 'time-limit', stages: [] });
  });
});

describe('all-seven legacy Department validation routes', () => {
  it('refuses Fairness validation when monthly Calls exist', () => {
    const official = call('dr-a', DATE);
    const state = legacyAllSeven(fixture({ count: 2, draft: [official] }).state);
    const original = structuredClone(state);
    expectWeekendError(captureError(() => runFairnessView({
      state, departmentId: 'dept-invented', month: MONTH,
    })), 'runFairnessView with monthly Calls');
    expect(state).toEqual(original);
  });

  it('returns empty Fairness rows without validating when no monthly Calls exist', () => {
    const state = legacyAllSeven(fixture().state);
    const original = structuredClone(state);
    const view = runFairnessView({ state, departmentId: 'dept-invented', month: MONTH });
    expect(view.value.rows).toEqual([]);
    expect(view.value.year).toEqual([]);
    expect(state).toEqual(original);
  });

  it('refuses eligible published Compare view, review and apply with current tokens', () => {
    const official = call('dr-a', DATE);
    const f = fixture({ count: 2, draft: [official], revisions: [
      { number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [official], changes: [] },
    ] });
    const state = legacyAllSeven(f.state);
    const original = structuredClone(state);
    const payload = { state, departmentId: 'dept-invented', month: MONTH };
    const prepared = runCompare('comparePrepare', payload).value as { ok: boolean; token: string };
    expect(prepared.ok).toBe(true);
    const result = { status: 'optimal', calls: [official] } as GenerateResult;

    expectWeekendError(captureError(() => runCompare('compareView', payload)), 'eligible compareView');
    expect(state).toEqual(original);
    expectWeekendError(captureError(() => runCompare('compareReview', {
      ...payload, token: prepared.token, result,
    })), 'compareReview with current token');
    expect(state).toEqual(original);
    expectWeekendError(captureError(() => runCompare('compareUseDraft', {
      ...payload, token: prepared.token, result,
    })), 'compareUseDraft with current token');
    expect(state).toEqual(original);
  });

  it('returns null Compare metrics without validating an ineligible Draft', () => {
    const official = call('dr-a', DATE);
    const state = legacyAllSeven(fixture({ count: 2, draft: [official] }).state);
    const original = structuredClone(state);
    const view = runCompare('compareView', { state, departmentId: 'dept-invented', month: MONTH });
    expect(view.value).toMatchObject({ eligible: false, metrics: null });
    expect(state).toEqual(original);
  });

  it('refuses dayOffUnfillable after constructing a matching pending request for validation', async () => {
    const dayOffRequest: DayOffRequestRecord = {
      id: 'request-invented', doctorId: 'dr-a', date: DATE, status: 'pending',
      createdAt: '2026-03-15T12:00:00Z',
    };
    const f = fixture({ count: 2, draft: [call('dr-a', DATE)] });
    f.record.dayOffRequests = [dayOffRequest];
    const state = legacyAllSeven(f.state);
    const original = structuredClone(state);
    expectWeekendError(await captureAsyncError(() => runInputs('dayOffUnfillable', {
      state, departmentId: 'dept-invented', month: MONTH, request: dayOffRequest,
    })), 'runInputs dayOffUnfillable');
    expect(state).toEqual(original);
  });

  it('refuses candidate, edit, publish and explanation validation routes with valid actions and current tokens', async () => {
    const f = fixture({ count: 2, draft: [call('dr-a', DATE)] });
    const state = legacyAllSeven(f.state);
    const original = structuredClone(state);
    const base = request(state);
    const view = await value('rotaView', base);
    const token = view.token as string;
    const action = { type: 'add' as const, cell: cell(DATE, 'day'), doctorId: 'dr-b' };
    const target = { date: DATE, slotId: 'day' };
    const prepared = await value('rotaPrepareExplanation', { ...base, target });
    expect(prepared.ok).toBe(true);
    expect(prepared.token).not.toBe(token);
    expect(prepared.token).toContain('"nextMonthBoundary"');
    const explanation: WhatWouldItTake = {
      ...target,
      possible: true,
      message: 'Invented proposal.',
      addedBreaks: [],
      newlyEmpty: [],
      calls: [call('dr-a', DATE), call('dr-b', DATE)],
    };
    const explanationRequest = { ...base, target, token: prepared.token, explanation };
    const routes: { kind: RotaKind; payload: unknown }[] = [
      { kind: 'rotaCandidates', payload: { ...base, token, action } },
      { kind: 'rotaPreviewEdit', payload: { ...base, token, action } },
      { kind: 'rotaCommitEdit', payload: { ...base, token: prepared.token, action } },
      { kind: 'rotaPreviewPublish', payload: { ...base, token } },
      { kind: 'rotaCommitPublish', payload: { ...base, token, now: '2026-04-15T12:00:00Z' } },
      { kind: 'rotaPreviewExplanation', payload: explanationRequest },
      { kind: 'rotaCommitExplanation', payload: explanationRequest },
    ];

    for (const route of routes) {
      expectWeekendError(captureError(() => runRota(route.kind, route.payload)), route.kind);
      expect(state).toEqual(original);
    }
  });
});
