// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { validateRota, type Call } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import { latestCalls, monthInput } from '../../state/selectors';
import type { AppState, DepartmentRecord } from '../../state/types';
import { runRota } from '../../../../../apple/core/rota';

const month = '2026-04';
const nextMonth = '2026-05';
const current: Call = { doctorId: 'invented-a', date: '2026-04-30', slotId: 'night' };
const future: Call = { ...current, date: '2026-05-01' };

function fixture() {
  const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
  record.department.id = 'boundary-audit';
  record.department.grades = [{ id: 'g', name: 'Invented grade', isResident: true }];
  record.department.doctors = [{ id: 'invented-a', name: 'Invented Doctor', gradeId: 'g', activeFrom: '2026-04-30', activeTo: '2026-05-31' }];
  record.department.slots = [{ id: 'night', name: 'Night', gradeIds: ['g'], count: { weekday: 1, weekend: 1 }, hours: { weekday: { start: '20:00', hours: 8 } } }];
  record.department.attachments = [];
  record.department.holidays = [];
  record.department.weekendDays = [0, 6];
  delete record.department.academicDay;
  for (const rule of Object.values(record.department.rules)) {
    if ('strength' in rule) rule.strength = 'off';
  }
  record.firstMonth = month;
  record.openingBalanceSkipped = true;
  record.history = [];
  record.months = {
    [month]: { month, draft: [], pinned: [], revisions: [] },
    [nextMonth]: { month: nextMonth, draft: [future], pinned: [], revisions: [] },
  };
  const state: AppState = { schemaVersion: 11, departments: [record], hospitals: [], activeDepartmentId: record.department.id, lastBackupAt: null };
  return { record, state };
}

function sessionOnlyFixture(absentNextMonth = false) {
  const { record, state } = fixture();
  record.department.doctors[0] = {
    ...record.department.doctors[0]!,
    activeFrom: '2026-04-30',
    activeTo: '2026-05-31',
    sessions: { orDates: ['2026-05-01'] },
  };
  record.department.sessionHours = { orDay: 12 };
  record.department.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 48 };
  record.months[month]!.draft = [];
  record.months[nextMonth] = { month: nextMonth, draft: [], pinned: [], revisions: [] };
  if (absentNextMonth) delete record.months[nextMonth];
  return { record, state };
}

function cycleBlockFixture(nextStatus: 'absent' | 'unpublished' | 'published-empty') {
  const { record, state } = fixture();
  for (const rule of Object.values(record.department.rules)) {
    if ('strength' in rule) rule.strength = 'off';
  }
  record.department.rules.cycleBlock = { strength: 'hard', weight: 1 };
  record.department.slots[0]!.cycle = { anchorDate: '2026-04-30', onDays: 2, offDays: 2 };
  record.months[month] = { month, draft: [], pinned: [], revisions: [] };
  if (nextStatus === 'absent') delete record.months[nextMonth];
  else record.months[nextMonth] = {
    month: nextMonth,
    draft: [],
    pinned: [],
    revisions: nextStatus === 'published-empty' ? [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [], changes: [] }] : [],
  };
  return { record, state };
}

function nextHard(record: DepartmentRecord) {
  return validateRota({ ...monthInput(record, nextMonth), calls: latestCalls(record.months[nextMonth]) }).breaks.filter(b => b.strength === 'hard');
}

