import { strict as assert } from 'node:assert';
import { render, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import type { Call, MonthKey } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import type { DepartmentRecord } from '../../state/types';
import { useRotaMonth, type RotaMonthState } from '../rota/useRotaMonth';
import { hasUnpublishedChanges, publish } from './revisions';
import { PublishControls, publishedDateLabel } from './PublishControls';

/**
 * The plan 011 gate-c scenarios, run once per pinned time zone by the two
 * publish-tz-*.test.tsx files. Publication stores ISO instants as given and
 * compares Calls as calendar data: none of this may depend on the host zone,
 * and the only zone-sensitive output — the Badge's local date — must equal
 * the same computation done in the same zone.
 */
export async function runPublishTzScenarios(): Promise<void> {
  const MONTH = '2026-04' as MonthKey;
  const call = (doctorId: string, date: string): Call => ({ doctorId, date: date as Call['date'], slotId: 'jr' });

  // 1. Publishing stores the given instant verbatim and compares Draft and
  //    official Calls order-insensitively, whatever the zone thinks "midnight" means.
  const draft = [call('dr-2', '2026-04-02'), call('dr-1', '2026-04-01')];
  const monthRecord: DepartmentRecord['months'][MonthKey] = {
    month: MONTH,
    draft,
    pinned: [call('dr-2', '2026-04-02')],
    revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')], changes: [] }],
  };
  assert.equal(hasUnpublishedChanges(monthRecord), false);
  const published = publish(monthRecord, '2026-04-05T23:30:00Z', 'note');
  assert.deepEqual(published.revisions[1]!.changes, []); // order differs, Calls do not
  assert.equal(published.revisions[1]!.publishedAt, '2026-04-05T23:30:00Z');
  assert.deepEqual(published.pinned, []);
  assert.deepEqual(published.draft, published.revisions[1]!.calls);

  // 2. Discard through the real hook: the Draft returns to the latest
  //    Revision exactly, east or west of UTC.
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Publish TZ Department', 'saudi-scfhs');
  const id = useAppStore.getState().state.activeDepartmentId!;
  useAppStore.getState().updateRecord(id, (r) => ({
    ...r,
    department: {
      ...r.department,
      doctors: [
        { id: 'dr-1', name: 'Resident One', gradeId: 'junior' },
        { id: 'dr-2', name: 'Resident Two', gradeId: 'junior' },
      ],
      slots: [{ id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    },
    months: { ...r.months, [MONTH]: monthRecord },
  }));

  const fakeEngine: EngineClient = {
    generate: vi.fn(async () => ({ breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0, status: 'optimal' as const, calls: [], stages: [], warnings: [] })),
    validate: vi.fn(async () => ({ breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 })),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
  setEngineForTests(fakeEngine);

  let state: RotaMonthState | null = null;
  function Harness(): null {
    state = useRotaMonth(MONTH);
    return null;
  }

  render(<Harness />);
  await waitFor(() => expect(state!.published).toBe(true));
  state!.makeChanges();
  await waitFor(() => expect(state!.editing).toBe(true));
  state!.assign('2026-04-03', 'jr', 'dr-2');
  state!.discardChanges();
  await waitFor(() =>
    expect(useAppStore.getState().state.departments.find((r) => r.department.id === id)!.months[MONTH]!.draft).toEqual(monthRecord.revisions[0]!.calls),
  );
  expect(state!.kindOverrides.size).toBe(0);

  // 3. The Badge's local date rendering matches the same-zone computation.
  const stored = useAppStore.getState().state.departments.find((r) => r.department.id === id)!;
  const badgeRota: RotaMonthState = {
    ...fake_empty_rota(),
    monthRecord: stored.months[MONTH]!,
    published: true,
    editing: false,
  };
  render(<PublishControls record={stored} month={MONTH} rota={badgeRota} viewingRevision={null} onViewRevision={() => {}} />);
  const badge = screen.getByTestId('published-badge');
  expect(badge.textContent).toBe(`Published · ${publishedDateLabel('2026-04-01T00:00:00Z')}`);
  setEngineForTests(null);
  useAppStore.getState().replaceState({ schemaVersion: 1, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null });
}

function fake_empty_rota(): RotaMonthState {
  return {
    record: null,
    monthRecord: { month: '2026-04' as MonthKey, draft: [], pinned: [], revisions: [] },
    published: false,
    editing: false,
    calls: [],
    pinned: [],
    validation: null,
    validating: false,
    validationError: null,
    generating: null,
    generateError: null,
    generateNotice: null,
    lastResult: null,
    generate: vi.fn(async () => {}),
    cancel: vi.fn(),
    assign: vi.fn(),
    togglePin: vi.fn(),
    applyCalls: vi.fn(),
    removeSlotCalls: vi.fn(),
    undo: vi.fn(),
    canUndo: false,
    makeChanges: vi.fn(),
    discardChanges: vi.fn(),
    kindOverrides: new Map(),
    commitSwap: vi.fn(),
    markCover: vi.fn(),
    recordCallBack: vi.fn(),
  };
}
