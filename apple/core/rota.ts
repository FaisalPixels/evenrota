import {
  callsForSlotDate,
  isISODate,
  monthDates,
  monthOf,
  slotPresence,
  slotStaffingCount,
  slotCandidates,
  validateRota,
  weekendDaysProblem,
} from '@rota/engine';
import type { Call, CandidateNote, GenerateOptions, GenerateResult, ISODate, MonthKey, RuleBreak, Slot, ValidateInput, WhatWouldItTake } from '@rota/engine';
import { solveTimeoutMs } from '../../apps/web/src/engine/solveBudget';
import { prepareGeneration, commitGeneration, generationInput, inputFingerprint } from '../../apps/web/src/features/rota/generation';
import { emptyMonth } from '../../apps/web/src/state/factory';
import { monthInput, slotIdentityParts } from '../../apps/web/src/state/selectors';
import { affectedDoctors, diffCallBackHours, diffCalls, hasUnpublishedChanges, publish } from '../../apps/web/src/features/publish/revisions';
import { publicationReviewInputs } from '../../apps/web/src/features/publish/review';
import { deadlineCountdown } from '../../apps/web/src/features/inputs/ops';
import { openingBalanceResolved, openingBalanceState } from '../../apps/web/src/features/setup/openingBalance';
import { newNextMonthBoundaryHardBreaks, nextMonthBoundaryInputs, nextMonthBoundarySnapshot } from '../../apps/web/src/features/rota/boundary';
import {
  canonicalJson,
  clearEditorKinds,
  commitSwapEditor,
  ordinaryNewBreaks,
  restoreEditorSnapshot,
  snapshotEditorState,
  sortForCover,
  swapNewBreaks,
  writeKindOverrides,
} from '../../apps/web/src/features/rota/editor';
import type { EditorSnapshot } from '../../apps/web/src/features/rota/editor';
import {
  CallEditError,
  editCall,
  removeSlotCalls,
  sourceCall,
  swapIndividualCalls,
  toggleCallPin,
  transitionKey,
  callBackMax,
  parseCallBackHours,
  setCallBackHours,
  applyDraftCalls,
} from '../../apps/web/src/features/rota/ops';
import type { CellIdentity } from '../../apps/web/src/features/rota/ops';
import { isPublished, latestCalls } from '../../apps/web/src/state/selectors';
import type { AppState, DepartmentRecord, MonthRecord } from '../../apps/web/src/state/types';

export const ROTA_KINDS = [
  'rotaView',
  'rotaCandidates',
  'rotaPreviewEdit',
  'rotaCommitEdit',
  'rotaRestoreSnapshot',
  'rotaDiscardChanges',
  'rotaPrepareGeneration',
  'rotaCommitGeneration',
  'rotaPrepareExplanation',
  'rotaPreviewExplanation',
  'rotaCommitExplanation',
  'rotaPreviewPublish',
  'rotaCommitPublish',
  'rotaRevisionHistory',
] as const;

export type RotaKind = (typeof ROTA_KINDS)[number];

export interface RotaReply {
  value: unknown;
  idsUsed: 0;
}

export type RotaAction =
  | { type: 'add'; cell: CellIdentity; doctorId: string }
  | { type: 'replace'; cell: CellIdentity; doctorId: string }
  | { type: 'remove-one'; cell: CellIdentity }
  | { type: 'remove-all'; cell: Pick<CellIdentity, 'date' | 'slotId'> }
  | { type: 'toggle-pin'; cell: CellIdentity }
  | { type: 'set-call-back'; cell: CellIdentity; raw: string }
  | { type: 'apply-explanation'; target: { date: ISODate; slotId: string }; token: string; explanation: WhatWouldItTake }
  | { type: 'swap'; a: CellIdentity; b: CellIdentity };

interface RotaRequest {
  state: AppState;
  departmentId: string;
  month: MonthKey;
  editing: boolean;
  today?: ISODate;
  action?: RotaAction;
  token?: string;
  snapshot?: RotaUndoSnapshot;
  generation?: RotaGeneration;
  preparation?: RotaGenerationPreparation;
  result?: GenerateResult;
  now?: string;
  cancelled?: boolean;
  target?: { date: ISODate; slotId: string };
  explanation?: WhatWouldItTake;
  note?: string;
}

interface RotaGeneration {
  mode: 'full' | 'partial';
  seed: number;
  from?: ISODate;
  options?: Omit<GenerateOptions, 'seed'>;
}

interface RotaGenerationPreparation extends RotaGeneration {
  departmentId: string;
  month: MonthKey;
  token: string;
}

interface EditorSnapshotData {
  draft: Call[];
  pinned: Call[];
  kinds: Record<string, 'swap' | 'cover'>;
}

interface RotaUndoSnapshot {
  departmentId: string;
  month: MonthKey;
  expectedToken: string;
  editor: EditorSnapshotData;
}

interface Context {
  state: AppState;
  departmentId: string;
  month: MonthKey;
  editing: boolean;
  today?: ISODate;
  record: DepartmentRecord;
  monthRecord: MonthRecord;
  input: ReturnType<typeof monthInput>;
  token: string;
  proposalToken: string;
}

interface Refusal {
  code: string;
  message?: string;
}

