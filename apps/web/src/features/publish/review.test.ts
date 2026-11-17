import { describe, expect, it } from 'vitest';
import type { Call, MonthKey } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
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
    expect(publicationReviewInputs(emptyNextMonth, month).followingMonth).toBeUndefined();
  });
});
