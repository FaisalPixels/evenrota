import { useState } from 'react';
import type { MonthKey } from '@rota/engine';
import { monthTitle } from './months';
import { t, type TextKey } from '../../i18n';
import { Badge, Button, Card, Field, Select, Table } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import { dateRange } from '../setup/dates';
import type { DepartmentRecord } from '../../state/types';
import { rangeErrors, shortDateOrNull } from '../../lib/validDates';
import { trainingYearBounds } from './leaveBalance';
import type { LeaveBalanceRow } from './leaveBalance';
import { LEAVE_TYPES, applyLeaveFrom, balancesRows, emptyLeaveDraft, entitlementsFields, overlappingLeaves, previewLeaveBalances, removeLeave, setLeaveEntitlement, upsertLeave } from './ops';
import type { LeaveDraftInput, LeaveType } from './ops';
import { webOpDeps } from './opDeps';

const TYPE_KEY: Record<LeaveType, TextKey> = {
  annual: 'inputs.leave.type.annual',
  eid: 'inputs.leave.type.eid',
  conference: 'inputs.leave.type.conference',
  emergency: 'inputs.leave.type.emergency',
  sick: 'inputs.leave.type.sick',
  maternity: 'inputs.leave.type.maternity',
  other: 'inputs.leave.type.other',
};

function typeLabel(type: string): string {
  const known: LeaveType = (LEAVE_TYPES as readonly string[]).includes(type) ? (type as LeaveType) : 'other';
  return t(TYPE_KEY[known]);
}

