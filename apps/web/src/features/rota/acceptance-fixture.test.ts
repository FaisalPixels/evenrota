import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHighsSolver, whatWouldItTake, type Call, type GenerateInput } from '@rota/engine';
import { acceptanceState, ACCEPTANCE_MONTH, ACCEPTANCE_PUBLISHED_MONTH } from '../../../../../apple/scripts/acceptance-fixture';
import { runRota, type RotaAction } from '../../../../../apple/core/rota';
import { parseBackup, serialiseBackup } from '../../state/backup';

const preview = (action: RotaAction, alternative = false, month = ACCEPTANCE_PUBLISHED_MONTH) => {
  const state = acceptanceState(alternative);
  return runRota('rotaPreviewEdit', {
    state, departmentId: state.activeDepartmentId, month, editing: true, today: '2026-05-01', action,
  }).value as { accepted: boolean };
};

describe('invented native acceptance fixture', () => {
  it('is deterministic, isolated and identical to the native fixture', () => {
    const state = acceptanceState();
    expect(JSON.parse(readFileSync(resolve(__dirname, '../../../../../apple/EvenrotaTests/Fixtures/acceptance-state.json'), 'utf8'))).toEqual(state);
    const copy = acceptanceState();
    copy.departments[0]!.department.doctors[0]!.name = 'Changed';
    expect(state.departments[0]!.department.doctors[0]!.name).not.toBe('Changed');
    expect(parseBackup(serialiseBackup(state))).toEqual(state);
  });

  it('contains four distinct Grades, shortages, Pins, recorded hours and immutable published Calls', () => {
    for (const record of acceptanceState().departments) {
      expect(record.department.grades.map(grade => grade.id)).toEqual(['junior', 'senior', 'specialist', 'consultant']);
      expect(record.months[ACCEPTANCE_MONTH]!.pinned).toEqual([
        { date: '2026-04-01', slotId: 'junior', doctorId: 'junior-1' },
      ]);
      const month = record.months[ACCEPTANCE_PUBLISHED_MONTH]!;
      expect(month.draft).toEqual(month.revisions[0]!.calls);
      expect(month.revisions).toHaveLength(1);
      expect(month.draft.find(call => call.doctorId === 'consultant-1')!.callBackHours).toBe(1.5);
      expect(month.draft.some(call => call.slotId === 'specialist')).toBe(false);
    }
  });

  it('supports the exact UI cover, Swap and Arabic Call-back actions without reducing assertions', () => {
    expect(preview({ type: 'replace', cell: { date: '2026-05-01', slotId: 'junior', doctorId: 'junior-1' }, doctorId: 'junior-3' }).accepted).toBe(true);
    expect(preview({ type: 'swap', a: { date: '2026-05-01', slotId: 'junior', doctorId: 'junior-1' },
      b: { date: '2026-05-02', slotId: 'junior', doctorId: 'junior-2' } }).accepted).toBe(true);
    expect(preview({ type: 'set-call-back', cell: { date: '2026-05-01', slotId: 'consultant', doctorId: 'consultant-1' }, raw: '٢٫٥' }).accepted).toBe(true);
    expect(preview({ type: 'add', cell: { date: '2026-05-01', slotId: 'specialist' }, doctorId: 'specialist-2' }).accepted).toBe(true);
  });

  it('only permits Specialist alternatives in the designated Department and Slot', () => {
    const action: RotaAction = { type: 'replace', cell: { date: '2026-05-01', slotId: 'senior', doctorId: 'senior-1' }, doctorId: 'specialist-2' };
    expect(preview(action).accepted).toBe(false);
    expect(preview({ ...action, cell: { ...action.cell, doctorId: 'specialist-1' } }, true).accepted).toBe(true);
    expect(preview({ ...action, cell: { date: '2026-05-01', slotId: 'consultant', doctorId: 'consultant-1' } }, true).accepted).toBe(false);
  });

  it('can explain the exact Draft vacancy used by native acceptance without losing its Pin', async () => {
    const state = acceptanceState();
    const request = { state, departmentId: state.activeDepartmentId, month: ACCEPTANCE_MONTH,
      editing: true, today: '2026-05-01', target: { date: '2026-04-01', slotId: 'specialist' } };
    const prepared = runRota('rotaPrepareExplanation', request).value as {
      ok: boolean; token: string; input: { input: GenerateInput; current: Call[]; date: string; slotId: string };
    };
    expect(prepared.ok).toBe(true);
    const { input, current, date, slotId } = prepared.input;
    const explanation = await whatWouldItTake(input, current, date, slotId, createHighsSolver({
      locateFile: () => resolve('../../packages/highs-wasm/wasm/highs.wasm'),
    }));
    expect(explanation.possible).toBe(true);
    const result = runRota('rotaPreviewExplanation', { ...request, token: prepared.token, explanation }).value as {
      accepted: boolean;
    };
    expect(result.accepted).toBe(true);
    expect(explanation.calls).toEqual(expect.arrayContaining(state.departments[0]!.months[ACCEPTANCE_MONTH]!.pinned));
  });
});