interface Proposal {
  accepted: boolean;
  token: string;
  refusal?: Refusal;
  action: RotaAction;
  month: MonthRecord;
  before: ReturnType<typeof validateRota>;
  after: ReturnType<typeof validateRota>;
  addedBreaks: RuleBreak[];
  strictBreaks: RuleBreak[];
  softBreaks: RuleBreak[];
}

const GROUP_ORDER: CandidateNote['status'][] = ['free', 'would-break', 'busy', 'blocked'];

export function isRotaKind(kind: string): kind is RotaKind {
  return (ROTA_KINDS as readonly string[]).includes(kind);
}

export function runRota(kind: RotaKind, payload: unknown): RotaReply {
  const request = (payload ?? {}) as RotaRequest;
  if ((kind === 'rotaPrepareGeneration' || kind === 'rotaCommitGeneration') &&
      !request.state?.departments?.some(record => record.department.id === request.departmentId)) {
    return { value: { ok: false, refusal: { code: 'not-shown' } }, idsUsed: 0 };
  }
  const context = contextOf(request);
  switch (kind) {
    case 'rotaView':
      return { value: rotaView(context), idsUsed: 0 };
    case 'rotaCandidates':
      return { value: rotaCandidates(context, request.action), idsUsed: 0 };
    case 'rotaPreviewEdit':
      return { value: previewEdit(context, request.action), idsUsed: 0 };
    case 'rotaCommitEdit':
      return { value: commitEdit(context, request.action, request.token), idsUsed: 0 };
    case 'rotaRestoreSnapshot':
      return { value: restoreSnapshot(context, request.snapshot), idsUsed: 0 };
    case 'rotaDiscardChanges':
      return { value: discardChanges(context), idsUsed: 0 };
    case 'rotaPrepareGeneration':
      return { value: prepareRotaGeneration(context, request.generation), idsUsed: 0 };
    case 'rotaCommitGeneration':
      return { value: commitRotaGeneration(context, request), idsUsed: 0 };
    case 'rotaPrepareExplanation':
      return { value: prepareExplanation(context, request.target), idsUsed: 0 };
    case 'rotaPreviewExplanation':
      return { value: previewExplanation(context, request), idsUsed: 0 };
    case 'rotaCommitExplanation':
      return { value: commitExplanation(context, request), idsUsed: 0 };
    case 'rotaPreviewPublish':
      return { value: previewPublish(context), idsUsed: 0 };
    case 'rotaCommitPublish':
      return { value: commitPublish(context, request), idsUsed: 0 };
    case 'rotaRevisionHistory':
      return { value: revisionHistory(context), idsUsed: 0 };
  }
}

function contextOf(request: RotaRequest): Context {
  if (!request.state || !Array.isArray(request.state.departments)) throw new Error('The request has no AppState departments.');
  const record = request.state.departments.find((item) => item.department.id === request.departmentId);
  if (!record) throw new Error(`There is no department "${request.departmentId}".`);
  monthDates(request.month);
  const monthRecord = record.months[request.month] ?? emptyMonth(request.month);
  const input = monthInput(record, request.month);
  const identity = {
    departmentId: request.departmentId,
    month: request.month,
    editing: request.editing === true,
    monthInput: input,
    draft: monthRecord.draft,
    pinned: monthRecord.pinned,
    revisions: monthRecord.revisions,
    revisionCount: monthRecord.revisions.length,
    pendingKinds: monthRecord.pendingKinds,
  };
  const boundarySnapshot = nextMonthBoundarySnapshot(record, request.month);
  const proposalIdentity = boundarySnapshot ? { ...identity, nextMonthBoundary: boundarySnapshot } : identity;
  return {
    state: request.state,
    departmentId: request.departmentId,
    month: request.month,
    editing: request.editing === true,
    today: request.today,
    record,
    monthRecord,
    input,
    token: canonicalJson(identity),
    proposalToken: canonicalJson(proposalIdentity),
  };
}

