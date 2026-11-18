// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { generate, validateRota, type Call, type RuleSettings } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import { latestCalls, monthInput } from '../../state/selectors';
import type { AppState, DepartmentRecord } from '../../state/types';
import { prepareGeneration, commitGeneration, generationInput, inputFingerprint } from './generation';
import { runRota, type ROTA_KINDS } from '../../../../../apple/core/rota';

const month = '2026-04';
const nextMonth = '2026-05';
const now = '2026-04-01T10:00:00.000Z';
const aprilCall: Call = { date: '2026-04-30', slotId: 'night', doctorId: 'invented-a' };
const mayCall: Call = { ...aprilCall, date: '2026-05-01' };
const mayWorkingCopy: Call = { ...mayCall, date: '2026-05-10' };
const lateMayCalls: Call[] = [20, 21, 22].map(day => ({ ...mayCall, date: `2026-05-${day}` }));
const mayWeekendCalls: Call[] = [
  { ...mayCall, date: '2026-05-02' },
  { ...mayCall, date: '2026-05-09' },
];

function fixture() {
  const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
  record.department.id = 'boundary-probe';
  record.department.grades = [{ id: 'g', name: 'Invented grade', isResident: true }];
  record.department.doctors = [{ id: 'invented-a', name: 'Invented Doctor', gradeId: 'g', activeFrom: '2026-04-30', activeTo: '2026-05-31' }];
  record.department.slots = [{ id: 'night', name: 'Night', gradeIds: ['g'], count: { weekday: 1, weekend: 1 }, hours: { weekday: { start: '20:00', hours: 8 } } }];
  record.department.attachments = [];
  record.department.holidays = [];
  record.department.weekendDays = [0, 6];
  delete record.department.academicDay;
  for (const rule of Object.values(record.department.rules)) rule.strength = 'off';
  record.department.rules.minRest = { strength: 'hard', weight: 1, hours: 24 };
  record.department.rules.postCallOff = { strength: 'hard', weight: 1 };
  record.firstMonth = month;
  record.openingBalanceSkipped = true;
  record.months = {
    [month]: { month, draft: [], pinned: [], revisions: [] },
    [nextMonth]: { month: nextMonth, draft: [mayWorkingCopy], pinned: [], revisions: [{ number: 0, publishedAt: now, calls: [mayCall], changes: [] }] },
  };
  const state: AppState = { schemaVersion: 11, departments: [record], hospitals: [], activeDepartmentId: record.department.id, lastBackupAt: null };
  return { state, record };
}

function weeklyBoundaryFixture() {
  const { state, record } = fixture();
  for (const rule of Object.values(record.department.rules)) rule.strength = 'off';
  record.department.rules.weeklyHours = { strength: 'hard', weight: 1, maxAverage: 8, windowDays: 7 };
  record.months[nextMonth]!.draft = [mayCall, ...lateMayCalls];
  record.months[nextMonth]!.revisions = [{ number: 0, publishedAt: now, calls: [mayCall, ...lateMayCalls], changes: [] }];
  return { state, record };
}

function weekendBoundaryFixture() {
  const { state, record } = fixture();
  for (const rule of Object.values(record.department.rules)) rule.strength = 'off';
  record.department.rules.maxWeekendsPerMonth = { strength: 'hard', weight: 1, default: 1 };
  record.months[nextMonth]!.draft = mayWeekendCalls;
  record.months[nextMonth]!.revisions = [{ number: 0, publishedAt: now, calls: mayWeekendCalls, changes: [] }];
  return { state, record };
}

function cycleBlockBoundaryFixture(nextStatus: 'absent' | 'unpublished' | 'published-empty') {
  const { state, record } = fixture();
  for (const rule of Object.values(record.department.rules)) rule.strength = 'off';
  record.department.rules.cycleBlock = { strength: 'hard', weight: 1 };
  record.department.slots[0] = {
    ...record.department.slots[0]!,
    cycle: { anchorDate: '2026-04-30', onDays: 2, offDays: 2 },
  };
  record.months[month] = { month, draft: [aprilCall], pinned: [aprilCall], revisions: [] };
  if (nextStatus === 'absent') delete record.months[nextMonth];
  else record.months[nextMonth] = {
    month: nextMonth,
    draft: [],
    pinned: [],
    revisions: nextStatus === 'published-empty' ? [{ number: 0, publishedAt: now, calls: [], changes: [] }] : [],
  };
  return { state, record };
}

