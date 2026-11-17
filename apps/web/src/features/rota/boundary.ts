import type { Call, MonthKey, RuleBreak, ValidateInput } from '@rota/engine';
import { isPublished, latestCalls, monthInput } from '../../state/selectors';
import { emptyMonth } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import { shiftMonth } from '../inputs/months';
import { ordinaryNewBreaks } from './editor';

export interface NextMonthBoundarySnapshot {
  month: MonthKey;
  calls: Call[];
  published: boolean;
  unplanned: boolean;
}

export interface NextMonthBoundaryInputs {
  snapshot: NextMonthBoundarySnapshot;
  before: ValidateInput;
  after: ValidateInput;
}

export function nextMonthBoundarySnapshot(record: DepartmentRecord, month: MonthKey): NextMonthBoundarySnapshot {
  const nextMonth = shiftMonth(month, 1);
  const nextRecord = record.months[nextMonth];
  const calls = latestCalls(nextRecord);
  const published = isPublished(nextRecord);
  return { month: nextMonth, calls, published, unplanned: calls.length === 0 && !published };
}

export function nextMonthBoundaryInputs(
  record: DepartmentRecord,
  month: MonthKey,
  beforeCalls: Call[],
  afterCalls: Call[],
): NextMonthBoundaryInputs {
  const snapshot = nextMonthBoundarySnapshot(record, month);

  const current = record.months[month] ?? emptyMonth(month);
  const inputFor = (calls: Call[]) => {
    const virtualCurrent = { ...current, draft: calls, revisions: [] };
    const virtualRecord = { ...record, months: { ...record.months, [month]: virtualCurrent } };
    return {
      ...monthInput(virtualRecord, snapshot.month),
      calls: snapshot.calls,
      allHardWindows: true,
      boundary: { unplanned: snapshot.unplanned },
    };
  };

  return {
    snapshot,
    before: inputFor(beforeCalls),
    after: inputFor(afterCalls),
  };
}

export function newNextMonthBoundaryHardBreaks(before: RuleBreak[], after: RuleBreak[]): RuleBreak[] {
  const boundaryRules = (items: RuleBreak[]) => items.filter(item => item.strength === 'hard');
  return ordinaryNewBreaks(boundaryRules(before), boundaryRules(after));
}
