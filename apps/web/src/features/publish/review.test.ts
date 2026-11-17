import { describe, expect, it } from 'vitest';
import { validateRota } from '@rota/engine';
import type { Call, MonthKey } from '@rota/engine';
import { emptyMonth, newDepartmentRecord } from '../../state/factory';
import { publicationReviewInputs } from './review';

describe('publication review inputs', () => {
  it('uses the current Draft and authoritative January Calls across a year boundary', () => {
    const month = '2026-12' as MonthKey;
    const nextMonth = '2027-01' as MonthKey;
    const currentDraft: Call = { doctorId: 'doctor-a', date: '2026-12-31', slotId: 'night' };
    const currentPublished: Call = { ...currentDraft, date: '2026-12-30' };
    const nextPublished: Call = { doctorId: 'doctor-a', date: '2027-01-01', slotId: 'night' };
    const nextWorkingCopy: Call = { ...nextPublished, date: '2027-01-02' };
    const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
    record.history = [];
    record.firstMonth = month;
    record.months = {
      [month]: {
        month, draft: [currentDraft], pinned: [],
        revisions: [{ number: 0, publishedAt: '2026-12-01T00:00:00Z', calls: [currentPublished], changes: [] }],
      },
      [nextMonth]: {
        month: nextMonth, draft: [nextWorkingCopy], pinned: [],
        revisions: [{ number: 0, publishedAt: '2027-01-01T00:00:00Z', calls: [nextPublished], changes: [] }],
      },
    };

    const review = publicationReviewInputs(record, month);
    expect(review.current.calls).toEqual([currentDraft]);
    expect(review.followingMonth?.month).toBe(nextMonth);
    expect(review.followingMonth?.calls).toEqual([nextPublished]);
    expect(review.followingMonth?.input.history).toContainEqual(currentDraft);
    expect(review.followingMonth?.input.history).not.toContainEqual(currentPublished);

    const changedWorkingCopy = structuredClone(record);
    changedWorkingCopy.months[nextMonth]!.draft = [{ ...nextWorkingCopy, date: '2027-01-03' }];
    expect(publicationReviewInputs(changedWorkingCopy, month).fingerprint).toBe(review.fingerprint);

    const changedAuthority = structuredClone(record);
    changedAuthority.months[nextMonth]!.revisions[0]!.calls = [{ ...nextPublished, date: '2027-01-03' }];
    expect(publicationReviewInputs(changedAuthority, month).fingerprint).not.toBe(review.fingerprint);

    const emptyNextMonth = structuredClone(record);
    emptyNextMonth.months[nextMonth]!.draft = [];
    emptyNextMonth.months[nextMonth]!.revisions[0]!.calls = [];
    expect(publicationReviewInputs(emptyNextMonth, month).followingMonth).toMatchObject({
      month: '2027-01',
      calls: [],
      input: { month: '2027-01', calls: [], allHardWindows: true },
    });
  });

  it.each([
    ['an empty May record', false],
    ['an absent May record', true],
  ])('builds a May review input for Session-only Hard hours when May has %s', (_description, absentNextMonth) => {
    const month = '2026-04' as MonthKey;
    const nextMonth = '2026-05' as MonthKey;
    const aprilCall: Call = { doctorId: 'invented-a', date: '2026-04-30', slotId: 'night' };
    const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
    record.department.id = 'publish-session-boundary';
    record.department.grades = [{ id: 'g', name: 'Invented grade', isResident: true }];
    record.department.doctors = [{
      id: 'invented-a', name: 'Invented Doctor', gradeId: 'g',
      activeFrom: '2026-04-30', activeTo: '2026-05-31', sessions: { orDates: ['2026-05-01'] },
    }];
    record.department.slots = [{
      id: 'night', name: 'Night', gradeIds: ['g'], count: { weekday: 1, weekend: 1 },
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
    record.firstMonth = month;
    record.openingBalanceSkipped = true;
    record.history = [];
    record.months = {
      [month]: { ...emptyMonth(month), draft: [aprilCall] },
      ...(absentNextMonth ? {} : { [nextMonth]: emptyMonth(nextMonth) }),
    };
    const before = structuredClone(record);

    const review = publicationReviewInputs(record, month);

    expect(review.current.calls).toEqual([aprilCall]);
    expect(review.followingMonth).toBeDefined();
    expect(review.followingMonth?.month).toBe(nextMonth);
    expect(review.followingMonth?.calls).toEqual([]);
    expect(review.followingMonth?.input.calls).toEqual([]);
    expect(review.followingMonth?.input.history).toContainEqual(aprilCall);
    const overload = validateRota({ ...review.followingMonth!.input, allHardWindows: true }).breaks
      .find(item => item.ruleId === 'rollingHours' && item.strength === 'hard');
    expect(overload?.message).toContain('20 h');
    expect(record).toEqual(before);
  });
});