function sessionBoundaryFixture(sessions = ['2026-05-01'], absentNextMonth = false) {
  const { state, record } = fixture();
  for (const rule of Object.values(record.department.rules)) rule.strength = 'off';
  record.department.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 48 };
  record.department.sessionHours = { orDay: 12 };
  record.department.doctors[0] = { ...record.department.doctors[0]!, sessions: { orDates: sessions } };
  record.months[nextMonth] = { month: nextMonth, draft: [], pinned: [], revisions: [] };
  if (absentNextMonth) delete record.months[nextMonth];
  return { state, record };
}

function hardInMay(record: DepartmentRecord, allHardWindows = false) {
  return validateRota({
    ...monthInput(record, nextMonth),
    calls: latestCalls(record.months[nextMonth]),
    allHardWindows,
  }).breaks.filter(b => b.strength === 'hard');
}

async function value(kind: (typeof ROTA_KINDS)[number], state: AppState, extra: Record<string, unknown> = {}) {
  return (await runRota(kind, { state, departmentId: 'boundary-probe', month, editing: true, today: '2026-04-01', ...extra })).value as Record<string, any>;
}

function planFor(record: DepartmentRecord, from?: '2026-04-30') {
  const current = record.months[month]!;
  return prepareGeneration({ input: generationInput(record, month), draft: current.draft, pinned: current.pinned,
    revisions: 0, seed: 7, from, options: { stageTimeLimitSeconds: 3 } });
}

