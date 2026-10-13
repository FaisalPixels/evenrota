import { useState } from 'react';
import type { Grade, Slot } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Field, Select } from '../../ui';
import { Checkbox, WeekdayPicker } from './WeekdayPicker';
import { ALL_WEEKDAYS, weekdayLabel } from './labels';
import { createsPostCallDay, describeHours } from './callHours';
import { slotFromForm } from './ops';
import type { HoursDraft } from './ops';
import { webOpDeps } from './opDeps';

export interface SlotFormProps {
  /** The Slot being edited, or null to add one. */
  initial: Slot | null;
  grades: Grade[];
  /** The department's other Slots, for the unique-name check and balance-group suggestions. */
  slots: Slot[];
  /** The department's continuous-duty limit (rules.maxContinuousHours.hours). */
  maxContinuousHours: number;
  callGapMinDays?: number;
  maxConsecutiveNights?: number;
  onSave(slot: Slot): void;
  onCancel(): void;
}

const DEFAULT_WEEKDAY_HOURS: HoursDraft = { start: '07:00', hours: '24' };
const DEFAULT_WEEKEND_HOURS: HoursDraft = { start: '07:00', hours: '24' };

/** The wording mirrors the engine's checkDepartment continuous-duty message. */
function overLimitWarning(label: string, hours: number, limit: number): string {
  return t('setup.slot.overLimit', { label, hours, limit });
}

function HoursInputs({
  label,
  draft,
  onChange,
  error,
  startError,
}: {
  label: string;
  draft: HoursDraft;
  onChange(next: HoursDraft): void;
  error?: string;
  startError?: string;
}) {
  const callHours = { start: draft.start || '07:00', hours: Number(draft.hours || 0) };
  return (
    <div className="flex flex-col gap-1 rounded-md border border-surface-2 p-3">
      <span className="text-sm font-medium text-text">{label}</span>
      <div className="flex flex-wrap gap-3">
        <Field
          label={t('setup.slot.start')}
          aria-label={`${label} — ${t('setup.slot.start')}`}
          type="time"
          value={draft.start}
          error={startError}
          onChange={(e) => onChange({ ...draft, start: e.target.value })}
        />
        <Field
          label={t('setup.slot.hours')}
          aria-label={`${label} — ${t('setup.slot.hours')}`}
          type="number"
          min={1}
          value={draft.hours}
          onChange={(e) => onChange({ ...draft, hours: e.target.value })}
          className="w-28"
          error={error}
        />
      </div>
      <p className="text-xs text-muted">{describeHours(callHours)}</p>
      <p className={`text-xs ${createsPostCallDay(callHours) ? 'text-strict' : 'text-muted'}`}>
        {createsPostCallDay(callHours) ? t('setup.slot.postCallYes') : t('setup.slot.postCallNo')}
      </p>
    </div>
  );
}