describe('manual-edit immediate next-month Hard boundaries', () => {
  it.each([
    ['an absent May record', 'absent', true],
    ['an empty unpublished May Draft', 'unpublished', true],
    ['an authoritative Published EMPTY May Revision', 'published-empty', false],
  ] as const)('treats a cross-month Hard Cycle Block correctly for %s', async (_description, nextStatus, unplanned) => {
    const { state } = cycleBlockFixture(nextStatus);
    const before = structuredClone(state);
    const request = {
      state,
      departmentId: 'boundary-audit',
      month,
      editing: true,
      today: '2026-04-01',
      action: { type: 'add', cell: { date: current.date, slotId: current.slotId }, doctorId: current.doctorId },
    };

    const preview = (await runRota('rotaPreviewEdit', request)).value as any;
    const commit = (await runRota('rotaCommitEdit', { ...request, token: preview.token })).value as any;

    if (unplanned) {
      expect(preview.accepted).toBe(true);
      expect(commit.ok).toBe(true);
      expect(commit.state.departments[0]!.months[month]!.draft).toContainEqual(current);
      expect(state).toEqual(before);
    } else {
      expect(preview.accepted).toBe(false);
      expect(preview.refusal?.message).toContain('Cycle Block');
      expect(commit.ok).toBe(false);
      expect(state).toEqual(before);
    }
    if (nextStatus === 'absent') expect(state.departments[0]!.months[nextMonth]).toBeUndefined();
  });

  it('invalidates a manual proposal when an empty next-month Draft is Published', async () => {
    const { record, state } = cycleBlockFixture('unpublished');
    const request = {
      state,
      departmentId: 'boundary-audit',
      month,
      editing: true,
      today: '2026-04-01',
      action: { type: 'add', cell: { date: current.date, slotId: current.slotId }, doctorId: current.doctorId },
    };
    const preview = (await runRota('rotaPreviewEdit', request)).value as any;
    expect(preview.accepted).toBe(true);
    record.months[nextMonth]!.revisions = [{
      number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [], changes: [],
    }];
    const beforeCommit = structuredClone(state);

    const commit = (await runRota('rotaCommitEdit', { ...request, token: preview.token })).value as any;

    expect(commit.ok).toBe(false);
    expect(commit.refusal?.code).toBe('stale');
    expect(state).toEqual(beforeCommit);
  });

  it.each([
    ['weeklyHours', { strength: 'hard', weight: 1, maxAverage: 8, windowDays: 7 }],
    ['rollingHours', { strength: 'hard', weight: 1, max: 8, windowHours: 48 }],
    ['maxConsecutiveNights', { strength: 'hard', weight: 1, max: 1 }],
    ['maxConsecutiveDays', { strength: 'hard', weight: 1, max: 1 }],
    ['maxConsecutiveLongShifts', { strength: 'hard', weight: 1, max: 1, longShiftHours: 6 }],
    ['callGap', { strength: 'hard', weight: 1, minDays: 2 }],
    ['dayOffPer7', { strength: 'hard', weight: 1, mode: 'each-7' }],
  ] as const)('refuses adding a Call that introduces next-month Hard %s', async (id, setting) => {
    const { record, state } = fixture();
    Object.assign(record.department.rules, { [id]: setting });
    if (id === 'dayOffPer7') record.months[nextMonth]!.draft = [future, { ...future, date: '2026-05-03' }, { ...future, date: '2026-05-05' }];
    expect(nextHard(record)).toEqual([]);
    expect(validateRota({ ...monthInput(record, month), calls: [current] }).breaks.filter(b => b.strength === 'hard')).toEqual([]);
    const saved = structuredClone(state);
    const request = { state, departmentId: 'boundary-audit', month, editing: true, today: '2026-04-01', action: { type: 'add', cell: { date: current.date, slotId: current.slotId }, doctorId: current.doctorId } };
    const preview = (await runRota('rotaPreviewEdit', request)).value as any;
    const commit = (await runRota('rotaCommitEdit', { ...request, token: preview.token })).value as any;
    expect(state).toEqual(saved);
    expect(preview.accepted).toBe(false);
    expect(commit.ok).toBe(false);
    expect(preview.refusal?.code).toBe('new-hard');
    expect(commit.refusal?.code).toBe('new-hard');
  });

  it.each([
    ['an empty May record', false],
    ['an absent May record', true],
  ])('refuses a manual edit against May Session-only Hard hours with %s', async (_description, absentNextMonth) => {
    const { record, state } = sessionOnlyFixture(absentNextMonth);
    const mayInput = monthInput(record, nextMonth);
    const independent = validateRota({
      ...mayInput,
      history: [...(mayInput.history ?? []), current],
      calls: [],
      allHardWindows: true,
    }).breaks.find(b => b.ruleId === 'rollingHours' && b.strength === 'hard');
    expect(independent?.message).toContain('20 h');
    expect(validateRota({ ...monthInput(record, month), calls: [current] }).breaks.filter(b => b.strength === 'hard')).toEqual([]);
    expect(nextHard(record)).toEqual([]);

    const saved = structuredClone(state);
    const request = {
      state, departmentId: 'boundary-audit', month, editing: true, today: '2026-04-01',
      action: { type: 'add', cell: { date: current.date, slotId: current.slotId }, doctorId: current.doctorId },
    };
    const preview = (await runRota('rotaPreviewEdit', request)).value as any;
    const commit = (await runRota('rotaCommitEdit', { ...request, token: preview.token })).value as any;

    expect(preview.accepted).toBe(false);
    expect(preview.refusal?.code).toBe('new-hard');
    expect(preview.refusal?.message).toContain(independent!.message);
    expect(commit.ok).toBe(false);
    expect(commit.refusal?.code).toBe('new-hard');
    expect(state).toEqual(saved);
    if (absentNextMonth) expect(record.months[nextMonth]).toBeUndefined();
  });
});
