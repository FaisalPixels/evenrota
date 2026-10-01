import { useState } from 'react';
import { formatDate, monthDates, monthOf } from '@rota/engine';
import type { ISODate, MonthKey } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Dialog, Field, Select, Table } from '../../ui';
import { getEngine } from '../../engine/client';
import { monthInput } from '../../state/selectors';
import { useDepartmentEditor } from '../setup/useDepartment';
import type { DayOffRequestRecord, DepartmentRecord } from '../../state/types';
import { shortDateOrNull } from '../../lib/validDates';
import { canApprove, deadlinePassed, newlyUnfillableSlots } from './requests';
import type { UnfillableSlot } from './requests';
import { todayISO } from './months';
import { DeadlineEditor } from './DeadlinesPanel';

interface RequestDraft {
  doctorId: string;
  date: ISODate;
  note: string;
}

/**
 * The Day-off Requests tab: the month's requests with their approval gates.
 * Approving runs, in order: the monthly cap (blocks, changes nothing), then
 * the slot-level unfillable check against the engine (a Dialog with
 * "Approve anyway" / "Cancel"), and only then persists the approval.
 */
export function DayOffRequests({ record, month }: { record: DepartmentRecord; month: MonthKey }) {
  const { updateRecord } = useDepartmentEditor();
  const [draft, setDraft] = useState<RequestDraft | null>(null);
  const [lateOk, setLateOk] = useState(false);
  const [capMessage, setCapMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<{ request: DayOffRequestRecord; unfillable: UnfillableSlot[] } | null>(null);

  const dept = record.department;
  const monthRecord = record.months[month];
  const deadlinePassedAlready = deadlinePassed(monthRecord, todayISO());
  const days = monthDates(month);
  const monthStart = days[0]!;
  const monthEnd = days[days.length - 1]!;
  const requests = record.dayOffRequests
    .filter((r) => monthOf(r.date) === month)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1));
  const doctorName = (id: string) => dept.doctors.find((d) => d.id === id)?.name ?? id;
  const slotName = (id: string) => dept.slots.find((s) => s.id === id)?.name ?? id;

  function setStatus(id: string, status: DayOffRequestRecord['status']) {
    updateRecord((r) => ({
      ...r,
      dayOffRequests: r.dayOffRequests.map((d) => (d.id === id ? { ...d, status } : d)),
    }));
  }

  function addRequest() {
    if (!draft || !draft.doctorId || !draft.date) return;
    const request: DayOffRequestRecord = {
      id: crypto.randomUUID(),
      doctorId: draft.doctorId,
      date: draft.date,
      status: 'pending',
      note: draft.note.trim() === '' ? undefined : draft.note.trim(),
      createdAt: new Date().toISOString(),
    };
    updateRecord((r) => ({ ...r, dayOffRequests: [...r.dayOffRequests, request] }));
    setDraft(null);
    setLateOk(false);
  }

  function remove(id: string) {
    updateRecord((r) => ({ ...r, dayOffRequests: r.dayOffRequests.filter((d) => d.id !== id) }));
  }

  /** The department validated twice with no Calls: as stored, and with this request approved. */
  async function unfillableIfApproved(request: DayOffRequestRecord): Promise<UnfillableSlot[]> {
    const engine = getEngine();
    const base = monthInput(record, month);
    const baseline = { ...base, calls: [] };
    const proposed = {
      ...base,
      calls: [],
      dayOffRequests: (base.dayOffRequests ?? []).map((d) =>
        d.doctorId === request.doctorId && d.date === request.date ? { ...d, status: 'approved' as const } : d,
      ),
    };
    const [before, after] = await Promise.all([engine.validate(baseline), engine.validate(proposed)]);
    return newlyUnfillableSlots(before, after, request.date);
  }

  async function approve(request: DayOffRequestRecord) {
    setCapMessage(null);
    const gate = canApprove(record, request);
    if (!gate.ok) {
      setCapMessage(
        t('inputs.requests.capReached', {
          name: doctorName(request.doctorId),
          count: approvedCountSafe(record, request),
          // Only reached under a cap: canApprove never blocks without one.
          cap: record.requestCapPerMonth ?? 0,
        }),
      );
      return;
    }
    setChecking(true);
    try {
      const unfillable = await unfillableIfApproved(request);
      if (unfillable.length > 0) setPendingApproval({ request, unfillable });
      else setStatus(request.id, 'approved');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DeadlineEditor record={record} month={month} field="requestDeadline" />
        <Button onClick={() => setDraft({ doctorId: dept.doctors[0]?.id ?? '', date: monthStart, note: '' })}>
          {t('inputs.requests.add')}
        </Button>
      </div>

      {capMessage && (
        <p role="alert" className="rounded-md border border-hard/30 bg-hard/10 p-2 text-sm text-hard">
          {capMessage}
        </p>
      )}

      {requests.length === 0 ? (
        <p className="text-sm text-muted">{t('inputs.requests.none', { month })}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th className="text-start">{t('inputs.col.doctor')}</th>
              <th className="text-start">{t('inputs.col.date')}</th>
              <th className="text-start">{t('inputs.col.note')}</th>
              <th className="text-start">{t('inputs.col.status')}</th>
              <th className="text-start">{t('inputs.col.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id}>
                <td>{doctorName(r.doctorId)}</td>
                <td>{shortDateOrNull(r.date) ?? <Badge variant="hard">{t('inputs.invalidDate')}</Badge>}</td>
                <td>{r.note}</td>
                <td>
                  <Badge variant={r.status === 'approved' ? 'ok' : r.status === 'declined' ? 'hard' : 'muted'}>
                    {t(`inputs.requests.status.${r.status}` as const)}
                  </Badge>
                </td>
                <td>
                  <div className="flex flex-wrap gap-2">
                    {r.status === 'pending' && (
                      <Button disabled={checking} onClick={() => void approve(r)}>
                        {t('inputs.requests.approve')}
                      </Button>
                    )}
                    {r.status === 'pending' && (
                      <Button variant="ghost" onClick={() => setStatus(r.id, 'declined')}>
                        {t('inputs.requests.decline')}
                      </Button>
                    )}
                    {r.status !== 'pending' && (
                      <Button variant="ghost" onClick={() => setStatus(r.id, 'pending')}>
                        {t('inputs.requests.reset')}
                      </Button>
                    )}
                    <Button variant="ghost" onClick={() => remove(r.id)}>
                      {t('inputs.delete')}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {checking && (
        <p className="text-sm text-muted" aria-live="polite">
          {t('inputs.requests.checking')}
        </p>
      )}

      {draft && (
        <Card className="flex flex-col gap-3" aria-label={t('inputs.requests.addTitle')}>
          <h4 className="font-medium">{t('inputs.requests.addTitle')}</h4>
          <div className="flex flex-wrap items-start gap-3">
            <Select
              label={t('inputs.requests.doctor')}
              value={draft.doctorId}
              onChange={(e) => setDraft({ ...draft, doctorId: e.target.value })}
              options={dept.doctors.map((d) => ({ value: d.id, label: d.name }))}
            />
            <Field
              label={t('inputs.col.date')}
              type="date"
              min={monthStart}
              max={monthEnd}
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            />
            <Field label={t('inputs.col.note')} type="text" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          </div>
          {deadlinePassedAlready && (
            <div className="flex flex-col gap-1 text-sm">
              <p className="text-strict">
                {t('inputs.requests.deadlinePassed', { date: formatDate(monthRecord?.requestDeadline ?? '') })}
              </p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={lateOk} onChange={(e) => setLateOk(e.target.checked)} />
                {t('inputs.requests.addLate')}
              </label>
            </div>
          )}
          <div className="flex gap-2">
            <Button disabled={deadlinePassedAlready && !lateOk} onClick={addRequest}>
              {t('inputs.save')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setDraft(null);
                setLateOk(false);
              }}
            >
              {t('inputs.cancel')}
            </Button>
          </div>
        </Card>
      )}

      <Dialog open={pendingApproval !== null} onClose={() => setPendingApproval(null)}>
        {pendingApproval && (
          <div className="flex max-w-xl flex-col gap-3">
            <h4 className="font-medium">{t('inputs.requests.unfillableTitle')}</h4>
            {pendingApproval.unfillable.map((u) => (
              <p key={`${u.slotId}-${u.date}`} className="text-sm">
                {u.reasons.length > 0
                  ? t('inputs.requests.unfillableLine', {
                      slot: slotName(u.slotId),
                      date: formatDate(u.date),
                      reasons: u.reasons.join('; '),
                    })
                  : t('inputs.requests.unfillableEmpty', { slot: slotName(u.slotId), date: formatDate(u.date) })}
              </p>
            ))}
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  setStatus(pendingApproval.request.id, 'approved');
                  setPendingApproval(null);
                }}
              >
                {t('inputs.requests.approveAnyway')}
              </Button>
              <Button variant="secondary" onClick={() => setPendingApproval(null)}>
                {t('inputs.cancel')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** The approved count the cap message quotes (for the request's own month). */
function approvedCountSafe(record: DepartmentRecord, request: DayOffRequestRecord): number {
  return record.dayOffRequests.filter(
    (d) => d.doctorId === request.doctorId && d.status === 'approved' && monthOf(d.date) === monthOf(request.date),
  ).length;
}
