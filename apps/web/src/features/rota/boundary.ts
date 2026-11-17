import type { Call, MonthKey, RuleBreak } from '@rota/engine';
import { ruleSetting } from '@rota/engine';
import { latestCalls, monthInput } from '../../state/selectors';
import { emptyMonth } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import { shiftMonth } from '../inputs/months';
import { ordinaryNewBreaks } from './editor';

export interface NextMonthBoundarySnapshot {
  month: MonthKey;
  calls: Call[];
}

export interface NextMonthBoundaryInputs {
  snapshot: NextMonthBoundarySnapshot;
  before: ReturnType<typeof monthInput> & { calls: Call[] };
  after: ReturnType<typeof monthInput> & { calls: Call[] };
}

export function nextMonthBoundarySnapshot(record: DepartmentRecord, month: MonthKey): NextMonthBoundarySnapshot | null {
  const rules = record.department.rules;
  if (rules.minRest.strength !== 'hard' && ruleSetting(rules, 'postCallOff').strength !== 'hard') return null;
  const nextMonth = shiftMonth(month, 1);
  const calls = latestCalls(record.months[nextMonth]);
  return calls.length === 0 ? null : { month: nextMonth, calls };
}

export function nextMonthBoundaryInputs(
  record: DepartmentRecord,
  month: MonthKey,
  beforeCalls: Call[],
  afterCalls: Call[],
): NextMonthBoundaryInputs | null {
  const snapshot = nextMonthBoundarySnapshot(record, month);
  if (!snapshot) return null;

  const current = record.months[month] ?? emptyMonth(month);
  const inputFor = (calls: Call[]) => {
    const virtualCurrent = { ...current, draft: calls, revisions: [] };
    const virtualRecord = { ...record, months: { ...record.months, [month]: virtualCurrent } };
    return { ...monthInput(virtualRecord, snapshot.month), calls: snapshot.calls };
  };

  return {
    snapshot,
    before: inputFor(beforeCalls),
    after: inputFor(afterCalls),
  };
}

export function newNextMonthBoundaryHardBreaks(before: RuleBreak[], after: RuleBreak[]): RuleBreak[] {
  const boundaryRules = (items: RuleBreak[]) => items.filter(item =>
    item.strength === 'hard' && (item.ruleId === 'minRest' || item.ruleId === 'postCallOff'));
  return ordinaryNewBreaks(boundaryRules(before), boundaryRules(after));
}
