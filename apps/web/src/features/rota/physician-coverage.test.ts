import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { createHighsSolver, generate, monthDates, type Call, type GenerateInput, type Slot } from '@rota/engine';
import { runRota, type RotaAction, type RotaKind } from '../../../../../apple/core/rota';
import { runSetup, type SetupKind } from '../../../../../apple/core/setup';
import { emptyMonth, emptyState, newDepartmentRecord } from '../../state/factory';
import { parseBackup, serialiseBackup } from '../../state/backup';
import { loadState, readSaveVersion, saveState } from '../../state/persistence';
import type { AppState } from '../../state/types';
import { publish } from '../publish/revisions';

const MONTH = '2026-04';
const DATE = '2026-04-30';
const GRADES = [
  ['junior-resident', 'Junior Resident', true, 'jr'],
  ['senior-resident', 'Senior Resident', true, 'sr'],
  ['specialist', 'Specialist', false, 'sp'],
  ['consultant', 'Consultant', false, 'co'],
] as const;
type Configuration = 'separate' | 'alternative';
const call = (doctorId: string, slotId: string, date = DATE): Call => ({ doctorId, slotId, date });

async function setup(state: AppState, departmentId: string, kind: SetupKind, input: unknown) {
  return (await runSetup(kind, { state, departmentId, input, deps: { today: DATE } })).value as AppState;
}

async function fixture(configuration: Configuration) {
  const record = newDepartmentRecord('Invented physician coverage', 'generic');
  record.department = { ...record.department, id: configuration, grades: [], doctors: [], slots: [] };
  record.firstMonth = MONTH;
  record.openingBalanceSkipped = true;
  record.months = { [MONTH]: emptyMonth(MONTH) };
  let state: AppState = { ...emptyState(), departments: [record], activeDepartmentId: configuration };
  for (const [gradeId, name, isResident, doctorId] of GRADES) {
    state = await setup(state, configuration, 'addGrade', { name });
    state = await setup(state, configuration, 'setGradeResident', { gradeId, isResident });
    state = await setup(state, configuration, 'upsertDoctor', {
      doctor: { id: doctorId, name: `Test Doctor ${doctorId.toUpperCase()}`, gradeId,
        ...(isResident ? { trainingLevel: gradeId === 'junior-resident' ? 1 : 4 } : {}) },
    });
  }
  const slots: Slot[] = [
    { id: 'junior', name: 'Junior position', gradeIds: ['junior-resident'], hours: { weekday: { start: '08:00', hours: 8 } } },
    { id: 'senior', name: 'Senior decision-maker', gradeIds: configuration === 'alternative'
      ? ['senior-resident', 'specialist'] : ['senior-resident'], hours: { weekday: { start: '08:00', hours: 8 } } },
    { id: 'consultant', name: 'Consultant position', gradeIds: ['consultant'], hours: { weekday: { start: '08:00', hours: 8 } } },
  ];
  if (configuration === 'separate') {
    slots.push({ id: 'specialist', name: 'Specialist position', gradeIds: ['specialist'],
      hours: { weekday: { start: '08:00', hours: 8 } } });
  }
  for (const slot of slots) state = await setup(state, configuration, 'upsertSlot', { slot });
  return state;
}

function request(state: AppState, departmentId = state.activeDepartmentId!) {
  return { state, departmentId, month: MONTH, editing: true, today: DATE };
}

function invoke(kind: RotaKind, payload: unknown) {
  return runRota(kind, payload).value as Record<string, any>;
}

function month(state: AppState) {
  return state.departments.find(r => r.department.id === state.activeDepartmentId)!.months[MONTH]!;
}

function preview(state: AppState, action: RotaAction) {
  return invoke('rotaPreviewEdit', { ...request(state), action });
}

function commit(state: AppState, action: RotaAction) {
  const proposed = preview(state, action);
  expect(proposed.accepted).toBe(true);
  const result = invoke('rotaCommitEdit', { ...request(state), action, token: proposed.token });
  expect(result.ok).toBe(true);
  return result;
}

