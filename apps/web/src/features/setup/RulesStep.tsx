import { Fragment, useId, useState } from 'react';
import type { Grade, Id, RuleSettings, Strength } from '@rota/engine';
import { RULES, ruleSetting } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Dialog, Field, Select, Table } from '../../ui';
import { useDepartmentEditor } from './useDepartment';
import { Checkbox } from './WeekdayPicker';
import { gradeSelection, patchRule, presetFor, resetRulesToPreset, setClinicPostCallPart, setLateFinishAfter, setRuleGradeLimit, setTrainingLevelLimit } from './ops';
import { webOpDeps } from './opDeps';
import { RulePacksPanel } from './RulePacksPanel';

/** The 28 configurable engine rules (every non-structural RULES id). */
type ConfigurableId =
  | 'maxConsecutiveNights' | 'maxConsecutiveLongShifts' | 'maxConsecutiveDays'
  | 'noQuickReturn' | 'postCallOff' | 'rollingHours' | 'dayOffPer7' | 'maxShiftLength'
  | 'orDay' | 'academicDay' | 'academicPostCall' | 'clinicPostCall'
  | 'callGap' | 'minRest' | 'spacing' | 'weeklyHours'
  | 'maxCallsPerMonth' | 'maxWeekendsPerMonth'
  | 'nightFloatBlock' | 'nightFloatRest' | 'weekendBlock'
  | 'cycleBlock' | 'cycleRest' | 'cycleRhythm'
  | 'balance' | 'preferences' | 'fallbackGrade' | 'holidayEquity';

/** Every row: the configurable rules plus fairness and maxContinuousHours, which have no RULES entry. */
export type RowId = ConfigurableId | 'fairness' | 'maxContinuousHours';

type GroupLabelKey =
  | 'setup.rules.group.protected' | 'setup.rules.group.rest' | 'setup.rules.group.limits'
  | 'setup.rules.group.runs' | 'setup.rules.group.blocks' | 'setup.rules.group.fairness';

/** The plan's grouping. The maintenance test in RulesStep.test.tsx fails when the engine gains a rule missing here. */
const GROUPS: { labelKey: GroupLabelKey; rows: RowId[] }[] = [
  { labelKey: 'setup.rules.group.protected', rows: ['orDay', 'academicDay', 'academicPostCall', 'clinicPostCall'] },
  { labelKey: 'setup.rules.group.rest', rows: ['callGap', 'minRest', 'maxContinuousHours', 'spacing', 'weeklyHours', 'noQuickReturn', 'postCallOff'] },
  { labelKey: 'setup.rules.group.runs', rows: ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'rollingHours', 'dayOffPer7', 'maxShiftLength'] },
  { labelKey: 'setup.rules.group.limits', rows: ['maxCallsPerMonth', 'maxWeekendsPerMonth'] },
  { labelKey: 'setup.rules.group.blocks', rows: ['nightFloatBlock', 'nightFloatRest', 'cycleBlock', 'cycleRest', 'cycleRhythm', 'weekendBlock'] },
  { labelKey: 'setup.rules.group.fairness', rows: ['fairness', 'balance', 'preferences', 'fallbackGrade', 'holidayEquity'] },
];

const STRENGTHS: Strength[] = ['hard', 'strict', 'soft', 'off'];
const TRAINING_LEVEL_KEYS = ['1', '2', '3', '4', '5'];

const SHIFT_RULE_TEXT = {
  maxConsecutiveNights: { title: 'rules.maxConsecutiveNights.title', description: 'rules.maxConsecutiveNights.description' },
  maxConsecutiveLongShifts: { title: 'rules.maxConsecutiveLongShifts.title', description: 'rules.maxConsecutiveLongShifts.description' },
  maxConsecutiveDays: { title: 'rules.maxConsecutiveDays.title', description: 'rules.maxConsecutiveDays.description' },
  noQuickReturn: { title: 'rules.noQuickReturn.title', description: 'rules.noQuickReturn.description' },
  postCallOff: { title: 'rules.postCallOff.title', description: 'rules.postCallOff.description' },
  rollingHours: { title: 'rules.rollingHours.title', description: 'rules.rollingHours.description' },
  dayOffPer7: { title: 'rules.dayOffPer7.title', description: 'rules.dayOffPer7.description' },
  maxShiftLength: { title: 'rules.maxShiftLength.title', description: 'rules.maxShiftLength.description' },
  leave: { title: 'rules.leave.title', description: 'rules.leave.description' },
} as const;

