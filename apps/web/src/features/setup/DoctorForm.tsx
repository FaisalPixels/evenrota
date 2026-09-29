import { useState } from 'react';
import type { Attachment, Doctor, Grade, SessionPattern, Slot, Unit, Weekday } from '@rota/engine';
import { t } from '../../i18n';
import { Button, Field, Select } from '../../ui';
import { Checkbox, WeekdayPicker } from './WeekdayPicker';
import { DateListInput } from './DateListInput';
import { thisMonthRange, thisQuarterRange, dateRange } from './dates';
import { weekdayLabel, weekdayShortLabel } from './labels';

export interface AttachmentDraft {
  consultantId: string;
  from: string;
  to: string;
}

export interface DoctorFormProps {
  /** The doctor being edited, or null to add one. */
  initial: Doctor | null;
  /** Grades the form may assign: non-resident Grades on the People step, resident Grades on the Residents step. */
  grades: Grade[];
  units: Unit[];
  /** The department's Slots, for the Exception's "never fills" list. */
  slots: Slot[];
  /** The department's word for Unit ("Unit", "Team"…). */
  unitName: string;
  /** Residents: Training Level, Attachments and the inherited summary appear. */
  resident?: boolean;
  /** Consultants offered to Attachments (resident mode). */
  consultants?: Doctor[];
  /** The resident's current Attachments; the form hands the edited list back on save. */
  attachments?: Attachment[];
  onSave(doctor: Doctor, attachments: Attachment[]): void;
  onCancel(): void;
}

function emptySessions(): Required<Pick<SessionPattern, 'orWeekdays' | 'orDates' | 'orCancelled' | 'clinics' | 'clinicDates' | 'clinicCancelled'>> {
  return { orWeekdays: [], orDates: [], orCancelled: [], clinics: [], clinicDates: [], clinicCancelled: [] };
}

function sessionsOf(doctor: Doctor | null): ReturnType<typeof emptySessions> {
  const s = doctor?.sessions ?? {};
  return {
    orWeekdays: [...(s.orWeekdays ?? [])],
    orDates: [...(s.orDates ?? [])],
    orCancelled: [...(s.orCancelled ?? [])],
    clinics: [...(s.clinics ?? [])],
    clinicDates: [...(s.clinicDates ?? [])],
    clinicCancelled: [...(s.clinicCancelled ?? [])],
  };
}

