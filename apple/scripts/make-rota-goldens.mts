import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { monthDates, slotStaffingCount, validateRota, type Call, type Slot } from '@rota/engine';
import { editCall, removeSlotCalls, swapIndividualCalls, toggleCallPin } from '../../apps/web/src/features/rota/ops';
import { commitSwapEditor, restoreEditorSnapshot, snapshotEditorState, writeKindOverrides } from '../../apps/web/src/features/rota/editor';
import { hasUnpublishedChanges, publish } from '../../apps/web/src/features/publish/revisions';
import { emptyMonth, emptyState, newDepartmentRecord } from '../../apps/web/src/state/factory';
import { latestCalls, monthInput } from '../../apps/web/src/state/selectors';
import type { AppState, DepartmentRecord, MonthRecord } from '../../apps/web/src/state/types';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '..', 'EvenrotaTests', 'Fixtures');
const month = '2026-04';
const date = '2026-04-01';
const later = '2026-04-08';
const departmentId = 'dept-invented';
const cell = (day: string, doctorId?: string) => ({ date: day, slotId: 'day', ...(doctorId ? { doctorId } : {}) });
const call = (doctorId: string, day = date): Call => ({
  ...cell(day, doctorId), doctorId, callBackHours: doctorId === 'dr-a' ? 3 : 0,
  metadata: { preserve: doctorId, nested: ['opaque', 42] },
} as Call);

function inventedState(count: number, published = false, excess = false): AppState {
  const record = newDepartmentRecord('Invented Rota Department', 'generic');
  const gradeId = 'grade-invented';
  const slot: Slot = {
    id: 'day', name: 'Day', gradeIds: [gradeId], weekdays: [3],
    hours: { weekday: { start: '08:00', hours: 8 } },
    ...(count > 1 ? { count: { weekday: count, weekend: count } } : {}),
  };
  const calls = [call('dr-a'), call('dr-b', later), ...(excess ? [call('dr-c'), call('dr-d')] : [])];
  let m: MonthRecord = { ...emptyMonth(month), draft: calls, pinned: calls, monthMetadata: { keep: true } } as MonthRecord;
  if (published) m = { ...publish(m, '2026-04-01T10:00:00.000Z'), pinned: calls };
  const fixture = {
    ...record,
    recordMetadata: { keep: true },
    department: {
      ...record.department, id: departmentId,
      grades: [{ id: gradeId, name: 'Resident', isResident: true }],
      doctors: ['a', 'b', 'c', 'd'].map(id => ({ id: `dr-${id}`, name: `Doctor ${id.toUpperCase()} Example`, gradeId })),
      slots: [slot], holidays: [],
    },
    setupComplete: true, firstMonth: month, openingBalanceSkipped: true, months: { [month]: m },
  } as DepartmentRecord;
  return { ...emptyState(), departments: [fixture], activeDepartmentId: departmentId,
    documentMetadata: { keep: true } } as AppState;
}

type Step = { kind: string; action?: unknown; refusal?: string; editing?: boolean };
const scripts: unknown[] = [];
const goldens: unknown[] = [];

