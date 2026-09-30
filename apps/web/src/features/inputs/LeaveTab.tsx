import { useState } from 'react';
import { diffDays, formatShortDate, monthDates } from '@rota/engine';
import type { ISODate, MonthKey } from '@rota/engine';
import { t, type TextKey } from '../../i18n';
import { Badge, Button, Card, Field, Select, Table } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import { dateRange } from '../setup/dates';
import type { DepartmentRecord, LeaveRecord } from '../../state/types';
import { leaveBalances, residentDoctors, trainingYearBounds } from './leaveBalance';
import type { LeaveBalanceRow } from './leaveBalance';

const LEAVE_TYPES = ['annual', 'eid', 'conference', 'emergency', 'sick', 'maternity', 'other'] as const;
type LeaveType = (typeof LEAVE_TYPES)[number];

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

interface LeaveDraft {
  id: string | null;
  doctorId: string;
  type: LeaveType;
  from: ISODate;
  to: ISODate;
}

function emptyDraft(doctorId: string, month: MonthKey): LeaveDraft {
  const days = monthDates(month);
  return { id: null, doctorId, type: 'annual', from: days[0]!, to: days[days.length - 1]! };
}

/** The Leave tab: Leaves overlapping the month, plus a Balances sub-view for every resident. */
export function LeaveTab({ record, month }: { record: DepartmentRecord; month: MonthKey }) {
  const { updateRecord } = useDepartmentEditor();
  const [subView, setSubView] = useState<'leaves' | 'balances'>('leaves');
  const [draft, setDraft] = useState<LeaveDraft | null>(null);

  const dept = record.department;
  const days = monthDates(month);
  const monthStart = days[0]!;
  const monthEnd = days[days.length - 1]!;
  const overlapping = record.leaves.filter((l) => l.from <= monthEnd && l.to >= monthStart);
  const doctorName = (id: string) => dept.doctors.find((d) => d.id === id)?.name ?? id;

  function save() {
    if (!draft || !draft.doctorId || draft.from > draft.to) return;
    const saved: LeaveRecord = {
      id: draft.id ?? crypto.randomUUID(),
      doctorId: draft.doctorId,
      from: draft.from,
      to: draft.to,
      type: draft.type,
    };
    updateRecord((r) => ({
      ...r,
      leaves: draft.id ? r.leaves.map((l) => (l.id === saved.id ? saved : l)) : [...r.leaves, saved],
    }));
    setDraft(null);
  }

  function remove(id: string) {
    updateRecord((r) => ({ ...r, leaves: r.leaves.filter((l) => l.id !== id) }));
  }

  /** Balances with the draft leave applied, so the warning reflects the save the user is about to make. */
  function previewBalances(): LeaveBalanceRow[] {
    if (!draft || !draft.doctorId) return [];
    const preview: DepartmentRecord = {
      ...record,
      leaves: [
        ...record.leaves.filter((l) => l.id !== draft.id),
        { id: draft.id ?? 'draft', doctorId: draft.doctorId, from: draft.from, to: draft.to, type: draft.type },
      ],
    };
    return leaveBalances(preview, draft.doctorId, draft.from);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2" role="group" aria-label={t('inputs.tab.leave')}>
          <Button variant={subView === 'leaves' ? 'primary' : 'secondary'} onClick={() => setSubView('leaves')}>
            {t('inputs.leave.list')}
          </Button>
          <Button variant={subView === 'balances' ? 'primary' : 'secondary'} onClick={() => setSubView('balances')}>
            {t('inputs.leave.balances')}
          </Button>
        </div>
        {subView === 'leaves' && (
          <Button onClick={() => setDraft(emptyDraft(dept.doctors[0]?.id ?? '', month))}>{t('inputs.leave.add')}</Button>
        )}
      </div>

      {subView === 'balances' ? (
        <BalancesSubView record={record} month={month} />
      ) : (
        <>
          {overlapping.length === 0 ? (
            <p className="text-sm text-muted">{t('inputs.leave.none', { month })}</p>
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
                {overlapping.map((l) => (
                  <tr key={l.id}>
                    <td>{doctorName(l.doctorId)}</td>
                    <td>{typeLabel(l.type ?? 'other')}</td>
                    <td>{formatShortDate(l.from)}</td>
                    <td>{formatShortDate(l.to)}</td>
                    <td>{diffDays(l.from, l.to) + 1}</td>
                    <td>
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          onClick={() => setDraft({ id: l.id, doctorId: l.doctorId, type: (l.type ?? 'other') as LeaveType, from: l.from, to: l.to })}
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
                  onChange={(e) =>
                    setDraft({ ...draft, from: e.target.value, to: e.target.value > draft.to ? e.target.value : draft.to })
                  }
                />
                <Field label={t('inputs.col.to')} type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
              </div>
              <BalancePreview name={doctorName(draft.doctorId)} rows={previewBalances()} />
              <div className="flex gap-2">
                <Button onClick={save}>{t('inputs.save')}</Button>
                <Button variant="secondary" onClick={() => setDraft(null)}>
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
          {t('inputs.leave.overWarning', { name, type: typeLabel(r.type), n: r.used, entitled: r.entitled, source: r.source })}
        </p>
      ))}
      <BalanceTable rows={rows.map((r) => ({ doctor: undefined, ...r }))} showDoctor={false} />
    </div>
  );
}

function BalancesSubView({ record, month }: { record: DepartmentRecord; month: MonthKey }) {
  const dept = record.department;
  const residents = residentDoctors(dept);
  const { from, to } = trainingYearBounds(dept, `${month}-01`);
  const rows = residents.flatMap((doc) =>
    leaveBalances(record, doc.id, `${month}-01`).map((r) => ({ doctor: doc.name as string | undefined, ...r })),
  );
  return (
    <Card className="flex flex-col gap-2">
      <h4 className="font-medium">{t('inputs.leave.balancesHeading', { range: dateRange(from, to) })}</h4>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t('inputs.leave.balancesNone')}</p>
      ) : (
        <BalanceTable rows={rows} showDoctor />
      )}
    </Card>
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
            <td className="text-xs text-muted">{r.source}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