/** The Leave tab: Leaves overlapping the month, plus a Balances sub-view for every resident. */
export function LeaveTab({ record, month }: { record: DepartmentRecord; month: MonthKey }) {
  const { updateRecord } = useDepartmentEditor();
  const [subView, setSubView] = useState<'leaves' | 'balances'>('leaves');
  const [draft, setDraft] = useState<LeaveDraftInput | null>(null);
  // Field errors show once a date was edited or a save was attempted.
  const [showErrors, setShowErrors] = useState(false);

  const dept = record.department;
  const rows = overlappingLeaves(record, month);
  const doctorName = (id: string) => dept.doctors.find((d) => d.id === id)?.name ?? id;
  const errors = draft ? rangeErrors(draft.from, draft.to) : {};
  const fromError = errors.from ? t('inputs.error.date') : undefined;
  const toError = errors.to === 'invalid' ? t('inputs.error.date') : errors.to === 'beforeFrom' ? t('inputs.error.beforeFrom') : undefined;

  /** Opens (or closes, with null) the form with fresh error state. */
  function openDraft(next: LeaveDraftInput | null) {
    setShowErrors(false);
    setDraft(next);
  }

  function save() {
    if (!draft) return;
    const res = upsertLeave(record, { draft }, webOpDeps);
    if (!res.ok) {
      setShowErrors(true);
      return;
    }
    updateRecord(() => res.record);
    openDraft(null);
  }

  function remove(id: string) {
    updateRecord((r) => removeLeave(r, { id }, webOpDeps));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Two views of one list: a segmented switch whose pressed state is announced, not only coloured. */}
        <div className="inline-flex gap-1 rounded-xl border border-line bg-surface-2/60 p-1" role="group" aria-label={t('inputs.tab.leave')}>
          {(['leaves', 'balances'] as const).map((view) => (
            <button
              key={view}
              type="button"
              aria-pressed={subView === view}
              onClick={() => setSubView(view)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:min-h-11 ${
                subView === view ? 'bg-surface text-text shadow-[var(--shadow-card)]' : 'text-muted hover:text-text'
              }`}
            >
              {t(view === 'leaves' ? 'inputs.leave.list' : 'inputs.leave.balances')}
            </button>
          ))}
        </div>
        {subView === 'leaves' && (
          <Button onClick={() => openDraft(emptyLeaveDraft(dept.doctors[0]?.id ?? '', month))}>{t('inputs.leave.add')}</Button>
        )}
      </div>

      {subView === 'balances' ? (
        <BalancesSubView record={record} month={month} />
      ) : (
        <>
          {rows.length === 0 ? (
            <p className="text-sm text-muted">{t('inputs.leave.none', { month: monthTitle(month) })}</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th className="text-start">{t('inputs.col.doctor')}</th>
                  <th className="text-start">{t('inputs.col.type')}</th>
                  <th className="text-start">{t('inputs.col.from')}</th>
                  <th className="text-start">{t('inputs.col.to')}</th>
                  <th className="text-start">{t('inputs.col.days')}</th>
                  <th className="text-start">{t('inputs.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td>{l.doctorName}</td>
                    <td>{typeLabel(l.type)}</td>
                    <td>{shortDateOrNull(l.from) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                    <td>{shortDateOrNull(l.to) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                    <td>{l.days ?? '—'}</td>
                    <td>
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          onClick={() => openDraft({ id: l.id, doctorId: l.doctorId, type: l.type as LeaveType, from: l.from, to: l.to })}
                        >
                          {t('inputs.edit')}
                        </Button>
                        <Button variant="ghost" onClick={() => remove(l.id)}>
                          {t('inputs.delete')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}

          {draft && (
            <Card className="flex flex-col gap-3" aria-label={t(draft.id ? 'inputs.leave.editTitle' : 'inputs.leave.addTitle')}>
              <h4 className="font-medium">{t(draft.id ? 'inputs.leave.editTitle' : 'inputs.leave.addTitle')}</h4>
              <div className="flex flex-wrap items-start gap-3">
                <Select
                  label={t('inputs.leave.doctor')}
                  value={draft.doctorId}
                  onChange={(e) => setDraft({ ...draft, doctorId: e.target.value })}
                  options={dept.doctors.map((d) => ({ value: d.id, label: d.name }))}
                />
                <Select
                  label={t('inputs.leave.type')}
                  value={draft.type}
                  onChange={(e) => setDraft({ ...draft, type: e.target.value as LeaveType })}
                  options={LEAVE_TYPES.map((ty) => ({ value: ty, label: typeLabel(ty) }))}
                />
                <Field
                  label={t('inputs.col.from')}
                  type="date"
                  value={draft.from}
                  error={showErrors ? fromError : undefined}
                  onChange={(e) => {
                    setShowErrors(true);
                    setDraft(applyLeaveFrom(draft, e.target.value));
                  }}
                />
                <Field
                  label={t('inputs.col.to')}
                  type="date"
                  value={draft.to}
                  error={showErrors ? toError : undefined}
                  onChange={(e) => {
                    setShowErrors(true);
                    setDraft({ ...draft, to: e.target.value });
                  }}
                />
              </div>
              <BalancePreview name={doctorName(draft.doctorId)} rows={previewLeaveBalances(record, draft)} />
              <div className="flex gap-2">
                <Button onClick={save}>{t('inputs.save')}</Button>
                <Button variant="secondary" onClick={() => openDraft(null)}>
                  {t('inputs.cancel')}
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function BalancePreview({ name, rows }: { name: string; rows: LeaveBalanceRow[] }) {
  if (rows.length === 0) return null;
  const over = rows.filter((r) => r.over);
  return (
    <div className="flex flex-col gap-2" aria-label={t('inputs.leave.balancesOf', { name })}>
      <h5 className="text-sm font-medium">{t('inputs.leave.balancesOf', { name })}</h5>
      {over.map((r) => (
        <p key={r.type} role="alert" className="rounded-md border border-strict/30 bg-strict/10 p-2 text-sm text-strict">
          {t('inputs.leave.overWarning', { name, type: typeLabel(r.type), n: r.used, entitled: r.entitled, source: sourceLabel(r.source) })}
        </p>
      ))}
      <BalanceTable rows={rows.map((r) => ({ doctor: undefined, ...r }))} showDoctor={false} />
    </div>
  );
}

/** A department-set entitlement has no Preset citation: say so instead. */
function sourceLabel(source: string): string {
  return source || t('inputs.leave.entitlement.department');
}

function BalancesSubView({ record, month }: { record: DepartmentRecord; month: MonthKey }) {
  const { from, to } = trainingYearBounds(record.department, `${month}-01`);
  const rows = balancesRows(record, month);
  return (
    <>
      <Card className="flex flex-col gap-2">
        <h4 className="font-medium">{t('inputs.leave.balancesHeading', { range: dateRange(from, to) })}</h4>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">{t('inputs.leave.balancesNone')}</p>
        ) : (
          <BalanceTable rows={rows} showDoctor />
        )}
      </Card>
      <EntitlementsEditor record={record} />
    </>
  );
}

/**
 * The department's Leave entitlements, editable per department (spec §1:
 * every value comes from an editable Preset). Seeded from the Preset; an
 * edited value loses the Preset's citation. 0 means "set by the hospital:
 * no balance warning".
 */
function EntitlementsEditor({ record }: { record: DepartmentRecord }) {
  const fields = entitlementsFields(record);
  return (
    <Card className="flex flex-col gap-2">
      <h4 className="font-medium">{t('inputs.leave.entitlements.heading')}</h4>
      <p className="text-sm text-muted">{t('inputs.leave.entitlements.explain')}</p>
      <div className="flex flex-wrap items-start gap-3">
        {fields.map((f) => (
          <EntitlementField key={f.type} record={record} type={f.type} days={f.days} source={f.source} />
        ))}
      </div>
    </Card>
  );
}

function EntitlementField({ record, type, days, source }: { record: DepartmentRecord; type: LeaveType; days: number; source: string }) {
  const { updateRecord } = useDepartmentEditor();
  const [typed, setTyped] = useState<string | null>(null);
  /** Set while the typed value is unreadable: the error shows inline, like the Leave date fields (plan 206y step 16). */
  const [invalid, setInvalid] = useState(false);

  function commit() {
    if (typed === null) return;
    const res = setLeaveEntitlement(record, { type, raw: typed }, webOpDeps);
    // Bad input is never dropped silently: it stays in the field, with an
    // inline error, until it is corrected.
    if (!res.ok) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setTyped(null);
    // An empty or unchanged value keeps what was there: no write at all.
    if (res.record !== record) updateRecord(() => res.record);
  }

  return (
    <div className="w-48">
      <Field
        label={t('inputs.leave.entitlement.label', { type: typeLabel(type) })}
        hint={sourceLabel(source)}
        error={invalid ? t('inputs.leave.entitlement.error') : undefined}
        type="text"
        inputMode="numeric"
        value={typed ?? String(days)}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
    </div>
  );
}

function BalanceTable({ rows, showDoctor }: { rows: (LeaveBalanceRow & { doctor?: string | undefined })[]; showDoctor: boolean }) {
  return (
    <Table>
      <thead>
        <tr>
          {showDoctor && <th className="text-start">{t('inputs.col.doctor')}</th>}
          <th className="text-start">{t('inputs.col.type')}</th>
          <th className="text-start">{t('inputs.leave.balance.entitled')}</th>
          <th className="text-start">{t('inputs.leave.balance.used')}</th>
          <th className="text-start">{t('inputs.leave.balance.remaining')}</th>
          <th className="text-start">{t('inputs.leave.balance.source')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.doctor ?? ''}-${r.type}`} className={r.over ? 'text-strict' : undefined}>
            {showDoctor && <td>{r.doctor}</td>}
            <td>{typeLabel(r.type)}</td>
            <td>{r.entitled}</td>
            <td>{r.used}</td>
            <td>
              {r.remaining} {r.over && <Badge variant="strict">{t('inputs.leave.overBadge', { n: r.used - r.entitled })}</Badge>}
            </td>
            <td className="text-xs text-muted">{sourceLabel(r.source)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
