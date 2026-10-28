/**
 * The hospital phone directory screen (plan 230a, X1): a searchable,
 * bilingual list of service contacts with add/edit/retire dialogs. The
 * directory lives in `AppState.hospitals` (schema 9), so every change
 * autosaves with the rest of the document and rides every backup.
 */
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { localDate } from '../lib/month';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { Table } from '../ui/Table';
import { CONTACT_TYPES } from '../features/directory/types';
import type { ContactType, DirectoryEntry, EntryStatus, HospitalRecord } from '../features/directory/types';
import { addEntry, createHospital, deleteEntry, isReviewOverdue, markChecked, normaliseEntryNumber, renameHospital, reopenEntry, retireEntry, updateEntry } from '../features/directory/ops';
import type { DirectoryOpDeps, EntryDraft, EntryPatch } from '../features/directory/ops';
import { displayName, searchEntries } from '../features/directory/search';
import { ImportDirectoryDialog } from '../features/directory/ImportDirectoryDialog';
import { useAppStore } from '../state/store';

/** The directory's injectable ids/today, like the setup ops' OpDeps. */
const deps: DirectoryOpDeps = { newId: () => crypto.randomUUID(), today: () => localDate() };

function typeLabel(type: ContactType): string {
  return t(`dir.type.${type}`);
}

function statusLabel(status: EntryStatus): string {
  return t(`dir.status.${status}`);
}

/** Digits sit inside a bidi-isolated element so they never reverse in RTL. */
function Digits({ value }: { value: string }) {
  return <bdi className="whitespace-nowrap tabular-nums">{value}</bdi>;
}

function StatusText({ entry, today }: { entry: DirectoryEntry; today: string }) {
  const parts = [statusLabel(entry.status)];
  if (entry.verifiedAt) parts.push(t('dir.checked', { date: entry.verifiedAt }));
  if (entry.reviewDue && !isReviewOverdue(entry, today)) parts.push(t('dir.reviewBy', { date: entry.reviewDue }));
  if (isReviewOverdue(entry, today)) parts.push(t('dir.overdue', { date: entry.reviewDue! }));
  return <span>{parts.join(' · ')}</span>;
}

function NumberCell({ entry, copied, onCopy }: { entry: DirectoryEntry; copied: boolean; onCopy: () => void }) {
  if (entry.contactType === 'extension') {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <Digits value={entry.number} />
        <Button variant="secondary" size="sm" onClick={onCopy} aria-label={`${t('dir.entry.copy')} ${entry.service}`}>
          {copied ? t('dir.entry.copied') : t('dir.entry.copy')}
        </Button>
      </span>
    );
  }
  return (
    <a className="inline-flex items-center underline underline-offset-2 pointer-coarse:min-h-11" href={`tel:${entry.number}`} aria-label={t('dir.entry.call', { service: entry.service })}>
      <Digits value={entry.number} />
    </a>
  );
}

interface EntryFormState {
  service: string;
  serviceAr: string;
  aliases: string;
  contactType: ContactType;
  number: string;
  diallingContext: string;
  hours: string;
  notes: string;
  status: EntryStatus;
  reviewDue: string;
}

function formFromEntry(entry: DirectoryEntry | null, contactType: ContactType): EntryFormState {
  return {
    service: entry?.service ?? '',
    serviceAr: entry?.serviceAr ?? '',
    aliases: entry?.aliases?.join(', ') ?? '',
    contactType: entry?.contactType ?? contactType,
    number: entry?.number ?? '',
    diallingContext: entry?.diallingContext ?? '',
    hours: entry?.hours ?? '',
    notes: entry?.notes ?? '',
    status: entry?.status ?? 'suggested',
    reviewDue: entry?.reviewDue ?? '',
  };
}

