import { isISODate, validateRota } from '@rota/engine';
import type { GenerateInput, GenerateResult, MonthKey } from '@rota/engine';
import type { AppState } from '../../apps/web/src/state/types';
import { isPublished, latestCalls, monthInput, revisionLabel } from '../../apps/web/src/state/selectors';
import { liveSlotCalls, rotaMetrics } from '../../apps/web/src/features/compare/metrics';
import { canonicalJson } from '../../apps/web/src/features/rota/editor';
import { diffCalls } from '../../apps/web/src/features/publish/revisions';
import { solveTimeoutMs } from '../../apps/web/src/engine/solveBudget';
import { callKey } from '../../apps/web/src/features/rota/ops';

export const COMPARE_KINDS = ['compareView', 'comparePrepare', 'compareReview', 'compareUseDraft'] as const;
export type CompareKind = (typeof COMPARE_KINDS)[number];

export interface CompareRequest {
  state: AppState;
  departmentId: string;
  month: MonthKey;
  token?: string;
  result?: GenerateResult;
}

export function isCompareKind(kind: string): kind is CompareKind {
  return (COMPARE_KINDS as readonly string[]).includes(kind);
}

export function runCompare(kind: CompareKind, payload: unknown) {
  const request = payload as CompareRequest;
  if (!request || typeof request.month !== 'string' ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(request.month) || !isISODate(`${request.month}-01`)) {
    throw new Error('Choose a valid Rota month.');
  }
  const { state, departmentId, month } = request;
  const record = state?.departments?.find(item => item.department.id === departmentId);
  if (!record) throw new Error('The Department is no longer available.');
  const monthRecord = record.months[month];
  const eligible = isPublished(monthRecord);
  const input: GenerateInput = { ...monthInput(record, month), pinned: [] };
  const token = canonicalJson({ departmentId, month, state });
  const base = {
    departmentId, departmentName: record.department.name, month, eligible, token,
    imported: monthRecord?.revisions[0]?.importedFrom !== undefined,
    revisionLabel: eligible ? revisionLabel(monthRecord!.revisions.at(-1)!.number) : null,
    grades: record.department.grades.map(grade => ({ id: grade.id, name: grade.name })),
  };
  const reply = <T>(value: T) => ({ value, idsUsed: 0 as const });
  const refuse = (code: string) => reply({ ok: false as const, refusal: { code } });
  if (kind === 'compareView') {
    const calls = liveSlotCalls(record.department, latestCalls(monthRecord));
    return reply({
      ...base,
      metrics: eligible ? rotaMetrics(record.department, validateRota({ ...input, calls }), calls) : null,
    });
  }
  if (!eligible) return refuse('not-published');
  if (kind === 'comparePrepare') {
    return reply({ ok: true as const, ...base, input, budgetMilliseconds: solveTimeoutMs(input.options) });
  }
  if (request.token !== token) return refuse('stale');
  const result = request.result;
  if (!result || !['optimal', 'time-limit'].includes(result.status) || !Array.isArray(result.calls) ||
      result.calls.some(call => !isISODate(call.date) || !call.date.startsWith(`${month}-`) ||
        !record.department.doctors.some(doctor => doctor.id === call.doctorId) ||
        !record.department.slots.some(slot => slot.id === call.slotId))) {
    return refuse('invalid-result');
  }
  const validation = validateRota({ ...input, calls: result.calls });
  if (validation.breaks.some(item => item.strength === 'hard')) return refuse('hard-breaks');
  if (kind === 'compareReview') {
    return reply({
      ok: true as const, ...base, status: result.status,
      metrics: rotaMetrics(record.department, validation, result.calls),
      changes: diffCalls(latestCalls(monthRecord), result.calls),
    });
  }
  // This is the only write in Compare. Official Calls and every Revision stay intact.
  const retained = new Map([...latestCalls(monthRecord), ...monthRecord!.draft].map(call => [callKey(call), call]));
  const draft = result.calls.map(call => ({ ...retained.get(callKey(call)), ...call }));
  const next = { ...monthRecord!, draft, pinned: [], pendingKinds: {} };
  return reply({
    ok: true as const,
    state: {
      ...state,
      departments: state.departments.map(item => item.department.id === departmentId
        ? { ...item, months: { ...item.months, [month]: next } } : item),
    },
  });
}