function rotaView(context: Context) {
  const { record, monthRecord, input, month, today } = context;
  if (!today || !isISODate(today)) throw new Error('rotaView requires today as a valid YYYY-MM-DD date.');
  const published = isPublished(monthRecord);
  const dirty = hasUnpublishedChanges(monthRecord);
  const shownCalls = published && !context.editing ? latestCalls(monthRecord) : monthRecord.draft;
  const shownPins = published && !context.editing ? [] : monthRecord.pinned;
  const validationError = weekendDaysProblem(input.department.weekendDays);
  const validation = validationError
    ? { breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 } as ReturnType<typeof validateRota>
    : validateRota({ ...input, calls: shownCalls });
  const dates = monthDates(month);
  const departmentSlots = record.department.slots;
  const knownSlotIds = new Set(departmentSlots.map((slot) => slot.id));
  const extraSlotIds = [...new Set(shownCalls.filter((call) => monthOf(call.date) === month && !knownSlotIds.has(call.slotId)).map((call) => call.slotId))];
  const slots = [
    ...departmentSlots.map((slot) => slotView(slot, shownCalls, shownPins, validation.breaks, dates, record)),
    ...extraSlotIds.map((slotId) => ({
      id: slotId,
      name: slotId,
      presence: null,
      identityParts: [],
      missingSlot: true,
      holders: shownCalls.filter((call) => call.slotId === slotId && monthOf(call.date) === month).map((call) => holderView(call, record, shownPins)),
      cells: dates.map((date) => ({
        date,
        required: 0,
        assigned: callsForSlotDate(shownCalls, date, slotId).length,
        missing: 0,
        holders: callsForSlotDate(shownCalls, date, slotId).map((call) => holderView(call, record, shownPins)),
        breaks: associatedBreaks(validation.breaks, date, slotId),
      })),
    })),
  ];
  const capacityCells = slots.flatMap((slot) => slot.cells.map((cell) => ({ slotId: slot.id, ...cell })));
  const affectedCells = validationError
    ? new Set(capacityCells.filter((cell) => cell.missing > 0).map((cell) => `${cell.date}|${cell.slotId}`)).size
    : new Set(validation.empty.map((empty) => `${empty.date}|${empty.slotId}`)).size;
  const missingPlacesTotal = validationError
    ? capacityCells.reduce((total, cell) => total + cell.missing, 0)
    : validation.empty.reduce((total, empty) => total + (empty.missing ?? 1), 0);
  const dueDate = monthRecord.dueDate;
  const dueDateSummary = dueDate && !published
    ? { date: dueDate, ...deadlineCountdown(dueDate, today) }
    : null;
  return {
    departmentId: context.departmentId,
    month,
    dates: dates.map((date) => ({ date })),
    slots,
    validation,
    ...(validationError ? { validationError } : {}),
    breaks: identifiedBreaks(validation.breaks),
    capacity: { required: slots.flatMap((slot) => slot.cells).reduce((sum, cell) => sum + cell.required, 0),
      assigned: slots.flatMap((slot) => slot.cells).reduce((sum, cell) => sum + cell.assigned, 0),
      missingPlaces: missingPlacesTotal,
      affectedCells },
    published,
    dirty,
    neverGenerated: shownCalls.length === 0 && monthRecord.lastGeneration === undefined,
    editing: context.editing,
    openingBalance: {
      firstMonth: record.firstMonth,
      state: openingBalanceState(record),
      resolved: openingBalanceResolved(record),
      appliesToMonth: record.firstMonth === month,
    },
    dueDate: dueDateSummary,
    actions: {
      canEdit: !validationError && (!published || context.editing),
      canMakeChanges: !validationError && published && !context.editing,
      canDiscardChanges: published && context.editing,
      canPublish: !validationError && (!published || dirty),
      canUndo: false,
    },
    token: context.token,
  };
}

function slotView(
  slot: Slot,
  calls: Call[],
  pinned: Call[],
  breaks: RuleBreak[],
  dates: ISODate[],
  record: DepartmentRecord,
) {
  return {
    id: slot.id,
    name: slot.name,
    presence: slotPresence(slot),
    identityParts: slotIdentityParts(slot, record.department.slots),
    holders: calls.filter((call) => call.slotId === slot.id && dates.includes(call.date)).map((call) =>
      holderView(call, record, pinned)),
    cells: dates.map((date) => {
      const required = requiredOn(record, date, slot.id);
      const holders = callsForSlotDate(calls, date, slot.id);
      return {
        date,
        required,
        assigned: holders.length,
        missing: Math.max(0, required - holders.length),
        holders: holders.map((call) => holderView(call, record, pinned)),
        breaks: associatedBreaks(breaks, date, slot.id),
      };
    }),
  };
}

function holderView(call: Call, record: DepartmentRecord | undefined, pinned: Call[]) {
  const doctor = record?.department.doctors.find((item) => item.id === call.doctorId);
  return {
    ...call,
    date: call.date,
    slotId: call.slotId,
    doctorId: call.doctorId,
    doctorName: doctor?.name ?? call.doctorId,
    pinned: pinned.some((item) => item.date === call.date && item.slotId === call.slotId && item.doctorId === call.doctorId),
  };
}

function associatedBreaks(breaks: RuleBreak[], date: ISODate, slotId: string) {
  return identifiedBreaks(breaks).filter((item) => item.dates.includes(date) && item.slotIds.includes(slotId));
}

function identifiedBreaks(breaks: RuleBreak[]) {
  const occurrences = new Map<string, number>();
  return breaks.map((item) => {
    const key = canonicalJson([item.ruleId, item.dates, item.slotIds, item.message]);
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    return { ...item, id: `rota.break.${canonicalJson([item.ruleId, item.dates, item.slotIds, item.message, occurrence])}` };
  });
}

function rotaCandidates(context: Context, action: RotaAction | undefined) {
  const refusal = validateCandidateAction(context, action);
  if (refusal) return { ok: false, refusal, token: context.token, groups: [], candidates: [], fairness: [] };
  if (!action || action.type !== 'add' && action.type !== 'replace') {
    return { ok: false, refusal: { code: 'invalid-action' }, token: context.token, groups: [], candidates: [], fairness: [] };
  }
  const { cell } = action;
  const input: ValidateInput = { ...context.input, calls: context.monthRecord.draft };
  const candidates = slotCandidates(input, cell.date, cell.slotId);
  const fairness = validateRota(input).fairness.map((row) => ({ ...row, doctorId: row.doctorId, total: row.total }));
  const fairnessTotal = (doctorId: string) => fairness.find((row) => row.doctorId === doctorId)?.total ?? 0;
  const coverMode = isPublished(context.monthRecord) && context.editing;
  const groups = GROUP_ORDER.map((status) => {
    let group = candidates.filter((candidate) => candidate.status === status);
    if (coverMode) group = sortForCover(group.map((candidate) => ({ ...candidate, fairnessTotal: fairnessTotal(candidate.doctorId) })));
    return { status, candidates: group };
  }).filter((group) => group.candidates.length > 0);
  return {
    ok: true,
    token: context.token,
    coverMode,
    source: action.type === 'replace' ? sourceCall(context.monthRecord.draft, cell) : null,
    groups,
    candidates: groups.flatMap((group) => group.candidates),
    fairness,
  };
}