describe('Generate respects authoritative following-month Calls', () => {
  it('fingerprints publication of an empty following-month Revision', () => {
    const { record } = cycleBlockBoundaryFixture('unpublished');
    const unpublished = generationInput(record, month);
    const fingerprint = inputFingerprint(unpublished);
    record.months[nextMonth]!.revisions = [{ number: 0, publishedAt: now, calls: [], changes: [] }];

    const published = generationInput(record, month);

    expect(unpublished.followingMonth?.published).toBe(false);
    expect(published.followingMonth?.published).toBe(true);
    expect(inputFingerprint(published)).not.toBe(fingerprint);
  });

  it.each([
    ['an absent May record', 'absent', true],
    ['an empty unpublished May Draft', 'unpublished', true],
    ['an authoritative Published EMPTY May Revision', 'published-empty', false],
  ] as const)('treats the cross-month Hard Cycle Block correctly for %s', async (_description, nextStatus, unplanned) => {
    const { state, record } = cycleBlockBoundaryFixture(nextStatus);
    const before = structuredClone(state);

    const result = await generate(planFor(record).input);

    if (unplanned) {
      expect(result.status).not.toBe('failed');
      expect(result.calls).toContainEqual(aprilCall);
      expect(result.followingMonthRefusal).toBeUndefined();
    } else {
      expect(result.status).toBe('failed');
      expect(result.followingMonthRefusal?.breaks.some(b => b.ruleId === 'cycleBlock')).toBe(true);
    }
    expect(state).toEqual(before);
  });

  it('covers a weekday despite pre-existing Hard weekend excess in May', async () => {
    const { record } = weekendBoundaryFixture();
    const before = hardInMay(record);
    expect(before.some(b => b.ruleId === 'maxWeekendsPerMonth')).toBe(true);

    const result = await generate(planFor(record).input);

    expect(result.status).not.toBe('failed');
    expect(result.calls).toContainEqual(aprilCall);
    const after = hardInMay({
      ...record,
      months: { ...record.months, [month]: { ...record.months[month]!, draft: result.calls } },
    });
    expect(after).toEqual(before);
  });

  it.each([
    ['an empty May record', false],
    ['an absent May record', true],
  ])('leaves a Session-only May rolling-hours place missing on both commit paths when May has %s', async (_description, absentNextMonth) => {
    const { state, record } = sessionBoundaryFixture(undefined, absentNextMonth);
    const mayInput = monthInput(record, nextMonth);
    const independent = validateRota({
      ...mayInput,
      history: [...(mayInput.history ?? []), aprilCall],
      calls: [],
      allHardWindows: true,
    }).breaks.find(b => b.ruleId === 'rollingHours' && b.strength === 'hard');
    expect(independent?.message).toContain('20 h');
    expect(validateRota({ ...monthInput(record, month), calls: [aprilCall] }).breaks.filter(b => b.strength === 'hard')).toEqual([]);
    expect(hardInMay(record, true).filter(b => b.ruleId === 'rollingHours')).toEqual([]);
    const saved = structuredClone(state);
    const plan = planFor(record);
    const prepared = await value('rotaPrepareGeneration', state, {
      generation: { mode: 'full', seed: 7, options: { stageTimeLimitSeconds: 3 } },
    });
    expect(prepared.input).toEqual(plan.input);
    const result = await generate(prepared.input);

    expect(result.status).not.toBe('failed');
    expect(result.calls).not.toContainEqual(aprilCall);
    expect(result.empty).toContainEqual(expect.objectContaining({ date: aprilCall.date, slotId: aprilCall.slotId }));
    expect(plan.input.followingMonth).toEqual({ month: nextMonth, calls: [], published: false });

    const afterRecord = {
      ...record,
      months: { ...record.months, [month]: { ...record.months[month]!, draft: result.calls } },
    };
    expect(hardInMay(afterRecord, true)).toEqual(hardInMay(record, true));
    const native = await value('rotaCommitGeneration', state, { preparation: prepared.preparation, result, now });
    const web = commitGeneration({
      record, month, plan, result, now,
      currentInputFingerprint: inputFingerprint(generationInput(record, month)),
    });
    expect(native.ok).toBe(true);
    expect(web.outcome).toBe('applied');
    expect(native.state.departments[0]!.months[month]!.draft).not.toContainEqual(aprilCall);
    expect(native.state.departments[0]!.months[nextMonth]).toEqual(saved.departments[0]!.months[nextMonth]);
    if (absentNextMonth) expect(native.state.departments[0]!.months[nextMonth]).toBeUndefined();
    expect(state).toEqual(saved);
  });

  it('keeps April 30 assignable when the only May rolling-hours overload is unrelated Session-only duty', async () => {
    const { record } = sessionBoundaryFixture(['2026-05-20', '2026-05-21']);
    const before = hardInMay(record, true);
    expect(before.some(b => b.ruleId === 'rollingHours')).toBe(true);

    const result = await generate(planFor(record).input);

    expect(result.status).not.toBe('failed');
    expect(result.calls).toContainEqual(aprilCall);
    const after = hardInMay({
      ...record,
      months: { ...record.months, [month]: { ...record.months[month]!, draft: result.calls } },
    }, true);
    expect(after).toEqual(before);
  });

  it.each(['pinned', 'kept'] as const)('refuses a %s Session-only May rolling-hours conflict before mutation with no May Calls', async kind => {
    const { state, record } = sessionBoundaryFixture();
    const call = kind === 'pinned' ? aprilCall : { ...aprilCall, date: '2026-04-29' as const };
    if (kind === 'kept') {
      record.department.doctors[0]!.activeFrom = '2026-04-29';
      record.department.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 72 };
    }
    record.months[month]!.draft = [call];
    record.months[month]!.pinned = kind === 'pinned' ? [call] : [];
    const saved = structuredClone(state);
    const from = kind === 'kept' ? '2026-04-30' : undefined;
    const plan = planFor(record, from);
    const generation = {
      mode: from ? 'partial' : 'full',
      seed: 7,
      ...(from ? { from } : {}),
      options: { stageTimeLimitSeconds: 3 },
    };
    const prepared = await value('rotaPrepareGeneration', state, { generation });
    const result = await generate(prepared.input);

    expect(result.status).toBe('failed');
    expect(result.stages).toEqual([]);
    expect(result.followingMonthRefusal?.breaks.some(b => b.ruleId === 'rollingHours')).toBe(true);
    expect(result.followingMonthRefusal?.currentCalls).toEqual([
      `Invented Doctor: Night [night] on ${kind === 'kept' ? 'Wed 29 Apr' : 'Thu 30 Apr'}`,
    ]);
    expect(result.followingMonthRefusal?.followingCalls).toEqual([]);
    expect(result.followingMonthRefusal?.message).toContain('No following-month Calls; existing Sessions count toward duty hours.');
    expect(result.followingMonthRefusal?.message).not.toContain('Following-month Calls: .');
    const native = await value('rotaCommitGeneration', state, { preparation: prepared.preparation, result, now });
    const web = commitGeneration({
      record, month, plan, result, now,
      currentInputFingerprint: inputFingerprint(generationInput(record, month)),
    });
    expect(native.ok).toBe(false);
    expect(web.outcome).toBe('failed');
    expect(state).toEqual(saved);
  });

  it('refuses a pinned Call that adds an early weekly overload masked by a later one', async () => {
    const { state, record } = weeklyBoundaryFixture();
    const before = hardInMay(record);
    expect(before).toHaveLength(1);
    record.months[month]!.draft = [aprilCall];
    record.months[month]!.pinned = [aprilCall];
    expect(hardInMay(record)).toEqual(before);
    const saved = structuredClone(state);

    const result = await generate(planFor(record).input);

    expect(result.status).toBe('failed');
    expect(result.stages).toEqual([]);
    expect(result.followingMonthRefusal?.breaks.some(b => b.ruleId === 'weeklyHours' && b.dates.includes('2026-04-30'))).toBe(true);
    expect(state).toEqual(saved);
  });

  it('leaves a new weekly overload place missing while preserving pre-existing May overloads', async () => {
    const { record } = weeklyBoundaryFixture();
    const before = hardInMay(record, true);

    const result = await generate(planFor(record).input);

    expect(result.status).not.toBe('failed');
    expect(result.calls).not.toContainEqual(aprilCall);
    expect(result.empty).toContainEqual(expect.objectContaining({ date: aprilCall.date, slotId: aprilCall.slotId }));
    const after = hardInMay({
      ...record,
      months: { ...record.months, [month]: { ...record.months[month]!, draft: result.calls } },
    }, true);
    expect(after).toEqual(before);
  });

  it('leaves the unsafe place missing on web and native core rather than committing Hard recovery breaks', async () => {
    const { state, record } = fixture();
    const saved = structuredClone(state);
    expect(hardInMay(record)).toEqual([]);
    const plan = planFor(record);
    const prepared = await value('rotaPrepareGeneration', state, { generation: { mode: 'full', seed: 7, options: { stageTimeLimitSeconds: 3 } } });
    expect(prepared.ok).toBe(true);
    expect(prepared.input).toEqual(plan.input);
    const result = await generate(prepared.input);
    expect(result.status).not.toBe('failed');
    expect(result.calls).not.toContainEqual(aprilCall);
    expect(result.empty).toContainEqual(expect.objectContaining({ date: aprilCall.date, slotId: aprilCall.slotId }));
    const native = await value('rotaCommitGeneration', state, { preparation: prepared.preparation, result, now });
    const web = commitGeneration({ record, month, plan, result, now, currentInputFingerprint: inputFingerprint(generationInput(record, month)) });
    expect(native.ok).toBe(true);
    expect(web.outcome).toBe('applied');
    if (web.outcome !== 'applied') throw new Error('Web did not apply generation');
    expect(hardInMay({ ...record, months: { ...record.months, [month]: web.month } })).toEqual([]);
    expect(hardInMay(native.state.departments[0])).toEqual([]);
    expect(native.state.departments[0].months[nextMonth]).toEqual(saved.departments[0]!.months[nextMonth]);
    expect(state).toEqual(saved);
  });

  it.each([
    ['weeklyHours', { strength: 'hard', weight: 1, maxAverage: 8, windowDays: 7 }],
    ['rollingHours', { strength: 'hard', weight: 1, max: 8, windowHours: 48 }],
    ['maxConsecutiveNights', { strength: 'hard', weight: 1, max: 1 }],
    ['maxConsecutiveDays', { strength: 'hard', weight: 1, max: 1 }],
    ['maxConsecutiveLongShifts', { strength: 'hard', weight: 1, max: 1, longShiftHours: 6 }],
    ['callGap', { strength: 'hard', weight: 1, minDays: 2 }],
  ] as const)('honours the broader Hard %s rule', async (id, setting) => {
    const { record } = fixture();
    for (const rule of Object.values(record.department.rules)) rule.strength = 'off';
    Object.assign(record.department.rules, { [id]: setting } as Partial<RuleSettings>);
    const result = await generate(planFor(record).input);
    expect(result.status).not.toBe('failed');
    expect(result.calls).not.toContainEqual(aprilCall);
    expect(hardInMay({ ...record, months: { ...record.months, [month]: { ...record.months[month]!, draft: result.calls } } })).toEqual([]);
  });

  it.each(['pinned', 'kept'] as const)('refuses a conflicting %s Call, names both sides, and leaves both months unchanged', async kind => {
    const { state, record } = fixture();
    const call = kind === 'pinned' ? aprilCall : { ...aprilCall, date: '2026-04-29' as const };
    record.months[month]!.draft = [call];
    record.months[month]!.pinned = kind === 'pinned' ? [call] : [];
    if (kind === 'kept') {
      record.department.doctors[0]!.activeFrom = '2026-04-29';
      record.department.rules.minRest.hours = 48;
    }
    const saved = structuredClone(state);
    const from = kind === 'kept' ? '2026-04-30' : undefined;
    const plan = planFor(record, from);
    const generation = { mode: from ? 'partial' : 'full', seed: 7, ...(from ? { from } : {}), options: { stageTimeLimitSeconds: 3 } };
    const prepared = await value('rotaPrepareGeneration', state, { generation });
    const result = await generate(prepared.input);
    expect(result.status).toBe('failed');
    expect(result.stages).toEqual([]);
    expect(result.followingMonthRefusal?.message).toContain(kind === 'kept' ? '29 Apr' : '30 Apr');
    expect(result.followingMonthRefusal?.message).toContain('1 May');
    expect(result.followingMonthRefusal?.message).toContain('Invented Doctor');
    expect(result.followingMonthRefusal?.message).toContain('Night');
    expect(result.followingMonthRefusal?.currentCalls).toEqual([
      `Invented Doctor: Night [night] on ${kind === 'kept' ? 'Wed 29 Apr' : 'Thu 30 Apr'}`,
    ]);
    expect(result.followingMonthRefusal?.followingCalls).toEqual(['Invented Doctor: Night [night] on Fri 1 May']);
    const native = await value('rotaCommitGeneration', state, { preparation: prepared.preparation, result, now });
    expect(native.ok).toBe(false);
    expect(native.refusal.message).toBe(result.followingMonthRefusal?.message);
    expect(commitGeneration({ record, month, plan, result, now, currentInputFingerprint: inputFingerprint(generationInput(record, month)) }).outcome).toBe('failed');
    expect(state).toEqual(saved);
  });

  it('invalidates an authoritative change but ignores a working-copy change behind a published next month', async () => {
    const { state, record } = fixture();
    const plan = planFor(record);
    const prepared = await value('rotaPrepareGeneration', state, { generation: { mode: 'full', seed: 7, options: { stageTimeLimitSeconds: 3 } } });
    const result = await generate(prepared.input);
    record.months[nextMonth]!.draft = [];
    expect(inputFingerprint(generationInput(record, month))).toBe(plan.base.inputFingerprint);
    expect((await value('rotaCommitGeneration', state, { preparation: prepared.preparation, result, now })).ok).toBe(true);
    record.months[nextMonth]!.revisions[0]!.calls = [];
    expect((await value('rotaCommitGeneration', state, { preparation: prepared.preparation, result, now })).refusal.code).toBe('stale');
    expect(commitGeneration({ record, month, plan, result, now, currentInputFingerprint: inputFingerprint(generationInput(record, month)) }).outcome).toBe('inputs-changed');
  });

  it('uses an unpublished next-month Draft and leaves unrelated pre-existing next-month breaks alone', async () => {
    const { record } = fixture();
    record.months[nextMonth]!.revisions = [];
    expect(planFor(record).input.followingMonth?.calls).toEqual([mayWorkingCopy]);
    record.months[nextMonth]!.draft = [{ ...mayCall, date: '2026-05-10' }, { ...mayCall, date: '2026-05-11' }];
    const before = hardInMay(record);
    expect(before.length).toBeGreaterThan(0);
    const result = await generate(planFor(record).input);
    expect(result.status).not.toBe('failed');
    expect(result.calls.length).toBeGreaterThan(0);
    expect(hardInMay({ ...record, months: { ...record.months, [month]: { ...record.months[month]!, draft: result.calls } } })).toEqual(before);
  });
});
