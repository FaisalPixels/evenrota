import type { Call, MonthKey, ValidateInput } from '@rota/engine';
import { isPublished, monthInput, latestCalls } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import { canonicalJson } from '../rota/editor';
import { shiftMonth } from '../inputs/months';
import { emptyMonth } from '../../state/factory';

export interface PublicationReviewInputs {
  fingerprint: string;
  current: ValidateInput;
  followingMonth?: {
    month: MonthKey;
    calls: Call[];
    published: boolean;
    input: ValidateInput;
  };
}

export function publicationReviewInputs(record: DepartmentRecord, month: MonthKey): PublicationReviewInputs {
  const monthRecord = record.months[month] ?? emptyMonth(month);
  const currentMonthInput = monthInput(record, month);
  const current: ValidateInput = { ...currentMonthInput, calls: monthRecord.draft };
  const nextMonth = shiftMonth(month, 1);
  const nextRecord = record.months[nextMonth];
  const nextCalls = latestCalls(nextRecord);
  const published = isPublished(nextRecord);
  const virtualRecord: DepartmentRecord = {
    ...record,
    months: {
      ...record.months,
      [month]: { ...monthRecord, draft: monthRecord.draft, revisions: [] },
    },
  };
  const followingMonth = {
    month: nextMonth,
    calls: nextCalls,
    published,
    input: {
      ...monthInput(virtualRecord, nextMonth),
      calls: nextCalls,
      allHardWindows: true,
      boundary: { unplanned: nextCalls.length === 0 && !published },
    },
  };

  const fingerprint = canonicalJson({
    departmentId: record.department.id,
    month,
    current: {
      input: currentMonthInput,
      draft: monthRecord.draft,
      pinned: monthRecord.pinned,
      revisions: monthRecord.revisions,
      revisionCount: monthRecord.revisions.length,
      pendingKinds: monthRecord.pendingKinds,
    },
    followingMonth: {
      month: followingMonth.month,
      calls: followingMonth.calls,
      published: followingMonth.published,
      input: followingMonth.input,
    },
  });

  return {
    fingerprint,
    current,
    followingMonth,
  };
}