function previewEdit(context: Context, action: RotaAction | undefined) {
  const proposal = buildProposal(context, action);
  return {
    accepted: proposal.accepted,
    token: proposal.token,
    ...(proposal.refusal ? { refusal: proposal.refusal } : {}),
    action: proposal.action,
    before: proposal.before,
    after: proposal.after,
    addedBreaks: proposal.addedBreaks,
    strictBreaks: proposal.strictBreaks,
    softBreaks: proposal.softBreaks,
  };
}

function commitEdit(context: Context, action: RotaAction | undefined, token: string | undefined) {
  if (!token || token !== context.proposalToken) return { ok: false, refusal: { code: 'stale' } satisfies Refusal };
  const proposal = buildProposal(context, action);
  if (!proposal.accepted) return { ok: false, refusal: proposal.refusal ?? { code: 'refused' } };
  const previous = snapshotEditorState(context.monthRecord, new Map(Object.entries(context.monthRecord.pendingKinds ?? {})));
  const state = updateMonth(context.state, context.departmentId, context.month, proposal.month);
  const nextContext = contextOf({ ...context, state });
  const snapshot: RotaUndoSnapshot = {
    departmentId: context.departmentId,
    month: context.month,
    expectedToken: nextContext.token,
    editor: snapshotData(previous),
  };
  return { ok: true, state, snapshot };
}

function buildProposal(context: Context, action: RotaAction | undefined): Proposal {
  const emptyValidation = validateRota({ ...context.input, calls: context.monthRecord.draft });
  const invalid = (code: string, message?: string): Proposal => ({
    accepted: false,
    token: context.proposalToken,
    refusal: { code, ...(message ? { message } : {}) },
    action: action ?? { type: 'remove-all', cell: { date: `${context.month}-01`, slotId: '' } },
    month: context.monthRecord,
    before: emptyValidation,
    after: emptyValidation,
    addedBreaks: [],
    strictBreaks: [],
    softBreaks: [],
  });
  if (!action) return invalid('invalid-action');
  if (isPublished(context.monthRecord) && !context.editing) return invalid('read-only');
  if (action.type === 'apply-explanation') {
    const result = previewExplanation(context, { ...context, ...action });
    if (!result.accepted || !('before' in result)) {
      return invalid(result.refusal?.code ?? 'refused');
    }
    return {
      ...result,
      action,
      month: writeKindOverrides(applyDraftCalls(context.monthRecord, action.explanation.calls!), new Map()),
    };
  }
  const checked = validateEditAction(context, action);
  if (checked) return invalid(checked.code, checked.message);

  let proposedMonth: MonthRecord;
  let kinds = new Map(Object.entries(context.monthRecord.pendingKinds ?? {})) as Map<string, 'swap' | 'cover' | 'assign'>;
  try {
    if (action.type === 'add') {
      const required = requiredOn(context.record, action.cell.date, action.cell.slotId);
      proposedMonth = editCall(context.monthRecord, action.cell, action.doctorId, required, 'add');
      kinds = clearEditorKinds(kinds, action.cell, undefined, action.doctorId);
      if (coverMode(context) && action.doctorId) setCoverKind(kinds, context, action.cell, undefined, action.doctorId);
    } else if (action.type === 'replace') {
      const source = sourceCall(context.monthRecord.draft, action.cell);
      const required = requiredOn(context.record, action.cell.date, action.cell.slotId);
      proposedMonth = editCall(context.monthRecord, action.cell, action.doctorId, required);
      kinds = clearEditorKinds(kinds, action.cell, source?.doctorId, action.doctorId);
      if (coverMode(context) && action.doctorId) setCoverKind(kinds, context, action.cell, source?.doctorId, action.doctorId);
    } else if (action.type === 'remove-one') {
      const source = sourceCall(context.monthRecord.draft, action.cell);
      proposedMonth = editCall(context.monthRecord, action.cell, null, requiredOn(context.record, action.cell.date, action.cell.slotId));
      kinds = clearEditorKinds(kinds, action.cell, source?.doctorId);
    } else if (action.type === 'remove-all') {
      proposedMonth = removeSlotCalls(context.monthRecord, action.cell);
      if (proposedMonth === context.monthRecord) return invalid('no-op');
      kinds = clearEditorKinds(kinds, action.cell);
    } else if (action.type === 'set-call-back') {
      const slot = context.record.department.slots.find(s => s.id === action.cell.slotId)!;
      const max = callBackMax(slot, action.cell.date, context.record.department);
      proposedMonth = setCallBackHours(context.monthRecord, action.cell, parseCallBackHours(action.raw, max), max);
    } else if (action.type === 'toggle-pin') {
      proposedMonth = toggleCallPin(context.monthRecord, action.cell);
      if (proposedMonth === context.monthRecord) return invalid('invalid-source');
    } else {
      const cells = [action.a, action.b];
      const swappedCalls = swapIndividualCalls(context.monthRecord.draft, action.a, action.b);
      const result = commitSwapEditor(context.monthRecord, swappedCalls, cells, kinds, (date, slotId) => requiredOn(context.record, date, slotId));
      if (!result) return invalid('no-op');
      proposedMonth = result.month;
      kinds = result.kinds;
    }
  } catch (error) {
    if (error instanceof CallEditError) {
      return invalid(error.code === 'capacity' ? 'capacity' : error.code === 'missing' || error.code === 'ambiguous' ? 'invalid-source' : error.code);
    }
    return invalid('invalid-action', error instanceof Error ? error.message : String(error));
  }

  proposedMonth = writeKindOverrides(proposedMonth, kinds);
  const before = validateRota({ ...context.input, calls: context.monthRecord.draft });
  const after = validateRota({ ...context.input, calls: proposedMonth.draft });
  const monthBreaks = action.type === 'swap' ? swapNewBreaks(before.breaks, after.breaks) : ordinaryNewBreaks(before.breaks, after.breaks);
  const boundary = nextMonthBoundaryInputs(context.record, context.month, context.monthRecord.draft, proposedMonth.draft);
  const boundaryBreaks = boundary
    ? newNextMonthBoundaryHardBreaks(validateRota(boundary.before).breaks, validateRota(boundary.after).breaks)
    : [];
  const addedBreaks = [...monthBreaks, ...boundaryBreaks];
  const newHard = addedBreaks.filter((item) => item.strength === 'hard');
  const refusal = newHard.length > 0
    ? { code: 'new-hard', message: newHard.map((item) => item.message).join('\n') }
    : undefined;
  return {
    accepted: refusal === undefined,
    token: context.proposalToken,
    ...(refusal ? { refusal } : {}),
    action,
    month: proposedMonth,
    before,
    after,
    addedBreaks,
    strictBreaks: addedBreaks.filter((item) => item.strength === 'strict'),
    softBreaks: addedBreaks.filter((item) => item.strength === 'soft'),
  };
}