export function ruleTitle(id: RowId): string {
  if (id === 'fairness') return t('rules.fairness.title');
  if (id === 'maxContinuousHours') return t('rules.maxContinuousHours.title');
  if (id in SHIFT_RULE_TEXT) return t(SHIFT_RULE_TEXT[id as keyof typeof SHIFT_RULE_TEXT].title);
  return RULES[id].title;
}

function ruleDescription(id: RowId): string {
  if (id === 'fairness') return t('rules.fairness.description');
  if (id === 'maxContinuousHours') return t('rules.maxContinuousHours.description');
  if (id in SHIFT_RULE_TEXT) return t(SHIFT_RULE_TEXT[id as keyof typeof SHIFT_RULE_TEXT].description);
  return RULES[id].description;
}

function SourceNote({ source }: { source?: string }) {
  if (!source) return null;
  const flagged = source.startsWith('Unconfirmed') || source.startsWith('Reported');
  return (
    <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
      {flagged && <Badge variant="strict">{t('setup.rules.unconfirmed')}</Badge>}
      <span>{source}</span>
    </p>
  );
}

function NumberInput({
  label,
  hint,
  value,
  min = 0,
  max,
  placeholder,
  step,
  optional = false,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number | undefined;
  min?: number;
  max?: number;
  placeholder?: string;
  step?: number | 'any';
  /** An empty field commits undefined (the limit is removed), not a draft error. */
  optional?: boolean;
  onChange(n: number | undefined): void;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  const [draftOf, setDraftOf] = useState(value === undefined ? '' : String(value));
  // Follow the store when the value changes elsewhere (e.g. Reset to Preset).
  const storedText = value === undefined ? '' : String(value);
  if (storedText !== draftOf) {
    setDraftOf(storedText);
    setDraft(storedText);
  }
  return (
    <div className="flex flex-col gap-1 text-start">
      <label htmlFor={inputId} className="text-sm font-medium text-text">
        {label}
      </label>
      <input
        id={inputId}
        type="number"
        min={min}
        max={max}
        placeholder={placeholder}
        aria-describedby={hint ? `${inputId}-hint` : undefined}
        step={step}
        value={draft}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          // Required inputs write only valid numbers, so the field can be
          // cleared for retyping; optional inputs commit the removal at once.
          const parsed = Number(raw);
          if (raw === '') {
            if (optional) onChange(undefined);
          } else if (Number.isFinite(parsed)) {
            onChange(parsed);
          }
        }}
        onBlur={() => {
          const parsed = Number(draft);
          if ((!optional && draft === '') || (draft !== '' && (!Number.isFinite(parsed) || parsed < min || (max !== undefined && parsed > max) || (typeof step === 'number' && parsed % step !== 0)))) setDraft(storedText);
        }}
        className="w-28 rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
      />
      {hint && <span id={`${inputId}-hint`} className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** Grade checkboxes; blank (the key omitted) means every resident Grade. */
function GradeCheckboxes({
  grades,
  selected,
  onChange,
}: {
  grades: Grade[];
  selected: Id[] | undefined;
  onChange(ids: Id[] | undefined): void;
}) {
  const effective = selected ?? grades.filter((g) => g.isResident).map((g) => g.id);
  function toggle(id: Id, on: boolean) {
    onChange(gradeSelection(grades, selected, id, on));
  }
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {grades.map((g) => (
        <Checkbox key={g.id} label={g.name} checked={effective.includes(g.id)} onChange={(on) => toggle(g.id, on)} />
      ))}
    </div>
  );
}

/**
 * Wizard step 5: one row per configurable rule, with strength, weight,
 * parameters and the Preset source (plan 004 Step 4). Structural rules never
 * appear: they are always Hard and not editable.
 */
export function RulesStep() {
  const { record, dept, updateRecord } = useDepartmentEditor();
  const [resetOpen, setResetOpen] = useState(false);

  if (!record || !dept) return null;
  // A read-only view. Old documents remain sparse until patchRule edits one key.
  const rules = {
    ...dept.rules,
    maxConsecutiveNights: ruleSetting(dept.rules, 'maxConsecutiveNights'),
    maxConsecutiveLongShifts: ruleSetting(dept.rules, 'maxConsecutiveLongShifts'),
    maxConsecutiveDays: ruleSetting(dept.rules, 'maxConsecutiveDays'),
    noQuickReturn: ruleSetting(dept.rules, 'noQuickReturn'),
    postCallOff: ruleSetting(dept.rules, 'postCallOff'),
    rollingHours: ruleSetting(dept.rules, 'rollingHours'),
    dayOffPer7: ruleSetting(dept.rules, 'dayOffPer7'),
    maxShiftLength: ruleSetting(dept.rules, 'maxShiftLength'),
    cycleBlock: ruleSetting(dept.rules, 'cycleBlock'),
    cycleRest: ruleSetting(dept.rules, 'cycleRest'),
    cycleRhythm: ruleSetting(dept.rules, 'cycleRhythm'),
  };
  const preset = presetFor(record.presetId);
  const showCallout = record.presetId === 'saudi-scfhs' && rules.academicPostCall.strength === 'strict';

  /** Changes some fields of one rule's settings. */
  function patch<K extends keyof RuleSettings>(id: K, change: Partial<RuleSettings[K]>) {
    updateRecord((r) => patchRule(r, { id, change }, webOpDeps));
  }

  function setGradeEntry(rule: 'maxCallsPerMonth' | 'maxWeekendsPerMonth', gradeId: Id, raw: number | undefined) {
    updateRecord((r) => setRuleGradeLimit(r, { rule, gradeId, value: raw }, webOpDeps));
  }

  function setTrainingLevelEntry(key: string, raw: number | undefined) {
    updateRecord((r) => setTrainingLevelLimit(r, { key, value: raw }, webOpDeps));
  }

  function setClinicPart(part: 'am' | 'pm', on: boolean) {
    updateRecord((r) => setClinicPostCallPart(r, { part, on }, webOpDeps));
  }

  function resetToPreset() {
    updateRecord((r) => resetRulesToPreset(r, {}, webOpDeps));
    setResetOpen(false);
  }

  function factorInput(id: RowId) {
    switch (id) {
      case 'minRest': case 'noQuickReturn': case 'maxConsecutiveNights': case 'rollingHours': case 'weeklyHours':
        return <NumberInput
          label={t('setup.rules.homeFactor.label')}
          hint={t(id === 'rollingHours' || id === 'weeklyHours' ? 'setup.rules.homeFactor.hoursHint' : 'setup.rules.homeFactor.restHint')}
          value={rules[id].homeFactor}
          min={0} max={1} step="any" optional placeholder="1"
          onChange={n => {
            if (n === undefined || (Number.isFinite(n) && n >= 0 && n <= 1)) patch(id, { homeFactor: n === 1 ? undefined : n });
          }}
        />;
      default: return null;
    }
  }

  function params(id: RowId) {
    switch (id) {
      case 'maxConsecutiveNights':
        return <div className="flex flex-wrap gap-3">
          <NumberInput label={t('setup.rules.nights.max')} value={rules.maxConsecutiveNights.max} min={1} step={1} onChange={n => { if (n !== undefined && Number.isInteger(n) && n >= 1) patch('maxConsecutiveNights', { max: n }); }} />
          <NumberInput label={t('setup.rules.nights.rest')} hint={t('setup.rules.nights.restHint')} value={rules.maxConsecutiveNights.restHoursAfter} min={1} optional onChange={n => { if (n === undefined || n > 0) patch('maxConsecutiveNights', { restHoursAfter: n }); }} />
        </div>;
      case 'maxConsecutiveLongShifts':
        return <div className="flex flex-wrap gap-3">
          <NumberInput label={t('setup.rules.long.max')} value={rules.maxConsecutiveLongShifts.max} min={1} step={1} onChange={n => { if (n !== undefined && Number.isInteger(n) && n >= 1) patch('maxConsecutiveLongShifts', { max: n }); }} />
          <NumberInput label={t('setup.rules.long.threshold')} hint={t('setup.rules.long.hint')} value={rules.maxConsecutiveLongShifts.longShiftHours} min={1} onChange={n => { if (n !== undefined && n > 0) patch('maxConsecutiveLongShifts', { longShiftHours: n }); }} />
        </div>;
      case 'maxConsecutiveDays':
        return <NumberInput label={t('setup.rules.days.max')} value={rules.maxConsecutiveDays.max} min={1} step={1} onChange={n => { if (n !== undefined && Number.isInteger(n) && n >= 1) patch('maxConsecutiveDays', { max: n }); }} />;
      case 'noQuickReturn':
        return <NumberInput label={t('setup.rules.quick.hours')} value={rules.noQuickReturn.hours} min={1} onChange={n => { if (n !== undefined && n > 0) patch('noQuickReturn', { hours: n }); }} />;
      case 'rollingHours':
        return <div className="flex flex-wrap gap-3">
          <NumberInput label={t('setup.rules.rolling.max')} value={rules.rollingHours.max} min={1} onChange={n => { if (n !== undefined && n > 0) patch('rollingHours', { max: n }); }} />
          <NumberInput label={t('setup.rules.rolling.window')} hint={t('setup.rules.rolling.hint')} value={rules.rollingHours.windowHours} min={24} step={24} onChange={n => { if (n !== undefined && n >= 24 && n % 24 === 0) patch('rollingHours', { windowHours: n }); }} />
        </div>;
      case 'dayOffPer7':
        return <label className="flex flex-col gap-1 text-start">
          <span className="text-sm font-medium text-text">{t('setup.rules.off.mode')}</span>
          <select aria-label={t('setup.rules.off.mode')} value={rules.dayOffPer7.mode} onChange={e => patch('dayOffPer7', { mode: e.target.value as 'each-7' | 'average-28' })} className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text">
            <option value="each-7">{t('setup.rules.off.each7')}</option>
            <option value="average-28">{t('setup.rules.off.average28')}</option>
          </select>
          <span className="text-xs text-muted">{t('setup.rules.off.hint')}</span>
        </label>;
      case 'maxShiftLength':
        return <p className="text-xs text-muted">{t('setup.rules.shiftLength.hint')}</p>;
      case 'callGap':
        return (
          <NumberInput
            label={t('setup.rules.callGap.minDays')}
            hint={t('setup.rules.callGap.hint')}
            value={rules.callGap.minDays}
            min={1}
            onChange={(n) => patch('callGap', { minDays: n ?? 3 })}
          />
        );
      case 'minRest':
        return (
          <NumberInput
            label={t('setup.rules.minRest.hours')}
            value={rules.minRest.hours}
            min={0}
            onChange={(n) => patch('minRest', { hours: n ?? 0 })}
          />
        );
      case 'spacing':
        return (
          <NumberInput
            label={t('setup.rules.spacing.preferredGapDays')}
            value={rules.spacing.preferredGapDays}
            min={1}
            onChange={(n) => patch('spacing', { preferredGapDays: n ?? 4 })}
          />
        );
      case 'weeklyHours':
        return (
          <div className="flex flex-wrap gap-3">
            <NumberInput
              label={t('setup.rules.weeklyHours.maxAverage')}
              value={rules.weeklyHours.maxAverage}
              min={1}
              onChange={(n) => patch('weeklyHours', { maxAverage: n ?? 80 })}
            />
            <NumberInput
              label={t('setup.rules.weeklyHours.windowDays')}
              value={rules.weeklyHours.windowDays}
              min={7}
              onChange={(n) => patch('weeklyHours', { windowDays: n ?? 28 })}
            />
          </div>
        );
      case 'maxCallsPerMonth':
        return (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted">{t('setup.rules.maxCalls.hint')}</p>
            <div className="flex flex-wrap gap-3">
              <NumberInput
                label={t('setup.rules.maxCalls.default')}
                value={rules.maxCallsPerMonth.default}
                min={1}
                optional
                onChange={(n) => patch('maxCallsPerMonth', { default: n })}
              />
              {dept!.grades.map((g) => (
                <NumberInput
                  key={g.id}
                  label={`${t('setup.rules.maxCalls.byGrade')}: ${g.name}`}
                  value={rules.maxCallsPerMonth.byGrade?.[g.id]}
                  min={1}
                  optional
                  onChange={(n) => setGradeEntry('maxCallsPerMonth', g.id, n)}
                />
              ))}
              {TRAINING_LEVEL_KEYS.map((key) => (
                <NumberInput
                  key={key}
                  label={`R${key}`}
                  value={rules.maxCallsPerMonth.byTrainingLevel?.[key]}
                  min={1}
                  optional
                  onChange={(n) => setTrainingLevelEntry(key, n)}
                />
              ))}
            </div>
          </div>
        );
      case 'maxWeekendsPerMonth':
        return (
          <div className="flex flex-wrap gap-3">
            <NumberInput
              label={t('setup.rules.maxWeekends.default')}
              value={rules.maxWeekendsPerMonth.default}
              min={1}
              optional
              onChange={(n) => patch('maxWeekendsPerMonth', { default: n })}
            />
            {dept!.grades.map((g) => (
              <NumberInput
                key={g.id}
                label={`${t('setup.rules.maxWeekends.byGrade')}: ${g.name}`}
                value={rules.maxWeekendsPerMonth.byGrade?.[g.id]}
                min={1}
                optional
                onChange={(n) => setGradeEntry('maxWeekendsPerMonth', g.id, n)}
              />
            ))}
          </div>
        );
      case 'orDay':
        return (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">{t('setup.rules.grades.hint')}</span>
            <GradeCheckboxes grades={dept!.grades} selected={rules.orDay.gradeIds} onChange={(ids) => patch('orDay', { gradeIds: ids })} />
          </div>
        );
      case 'clinicPostCall':
        return (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <Checkbox
                label={t('setup.rules.clinicParts.am')}
                checked={rules.clinicPostCall.parts.includes('am')}
                onChange={(on) => setClinicPart('am', on)}
              />
              <Checkbox
                label={t('setup.rules.clinicParts.pm')}
                checked={rules.clinicPostCall.parts.includes('pm')}
                onChange={(on) => setClinicPart('pm', on)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">{t('setup.rules.grades.hint')}</span>
              <GradeCheckboxes grades={dept!.grades} selected={rules.clinicPostCall.gradeIds} onChange={(ids) => patch('clinicPostCall', { gradeIds: ids })} />
            </div>
          </div>
        );
      case 'fairness':
        return (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <Checkbox
                label={t('setup.rules.fairness.carryOver')}
                checked={rules.fairness.carryOver}
                onChange={(on) => patch('fairness', { carryOver: on })}
              />
              <NumberInput label={t('setup.rules.fairness.total')} value={rules.fairness.total} min={0} onChange={(n) => patch('fairness', { total: n ?? 0 })} />
              <NumberInput label={t('setup.rules.fairness.weekend')} value={rules.fairness.weekend} min={0} onChange={(n) => patch('fairness', { weekend: n ?? 0 })} />
              <NumberInput label={t('setup.rules.fairness.holiday')} value={rules.fairness.holiday} min={0} onChange={(n) => patch('fairness', { holiday: n ?? 0 })} />
              <NumberInput label={t('setup.rules.fairness.night')} value={rules.fairness.night} min={0} optional onChange={(n) => patch('fairness', { night: n })} />
              <NumberInput label={t('setup.rules.fairness.lateFinish')} value={rules.fairness.lateFinish} min={0} optional onChange={(n) => patch('fairness', { lateFinish: n })} />
              <NumberInput label={t('setup.rules.fairness.home')} value={rules.fairness.home} min={0} optional onChange={(n) => patch('fairness', { home: n })} />
              <NumberInput label={t('setup.rules.fairness.backup')} value={rules.fairness.backup} min={0} optional onChange={(n) => patch('fairness', { backup: n })} />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Field
                label={t('setup.rules.fairness.lateFinishAfter')}
                type="time"
                value={dept!.lateFinishAfter ?? ''}
                onChange={(e) => updateRecord((r) => setLateFinishAfter(r, { value: e.target.value }, webOpDeps))}
                hint={t('setup.rules.fairness.lateFinishAfter.hint')}
              />
              <Select
                label={t('setup.rules.fairness.weekendUnit')}
                value={rules.fairness.weekendUnit ?? 'episodes'}
                onChange={(e) => {
                  const unit = e.target.value as 'episodes' | 'days' | 'hours';
                  patch('fairness', { weekendUnit: unit === 'episodes' ? undefined : unit });
                }}
                options={[
                  { value: 'episodes', label: t('setup.rules.fairness.weekendUnit.episodes') },
                  { value: 'days', label: t('setup.rules.fairness.weekendUnit.days') },
                  { value: 'hours', label: t('setup.rules.fairness.weekendUnit.hours') },
                ]}
              />
            </div>
            <p className="text-xs text-muted">{t('setup.rules.fairness.weekendUnit.hint')}</p>
            <BurdenWeightList
              weights={rules.fairness.burdenWeights}
              classes={[...new Set(dept!.slots.map((s) => s.burdenClass?.trim()).filter((c): c is string => !!c))]}
              onPatch={(change) => patch('fairness', { burdenWeights: change })}
            />
          </div>
        );
      case 'maxContinuousHours':
        return (
          <div className="flex flex-col gap-1">
            <NumberInput
              label={t('setup.rules.maxContinuousHours.hours')}
              value={rules.maxContinuousHours.hours}
              min={1}
              onChange={(n) => patch('maxContinuousHours', { hours: n ?? 24 })}
            />
            <p className="text-xs text-muted">{t('setup.rules.maxContinuousHours.note')}</p>
          </div>
        );
      default:
        return null;
    }
  }

  return (
    <>
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">{t('setup.rules.heading')}</h4>
        <Button variant="secondary" onClick={() => setResetOpen(true)}>
          {t('setup.rules.reset')}
        </Button>
      </div>

      {showCallout && (
        <div role="note" className="rounded-md border border-strict/30 bg-strict/10 p-3 text-sm text-text">
          {t('setup.rules.saudiCallout')}{' '}
          <a href="#rule-academicPostCall" className="font-medium text-accent underline">
            {RULES.academicPostCall.title}
          </a>
        </div>
      )}

      <Table>
        <tbody>
          {GROUPS.map((group) => (
            <Fragment key={group.labelKey}>
              <tr className="border-b border-surface-2">
                <th colSpan={2} scope="colgroup" className="p-2 text-start text-sm font-semibold">
                  {t(group.labelKey)}
                </th>
              </tr>
              {group.rows
                .filter((id) => !(id !== 'fairness' && id !== 'maxContinuousHours' && RULES[id].structural))
                .map((id) => {
                  const general = id === 'maxContinuousHours' ? undefined : rules[id];
                  const weighted = id === 'fairness' || id === 'maxContinuousHours' ? undefined : rules[id];
                  // fairness has no source in the engine; maxContinuousHours carries its own.
                  const source =
                    id === 'maxContinuousHours' ? rules.maxContinuousHours.source : id === 'fairness' ? undefined : rules[id].source;
                  const onStrengthChange = (raw: string) => {
                    if (id === 'fairness') {
                      // The fairness select offers only Soft and Off, as its type says.
                      const strength = raw as 'soft' | 'off';
                      patch('fairness', { strength });
                    } else if (id !== 'maxContinuousHours') {
                      patch(id, { strength: raw as Strength });
                    }
                  };
                  return (
                    <tr key={id} id={`rule-${id}`} className="border-b border-surface-2 align-top">
                      <td className="flex w-72 flex-col gap-1 p-2">
                        <span className="font-medium">{ruleTitle(id)}</span>
                        <span className="text-xs text-muted">{ruleDescription(id)}</span>
                        <SourceNote source={source} />
                      </td>
                      <td className="flex flex-col gap-2 p-2">
                        {general && (
                          <div className="flex flex-wrap items-end gap-3">
                            <label className="flex flex-col gap-1 text-start">
                              <span className="text-sm font-medium text-text">{t('setup.rules.strength')}</span>
                              <select
                                aria-label={`${ruleTitle(id)} ${id in SHIFT_RULE_TEXT ? '-' : '—'} ${t('setup.rules.strength')}`}
                                value={general.strength}
                                onChange={(e) => onStrengthChange(e.target.value)}
                                className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
                              >
                                {(id === 'fairness' ? (['soft', 'off'] as Strength[]) : STRENGTHS).map((s) => (
                                  <option key={s} value={s}>
                                    {t(`setup.rules.strength.${s}` as 'setup.rules.strength.hard')}
                                  </option>
                                ))}
                              </select>
                              <span className="text-xs text-muted">
                                {t(`setup.rules.strengthExplain.${general.strength}` as 'setup.rules.strengthExplain.hard')}
                              </span>
                            </label>
                            {weighted && (
                              <label className="flex flex-col gap-1 text-start">
                                <span className="text-sm font-medium text-text">{t('setup.rules.weight')}</span>
                                <input
                                  type="number"
                                  min={0}
                                  value={weighted.weight}
                                  onChange={(e) => patch(id, { weight: e.target.value === '' ? 0 : Number(e.target.value) })}
                                  className="w-24 rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
                                />
                                <span className="text-xs text-muted">{t('setup.rules.weight.note')}</span>
                              </label>
                            )}
                          </div>
                        )}
                        {params(id)}
                        {factorInput(id)}
                      </td>
                    </tr>
                  );
                })}
            </Fragment>
          ))}
        </tbody>
      </Table>

      <Dialog open={resetOpen} onClose={() => setResetOpen(false)}>
        <div className="flex w-96 flex-col gap-3">
          <h3 className="text-lg font-medium">{t('setup.rules.reset.title')}</h3>
          <p className="text-sm text-muted">{t('setup.rules.reset.prompt', { preset: preset.name })}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResetOpen(false)}>
              {t('setup.doctor.cancel')}
            </Button>
            <Button variant="danger" onClick={resetToPreset}>
              {t('setup.rules.reset.confirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </Card>
    <RulePacksPanel />
    </>
  );
}

/**
 * The fairness group's burden-class weight list (plan 221, Q3): one row per
 * priced class, each with its own Soft-stage weight, plus an add row. Class
 * names match the Slots' burden-class tags exactly; a refusal (blank or
 * duplicate name) writes nothing.
 */
function BurdenWeightList({
  weights,
  classes,
  onPatch,
}: {
  weights: Record<string, number> | undefined;
  /** The department's tagged burden classes, for the add row's suggestions. */
  classes: string[];
  onPatch(change: Record<string, number> | undefined): void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState(false);
  const entries = Object.entries(weights ?? {});
  const write = (next: Record<string, number>) => onPatch(Object.keys(next).length ? next : undefined);

  function add() {
    const trimmed = name.trim();
    if (!trimmed || trimmed in (weights ?? {})) {
      setError(true);
      return;
    }
    setError(false);
    setName('');
    write({ ...(weights ?? {}), [trimmed]: 0 });
  }

  return (
    <div className="flex flex-col gap-2" data-testid="setup-fairness-burden-weights">
      <span className="text-sm font-medium text-text">{t('setup.rules.fairness.burden.heading')}</span>
      <p className="text-xs text-muted">{t('setup.rules.fairness.burden.hint')}</p>
      {entries.map(([className, weight]) => (
        <div key={className} className="flex flex-wrap items-end gap-2">
          <span className="w-40 py-2 text-sm" data-testid={`setup-fairness-burden-${className}`}>
            {className}
          </span>
          <NumberInput
            label={t('setup.rules.fairness.burden.weight')}
            value={weight}
            min={0}
            onChange={(n) => write({ ...(weights ?? {}), [className]: n ?? 0 })}
          />
          <Button variant="secondary" onClick={() => write(Object.fromEntries(entries.filter(([k]) => k !== className)))}>
            {t('setup.rules.fairness.burden.remove')}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label={t('setup.rules.fairness.burden.class')}
          value={name}
          list="burden-class-weight-suggestions"
          error={error ? t('setup.rules.fairness.burden.refused') : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setError(false);
          }}
        />
        <datalist id="burden-class-weight-suggestions">
          {classes.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <Button variant="secondary" onClick={add}>
          {t('setup.rules.fairness.burden.add')}
        </Button>
      </div>
    </div>
  );
}
