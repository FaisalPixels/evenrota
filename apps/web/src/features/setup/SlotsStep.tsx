import { useRef, useState } from 'react';
import { ruleSetting } from '@rota/engine';
import type { Slot } from '@rota/engine';
import { t } from '../../i18n';
import { Badge, Button, Card, Dialog, Table } from '../../ui';
import { useDepartmentEditor } from './useDepartment';
import { describeHours } from './callHours';
import { slotIdentityParts } from '../../state/selectors';
import { SlotForm, runsOnText } from './SlotForm';
import { AcademicDayForm } from './AcademicDayForm';
import { addTemplateSlots, moveSlot, removeSlot, templateSlots, upsertSlot } from './ops';
import type { SlotTemplate } from './ops';
import { webOpDeps } from './opDeps';

/** Wizard step 4: the On-call Team's Slots, their order, and Call Hours. */
export function SlotsStep() {
  const { record, dept, updateRecord } = useDepartmentEditor();
  const [editing, setEditing] = useState<Slot | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [removing, setRemoving] = useState<Slot | null>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);

  if (!record || !dept) return null;

  function move(index: number, delta: -1 | 1) {
    updateRecord((r) => moveSlot(r, { index, delta }, webOpDeps));
  }

  function addTemplate(templateId: SlotTemplate['id']) {
    updateRecord((r) => addTemplateSlots(r, { templateId }, webOpDeps));
  }

  function saveSlot(slot: Slot) {
    updateRecord((r) => upsertSlot(r, { slot }, webOpDeps));
    setFormOpen(false);
    setEditing(null);
  }

  function removeConfirmed() {
    if (!removing) return;
    const id = removing.id;
    updateRecord((r) => removeSlot(r, { slotId: id }, webOpDeps));
    setRemoving(null);
  }

  function hoursText(slot: Slot): string {
    const parts = [describeHours(slot.hours.weekday)];
    if (slot.hours.weekend && describeHours(slot.hours.weekend) !== parts[0]) parts.push(describeHours(slot.hours.weekend));
    if (slot.hours.holiday && describeHours(slot.hours.holiday) !== parts[0] && describeHours(slot.hours.holiday) !== parts[1])
      parts.push(describeHours(slot.hours.holiday));
    return parts.join(' / ');
  }

  function gradeText(slot: Slot): { first: string; fallbacks: string[] } {
    const names = slot.gradeIds.map((id) => dept!.grades.find((g) => g.id === id)?.name ?? id);
    return { first: names[0] ?? '—', fallbacks: names.slice(1) };
  }

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium">{t('setup.slots.heading')}</h4>
          <div className="flex gap-2">
            <details ref={menuRef} className="relative">
              <summary className="cursor-pointer list-none rounded-md bg-surface-2 px-3 py-2 text-sm font-medium">
                {t('setup.slots.template')}
              </summary>
              <div className="absolute z-10 mt-1 flex w-72 flex-col gap-1 rounded-md border border-surface-2 bg-surface p-2 shadow-md">
                {templateSlots().map((template) => (
                  <Button
                    key={template.id}
                    variant="ghost"
                    onClick={() => {
                      addTemplate(template.id);
                      if (menuRef.current) menuRef.current.open = false;
                    }}
                  >
                    {template.name}
                  </Button>
                ))}
              </div>
            </details>
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              {t('setup.slots.add')}
            </Button>
          </div>
        </div>

        {dept.slots.length === 0 ? (
          <p className="text-sm text-muted">{t('setup.slots.none')}</p>
        ) : (
          <Table>
            <thead>
              <tr className="border-b border-surface-2">
                <th className="p-2 text-start">{t('setup.slot.name')}</th>
                <th className="p-2 text-start">{t('setup.col.grade')}</th>
                <th className="p-2 text-start">{t('setup.slot.staffing')}</th>
                <th className="p-2 text-start">{t('setup.slot.callHours')}</th>
                <th className="p-2 text-start">{t('setup.slot.runsOn')}</th>
                <th className="p-2 text-start">{t('setup.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {dept.slots.map((slot, i) => {
                const g = gradeText(slot);
                return (
                  <tr key={slot.id} className="border-b border-surface-2">
                    <td className="p-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-medium">{slot.name}</span>
                        {slot.callGapMinDays !== undefined && <span className="text-xs text-muted">{t('setup.slot.gapSummary', { value: slot.callGapMinDays })}</span>}
                        {slot.maxConsecutiveNights !== undefined && <span className="text-xs text-muted">{t('setup.slot.nightSummary', { value: slot.maxConsecutiveNights })}</span>}
                        {slot.weekendBlock && <Badge variant="soft">{t('setup.slot.weekendBlock')}</Badge>}
                        {slot.nightFloat && <Badge variant="strict">{t('setup.slot.nightFloat')}</Badge>}
                        {slot.balanceGroup && (
                          <Badge>
                            {t('setup.slot.balanceBadge', { group: slot.balanceGroup })}
                          </Badge>
                        )}
                      </div>
                      {slotIdentityParts(slot, dept.slots).length > 0 && (
                        <span className="text-xs text-muted">{slotIdentityParts(slot, dept.slots).join(' · ')}</span>
                      )}
                      {slot.cycle && <p className="mt-1 text-sm text-muted">{t('setup.slot.cycle.summary', { on: slot.cycle.onDays, off: slot.cycle.offDays, anchor: slot.cycle.anchorDate })}
                        {!!slot.cycle.phases?.length && <> · {t('setup.slot.cycle.linesSummary', { lines: slot.cycle.phases.map(p => `${dept.doctors.find(d => d.id === p.doctorId)?.name ?? p.doctorId} ${p.line + 1}`).join(', ') })}</>}
                      </p>}
                    </td>
                    <td className="p-2">
                      <span className="font-medium">{g.first}</span>
                      {g.fallbacks.length > 0 && (
                        <span className="text-muted"> · {t('setup.slot.fallback', { grade: g.fallbacks.join(', ') })}</span>
                      )}
                    </td>
                    <td className="p-2">{t('setup.slot.count.summary', { weekday: slot.count?.weekday ?? 1, weekend: slot.count?.weekend ?? slot.count?.weekday ?? 1, holiday: slot.count?.holiday ?? slot.count?.weekend ?? slot.count?.weekday ?? 1 })}</td>
                    <td className="p-2">{hoursText(slot)}</td>
                    <td className="p-2">{runsOnText(slot)}</td>
                    <td className="flex gap-2 p-2">
                      <Button variant="ghost" aria-label={t('setup.slot.moveUp')} disabled={i === 0} onClick={() => move(i, -1)}>
                        ↑
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={t('setup.slot.moveDown')}
                        disabled={i === dept.slots.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        ↓
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEditing(slot);
                          setFormOpen(true);
                        }}
                      >
                        {t('setup.people.editDoctor')}
                      </Button>
                      <Button variant="danger" onClick={() => setRemoving(slot)}>
                        {t('setup.people.deleteDoctor')}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <p className="text-xs text-muted">{t('setup.slots.orderNote')}</p>
      </Card>

      <AcademicDayForm />

      <Dialog open={formOpen} onClose={() => setFormOpen(false)}>
        <div className="flex max-h-[80vh] w-[36rem] max-w-[calc(92vw-3rem)] flex-col gap-3 overflow-y-auto">
          <h3 className="text-lg font-medium">{editing ? t('setup.slots.editTitle') : t('setup.slots.addTitle')}</h3>
          {/* Mounted only while open, so the form seeds its state from `editing` fresh each time. */}
          {formOpen && (
            <SlotForm
              initial={editing}
              doctors={dept.doctors}
              grades={dept.grades}
              slots={dept.slots.filter((s) => s.id !== editing?.id)}
              maxContinuousHours={dept.rules.maxContinuousHours.hours}
              callGapMinDays={dept.rules.callGap.minDays}
              maxConsecutiveNights={ruleSetting(dept.rules, 'maxConsecutiveNights').max}
              onSave={saveSlot}
              onCancel={() => {
                setFormOpen(false);
                setEditing(null);
              }}
            />
          )}
        </div>
      </Dialog>

      <Dialog open={!!removing} onClose={() => setRemoving(null)}>
        <div className="flex w-96 flex-col gap-3">
          <h3 className="text-lg font-medium">{t('setup.slots.remove.title', { name: removing?.name ?? '' })}</h3>
          <p className="text-sm text-muted">{t('setup.slots.remove.prompt')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              {t('setup.doctor.cancel')}
            </Button>
            <Button variant="danger" onClick={removeConfirmed}>
              {t('setup.doctor.delete.confirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
