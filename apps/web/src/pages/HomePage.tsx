import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { t } from '../i18n';
import { currentMonth } from '../lib/month';
import { sampleDepartment } from '../engine/sample';
import { defaultDepartmentRecordFields } from '../state/factory';
import { useAppStore } from '../state/store';
import type { DepartmentRecord } from '../state/types';
import { Badge, Button, Card, Dialog, EmptyState, Field, Select } from '../ui';

const PRESET_OPTIONS = [
  { value: 'saudi-scfhs', label: t('preset.saudiScfhs') },
  { value: 'generic', label: t('preset.generic') },
];

function presetLabel(presetId: string): string {
  if (presetId === 'saudi-scfhs') return t('preset.saudiScfhs');
  if (presetId === 'generic') return t('preset.generic');
  return presetId;
}

/**
 * The department used for demos and, via the "Try a sample department"
 * button, as the seed every later plan's E2E tests start from (see
 * apps/web/e2e/helpers/seed.ts). Built from sampleDepartment() (the same
 * fully-staffed department the Diagnostics self-test uses) rather than a
 * Preset, since it is already fully set up.
 */
function sampleDepartmentRecord(): DepartmentRecord {
  const department = sampleDepartment();
  return {
    department,
    presetId: 'generic',
    ...defaultDepartmentRecordFields(department.name),
    setupComplete: true,
    firstMonth: '2026-04',
  };
}

export function HomePage() {
  const navigate = useNavigate();
  const state = useAppStore((s) => s.state);
  const replaceState = useAppStore((s) => s.replaceState);
  const setActiveDepartment = useAppStore((s) => s.setActiveDepartment);
  const deleteDepartment = useAppStore((s) => s.deleteDepartment);
  const createDepartment = useAppStore((s) => s.createDepartment);

  const [newName, setNewName] = useState('');
  const [newPreset, setNewPreset] = useState<'saudi-scfhs' | 'generic'>('generic');
  const [deleteTarget, setDeleteTarget] = useState<DepartmentRecord | null>(null);
  const [confirmName, setConfirmName] = useState('');

  function trySample() {
    const record = sampleDepartmentRecord();
    replaceState({
      ...state,
      departments: [...state.departments, record],
      activeDepartmentId: record.department.id,
    });
    navigate('/rota/2026-04');
  }

  function open(record: DepartmentRecord) {
    setActiveDepartment(record.department.id);
    navigate(record.setupComplete ? `/rota/${currentMonth()}` : '/setup');
  }

  function createNew(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    createDepartment(name, newPreset);
    setNewName('');
    navigate('/setup');
  }

  function askDelete(record: DepartmentRecord) {
    setDeleteTarget(record);
    setConfirmName('');
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    deleteDepartment(deleteTarget.department.id);
    setDeleteTarget(null);
    setConfirmName('');
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{t('page.home.title')}</h2>
        <Button onClick={trySample}>{t('home.trySample')}</Button>
      </div>

      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-medium">{t('home.departments.heading')}</h3>
        {state.departments.length === 0 ? (
          <EmptyState title={t('home.departments.empty')} />
        ) : (
          <div className="flex flex-col gap-3">
            {state.departments.map((record) => (
              <Card key={record.department.id} className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <p className="font-medium">{record.department.name}</p>
                  <p className="text-sm text-muted">{t('home.departments.preset', { preset: presetLabel(record.presetId) })}</p>
                  <Badge variant={record.setupComplete ? 'ok' : 'muted'}>
                    {record.setupComplete ? t('home.departments.setupComplete') : t('home.departments.setupIncomplete')}
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => open(record)}>
                    {t('home.departments.open')}
                  </Button>
                  <Button variant="danger" onClick={() => askDelete(record)}>
                    {t('home.departments.delete')}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-medium">{t('home.newDepartment.heading')}</h3>
        <Card>
          <form onSubmit={createNew} className="flex flex-wrap items-end gap-3">
            <Field
              label={t('home.newDepartment.name')}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <Select
              label={t('home.newDepartment.preset')}
              options={PRESET_OPTIONS}
              value={newPreset}
              onChange={(e) => setNewPreset(e.target.value as 'saudi-scfhs' | 'generic')}
            />
            <Button type="submit">{t('home.newDepartment.create')}</Button>
          </form>
        </Card>
      </section>

      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)}>
        {deleteTarget && (
          <div className="flex w-80 flex-col gap-3">
            <h3 className="text-lg font-medium">{t('home.delete.title')}</h3>
            <p className="text-sm text-muted">{t('home.delete.prompt', { name: deleteTarget.department.name })}</p>
            <Field
              label={t('home.delete.confirmField')}
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
                {t('home.delete.cancel')}
              </Button>
              <Button variant="danger" onClick={confirmDelete} disabled={confirmName !== deleteTarget.department.name}>
                {t('home.delete.confirm')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
