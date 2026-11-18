import { MonthContext } from './context';
import { addDays, formatDate, monthDates, monthOf } from './dates';
import type { Call, GenerateInput, GenerateResult, RuleBreak } from './types';
import { evaluateMonth } from './validate';

export function followingContext(input: GenerateInput, calls: Call[] = []): MonthContext | undefined {
  const following = input.followingMonth;
  if (!following) return;
  const next = monthOf(addDays(monthDates(input.month).at(-1)!, 1));
  if (following.month !== next || following.calls.some(call => monthOf(call.date) !== next)) {
    throw new Error('Following-month Calls must belong to the immediate next month.');
  }
  return new MonthContext({
    ...input,
    month: next,
    boundary: { unplanned: following.calls.length === 0 && !following.published },
    history: [...input.history ?? [], ...calls],
  });
}

export function followingMonthRefusal(input: GenerateInput, calls: Call[]): GenerateResult['followingMonthRefusal'] {
  const before = followingContext(input);
  const after = followingContext(input, calls);
  if (!before || !after || !input.followingMonth) return;
  const following = input.followingMonth;
  const hard = (ctx: MonthContext) => evaluateMonth(ctx, following.calls, { explain: false, emptyScope: new Set(), allHardWindows: true })
    .breaks.filter(b => b.strength === 'hard');
  const key = (b: RuleBreak) => JSON.stringify([b.ruleId, b.doctorId, [...b.dates].sort(), [...b.slotIds].sort(), b.message]);
  const counts = new Map<string, number>();
  for (const b of hard(before)) counts.set(key(b), (counts.get(key(b)) ?? 0) + 1);
  const breaks = hard(after).filter(b => {
    const remaining = counts.get(key(b)) ?? 0;
    if (!remaining) return true;
    counts.set(key(b), remaining - 1);
    return false;
  });
  if (!breaks.length) return;
  const doctors = new Set(breaks.map(b => b.doctorId));
  const describe = (c: Call) => `${after.doctorById.get(c.doctorId)?.name ?? c.doctorId}: ${after.slotName(c.slotId)} [${c.slotId}] on ${formatDate(c.date)}`;
  const currentCalls = calls.filter(c => doctors.has(c.doctorId)).map(describe);
  const followingCalls = following.calls.filter(c => doctors.has(c.doctorId)).map(describe);
  const followingDescription = followingCalls.length
    ? `Following-month Calls: ${followingCalls.join('; ')}.`
    : 'No following-month Calls; existing Sessions count toward duty hours.';
  return { month: following.month, breaks,
    currentCalls,
    followingCalls,
    message: `Generate cannot preserve the following-month Hard rules. ${breaks.map(b => b.message).join('; ')}. Current-month Calls: ${currentCalls.join('; ')}. ${followingDescription}` };
}