/** The section that edits one doctor's sessions; shared by consultants and residents. */
function SessionEditor({
  sessions,
  onChange,
  orDaysLabel,
}: {
  sessions: ReturnType<typeof emptySessions>;
  onChange(next: ReturnType<typeof emptySessions>): void;
  orDaysLabel: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text">{orDaysLabel}</span>
        <p className="text-xs text-muted">{t('setup.doctor.orDays.hint')}</p>
        <WeekdayPicker
          inline
          ariaLabel={orDaysLabel}
          value={sessions.orWeekdays}
          onChange={(orWeekdays) => onChange({ ...sessions, orWeekdays })}
        />
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text">{t('setup.doctor.clinics')}</span>
        <p className="text-xs text-muted">{t('setup.doctor.clinics.hint')}</p>
        <ul className="flex flex-col gap-1">
          {sessions.clinics.map((clinic, i) => (
            <li key={`${clinic.weekday}-${clinic.part}-${i}`} className="flex items-center gap-2">
              <Select
                aria-label={t('setup.doctor.clinics.weekday')}
                value={String(clinic.weekday)}
                onChange={(e) =>
                  onChange({
                    ...sessions,
                    clinics: sessions.clinics.map((c, j) => (j === i ? { ...c, weekday: Number(e.target.value) as Weekday } : c)),
                  })
                }
                options={[0, 1, 2, 3, 4, 5, 6].map((d) => ({ value: String(d), label: weekdayLabel(d as Weekday) }))}
              />
              <Select
                aria-label={t('setup.doctor.clinics.part')}
                value={clinic.part}
                onChange={(e) =>
                  onChange({
                    ...sessions,
                    clinics: sessions.clinics.map((c, j) => (j === i ? { ...c, part: e.target.value as 'am' | 'pm' } : c)),
                  })
                }
                options={[
                  { value: 'am', label: t('setup.doctor.clinic.am') },
                  { value: 'pm', label: t('setup.doctor.clinic.pm') },
                ]}
              />
              <Button variant="secondary" onClick={() => onChange({ ...sessions, clinics: sessions.clinics.filter((_, j) => j !== i) })}>
                {t('setup.doctor.clinics.remove')}
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button
            variant="secondary"
            onClick={() => onChange({ ...sessions, clinics: [...sessions.clinics, { weekday: 0, part: 'am' }] })}
          >
            {t('setup.doctor.clinics.add')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Wizard steps 3–4' shared doctor form: presentational, no store calls. */
export function DoctorForm({
  initial,
  grades,
  units,
  slots,
  unitName,
  resident = false,
  consultants = [],
  attachments = [],
  onSave,
  onCancel,
}: DoctorFormProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [nameError, setNameError] = useState(false);
  const knownGradeIds = new Set(grades.map((g) => g.id));
  // A doctor whose Grade no longer exists starts with no Grade chosen and
  // must be given one before saving.
  const [gradeId, setGradeId] = useState(
    initial ? (knownGradeIds.has(initial.gradeId) ? initial.gradeId : '') : grades[0]?.id ?? '',
  );
  const [gradeError, setGradeError] = useState(false);
  const [unitId, setUnitId] = useState(initial?.unitId ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [activeFrom, setActiveFrom] = useState(initial?.activeFrom ?? '');
  const [activeTo, setActiveTo] = useState(initial?.activeTo ?? '');
  const [trainingLevel, setTrainingLevel] = useState(initial?.trainingLevel ? String(initial.trainingLevel) : '');
  const [sessions, setSessions] = useState(sessionsOf(initial));
  const [attachmentDrafts, setAttachmentDrafts] = useState<AttachmentDraft[]>(
    attachments.map((a) => ({ consultantId: a.consultantId, from: a.from, to: a.to })),
  );
  const [maxCalls, setMaxCalls] = useState(
    initial?.exception?.maxCallsPerMonth !== undefined ? String(initial.exception.maxCallsPerMonth) : '',
  );
  const [maxWeekends, setMaxWeekends] = useState(
    initial?.exception?.maxWeekendsPerMonth !== undefined ? String(initial.exception.maxWeekendsPerMonth) : '',
  );
  const [blockedWeekdays, setBlockedWeekdays] = useState<Weekday[]>([...(initial?.exception?.blockedWeekdays ?? [])]);
  const [excludedSlotIds, setExcludedSlotIds] = useState<string[]>([...(initial?.exception?.excludedSlotIds ?? [])]);

  function save() {
    if (!name.trim()) {
      setNameError(true);
      return;
    }
    if (!gradeId) {
      setGradeError(true);
      return;
    }
    const cleanSessions: SessionPattern = {};
    if (sessions.orWeekdays.length) cleanSessions.orWeekdays = sessions.orWeekdays;
    if (sessions.orDates.length) cleanSessions.orDates = sessions.orDates;
    if (sessions.orCancelled.length) cleanSessions.orCancelled = sessions.orCancelled;
    if (sessions.clinics.length) cleanSessions.clinics = sessions.clinics;
    if (sessions.clinicDates.length) cleanSessions.clinicDates = sessions.clinicDates;
    if (sessions.clinicCancelled.length) cleanSessions.clinicCancelled = sessions.clinicCancelled;

    const exception: Doctor['exception'] = {};
    if (maxCalls) exception.maxCallsPerMonth = Number(maxCalls);
    if (maxWeekends) exception.maxWeekendsPerMonth = Number(maxWeekends);
    if (blockedWeekdays.length) exception.blockedWeekdays = blockedWeekdays;
    if (excludedSlotIds.length) exception.excludedSlotIds = excludedSlotIds;

    const doctor: Doctor = {
      ...(initial ?? { id: crypto.randomUUID() }),
      name: name.trim(),
      gradeId,
      unitId: unitId || undefined,
      phone: phone.trim() || undefined,
      activeFrom: activeFrom || undefined,
      activeTo: activeTo || undefined,
      ...(resident && trainingLevel ? { trainingLevel: Number(trainingLevel) } : resident ? { trainingLevel: undefined } : {}),
      // Written unconditionally so emptied sessions/exception override the initial spread.
      sessions: Object.keys(cleanSessions).length ? cleanSessions : undefined,
      exception: Object.keys(exception).length ? exception : undefined,
    };

    const savedAttachments: Attachment[] = resident
      ? attachmentDrafts
          .filter((a) => a.consultantId && a.from && a.to)
          .map((a) => ({ residentId: initial?.id ?? doctor.id, consultantId: a.consultantId, from: a.from, to: a.to }))
      : [];
    onSave(doctor, savedAttachments);
  }

  function addAttachment() {
    const { from, to } = thisMonthRange();
    setAttachmentDrafts((list) => [...list, { consultantId: consultants[0]?.id ?? '', from, to }]);
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field
        label={t('setup.doctor.name')}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setNameError(false);
        }}
        error={nameError ? t('setup.doctor.nameRequired') : undefined}
      />

      <div className="flex flex-wrap gap-3">
        <div className="flex flex-col gap-1">
          <Select
            label={t('setup.doctor.grade')}
            value={gradeId}
            onChange={(e) => {
              setGradeId(e.target.value);
              setGradeError(false);
            }}
            // No Grade matches '' (a missing Grade), so offer a placeholder
            // until one is chosen; otherwise the select silently shows the first.
            options={[
              ...(gradeId === '' ? [{ value: '', label: t('setup.doctor.gradeChoose') }] : []),
              ...grades.map((g) => ({ value: g.id, label: g.name })),
            ]}
          />
          {gradeError && <p className="text-xs text-hard">{t('setup.doctor.gradeRequired')}</p>}
        </div>
        <Select
          label={unitName}
          value={unitId}
          onChange={(e) => setUnitId(e.target.value)}
          options={[{ value: '', label: t('setup.doctor.noUnit') }, ...units.map((u) => ({ value: u.id, label: u.name }))]}
        />
        {resident && (
          <Select
            label={t('setup.doctor.trainingLevel')}
            value={trainingLevel}
            onChange={(e) => setTrainingLevel(e.target.value)}
            options={[
              { value: '', label: t('setup.doctor.trainingLevel.blank') },
              ...[1, 2, 3, 4, 5].map((level) => ({ value: String(level), label: `R${level}` })),
            ]}
          />
        )}
      </div>

      <Field
        label={t('setup.doctor.phone')}
        type="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        hint={t('setup.doctor.phone.hint')}
      />

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap gap-3">
          <Field label={t('setup.doctor.activeFrom')} type="date" value={activeFrom} onChange={(e) => setActiveFrom(e.target.value)} />
          <Field label={t('setup.doctor.activeTo')} type="date" value={activeTo} onChange={(e) => setActiveTo(e.target.value)} />
        </div>
        <p className="text-xs text-muted">{t('setup.doctor.active.hint')}</p>
      </div>

      {!resident && <SessionEditor sessions={sessions} onChange={setSessions} orDaysLabel={t('setup.doctor.orDays')} />}

      {resident && (
        <>
          <div className="flex flex-col gap-2">
            <div>
              <h4 className="font-medium">{t('setup.doctor.attachments')}</h4>
              <p className="text-xs text-muted">{t('setup.doctor.attachments.hint')}</p>
            </div>
            <ul className="flex flex-col gap-2">
              {attachmentDrafts.map((att, i) => {
                const consultant = consultants.find((c) => c.id === att.consultantId);
                return (
                  <li key={i} className="flex flex-col gap-2 rounded-md border border-surface-2 p-2">
                    <div className="flex flex-wrap items-end gap-2">
                      <Select
                        label={t('setup.doctor.attachments.consultant')}
                        value={att.consultantId}
                        onChange={(e) =>
                          setAttachmentDrafts((list) => list.map((a, j) => (j === i ? { ...a, consultantId: e.target.value } : a)))
                        }
                        options={consultants.map((c) => ({ value: c.id, label: c.name }))}
                      />
                      <Field
                        label={t('setup.doctor.attachments.from')}
                        type="date"
                        value={att.from}
                        onChange={(e) => setAttachmentDrafts((list) => list.map((a, j) => (j === i ? { ...a, from: e.target.value } : a)))}
                      />
                      <Field
                        label={t('setup.doctor.attachments.to')}
                        type="date"
                        value={att.to}
                        onChange={(e) => setAttachmentDrafts((list) => list.map((a, j) => (j === i ? { ...a, to: e.target.value } : a)))}
                      />
                      <Button variant="secondary" onClick={() => setAttachmentDrafts((list) => list.filter((_, j) => j !== i))}>
                        {t('setup.doctor.attachments.remove')}
                      </Button>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          const { from, to } = thisMonthRange();
                          setAttachmentDrafts((list) => list.map((a, j) => (j === i ? { ...a, from, to } : a)));
                        }}
                      >
                        {t('setup.doctor.attachments.thisMonth')}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          const { from, to } = thisQuarterRange();
                          setAttachmentDrafts((list) => list.map((a, j) => (j === i ? { ...a, from, to } : a)));
                        }}
                      >
                        {t('setup.doctor.attachments.thisQuarter')}
                      </Button>
                    </div>
                    {consultant && att.from && att.to && <p className="text-xs text-muted">{inheritedSummary(consultant, att)}</p>}
                  </li>
                );
              })}
            </ul>
            <div>
              <Button variant="secondary" onClick={addAttachment} disabled={consultants.length === 0}>
                {t('setup.doctor.attachments.add')}
              </Button>
            </div>
          </div>

          <details className="rounded-md border border-surface-2 p-3">
            <summary className="cursor-pointer text-sm font-medium">{t('setup.doctor.extraSessions')}</summary>
            <p className="mt-1 text-xs text-muted">{t('setup.doctor.extraSessions.hint')}</p>
            <div className="mt-2">
              <SessionEditor sessions={sessions} onChange={setSessions} orDaysLabel={t('setup.doctor.orDays')} />
            </div>
          </details>
        </>
      )}

      <details className="rounded-md border border-surface-2 p-3">
        <summary className="cursor-pointer text-sm font-medium">{t('setup.doctor.oneOff')}</summary>
        <div className="mt-2 flex flex-col gap-3">
          <DateListInput
            label={t('setup.doctor.oneOff.orDates')}
            dates={sessions.orDates}
            onChange={(orDates) => setSessions({ ...sessions, orDates })}
          />
          <DateListInput
            label={t('setup.doctor.oneOff.orCancelled')}
            dates={sessions.orCancelled}
            onChange={(orCancelled) => setSessions({ ...sessions, orCancelled })}
          />
          <ExtraClinicList sessions={sessions} onChange={setSessions} />
          <DateListInput
            label={t('setup.doctor.oneOff.clinicCancelled')}
            dates={sessions.clinicCancelled}
            onChange={(clinicCancelled) => setSessions({ ...sessions, clinicCancelled })}
          />
        </div>
      </details>

      <details className="rounded-md border border-surface-2 p-3">
        <summary className="cursor-pointer text-sm font-medium">{t('setup.doctor.exception')}</summary>
        <p className="mt-1 text-xs text-muted">{t('setup.doctor.exception.hint')}</p>
        <div className="mt-2 flex flex-col gap-3">
          <div className="flex flex-wrap gap-3">
            <Field
              label={t('setup.doctor.exception.maxCalls')}
              type="number"
              min={0}
              value={maxCalls}
              onChange={(e) => setMaxCalls(e.target.value)}
              className="w-40"
            />
            <Field
              label={t('setup.doctor.exception.maxWeekends')}
              type="number"
              min={0}
              value={maxWeekends}
              onChange={(e) => setMaxWeekends(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-text">{t('setup.doctor.exception.blockedWeekdays')}</span>
            <WeekdayPicker
              inline
              ariaLabel={t('setup.doctor.exception.blockedWeekdays')}
              value={blockedWeekdays}
              onChange={setBlockedWeekdays}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-text">{t('setup.doctor.exception.excludedSlots')}</span>
            {slots.length === 0 ? (
              <p className="text-xs text-muted">{t('setup.doctor.exception.excludedSlots.none')}</p>
            ) : (
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {slots.map((slot) => (
                  <Checkbox
                    key={slot.id}
                    label={slot.name}
                    checked={excludedSlotIds.includes(slot.id)}
                    onChange={(on) =>
                      setExcludedSlotIds((ids) => (on ? [...ids, slot.id] : ids.filter((id) => id !== slot.id)))
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </details>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {t('setup.doctor.cancel')}
        </Button>
        <Button type="submit">{t('setup.doctor.save')}</Button>
      </div>
    </form>
  );
}

/** "On 3–30 Apr, OR Days follow Dr X: Sun. Clinics: Mon PM." */
export function inheritedSummary(consultant: Doctor, attachment: { from: string; to: string }): string {
  const range = dateRange(attachment.from, attachment.to);
  const days = (consultant.sessions?.orWeekdays ?? []).map(weekdayShortLabel).join(', ');
  const clinics = (consultant.sessions?.clinics ?? []).map(
    (c) => `${weekdayShortLabel(c.weekday)} ${t(c.part === 'am' ? 'setup.doctor.clinic.am' : 'setup.doctor.clinic.pm')}`,
  );
  const parts: string[] = [];
  if (days) parts.push(t('setup.attachment.orDays', { consultant: consultant.name, days }));
  if (clinics.length) parts.push(t('setup.attachment.clinics', { clinics: clinics.join(', ') }));
  if (parts.length === 0) return t('setup.attachment.summary', { range, details: t('setup.attachment.none', { consultant: consultant.name }) });
  return t('setup.attachment.summary', { range, details: parts.join(' ') });
}

/** Extra clinics as (date, part) rows. */
function ExtraClinicList({
  sessions,
  onChange,
}: {
  sessions: ReturnType<typeof emptySessions>;
  onChange(next: ReturnType<typeof emptySessions>): void;
}) {
  const [draft, setDraft] = useState('');
  function add() {
    if (!draft) return;
    onChange({
      ...sessions,
      clinicDates: [...sessions.clinicDates, { date: draft, part: 'am' as const }].sort((a, b) => (a.date < b.date ? -1 : 1)),
    });
    setDraft('');
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-text">{t('setup.doctor.oneOff.clinicDates')}</span>
      <ul className="flex flex-col gap-1">
        {sessions.clinicDates.map((clinic, i) => (
          <li key={clinic.date} className="flex items-center gap-2">
            <span className="text-sm">{clinic.date}</span>
            <Select
              aria-label={t('setup.doctor.clinics.part')}
              value={clinic.part}
              onChange={(e) =>
                onChange({
                  ...sessions,
                  clinicDates: sessions.clinicDates.map((c, j) => (j === i ? { ...c, part: e.target.value as 'am' | 'pm' } : c)),
                })
              }
              options={[
                { value: 'am', label: t('setup.doctor.clinic.am') },
                { value: 'pm', label: t('setup.doctor.clinic.pm') },
              ]}
            />
            <Button variant="secondary" onClick={() => onChange({ ...sessions, clinicDates: sessions.clinicDates.filter((_, j) => j !== i) })}>
              {t('setup.doctor.clinics.remove')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-end gap-2">
        <input
          type="date"
          aria-label={t('setup.doctor.oneOff.clinicDates')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
        />
        <Button variant="secondary" onClick={add} disabled={!draft}>
          {t('dateList.add')}
        </Button>
      </div>
    </div>
  );
}