function validateCandidateAction(context: Context, action: RotaAction | undefined): Refusal | undefined {
  if (!action || action.type !== 'add' && action.type !== 'replace') return { code: 'invalid-action' };
  return validateCell(context, action.cell, action.type === 'replace', true);
}

function validateEditAction(context: Context, action: RotaAction): Refusal | undefined {
  switch (action.type) {
    case 'add':
      return validateCell(context, action.cell, false, true);
    case 'replace':
      return validateCell(context, action.cell, true, true);
    case 'remove-one':
    case 'toggle-pin':
      return validateCell(context, action.cell, true, false);
    case 'set-call-back': {
      const refusal = validateCell(context, action.cell, true, false);
      if (refusal) return refusal;
      if (typeof action.raw !== 'string') return { code: 'invalid-action' };
      const slot = context.record.department.slots.find(s => s.id === action.cell.slotId)!;
      return slotPresence(slot) === 'home' ? undefined : { code: 'not-home-call' };
    }
    case 'remove-all':
      return validateCell(context, action.cell, false, false);
    case 'swap': {
      const a = validateCell(context, action.a, true, true);
      if (a) return a;
      return validateCell(context, action.b, true, true);
    }
    default:
      return { code: 'invalid-action' };
  }
}

function validateCell(context: Context, cell: CellIdentity, requireSource: boolean, requireRunning: boolean): Refusal | undefined {
  if (!cell || !isISODate(cell.date) || monthOf(cell.date) !== context.month) return { code: 'invalid-date' };
  const slot = context.record.department.slots.find((item) => item.id === cell.slotId);
  if (!slot) return { code: 'invalid-slot' };
  const required = requiredOn(context.record, cell.date, cell.slotId);
  if (requireRunning && required <= 0) return { code: 'capacity', message: 'The Slot is not running on this date.' };
  if (requireSource) {
    if (required > 1 && cell.doctorId === undefined) return { code: 'invalid-source' };
    try {
      const source = sourceCall(context.monthRecord.draft, cell);
      if (!source) return { code: 'invalid-source' };
    } catch {
      return { code: 'invalid-source' };
    }
  }
  return undefined;
}

function requiredOn(record: DepartmentRecord, date: ISODate, slotId: string): number {
  const slot = record.department.slots.find((item) => item.id === slotId);
  if (!slot) return 0;
  const holiday = record.department.holidays.some((item) => item.from <= date && date <= item.to);
  return slotStaffingCount(slot, date, record.department.weekendDays, holiday);
}

function coverMode(context: Context): boolean {
  return isPublished(context.monthRecord) && context.editing;
}

function setCoverKind(kinds: Map<string, 'swap' | 'cover' | 'assign'>, context: Context, cell: CellIdentity, from: string | undefined, to: string) {
  const required = requiredOn(context.record, cell.date, cell.slotId);
  const team = required > 1 || callsForSlotDate(context.monthRecord.draft, cell.date, cell.slotId).length > 1;
  kinds.set(team ? transitionKey({ ...cell, from, to }) : `${cell.date}|${cell.slotId}`, 'cover');
}