function scenario(name: string, initial: AppState, count: number, published = false, excess = false, viewOnly = false) {
  let state = initial;
  let saved: ReturnType<typeof snapshotEditorState> | undefined;
  const steps: Step[] = [];
  const expected: unknown[] = [];
  const current = () => state.departments[0]!.months[month]!;
  function append(step: Step, change?: (m: MonthRecord) => MonthRecord) {
    if (change) {
      const record = state.departments[0]!;
      state = { ...state, departments: [{ ...record, months: { ...record.months, [month]: change(current()) } }] };
    }
    steps.push(step);
    const record = state.departments[0]!;
    const shown = published && step.editing === false ? latestCalls(current()) : current().draft;
    const validation = validateRota({ ...monthInput(record, month), calls: shown });
    const holders = shown.map(c => ({ ...c, doctorName: `Doctor ${c.doctorId.slice(-1).toUpperCase()} Example`,
      pinned: !(published && step.editing === false)
        && current().pinned.some(p => p.date === c.date && p.slotId === c.slotId && p.doctorId === c.doctorId) }));
    const capacity = {
        required: monthDates(month).reduce((sum, day) => sum + slotStaffingCount(record.department.slots[0]!, day, record.department.weekendDays, false), 0),
        assigned: shown.length,
        missingPlaces: validation.empty.reduce((sum, empty) => sum + (empty.missing ?? 1), 0),
        affectedCells: new Set(validation.empty.map(empty => `${empty.date}|${empty.slotId}`)).size,
      };
    const occurrences = new Map<string, number>();
    const breaks = validation.breaks.map(item => {
      const identity = [item.ruleId, item.dates, item.slotIds, item.message];
      const key = JSON.stringify(identity);
      const occurrence = occurrences.get(key) ?? 0;
      occurrences.set(key, occurrence + 1);
      return { ...item, id: `rota.break.${JSON.stringify([...identity, occurrence])}` };
    });
    const dirty = hasUnpublishedChanges(current());
    expected.push({
      state: JSON.stringify(state), validation, holders, capacity,
      view: {
        departmentId, month, dates: monthDates(month).map(date => ({ date })),
        slots: [{
          id: 'day', name: 'Day', presence: 'inHouse', identityParts: [], holders,
          cells: monthDates(month).map(date => {
            const required = slotStaffingCount(record.department.slots[0]!, date, record.department.weekendDays, false);
            const cellHolders = holders.filter(c => c.date === date);
            return { date, required, assigned: cellHolders.length, missing: Math.max(0, required - cellHolders.length),
              holders: cellHolders, breaks: breaks.filter(item => item.dates.includes(date) && item.slotIds.includes('day')) };
          }),
        }],
        validation, breaks, capacity, published, dirty,
        neverGenerated: shown.length === 0 && current().lastGeneration === undefined, editing: step.editing ?? true,
        openingBalance: { firstMonth: month, state: 'skipped', resolved: true, appliesToMonth: true },
        dueDate: null,
        actions: { canEdit: !published || step.editing !== false, canMakeChanges: published && step.editing === false,
          canDiscardChanges: published && step.editing !== false, canPublish: !published || dirty, canUndo: false },
      },
    });
  }
  function edit(action: unknown, change: (m: MonthRecord) => MonthRecord) {
    saved = snapshotEditorState(current(), new Map(Object.entries(current().pendingKinds ?? {})));
    append({ kind: 'edit', action }, change);
  }
  function undo() {
    const snapshot = saved!;
    append({ kind: 'restore' }, m => restoreEditorSnapshot(m, snapshot));
  }
  append({ kind: 'view' });
  if (viewOnly) {
    append({ kind: 'reload' });
  } else if (published) {
    const action = { type: 'replace', cell: cell(date, 'dr-a'), doctorId: 'dr-c' };
    append({ kind: 'refuse', action, editing: false, refusal: 'read-only' });
    edit(action, m => writeKindOverrides(editCall(m, cell(date, 'dr-a'), 'dr-c'),
      new Map([[`${date}|day`, 'cover']])));
    append({ kind: 'view', editing: false });
    append({ kind: 'discard', editing: false, refusal: 'read-only' });
    append({ kind: 'discard' }, m => restoreEditorSnapshot(m, { draft: [...latestCalls(m)], pinned: [], kinds: new Map() }));
  } else if (excess) {
    edit({ type: 'remove-one', cell: cell(date, 'dr-c') }, m => editCall(m, cell(date, 'dr-c'), null, count));
    undo();
    edit({ type: 'remove-all', cell: cell(date) }, m => removeSlotCalls(m, cell(date)));
    undo();
  } else {
    const source = cell(date, count === 1 ? undefined : 'dr-a');
    edit({ type: 'replace', cell: source, doctorId: 'dr-c' }, m => editCall(m, source, 'dr-c', count));
    append({ kind: 'reload' });
    undo();
    append({ kind: 'stale-restore', refusal: 'stale' });
    const a = cell(date, count === 1 ? undefined : 'dr-a');
    const b = cell(later, count === 1 ? undefined : 'dr-b');
    edit({ type: 'swap', a, b }, m => {
      const swap = commitSwapEditor(m, swapIndividualCalls(m.draft, a, b), [a, b],
        new Map(Object.entries(m.pendingKinds ?? {})), () => count)!;
      return writeKindOverrides(swap.month, swap.kinds);
    });
    undo();
    edit({ type: 'toggle-pin', cell: source }, m => toggleCallPin(m, source));
    undo();
    edit({ type: 'remove-one', cell: source }, m => editCall(m, source, null, count));
    edit({ type: 'add', cell: cell(date), doctorId: 'dr-d' }, m => editCall(m, cell(date), 'dr-d', count, 'add'));
    append({ kind: 'wrong-context', refusal: 'wrong-context' });
    append({ kind: 'stale', action: { type: 'toggle-pin', cell: cell(date, 'dr-d') }, refusal: 'stale' });
    append({ kind: 'refuse', action: { type: 'remove-one', cell: cell(date, 'dr-a') }, refusal: 'invalid-source' });
    append({ kind: 'refuse', action: { type: 'add', cell: cell(date), doctorId: 'dr-d' }, refusal: 'duplicate' });
    append({ kind: 'discard', refusal: 'unpublished' });
  }
  scripts.push({ name, initialState: JSON.stringify(initial), steps });
  goldens.push({ name, steps: expected });
}

scenario('legacy-count-one', inventedState(1), 1);
scenario('team', inventedState(2), 2);
scenario('excess-calls', inventedState(2, false, true), 2, false, true);
scenario('published', inventedState(1, true), 1, true);
const duplicateState = inventedState(2);
const duplicateMonth = duplicateState.departments[0]!.months[month]!;
duplicateMonth.draft = [call('dr-a', '2026-04-02'), call('dr-a', '2026-04-02')];
duplicateMonth.pinned = [...duplicateMonth.draft];
scenario('duplicate-breaks', duplicateState, 2, false, false, true);

const outputs = new Map([
  [join(fixtures, 'rota-script.json'), { departmentId, month, scenarios: scripts }],
  [join(fixtures, 'rota-goldens.json'), { scenarios: goldens }],
]);
let stale = false;
for (const [path, value] of outputs) {
  const expected = `${JSON.stringify(value, null, 2)}\n`;
  if (process.argv.includes('--check')) {
    let actual: string | undefined;
    try { actual = readFileSync(path, 'utf8'); } catch { /* Missing files are stale. */ }
    if (actual !== expected) { console.error(`stale or missing Rota fixture: ${path}`); stale = true; }
  } else {
    writeFileSync(path, expected);
    console.log(`wrote ${path}`);
  }
}
if (stale) process.exitCode = 1;
