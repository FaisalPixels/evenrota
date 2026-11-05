import { describe, expect, it } from 'vitest';
import { validateRota } from '@rota/engine';
import type { GenerateResult } from '@rota/engine';
import { emptyMonth, emptyState, newDepartmentRecord } from '../../state/factory';
import { latestCalls, monthInput } from '../../state/selectors';
import { runFairnessView } from '../../../../../apple/core/fairness';
import { runCompare, type CompareRequest } from '../../../../../apple/core/compare';
import { rotaMetrics, liveSlotCalls } from '../compare/metrics';
import { band, ytdWithCarryOver, ytdWithoutCarryOver, currentCounts } from './bands';

function fixture(published = true): CompareRequest {
  const record = newDepartmentRecord('Invented Insights Department', 'generic');
  record.department.id = 'insights';
  record.department.trainingYearStartMonth = 4;
  record.department.doctors = [
    { id: 'a', name: 'Test Doctor A', gradeId: record.department.grades[0]!.id },
    { id: 'b', name: 'Test Doctor B', gradeId: record.department.grades[0]!.id },
  ];
  record.department.slots = [{
    id: 'slot', name: 'Test Slot', gradeIds: [record.department.grades[0]!.id],
    hours: { weekday: { start: '08:00', hours: 8 } },
  }];
  record.months['2026-04'] = {
    ...emptyMonth('2026-04'),
    draft: [{ date: '2026-04-03', slotId: 'slot', doctorId: 'a' }],
  };
  record.months['2026-05'] = {
    ...emptyMonth('2026-05'),
    draft: [{ date: '2026-05-01', slotId: 'slot', doctorId: 'b' }],
    revisions: published ? [{
      number: 0, publishedAt: '2026-05-01T00:00:00Z', changes: [],
      calls: [{ date: '2026-05-01', slotId: 'slot', doctorId: 'a' }],
    }] : [],
  };
  return {
    state: { ...emptyState(), departments: [record], activeDepartmentId: 'insights' },
    departmentId: 'insights', month: '2026-05',
  };
}

function proposal(request: CompareRequest): GenerateResult {
  const calls = [{ date: '2026-05-01' as const, slotId: 'slot', doctorId: 'b' }];
  return {
    ...validateRota({ ...monthInput(request.state.departments[0]!, request.month), calls }),
    calls, status: 'optimal', stages: [], warnings: [],
  };
}

describe('Apple shared insights', () => {
  it.each([false, true])('uses shared monthly rows and carry-over=%s YTD without writing', carryOver => {
    const request = fixture();
    const record = request.state.departments[0]!;
    record.department.rules.fairness.carryOver = carryOver;
    const before = JSON.stringify(request.state);
    const view = runFairnessView(request).value;
    const history = ['2026-04', '2026-05'].map(month =>
      validateRota({ ...monthInput(record, month), calls: latestCalls(record.months[month]) }).fairness);
    expect(view.months).toEqual(['2026-04', '2026-05']);
    for (const row of history[1]!) {
      const shown = view.rows.find(item => item.doctorId === row.doctorId)!;
      expect(shown.measures[0]).toMatchObject({ id: 'total', value: row.total, target: row.targetTotal, band: band(row.targetTotal) });
      const own = history.map(rows => rows.find(item => item.doctorId === row.doctorId));
      expect(shown.ytd).toEqual(carryOver ? ytdWithCarryOver(own) : ytdWithoutCarryOver(own.map(currentCounts)));
    }
    expect(view.rows.find(row => row.doctorId === 'a')!.measures[0]!.value).toBe(1);
    expect(JSON.stringify(request.state)).toBe(before);
  });

  it('does not invent rows for empty months or missing Doctors', () => {
    const request = fixture(false);
    request.month = '2026-06';
    const view = runFairnessView(request).value;
    expect(view.rows).toEqual([]);
    expect(view.year[0]!.months.at(-1)!.counts).toBeNull();
    expect(() => runFairnessView({ ...request, departmentId: 'missing' })).toThrow();
    expect(() => runFairnessView({ ...request, month: '2026-13' })).toThrow();
  });

  it('compares the published Rota with identical shared input and no Pins', () => {
    const request = fixture();
    const before = JSON.stringify(request.state);
    const record = request.state.departments[0]!;
    const calls = liveSlotCalls(record.department, latestCalls(record.months[request.month]));
    const view = runCompare('compareView', request).value;
    expect(view).toMatchObject({
      eligible: true,
      metrics: rotaMetrics(record.department, validateRota({ ...monthInput(record, request.month), calls }), calls),
    });
    expect(runCompare('comparePrepare', request).value).toMatchObject({
      ok: true, input: { ...monthInput(record, request.month), pinned: [] },
    });
    expect(runCompare('comparePrepare', fixture(false)).value).toMatchObject({ ok: false });
    expect(JSON.stringify(request.state)).toBe(before);
  });

  it('only explicit Use as Draft writes; Revisions and official Calls remain identical', () => {
    const request = fixture();
    const prepared = runCompare('comparePrepare', request).value;
    if (!('token' in prepared)) throw new Error('Missing preparation');
    const result = proposal(request);
    const before = JSON.stringify(request.state);
    const review = { ...request, token: prepared.token, result };
    expect(runCompare('compareReview', review).value).toMatchObject({ ok: true });
    expect(JSON.stringify(request.state)).toBe(before);
    const applied = runCompare('compareUseDraft', review).value;
    if (!('state' in applied)) throw new Error('Missing state');
    const next = applied.state.departments[0]!.months[request.month]!;
    expect(next.draft).toEqual(result.calls);
    expect(next.pinned).toEqual([]);
    expect(next.revisions).toEqual(request.state.departments[0]!.months[request.month]!.revisions);
    expect(runCompare('compareUseDraft', { ...review, state: applied.state }).value).toMatchObject({ ok: false });
  });

  it('rejects stale input, failed output and cross-month Calls', () => {
    const request = fixture();
    const prepared = runCompare('comparePrepare', request).value;
    if (!('token' in prepared)) throw new Error('Missing preparation');
    const review = { ...request, token: prepared.token, result: proposal(request) };
    expect(runCompare('compareReview', { ...review, token: 'stale' }).value).toMatchObject({ ok: false });
    expect(runCompare('compareUseDraft', { ...review, result: { ...review.result, status: 'failed' } }).value).toMatchObject({ ok: false });
    expect(runCompare('compareUseDraft', {
      ...review, result: { ...review.result, calls: [{ date: '2026-06-01', doctorId: 'b', slotId: 'slot' }] },
    }).value).toMatchObject({ ok: false });
  });
});