describe('Department-configurable physician coverage through shared Apple adapters', () => {
  it.each(['separate', 'alternative'] as const)('preserves four Grades and %s configuration through Setup, storage and backup', async configuration => {
    const state = await fixture(configuration);
    const department = state.departments[0]!.department;
    expect(department.grades).toEqual(GRADES.map(([id, name, isResident]) => ({ id, name, isResident })));
    expect(department.doctors.map(d => d.gradeId)).toEqual(GRADES.map(([id]) => id));
    expect(department.slots.find(s => s.id === 'senior')!.gradeIds).toEqual(
      configuration === 'alternative' ? ['senior-resident', 'specialist'] : ['senior-resident']);
    expect(department.slots.some(s => s.id === 'specialist')).toBe(configuration === 'separate');
    month(state).draft = [call('sr', 'senior')];
    await saveState(state, await readSaveVersion());
    expect(await loadState()).toEqual(state);
    expect(parseBackup(serialiseBackup(state))).toEqual(state);
  });

  it.each(['separate', 'alternative'] as const)('uses %s eligibility for candidates, replacements and exact Undo', async configuration => {
    const state = await fixture(configuration);
    month(state).draft = [call('sr', 'senior'), call('co', 'consultant')];
    state.departments[0]!.months[MONTH] = publish(month(state), '2026-04-29T08:00:00Z');
    const original = structuredClone(state);
    const action: RotaAction = { type: 'replace', cell: call('sr', 'senior'), doctorId: 'sp' };
    const candidates = invoke('rotaCandidates', { ...request(state), action });
    expect(candidates.ok).toBe(true);
    expect(candidates.coverMode).toBe(true);
    const specialist = candidates.candidates.find((c: { doctorId: string }) => c.doctorId === 'sp');
    if (configuration === 'separate') {
      expect(specialist).toBeUndefined();
    } else {
      expect(specialist).toBeDefined();
      expect(['free', 'would-break']).toContain(specialist.status);
    }
    const proposed = preview(state, action);
    expect(proposed.accepted).toBe(configuration === 'alternative');
    if (configuration === 'alternative') {
      const changed = commit(state, action);
      expect(month(changed.state).draft).toEqual([call('co', 'consultant'), call('sp', 'senior')]);
      expect(month(changed.state).pinned).toContainEqual(call('sp', 'senior'));
      expect(month(changed.state).revisions).toEqual(month(state).revisions);
      const restored = invoke('rotaRestoreSnapshot', { ...request(changed.state), snapshot: changed.snapshot });
      expect(restored.ok).toBe(true);
      expect(restored.state).toEqual(original);
    } else {
      const refused = invoke('rotaCommitEdit', { ...request(state), action, token: proposed.token });
      expect(refused.ok).toBe(false);
      expect(refused.state).toBeUndefined();
    }
    expect(state).toEqual(original);
  });

  it('does not promote a junior by Training Level or grant a Specialist Consultant eligibility', async () => {
    let state = await fixture('alternative');
    const junior = state.departments[0]!.department.doctors.find(d => d.id === 'jr')!;
    state = await setup(state, 'alternative', 'upsertDoctor', { doctor: { ...junior, trainingLevel: 5 } });
    for (const [doctorId, slotId] of [['jr', 'senior'], ['sp', 'consultant']]) {
      const action: RotaAction = { type: 'add', cell: { date: DATE, slotId: slotId! }, doctorId: doctorId! };
      const candidates = invoke('rotaCandidates', { ...request(state), action });
      expect(candidates.ok).toBe(true);
      expect(candidates.candidates.find((c: { doctorId: string }) => c.doctorId === doctorId)).toBeUndefined();
      const proposed = preview(state, action);
      expect(proposed.accepted).toBe(false);
      expect(invoke('rotaCommitEdit', { ...request(state), action, token: proposed.token }).ok).toBe(false);
    }
  });

  it('keeps a separate Specialist shortage and refuses double-counting across coexisting positions', async () => {
    let state = await fixture('separate');
    month(state).draft = [call('sr', 'senior')];
    const view = invoke('rotaView', request(state));
    expect(view.slots.find((s: Slot) => s.id === 'specialist').cells.find((c: Call) => c.date === DATE))
      .toMatchObject({ assigned: 0, required: 1, missing: 1 });
    const filled = commit(state, { type: 'add', cell: { date: DATE, slotId: 'specialist' }, doctorId: 'sp' });
    expect(month(filled.state).draft).toEqual([call('sr', 'senior'), call('sp', 'specialist')]);
    const filledView = invoke('rotaView', request(filled.state));
    expect(filledView.slots.find((s: Slot) => s.id === 'specialist').cells.find((c: Call) => c.date === DATE))
      .toMatchObject({ assigned: 1, required: 1, missing: 0 });
    const senior = state.departments[0]!.department.slots.find(s => s.id === 'senior')!;
    state = await setup(state, 'separate', 'upsertSlot', { slot: { ...senior, gradeIds: ['senior-resident', 'specialist'] } });
    month(state).draft = [call('sp', 'senior')];
    const action: RotaAction = { type: 'add', cell: { date: DATE, slotId: 'specialist' }, doctorId: 'sp' };
    expect(preview(state, action).accepted).toBe(false);
    const candidates = invoke('rotaCandidates', { ...request(state), action });
    expect(candidates.candidates.find((c: { doctorId: string }) => c.doctorId === 'sp')?.status).toBe('busy');
  });

  it('keeps configurations isolated and invalidates pending edits and generation when eligibility changes', async () => {
    let state = await fixture('alternative');
    const other = (await fixture('separate')).departments[0]!;
    state.departments.push(other);
    const originalOther = structuredClone(other);
    const action: RotaAction = { type: 'add', cell: { date: DATE, slotId: 'senior' }, doctorId: 'sp' };
    const proposed = preview(state, action);
    expect(proposed.accepted).toBe(true);
    const generation = invoke('rotaPrepareGeneration', { ...request(state), generation: { mode: 'full', seed: 7 } });
    expect(generation.ok).toBe(true);
    const senior = state.departments[0]!.department.slots.find(s => s.id === 'senior')!;
    state = await setup(state, 'alternative', 'upsertSlot', { slot: { ...senior, gradeIds: ['senior-resident'] } });
    expect(state.departments[1]).toEqual(originalOther);
    expect(invoke('rotaCommitEdit', { ...request(state), action, token: proposed.token }))
      .toMatchObject({ ok: false, refusal: { code: 'stale' } });
    // Staleness is checked before accepting or inspecting a solver result.
    expect(invoke('rotaCommitGeneration', { ...request(state), preparation: generation.preparation }))
      .toMatchObject({ ok: false, refusal: { code: 'stale' } });
    const otherView = invoke('rotaView', request(state, 'separate'));
    expect(otherView.slots.some((s: Slot) => s.id === 'specialist')).toBe(true);
  });

  it('allows a permitted Specialist Swap and refuses a Swap into a Consultant-only position', async () => {
    const state = await fixture('alternative');
    const previous = call('sr', 'senior', '2026-04-29');
    const current = call('sp', 'senior');
    const consultant = call('co', 'consultant');
    month(state).draft = [previous, current, consultant];
    state.departments[0]!.months[MONTH] = publish(month(state), '2026-04-28T08:00:00Z');
    const changed = commit(state, { type: 'swap', a: previous, b: current });
    expect(month(changed.state).draft).toEqual([
      call('sp', 'senior', '2026-04-29'), call('sr', 'senior'), consultant,
    ]);
    expect(month(changed.state).pinned).toHaveLength(2);
    const restored = invoke('rotaRestoreSnapshot', { ...request(changed.state), snapshot: changed.snapshot });
    expect(restored.ok).toBe(true);
    expect(restored.state).toEqual(state);
    expect(preview(state, { type: 'swap', a: current, b: consultant }).accepted).toBe(false);
  });

  it.each(['separate', 'alternative'] as const)('generates %s coverage using real solver output and guarded commit', async configuration => {
    const state = await fixture(configuration);
    const unavailable = configuration === 'alternative' ? 'sr' : 'sp';
    state.departments[0]!.leaves = [{ id: 'invented-leave', doctorId: unavailable, from: DATE, to: DATE, type: 'annual' }];
    const prepared = invoke('rotaPrepareGeneration', {
      ...request(state), generation: { mode: 'partial', seed: 7, from: DATE },
    });
    expect(prepared.ok).toBe(true);
    const result = await generate(prepared.input as GenerateInput, createHighsSolver({
      locateFile: () => resolve('../../packages/highs-wasm/wasm/highs.wasm'),
    }));
    expect(result.status).toBe('optimal');
    expect(result.stages.map(stage => stage.stage)).toEqual(['cover', 'strict', 'soft']);
    expect(result.stages.every(stage => stage.status === 'optimal')).toBe(true);
    const expected = [call('jr', 'junior'), call(configuration === 'alternative' ? 'sp' : 'sr', 'senior'), call('co', 'consultant')];
    expect(result.calls).toHaveLength(expected.length);
    expect(result.calls).toEqual(expect.arrayContaining(expected));
    expect(result.breaks.filter(b => b.strength === 'hard')).toEqual([]);
    // Partial generation preserves earlier vacancies; validation reports the whole month.
    const expectedEmpty = monthDates(MONTH).filter(date => date < DATE).flatMap(date =>
      state.departments[0]!.department.slots.map(slot => ({ date, slotId: slot.id })));
    if (configuration === 'separate') expectedEmpty.push({ date: DATE, slotId: 'specialist' });
    expect(result.empty.map(({ date, slotId }) => ({ date, slotId }))).toHaveLength(expectedEmpty.length);
    expect(result.empty.map(({ date, slotId }) => ({ date, slotId }))).toEqual(expect.arrayContaining(expectedEmpty));
    const committed = invoke('rotaCommitGeneration', {
      ...request(state), preparation: prepared.preparation, result, now: '2026-04-29T09:00:00Z',
    });
    expect(committed.ok).toBe(true);
    expect(month(committed.state).draft).toEqual(result.calls);
    expect(parseBackup(serialiseBackup(committed.state))).toEqual(committed.state);
  }, 60_000);
});