function EntryDialog({
  entry,
  presetType,
  onAdd,
  onUpdate,
  onClose,
}: {
  entry: DirectoryEntry | null;
  presetType: ContactType;
  onAdd: (draft: EntryDraft) => void;
  onUpdate: (entryId: string, patch: EntryPatch) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<EntryFormState>(() => formFromEntry(entry, presetType));
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<EntryFormState>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
  };

  const save = () => {
    if (form.service.trim() === '' || form.number.trim() === '') {
      setError(t('dir.form.invalid'));
      return;
    }
    try {
      const draft: EntryDraft = {
        service: form.service.trim(),
        ...(form.serviceAr.trim() !== '' ? { serviceAr: form.serviceAr.trim() } : {}),
        ...(form.aliases.trim() !== '' ? { aliases: form.aliases.split(',').map((a) => a.trim()).filter(Boolean) } : {}),
        contactType: form.contactType,
        number: normaliseEntryNumber(form.number),
        ...(form.diallingContext.trim() !== '' ? { diallingContext: form.diallingContext.trim() } : {}),
        ...(form.hours.trim() !== '' ? { hours: form.hours.trim() } : {}),
        ...(form.notes.trim() !== '' ? { notes: form.notes.trim() } : {}),
        provenance: entry?.provenance ?? 'manual',
      };
      if (entry) {
        onUpdate(entry.id, {
          ...draft,
          status: form.status,
          ...(form.reviewDue !== '' ? { reviewDue: form.reviewDue } : {}),
        });
      } else {
        onAdd(draft);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Dialog open onClose={onClose}>
      <h3 className="text-base font-semibold text-text">{entry ? t('dir.entry.edit') : t('dir.entry.add')}</h3>
      <div className="mt-4 flex flex-col gap-3">
        <Field label={t('dir.form.service')} value={form.service} onChange={(e) => set({ service: e.target.value })} error={form.service.trim() === '' && error ? t('dir.form.required') : undefined} />
        <Field label={t('dir.form.serviceAr')} value={form.serviceAr} onChange={(e) => set({ serviceAr: e.target.value })} />
        <Field label={t('dir.form.aliases')} value={form.aliases} onChange={(e) => set({ aliases: e.target.value })} />
        <div className="flex flex-wrap gap-3">
          <Select
            label={t('dir.form.type')}
            value={form.contactType}
            onChange={(e) => set({ contactType: e.target.value as ContactType })}
            options={CONTACT_TYPES.map((value) => ({ value, label: typeLabel(value) }))}
          />
          <Field label={t('dir.form.number')} value={form.number} onChange={(e) => set({ number: e.target.value })} error={form.number.trim() === '' && error ? t('dir.form.required') : undefined} />
        </div>
        <Field label={t('dir.form.dialling')} value={form.diallingContext} onChange={(e) => set({ diallingContext: e.target.value })} />
        <Field label={t('dir.form.hours')} value={form.hours} onChange={(e) => set({ hours: e.target.value })} />
        <Field label={t('dir.form.notes')} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        <div className="flex flex-wrap gap-3">
          {entry && (
            <Select
              label={t('dir.form.status')}
              value={form.status}
              onChange={(e) => set({ status: e.target.value as EntryStatus })}
              options={(['suggested', 'confirmed', 'retired'] as const).map((value) => ({ value, label: statusLabel(value) }))}
            />
          )}
          {entry && <Field label={t('dir.form.reviewDue')} type="date" value={form.reviewDue} onChange={(e) => set({ reviewDue: e.target.value })} />}
        </div>
        {error && (
          <p role="alert" className="text-sm text-hard">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={save}>
            {t('dir.form.save')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('dir.dialog.cancel')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function HospitalDialog({ hospital, continueToEntry, onSave, onClose }: { hospital: HospitalRecord | null; continueToEntry: boolean; onSave: (name: string, nameAr?: string) => void; onClose: (saved: boolean) => void }) {
  const [name, setName] = useState(hospital?.name ?? '');
  const [nameAr, setNameAr] = useState(hospital?.nameAr ?? '');
  const [error, setError] = useState(false);

  const save = () => {
    if (name.trim() === '') {
      setError(true);
      return;
    }
    onSave(name.trim(), nameAr.trim() === '' ? undefined : nameAr.trim());
    onClose(true);
  };

  return (
    <Dialog open onClose={() => onClose(false)}>
      <h3 className="text-base font-semibold text-text">{hospital ? t('dir.hospital.edit') : t('dir.hospital.add')}</h3>
      <div className="mt-4 flex flex-col gap-3">
        <Field label={t('dir.hospital.name')} value={name} onChange={(e) => { setName(e.target.value); setError(false); }} error={error ? t('dir.form.required') : undefined} />
        <Field label={t('dir.hospital.nameAr')} value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={save}>
            {t('dir.hospital.save')}
          </Button>
          <Button variant="secondary" onClick={() => onClose(false)}>
            {t('dir.dialog.cancel')}
          </Button>
        </div>
        {continueToEntry && hospital === null && <p className="text-xs text-muted">{t('dir.hospital.thenEntry')}</p>}
      </div>
    </Dialog>
  );
}

function ConfirmDialog({ title, body, confirm, onConfirm, onClose }: { title: string; body: string; confirm: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose}>
      <h3 className="text-base font-semibold text-text">{title}</h3>
      <p className="mt-2 text-sm text-text">{body}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="danger" onClick={() => { onConfirm(); onClose(); }}>
          {confirm}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('dir.dialog.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}

type DialogState =
  | { kind: 'none' }
  | { kind: 'hospital'; hospital: HospitalRecord | null; continueToEntry: boolean }
  | { kind: 'entry'; entry: DirectoryEntry | null; presetType: ContactType }
  | { kind: 'deleteEntry'; entry: DirectoryEntry }
  | { kind: 'deleteHospital'; hospital: HospitalRecord };

export function ExtensionsPage() {
  const hospitals = useAppStore((s) => s.state.hospitals);
  const addHospitalToStore = useAppStore((s) => s.addHospital);
  const updateHospital = useAppStore((s) => s.updateHospital);
  const removeHospital = useAppStore((s) => s.deleteHospital);
  // The selected hospital is a view choice, not document data: it defaults
  // to the first hospital and survives reloads only while it still exists.
  const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showRetired, setShowRetired] = useState(false);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [importing, setImporting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const today = localDate();

  const hospital = hospitals.find((h) => h.id === selectedHospitalId) ?? hospitals[0] ?? null;
  const results = useMemo(() => (hospital ? searchEntries(hospital.entries, query, showRetired) : []), [hospital, query, showRetired]);
  const hasConfirmedSwitchboard = hospital?.entries.some((e) => e.contactType === 'switchboard' && e.status === 'confirmed') ?? false;

  const saveHospital = (name: string, nameAr?: string) => {
    const editing = dialog.kind === 'hospital' ? dialog.hospital : null;
    if (editing) {
      updateHospital(editing.id, (h) => renameHospital([h], editing.id, { name, nameAr })[0]!);
    } else {
      const created = createHospital(hospitals, { name, nameAr }, deps);
      const record = created[created.length - 1]!;
      addHospitalToStore(record);
      setSelectedHospitalId(record.id);
    }
  };

  const addEntryToHospital = (draft: EntryDraft) => {
    if (!hospital) return;
    const id = deps.newId();
    updateHospital(hospital.id, (h) => addEntry(h, draft, { ...deps, newId: () => id }));
  };

  const updateEntryInHospital = (entryId: string, patch: EntryPatch) => {
    if (!hospital) return;
    updateHospital(hospital.id, (h) => updateEntry(h, entryId, patch));
  };

  const copy = async (entry: DirectoryEntry) => {
    try {
      await navigator.clipboard.writeText(entry.number);
    } catch {
      return;
    }
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId((current) => (current === entry.id ? null : current)), 2000);
  };

  if (!hospital) {
    return (
      <div className="flex w-full max-w-3xl flex-col gap-4" data-testid="extensions-empty">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-2xl leading-tight font-semibold tracking-tight text-text">{t('page.extensions.title')}</h2>
        </div>
        <EmptyState
          title={t('dir.empty.title')}
          description={t('dir.empty.body')}
          action={
            <span className="inline-flex flex-wrap justify-center gap-2">
              <Button variant="primary" onClick={() => setDialog({ kind: 'hospital', hospital: null, continueToEntry: false })}>
                {t('dir.empty.addHospital')}
              </Button>
              <Button variant="secondary" onClick={() => setDialog({ kind: 'hospital', hospital: null, continueToEntry: true })}>
                {t('dir.empty.addEntry')}
              </Button>
            </span>
          }
        />
        {dialog.kind === 'hospital' && (
          <HospitalDialog
            hospital={null}
            continueToEntry={dialog.continueToEntry}
            onSave={saveHospital}
            onClose={(saved) => setDialog(saved && dialog.continueToEntry ? { kind: 'entry', entry: null, presetType: 'extension' } : { kind: 'none' })}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-2xl leading-tight font-semibold tracking-tight text-text">{t('page.extensions.title')}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            label={t('dir.hospital.switcher')}
            value={hospital.id}
            onChange={(e) => setSelectedHospitalId(e.target.value)}
            options={hospitals.map((h) => ({ value: h.id, label: h.name }))}
          />
          <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'hospital', hospital: null, continueToEntry: false })}>
            {t('dir.hospital.add')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'hospital', hospital, continueToEntry: false })}>
            {t('dir.hospital.edit')}
          </Button>
          <Button variant="danger" size="sm" onClick={() => setDialog({ kind: 'deleteHospital', hospital })}>
            {t('dir.hospital.delete')}
          </Button>
        </div>
      </div>

      {!hasConfirmedSwitchboard && (
        <p className="text-sm text-text">
          {t('dir.switchboard.missing')}{' '}
          <Button variant="ghost" size="sm" onClick={() => setDialog({ kind: 'entry', entry: null, presetType: 'switchboard' })}>
            {t('dir.switchboard.add')}
          </Button>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Field
            label={t('dir.search.label')}
            type="search"
            placeholder={t('dir.search.placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-text">
          <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} />
          {t('dir.history.show')}
        </label>
        <Button variant="secondary" onClick={() => setImporting(true)}>
          {t('dir.importList')}
        </Button>
        <Button variant="primary" onClick={() => setDialog({ kind: 'entry', entry: null, presetType: 'extension' })}>
          {t('dir.entry.add')}
        </Button>
      </div>

      <p className="text-xs text-muted" aria-live="polite">
        {t('dir.results.count', { shown: results.length, total: hospital.entries.length })}
      </p>

      {results.length === 0 ? (
        <EmptyState title={t(hospital.entries.length === 0 ? 'dir.list.empty' : 'dir.list.noMatch')} />
      ) : (
        <Table>
          <thead>
            <tr>
              <th scope="col">{t('dir.col.service')}</th>
              <th scope="col">{t('dir.col.number')}</th>
              <th scope="col">{t('dir.col.type')}</th>
              <th scope="col">{t('dir.col.status')}</th>
              <th scope="col">
                <span className="sr-only">{t('dir.col.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {results.map((entry) => (
              <tr key={entry.id} data-testid="entry-row">
                <td className="px-3 py-2">
                  <span className="block font-medium text-text">{displayName(entry, 'en')}</span>
                  {entry.serviceAr && <span className="block text-sm text-muted">{displayName(entry, 'ar')}</span>}
                  {entry.contactType === 'extension' && <span className="block text-xs text-muted">{t('dir.entry.extensionHint')}</span>}
                </td>
                <td className="px-3 py-2">
                  <NumberCell entry={entry} copied={copiedId === entry.id} onCopy={() => void copy(entry)} />
                </td>
                <td className="px-3 py-2">{typeLabel(entry.contactType)}</td>
                <td className="px-3 py-2">
                  <StatusText entry={entry} today={today} />
                </td>
                <td className="px-3 py-2">
                  <span className="inline-flex flex-wrap gap-1.5">
                    <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'entry', entry, presetType: entry.contactType })}>
                      {t('dir.entry.edit')}
                    </Button>
                    {entry.status !== 'retired' && (
                      <Button variant="secondary" size="sm" onClick={() => updateHospital(hospital.id, (h) => markChecked(h, entry.id, deps))}>
                        {t('dir.entry.markChecked')}
                      </Button>
                    )}
                    {entry.status === 'retired' ? (
                      <Button variant="secondary" size="sm" onClick={() => updateHospital(hospital.id, (h) => reopenEntry(h, entry.id))}>
                        {t('dir.entry.reopen')}
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" onClick={() => updateHospital(hospital.id, (h) => retireEntry(h, entry.id))}>
                        {t('dir.entry.retire')}
                      </Button>
                    )}
                    <Button variant="danger" size="sm" onClick={() => setDialog({ kind: 'deleteEntry', entry })}>
                      {t('dir.entry.delete')}
                    </Button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {importing && <ImportDirectoryDialog hospital={hospital} onClose={() => setImporting(false)} />}
      {dialog.kind === 'hospital' && (
        <HospitalDialog
          hospital={dialog.hospital}
          continueToEntry={dialog.continueToEntry}
          onSave={saveHospital}
          onClose={(saved) => setDialog(saved && dialog.continueToEntry ? { kind: 'entry', entry: null, presetType: 'extension' } : { kind: 'none' })}
        />
      )}
      {dialog.kind === 'entry' && (
        <EntryDialog
          entry={dialog.entry}
          presetType={dialog.presetType}
          onAdd={addEntryToHospital}
          onUpdate={updateEntryInHospital}
          onClose={() => setDialog({ kind: 'none' })}
        />
      )}
      {dialog.kind === 'deleteEntry' && (
        <ConfirmDialog
          title={t('dir.entry.deleteTitle')}
          body={t('dir.entry.deleteBody', { service: dialog.entry.service, number: dialog.entry.number })}
          confirm={t('dir.entry.deleteConfirm')}
          onConfirm={() => updateHospital(hospital.id, (h) => deleteEntry(h, dialog.entry.id))}
          onClose={() => setDialog({ kind: 'none' })}
        />
      )}
      {dialog.kind === 'deleteHospital' && (
        <ConfirmDialog
          title={t('dir.hospital.deleteTitle')}
          body={t('dir.hospital.deleteBody', { name: dialog.hospital.name })}
          confirm={t('dir.hospital.deleteConfirm')}
          onConfirm={() => removeHospital(dialog.hospital.id)}
          onClose={() => setDialog({ kind: 'none' })}
        />
      )}
    </div>
  );
}