function snapshotData(snapshot: EditorSnapshot): EditorSnapshotData {
  return {
    draft: JSON.parse(JSON.stringify(snapshot.draft)) as Call[],
    pinned: JSON.parse(JSON.stringify(snapshot.pinned)) as Call[],
    kinds: Object.fromEntries(snapshot.kinds) as EditorSnapshotData['kinds'],
  };
}

function restoreSnapshot(context: Context, snapshot: RotaUndoSnapshot | undefined) {
  if (!snapshot || snapshot.departmentId !== context.departmentId || snapshot.month !== context.month) {
    return { ok: false, refusal: { code: 'wrong-context' } };
  }
  if (snapshot.expectedToken !== context.token) return { ok: false, refusal: { code: 'stale' } };
  if (isPublished(context.monthRecord) && !context.editing) return { ok: false, refusal: { code: 'read-only' } };
  const editor: EditorSnapshot = {
    draft: snapshot.editor.draft,
    pinned: snapshot.editor.pinned,
    kinds: new Map(Object.entries(snapshot.editor.kinds)),
  };
  const nextMonth = restoreEditorSnapshot(context.monthRecord, editor);
  const state = updateMonth(context.state, context.departmentId, context.month, nextMonth);
  const restoredContext = contextOf({ ...context, state });
  const inverse: RotaUndoSnapshot = {
    departmentId: context.departmentId,
    month: context.month,
    expectedToken: restoredContext.token,
    editor: snapshotData(snapshotEditorState(context.monthRecord, new Map(Object.entries(context.monthRecord.pendingKinds ?? {})))),
  };
  return { ok: true, state, snapshot: inverse };
}

function publicationChanges(context: Context, changes: ReturnType<typeof diffCalls>) {
  const doctorName = (id: string | undefined) => id
    ? context.record.department.doctors.find(doctor => doctor.id === id)?.name ?? id
    : null;
  return changes.map(change => ({
    ...change,
    slotName: context.record.department.slots.find(slot => slot.id === change.slotId)?.name ?? change.slotId,
    fromName: doctorName(change.from),
    toName: doctorName(change.to),
  }));
}

function previewPublish(context: Context) {
  const { monthRecord } = context;
  const last = monthRecord.revisions.at(-1);
  const refusal = last && !context.editing ? { code: 'read-only' }
    : last && !hasUnpublishedChanges(monthRecord) ? { code: 'unchanged' } : undefined;
  const reviewInputs = publicationReviewInputs(context.record, context.month);
  const validation = validateRota(reviewInputs.current);
  const followingValidation = reviewInputs.followingMonth
    ? validateRota(reviewInputs.followingMonth.input)
    : undefined;
  const nextHard = followingValidation?.breaks.filter(b => b.strength === 'hard') ?? [];
  const token = reviewInputs.followingMonth
    ? canonicalJson({ context: context.token, followingMonth: reviewInputs.fingerprint })
    : context.token;
  const changes = last
    ? diffCalls(last.calls, monthRecord.draft, 'assign', new Map(Object.entries(monthRecord.pendingKinds ?? {})))
    : [];
  return {
    accepted: !refusal,
    token,
    ...(refusal ? { refusal } : {}),
    number: last ? last.number + 1 : 0,
    first: !last,
    missingPlaces: validation.empty.reduce((total, empty) => total + (empty.missing ?? 1), 0),
    affectedCells: validation.empty.length,
    hardCount: validation.breaks.filter(b => b.strength === 'hard').length + nextHard.length,
    strictCount: validation.breaks.filter(b => b.strength === 'strict').length,
    breaks: identifiedBreaks(validation.breaks),
    ...(reviewInputs.followingMonth ? {
      followingMonth: {
        month: reviewInputs.followingMonth.month,
        breaks: identifiedBreaks(nextHard),
      },
    } : {}),
    changes: publicationChanges(context, changes),
    affectedDoctors: affectedDoctors(changes).map(id => ({
      id, name: context.record.department.doctors.find(doctor => doctor.id === id)?.name ?? id,
    })),
  };
}

function commitPublish(context: Context, request: RotaRequest) {
  const review = previewPublish(context);
  if (request.token !== review.token) return { ok: false, refusal: { code: 'stale' } };
  if (!review.accepted) return { ok: false, refusal: review.refusal };
  if (typeof request.now !== 'string' || !Number.isFinite(Date.parse(request.now)) ||
      request.note !== undefined && typeof request.note !== 'string') {
    return { ok: false, refusal: { code: 'invalid-publication' } };
  }
  const next = publish(context.monthRecord, request.now, request.note?.trim() || undefined,
    new Map(Object.entries(context.monthRecord.pendingKinds ?? {})));
  return {
    ok: true,
    state: updateMonth(context.state, context.departmentId, context.month, next),
    number: review.number,
  };
}