/** The add/edit Slot form: presentational, no store calls. */
export function SlotForm({ initial, grades, slots, maxContinuousHours, callGapMinDays = 3, maxConsecutiveNights = 4, onSave, onCancel }: SlotFormProps) {
  const [callGapOverride, setCallGapOverride] = useState(initial?.callGapMinDays !== undefined);
  const [gapDraft, setGapDraft] = useState(String(initial?.callGapMinDays ?? ''));
  const [nightCapOverride, setNightCapOverride] = useState(initial?.maxConsecutiveNights !== undefined);
  const [nightDraft, setNightDraft] = useState(String(initial?.maxConsecutiveNights ?? ''));
  const [badOverrides, setBadOverrides] = useState({ callGapMinDays: false, maxConsecutiveNights: false });
  const [codeEnabled, setCodeEnabled] = useState(initial?.code !== undefined);
  const [code, setCode] = useState(initial?.code ?? '');
  const [codeError, setCodeError] = useState(false);
  const [name, setName] = useState(initial?.name ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [gradeIds, setGradeIds] = useState<string[]>(initial?.gradeIds ?? []);
  const [gradeIdToAdd, setGradeIdToAdd] = useState('');
  const [weekdayHours, setWeekdayHours] = useState<HoursDraft>(
    initial ? { start: initial.hours.weekday.start, hours: String(initial.hours.weekday.hours) } : DEFAULT_WEEKDAY_HOURS,
  );
  const [weekendDifferent, setWeekendDifferent] = useState(!!initial?.hours.weekend);
  const [weekendHours, setWeekendHours] = useState<HoursDraft>(
    initial?.hours.weekend
      ? { start: initial.hours.weekend.start, hours: String(initial.hours.weekend.hours) }
      : DEFAULT_WEEKEND_HOURS,
  );
  const [holidayDifferent, setHolidayDifferent] = useState(!!initial?.hours.holiday);
  const [holidayHours, setHolidayHours] = useState<HoursDraft>(
    initial?.hours.holiday
      ? { start: initial.hours.holiday.start, hours: String(initial.hours.holiday.hours) }
      : DEFAULT_WEEKEND_HOURS,
  );
  const [weekdayCount, setWeekdayCount] = useState(String(initial?.count?.weekday ?? 1));
  const [weekendCountDifferent, setWeekendCountDifferent] = useState(initial?.count?.weekend !== undefined);
  const [weekendCount, setWeekendCount] = useState(String(initial?.count?.weekend ?? initial?.count?.weekday ?? 1));
  const [holidayCountDifferent, setHolidayCountDifferent] = useState(initial?.count?.holiday !== undefined);
  const [holidayCount, setHolidayCount] = useState(String(initial?.count?.holiday ?? initial?.count?.weekend ?? initial?.count?.weekday ?? 1));
  const [countsError, setCountsError] = useState({ weekday: false, weekend: false, holiday: false });
  const [runsOn, setRunsOn] = useState<number[]>(initial?.weekdays ?? [...ALL_WEEKDAYS]);
  const [balanceGroup, setBalanceGroup] = useState(initial?.balanceGroup ?? '');
  const [weekendBlock, setWeekendBlock] = useState(!!initial?.weekendBlock);
  const [nightFloat, setNightFloat] = useState(!!initial?.nightFloat);
  const [blockLength, setBlockLength] = useState(initial?.nightFloat?.blockLength ? String(initial.nightFloat.blockLength) : '');
  const [restDaysBefore, setRestDaysBefore] = useState(String(initial?.nightFloat?.restDaysBefore ?? 0));
  const [restDaysAfter, setRestDaysAfter] = useState(String(initial?.nightFloat?.restDaysAfter ?? 2));
  const [releasedFromDayWork, setReleasedFromDayWork] = useState(initial?.nightFloat?.releasedFromDayWork ?? true);
  const [countsAsCall, setCountsAsCall] = useState(initial?.countsAsCall ?? !initial?.nightFloat);
  const [gradeError, setGradeError] = useState(false);
  const [hoursError, setHoursError] = useState<Record<'weekday' | 'weekend' | 'holiday', boolean>>({
    weekday: false,
    weekend: false,
    holiday: false,
  });
  const [timesError, setTimesError] = useState<Record<'weekday' | 'weekend' | 'holiday', boolean>>({
    weekday: false,
    weekend: false,
    holiday: false,
  });

  function setHoursOf(group: 'weekday' | 'weekend' | 'holiday', next: HoursDraft) {
    const write = group === 'weekday' ? setWeekdayHours : group === 'weekend' ? setWeekendHours : setHolidayHours;
    write(next);
    setHoursError((prev) => ({ ...prev, [group]: false }));
    setTimesError((prev) => ({ ...prev, [group]: false }));
  }

  function toggleNightFloat(on: boolean) {
    setNightFloat(on);
    setCountsAsCall(!on);
  }

  function moveGrade(index: number, delta: -1 | 1) {
    const next = [...gradeIds];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setGradeIds(next);
  }

  function save() {
    const result = slotFromForm(
      {
        initial,
        callGapOverride, callGapMinDays: gapDraft, nightCapOverride, maxConsecutiveNights: nightDraft,
        inheritedCallGap: callGapMinDays, inheritedNightCap: maxConsecutiveNights,
        otherSlots: slots,
        name, codeEnabled, code,
        gradeIds,
        weekdayHours,
        weekendDifferent,
        weekendHours,
        holidayDifferent,
        holidayHours,
        runsOn,
        balanceGroup,
        weekendBlock,
        nightFloat,
        blockLength,
        restDaysBefore,
        restDaysAfter,
        releasedFromDayWork,
        countsAsCall, weekdayCount, weekendCountDifferent, weekendCount, holidayCountDifferent, holidayCount,
      },
      webOpDeps,
    );
    if (result.ok) {
      onSave(result.slot);
    } else if (result.error === 'nameRequired') {
      setNameError(t('setup.slot.nameRequired'));
    } else if (result.error === 'nameTaken') {
      setNameError(t('setup.slot.nameTaken'));
    } else if (result.error === 'code') {
      setCodeError(true);
    } else if (result.error === 'hours') {
      setHoursError(result.badHours);
    } else if (result.error === 'rules-override') {
      setBadOverrides(result.badOverrides);
    } else if (result.error === 'counts') {
      setCountsError(result.badCounts);
    } else if (result.error === 'times') {
      setTimesError(result.badTimes);
    } else {
      setGradeError(true);
    }
  }

  const limits = [
    { key: 'setup.slot.hours.weekday', hours: Number(weekdayHours.hours || 0) },
    ...(weekendDifferent ? [{ key: 'setup.slot.hours.weekend', hours: Number(weekendHours.hours || 0) }] : []),
    ...(holidayDifferent ? [{ key: 'setup.slot.hours.holiday', hours: Number(holidayHours.hours || 0) }] : []),
  ].filter((h) => h.hours > maxContinuousHours);
  const groupSuggestions = [...new Set(slots.map((s) => s.balanceGroup).filter((g): g is string => !!g))];

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field
        label={t('setup.slot.name')}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setNameError(null);
        }}
        error={nameError ?? undefined}
      />

      <div className="flex flex-col gap-2">
        <Checkbox label={t('setup.slot.code.enabled')} checked={codeEnabled} onChange={value => {setCodeEnabled(value);setCodeError(false);}} />
        {codeEnabled && <Field label={t('setup.slot.code')} value={code} onChange={e => {setCode(e.target.value);setCodeError(false);}} error={codeError ? t('setup.slot.code.error') : undefined} />}
        <p className="text-xs text-muted">{t('setup.slot.code.hint')}</p>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text">{t('setup.slot.grades')}</span>
        <p className="text-xs text-muted">{t('setup.slot.grades.hint')}</p>
        {gradeError && <p className="text-xs text-hard">{t('setup.slot.grades.required')}</p>}
        <ul className="flex flex-col gap-1">
          {gradeIds.map((id, i) => {
            const grade = grades.find((g) => g.id === id);
            return (
              <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className={i === 0 ? 'font-medium' : ''}>
                  {i === 0 ? grade?.name ?? id : t('setup.slot.fallback', { grade: grade?.name ?? id })}
                </span>
                <Button variant="ghost" aria-label={t('setup.slot.moveUp')} disabled={i === 0} onClick={() => moveGrade(i, -1)}>
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  aria-label={t('setup.slot.moveDown')}
                  disabled={i === gradeIds.length - 1}
                  onClick={() => moveGrade(i, 1)}
                >
                  ↓
                </Button>
                <Button variant="secondary" onClick={() => setGradeIds(gradeIds.filter((g) => g !== id))}>
                  {t('setup.slot.grades.remove')}
                </Button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-end gap-2">
          <Select
            label={t('setup.slot.grades.add')}
            value={gradeIdToAdd}
            onChange={(e) => setGradeIdToAdd(e.target.value)}
            options={[
              { value: '', label: t('setup.slot.grades.pick') },
              ...grades.filter((g) => !gradeIds.includes(g.id)).map((g) => ({ value: g.id, label: g.name })),
            ]}
          />
          <Button
            variant="secondary"
            disabled={!gradeIdToAdd}
            onClick={() => {
              setGradeIds([...gradeIds, gradeIdToAdd]);
              setGradeIdToAdd('');
              setGradeError(false);
            }}
          >
            {t('setup.slot.grades.addButton')}
          </Button>
        </div>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">{t('setup.slot.staffing')}</legend>
        <Field label={t('setup.slot.count.weekday')} inputMode="numeric" value={weekdayCount} onChange={e => { setWeekdayCount(e.target.value); setCountsError(p => ({ ...p, weekday: false })); }} error={countsError.weekday ? t('setup.slot.count.invalid') : undefined} />
        <Checkbox label={t('setup.slot.count.weekendDifferent')} checked={weekendCountDifferent} onChange={setWeekendCountDifferent} />
        {weekendCountDifferent && <Field label={t('setup.slot.count.weekend')} inputMode="numeric" value={weekendCount} onChange={e => { setWeekendCount(e.target.value); setCountsError(p => ({ ...p, weekend: false })); }} error={countsError.weekend ? t('setup.slot.count.invalid') : undefined} />}
        <Checkbox label={t('setup.slot.count.holidayDifferent')} checked={holidayCountDifferent} onChange={setHolidayCountDifferent} />
        {holidayCountDifferent && <Field label={t('setup.slot.count.holiday')} inputMode="numeric" value={holidayCount} onChange={e => { setHolidayCount(e.target.value); setCountsError(p => ({ ...p, holiday: false })); }} error={countsError.holiday ? t('setup.slot.count.invalid') : undefined} />}
        <p className="text-xs text-muted">{t('setup.slot.count.hint')}</p>
      </fieldset>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-text">{t('setup.slot.callHours')}</span>
        <HoursInputs
          label={t('setup.slot.hours.weekday')}
          draft={weekdayHours}
          onChange={(next) => setHoursOf('weekday', next)}
          error={hoursError.weekday ? t('setup.slot.hours.required') : undefined}
          startError={timesError.weekday ? t('setup.slot.time.invalid') : undefined}
        />
        <Checkbox
          label={t('setup.slot.weekendDifferent')}
          checked={weekendDifferent}
          onChange={setWeekendDifferent}
        />
        {weekendDifferent && (
          <HoursInputs
            label={t('setup.slot.hours.weekend')}
            draft={weekendHours}
            onChange={(next) => setHoursOf('weekend', next)}
            error={hoursError.weekend ? t('setup.slot.hours.required') : undefined}
            startError={timesError.weekend ? t('setup.slot.time.invalid') : undefined}
          />
        )}
        <Checkbox label={t('setup.slot.holidayDifferent')} checked={holidayDifferent} onChange={setHolidayDifferent} />
        {holidayDifferent && (
          <HoursInputs
            label={t('setup.slot.hours.holiday')}
            draft={holidayHours}
            onChange={(next) => setHoursOf('holiday', next)}
            error={hoursError.holiday ? t('setup.slot.hours.required') : undefined}
            startError={timesError.holiday ? t('setup.slot.time.invalid') : undefined}
          />
        )}
        {limits.map((h) => (
          <p key={h.key} className="text-xs text-strict">
            {overLimitWarning(t(h.key as 'setup.slot.hours.weekday'), h.hours, maxContinuousHours)}
          </p>
        ))}
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">{t('setup.slot.overrides')}</legend>
        <Checkbox label={t('setup.slot.gapOverride')} checked={callGapOverride} onChange={setCallGapOverride} />
        {callGapOverride && <Field label={t('setup.slot.gap')} inputMode="numeric" placeholder={String(callGapMinDays)} value={gapDraft} onChange={e => { setGapDraft(e.target.value); setBadOverrides(p => ({ ...p, callGapMinDays: false })); }} error={badOverrides.callGapMinDays ? t('setup.slot.overrideInvalid') : undefined} />}
        <p className="text-xs text-muted">{t('setup.slot.gapHint', { inherited: callGapMinDays })}</p>
        <Checkbox label={t('setup.slot.nightOverride')} checked={nightCapOverride} onChange={setNightCapOverride} />
        {nightCapOverride && <Field label={t('setup.slot.nightCap')} inputMode="numeric" placeholder={String(maxConsecutiveNights)} value={nightDraft} onChange={e => { setNightDraft(e.target.value); setBadOverrides(p => ({ ...p, maxConsecutiveNights: false })); }} error={badOverrides.maxConsecutiveNights ? t('setup.slot.overrideInvalid') : undefined} />}
        <p className="text-xs text-muted">{t('setup.slot.nightHint', { inherited: maxConsecutiveNights })}</p>
      </fieldset>

      <div className="flex flex-col gap-1 [&>[role=group]]:flex-wrap">
        <span className="text-sm font-medium text-text">{t('setup.slot.runsOn')}</span>
        <WeekdayPicker
          inline
          ariaLabel={t('setup.slot.runsOn')}
          value={runsOn as Slot['weekdays'] ?? []}
          onChange={(days) => setRunsOn(days)}
        />
        <p className="text-xs text-muted">{t('setup.slot.runsOn.hint')}</p>
      </div>

      <div className="flex flex-col gap-1">
        <Field
          label={t('setup.slot.balanceGroup')}
          value={balanceGroup}
          onChange={(e) => setBalanceGroup(e.target.value)}
          list="balance-group-suggestions"
          hint={t('setup.slot.balanceGroup.hint')}
        />
        <datalist id="balance-group-suggestions">
          {groupSuggestions.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </div>

      <Checkbox
        label={t('setup.slot.weekendBlock')}
        checked={weekendBlock}
        onChange={setWeekendBlock}
      />
      <p className="-mt-3 text-xs text-muted">{t('setup.slot.weekendBlock.hint')}</p>

      <div className="flex flex-col gap-2">
        <Checkbox label={t('setup.slot.nightFloat')} checked={nightFloat} onChange={toggleNightFloat} />
        {nightFloat && (
          <div className="flex flex-col gap-2 rounded-md border border-surface-2 p-3">
            <div className="flex flex-wrap gap-3">
              <Field
                label={t('setup.slot.blockLength')}
                type="number"
                min={1}
                value={blockLength}
                onChange={(e) => setBlockLength(e.target.value)}
                className="w-32"
                hint={t('setup.slot.blockLength.hint')}
              />
              <Field
                label={t('setup.slot.restBefore')}
                type="number"
                min={0}
                value={restDaysBefore}
                onChange={(e) => setRestDaysBefore(e.target.value)}
                className="w-32"
              />
              <Field
                label={t('setup.slot.restAfter')}
                type="number"
                min={0}
                value={restDaysAfter}
                onChange={(e) => setRestDaysAfter(e.target.value)}
                className="w-32"
              />
            </div>
            <Checkbox
              label={t('setup.slot.releasedFromDayWork')}
              checked={releasedFromDayWork}
              onChange={setReleasedFromDayWork}
            />
            <p className="text-xs text-muted">{t('setup.slot.releasedFromDayWork.hint')}</p>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <Checkbox label={t('setup.slot.countsAsCall')} checked={countsAsCall} onChange={setCountsAsCall} />
        <p className="text-xs text-muted">{t('setup.slot.countsAsCall.hint')}</p>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {t('setup.doctor.cancel')}
        </Button>
        <Button type="submit">{t('setup.doctor.save')}</Button>
      </div>
    </form>
  );
}

/** "Every day" or the short weekday names a Slot runs on. */
export function runsOnText(slot: Slot): string {
  if (!slot.weekdays || slot.weekdays.length === ALL_WEEKDAYS.length) return t('setup.slot.runsEveryDay');
  return slot.weekdays.map((d) => weekdayLabel(d).slice(0, 3)).join(', ');
}