function revisionHistory(context: Context) {
  const revisions = context.monthRecord.revisions;
  return {
    departmentId: context.departmentId,
    month: context.month,
    revisions: [...revisions].reverse().map((revision, index) => {
      const previous = revisions[revisions.length - index - 2];
      return {
        ...revision,
        changes: publicationChanges(context, revision.changes),
        callBackHoursChanges: previous
          ? diffCallBackHours(previous.calls, revision.calls).map(change => ({
            ...change,
            doctorName: context.record.department.doctors.find(doctor => doctor.id === change.doctorId)?.name ?? change.doctorId,
            slotName: context.record.department.slots.find(slot => slot.id === change.slotId)?.name ?? change.slotId,
          }))
          : [],
        holders: revision.calls.map(call => ({
          ...call,
          doctorName: context.record.department.doctors.find(doctor => doctor.id === call.doctorId)?.name ?? call.doctorId,
          slotName: context.record.department.slots.find(slot => slot.id === call.slotId)?.name ?? call.slotId,
        })),
      };
    }),
  };
}

function discardChanges(context: Context) {
  if (!isPublished(context.monthRecord)) return { ok: false, refusal: { code: 'unpublished' } };
  if (!context.editing) return { ok: false, refusal: { code: 'read-only' } };
  const next = restoreEditorSnapshot(context.monthRecord, {
    draft: [...latestCalls(context.monthRecord)],
    pinned: [],
    kinds: new Map(),
  });
  return { ok: true, state: updateMonth(context.state, context.departmentId, context.month, next) };
}

function prepareRotaGeneration(context: Context, generation: RotaGeneration | undefined) {
  const refuse = (code: string) => ({ ok: false as const, refusal: { code } });
  if (!generation || !['full', 'partial'].includes(generation.mode) || !Number.isSafeInteger(generation.seed)) {
    return refuse('invalid-generation');
  }
  const { mode, seed, from, options } = generation;
  if (mode === 'partial' ? !from || !isISODate(from) || monthOf(from) !== context.month : from !== undefined) {
    return refuse('invalid-boundary');
  }
  if (options !== undefined && (options === null || typeof options !== 'object' || Array.isArray(options) ||
      Object.keys(options).some(key => key !== 'stageTimeLimitSeconds' && key !== 'softGap') ||
      options.stageTimeLimitSeconds !== undefined && (!Number.isFinite(options.stageTimeLimitSeconds) || options.stageTimeLimitSeconds <= 0) ||
      options.softGap !== undefined && (!Number.isFinite(options.softGap) || options.softGap < 0))) {
    return refuse('invalid-options');
  }
  if (isPublished(context.monthRecord)) {
    if (!context.editing) return refuse('read-only');
    if (mode === 'full') return refuse('published');
  }
  const plan = prepareGeneration({
    input: generationInput(context.record, context.month), draft: context.monthRecord.draft, pinned: context.monthRecord.pinned,
    revisions: context.monthRecord.revisions.length, seed, from, options,
  });
  const descriptor = { departmentId: context.departmentId, month: context.month, mode, seed,
    ...(from ? { from } : {}), ...(options ? { options } : {}) };
  const preparation: RotaGenerationPreparation = { ...descriptor, token: canonicalJson({ context: context.token, input: plan.base.inputFingerprint, ...descriptor }) };
  return {
    ok: true as const,
    input: plan.input,
    preparation,
    budgetMilliseconds: solveTimeoutMs(plan.input.options),
    snapshot: {
      departmentId: context.departmentId, month: context.month, expectedToken: context.token,
      editor: snapshotData(snapshotEditorState(context.monthRecord, new Map(Object.entries(context.monthRecord.pendingKinds ?? {})))),
    },
  };
}

function commitRotaGeneration(context: Context, request: RotaRequest) {
  const refuse = (code: string) => ({ ok: false, refusal: { code } });
  if (request.cancelled) return refuse('cancelled');
  const preparation = request.preparation;
  if (!preparation || preparation.departmentId !== context.departmentId || preparation.month !== context.month) {
    return refuse('wrong-context');
  }
  const prepared = prepareRotaGeneration(context, preparation);
  if (!prepared.ok) return prepared;
  if (preparation.token !== prepared.preparation.token) return refuse('stale');
  if (!request.now || !Number.isFinite(Date.parse(request.now))) return refuse('invalid-time');
  const result = request.result;
  if (!result || result.status === 'failed') return { ok: false, refusal: { code: 'failed', message: result?.followingMonthRefusal?.message } };
  if (!['optimal', 'time-limit'].includes(result.status) || !Array.isArray(result.calls) ||
      !result.calls.every(call => call && isISODate(call.date) && monthOf(call.date) === context.month &&
        typeof call.slotId === 'string' && typeof call.doctorId === 'string') || !Array.isArray(result.stages)) {
    return refuse('invalid-result');
  }
  const plan = prepareGeneration({
    input: generationInput(context.record, context.month), draft: context.monthRecord.draft, pinned: context.monthRecord.pinned,
    revisions: context.monthRecord.revisions.length, seed: preparation.seed, from: preparation.from,
    options: preparation.options,
  });
  const decision = commitGeneration({
    record: context.record, month: context.month, plan, result, now: request.now,
    currentInputFingerprint: inputFingerprint(generationInput(context.record, context.month)),
  });
  if (decision.outcome !== 'applied') return refuse(decision.outcome);
  const state = updateMonth(context.state, context.departmentId, context.month, decision.month);
  const snapshot = { ...prepared.snapshot, expectedToken: contextOf({ ...context, state }).token };
  return { ok: true, state, snapshot };
}

function updateMonth(state: AppState, departmentId: string, month: MonthKey, next: MonthRecord): AppState {
  return {
    ...state,
    departments: state.departments.map((record) => record.department.id === departmentId
      ? { ...record, months: { ...record.months, [month]: next } }
      : record),
  };
}

function prepareExplanation(context: Context, target: RotaRequest['target']) {
  const refuse = (code: string) => ({ ok: false as const, refusal: { code } });
  if (isPublished(context.monthRecord)) return refuse('published');
  if (!target) return refuse('invalid-action');
  const refusal = validateCell(context, target, false, true);
  if (refusal) return { ok: false as const, refusal };
  if (callsForSlotDate(context.monthRecord.draft, target.date, target.slotId).length >= requiredOn(context.record, target.date, target.slotId)) {
    return refuse('not-short');
  }
  return {
    ok: true as const,
    token: context.proposalToken,
    input: {
      input: { ...context.input, pinned: context.monthRecord.pinned, options: { seed: context.monthRecord.lastGeneration?.seed ?? 1 } },
      current: context.monthRecord.draft, date: target.date, slotId: target.slotId,
    },
    budgetMilliseconds: solveTimeoutMs(),
  };
}

function previewExplanation(context: Context, request: RotaRequest) {
  const refuse = (code: string, message?: string) => ({ accepted: false as const, token: context.proposalToken, refusal: { code },
    message, newlyEmpty: [], addedBreaks: [], strictBreaks: [], softBreaks: [], changes: [] });
  if (request.token !== context.proposalToken) return refuse('stale');
  const prepared = prepareExplanation(context, request.target);
  if (!prepared.ok) return refuse(prepared.refusal.code);
  const result = request.explanation;
  if (!result?.possible || !Array.isArray(result.calls)) return refuse('impossible', result?.message);
  if (result.date !== request.target!.date || result.slotId !== request.target!.slotId ||
      !result.calls.every(call => call && isISODate(call.date) && monthOf(call.date) === context.month &&
        typeof call.slotId === 'string' && typeof call.doctorId === 'string')) return refuse('invalid-result');
  if (callsForSlotDate(result.calls, result.date, result.slotId).length < requiredOn(context.record, result.date, result.slotId)) {
    return refuse('not-filled');
  }
  if (context.monthRecord.pinned.some(pin => !result.calls!.some(call =>
    call.date === pin.date && call.slotId === pin.slotId && call.doctorId === pin.doctorId))) {
    return refuse('pinned');
  }
  const before = validateRota({ ...context.input, calls: context.monthRecord.draft });
  const after = validateRota({ ...context.input, calls: result.calls });
  const monthBreaks = ordinaryNewBreaks(before.breaks, after.breaks);
  const boundary = nextMonthBoundaryInputs(context.record, context.month, context.monthRecord.draft, result.calls);
  const boundaryBreaks = boundary
    ? newNextMonthBoundaryHardBreaks(validateRota(boundary.before).breaks, validateRota(boundary.after).breaks)
    : [];
  const addedBreaks = [...monthBreaks, ...boundaryBreaks];
  const newHard = addedBreaks.filter(b => b.strength === 'hard');
  const newlyEmpty = after.empty.flatMap(empty => {
    const previous = before.empty.find(item => item.date === empty.date && item.slotId === empty.slotId);
    const additionalMissing = (empty.missing ?? 1) - (previous ? previous.missing ?? 1 : 0);
    return additionalMissing > 0 ? [{
      date: empty.date, slotId: empty.slotId,
      slotName: context.record.department.slots.find(slot => slot.id === empty.slotId)?.name ?? empty.slotId,
      missing: empty.missing ?? 1, additionalMissing,
    }] : [];
  });
  const doctorName = (id: string | undefined) => id ? context.record.department.doctors.find(d => d.id === id)?.name ?? id : null;
  return {
    accepted: newHard.length === 0, token: context.proposalToken, before, after,
    message: result.message, newlyEmpty,
    ...(newHard.length ? { refusal: { code: 'new-hard', message: newHard.map(b => b.message).join('\n') } } : {}),
    addedBreaks, strictBreaks: addedBreaks.filter(b => b.strength === 'strict'), softBreaks: addedBreaks.filter(b => b.strength === 'soft'),
    changes: diffCalls(context.monthRecord.draft, result.calls).map(change => ({
      ...change, slotName: context.record.department.slots.find(s => s.id === change.slotId)?.name ?? change.slotId,
      fromName: doctorName(change.from), toName: doctorName(change.to),
    })),
  };
}

function commitExplanation(context: Context, request: RotaRequest) {
  const preview = previewExplanation(context, request);
  if (!preview.accepted) return { ok: false, refusal: preview.refusal };
  const next = writeKindOverrides(applyDraftCalls(context.monthRecord, request.explanation!.calls!), new Map());
  const state = updateMonth(context.state, context.departmentId, context.month, next);
  return {
    ok: true, state,
    snapshot: { departmentId: context.departmentId, month: context.month,
      expectedToken: contextOf({ ...context, state }).token,
      editor: snapshotData(snapshotEditorState(context.monthRecord, new Map(Object.entries(context.monthRecord.pendingKinds ?? {})))) },
  };
}
