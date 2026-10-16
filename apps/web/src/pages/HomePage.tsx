import type { PresetId } from '@rota/engine';
import { presetName } from '../features/setup/DepartmentStep';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ArrowRight, CalendarDays, Check, Plus, Scale, ShieldCheck, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { t } from '../i18n';
import { currentMonth } from '../lib/month';
import { demoDepartmentRecord, sampleDepartmentRecord } from '../state/factory';
import { webOpDeps } from '../features/setup/opDeps';
import { useAppStore } from '../state/store';
import type { DepartmentRecord } from '../state/types';
import { Badge, Button, Card, Dialog, Field, Select } from '../ui';
import { identityColor } from '../components/doctorColor';
import { IDENTITY } from '../styles/tokens.generated';
import { OnCallToday } from '../components/OnCallToday';

const PRESET_OPTIONS = [
  { value: 'saudi-scfhs', label: t('preset.saudiScfhs') },
  { value: 'generic', label: t('preset.generic') },
  { value: 'emergency-3x8h', label: t('preset.emergencyStarting') },
  { value: 'medicine-2x12h', label: t('preset.medicineStarting') },
];

function presetLabel(presetId: string): string {
  if (presetId === 'saudi-scfhs') return t('preset.saudiScfhs');
  if (['generic', 'emergency-3x8h', 'medicine-2x12h'].includes(presetId)) return presetName(presetId);
  return presetId;
}

export function HomePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const state = useAppStore((s) => s.state);
  const addDepartment = useAppStore((s) => s.addDepartment);
  const setActiveDepartment = useAppStore((s) => s.setActiveDepartment);
  const deleteDepartment = useAppStore((s) => s.deleteDepartment);
  const createDepartment = useAppStore((s) => s.createDepartment);

  const [newName, setNewName] = useState('');
  const [newPreset, setNewPreset] = useState<PresetId>('generic');
  const [deleteTarget, setDeleteTarget] = useState<DepartmentRecord | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const activeRecord = state.departments.find((r) => r.department.id === state.activeDepartmentId);

  function trySample() {
    addDepartment(sampleDepartmentRecord(webOpDeps));
    navigate('/rota/2026-04');
  }

  // Hosted demos link here with ?demo=1. The demo department is offered
  // only on an empty Home, and only on a click: landing never creates
  // data, and a repeat visit meets the department list, not a duplicate.
  const showDemo = searchParams.get('demo') === '1' && state.departments.length === 0;

  function tryDemo() {
    addDepartment(demoDepartmentRecord(webOpDeps));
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

  const firstVisit = state.departments.length === 0;
  // One "try" button on the page at a time: in the hero on a first visit,
  // beside "New department" once a department exists.
  const tryButton = showDemo ? (
    <Button onClick={tryDemo} icon={<CalendarDays />}>
      {t('home.tryDemo')}
    </Button>
  ) : (
    <Button variant={firstVisit ? 'primary' : 'secondary'} onClick={trySample} icon={<CalendarDays />}>
      {t('home.trySample')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-10">
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-card)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-24 -top-24 h-80 w-80 rounded-full bg-accent/15 blur-3xl"
        />
        <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:p-10">
          <div className="flex flex-col gap-5">
            <h2 className="sr-only">{t('page.home.title')}</h2>
            <p className="text-sm font-medium text-accent">{t('design.home.eyebrow')}</p>
            <p className="-mt-2 font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
              {t('design.home.title')}
            </p>
            <p className="max-w-xl text-[15px] leading-relaxed text-muted">{t('design.home.lead')}</p>
            {/*
              A first visit has nothing to open yet: the way in is the demo or
              sample department, right under the promise, not two screens down.
            */}
            {firstVisit && (
              <div className="flex flex-wrap items-center gap-3">
                {tryButton}
                <a
                  href="#new-department"
                  className="inline-flex min-h-9 items-center rounded-lg text-sm font-medium text-accent underline-offset-4 hover:underline pointer-coarse:min-h-11"
                >
                  {t('design.home.setUpOwn')}
                </a>
                <p className="basis-full text-xs text-muted">{t(showDemo ? 'design.home.demoHint' : 'design.home.sampleHint')}</p>
              </div>
            )}
            <ul className="flex flex-col gap-2.5 text-sm">
              <HeroPoint icon={<Scale />} text={t('design.home.point.fair')} />
              <HeroPoint icon={<SlidersHorizontal />} text={t('design.home.point.rules')} />
              <HeroPoint icon={<ShieldCheck />} text={t('design.home.point.private')} />
            </ul>
          </div>
          <MiniRota />
        </div>
      </section>

      {activeRecord && <OnCallToday record={activeRecord} />}

      {!firstVisit && (
        <section className="flex flex-col gap-4">
          <h3 className="font-display text-xl font-semibold tracking-tight">{t('home.departments.heading')}</h3>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {state.departments.map((record) => (
              <DepartmentCard
                key={record.department.id}
                record={record}
                active={record.department.id === state.activeDepartmentId}
                onOpen={() => open(record)}
                onDelete={() => askDelete(record)}
              />
            ))}
          </div>
        </section>
      )}

      <section className={`grid gap-4 ${firstVisit ? '' : 'lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]'}`}>
        <Card id="new-department" className="flex scroll-mt-6 flex-col gap-4 p-6">
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent [&>svg]:h-5 [&>svg]:w-5">
              <Plus />
            </span>
            <div>
              <h3 className="text-base font-semibold">{t('home.newDepartment.heading')}</h3>
              <p className="text-sm text-muted">{t('design.home.newHint')}</p>
            </div>
          </div>
          <form onSubmit={createNew} className="flex flex-wrap items-end gap-3 [&>label]:min-w-0 [&>label]:max-w-full">
            <Field
              label={t('home.newDepartment.name')}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
              className="min-w-56"
            />
            <Select
              className="w-full min-w-0"
              label={t('home.newDepartment.preset')}
              options={PRESET_OPTIONS}
              value={newPreset}
              onChange={(e) => setNewPreset(e.target.value as PresetId)}
            />
            <Button type="submit" icon={<ArrowRight className="rtl:-scale-x-100" />}>
              {t('home.newDepartment.create')}
            </Button>
          </form>
        </Card>

        {!firstVisit && (
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-dashed border-accent/40 bg-accent-soft/40 p-6">
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-on-accent [&>svg]:h-5 [&>svg]:w-5">
                <Sparkles />
              </span>
              <div>
                <p className="text-base font-semibold">{t('design.home.sampleTitle')}</p>
                <p className="text-sm text-muted">{t('design.home.sampleHint')}</p>
              </div>
            </div>
            <div>{tryButton}</div>
          </div>
        )}
      </section>

      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)}>
        {deleteTarget && (
          <div className="flex w-[22rem] max-w-full flex-col gap-4">
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-hard/12 text-hard [&>svg]:h-5 [&>svg]:w-5">
                <Trash2 />
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="text-lg font-semibold">{t('home.delete.title')}</h3>
                <p className="text-sm text-muted">{t('home.delete.prompt', { name: deleteTarget.department.name })}</p>
              </div>
            </div>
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

function HeroPoint({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <li className="flex items-center gap-2.5">
      <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-lg bg-accent-soft text-accent [&>svg]:h-4 [&>svg]:w-4">
        {icon}
      </span>
      {text}
    </li>
  );
}

function DepartmentCard({
  record,
  active,
  onOpen,
  onDelete,
}: {
  record: DepartmentRecord;
  active: boolean;
  onOpen(): void;
  onDelete(): void;
}) {
  const dept = record.department;
  const initials = dept.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <Card className={`group flex flex-col gap-4 p-5 transition-shadow hover:shadow-[var(--shadow-raised)] ${active ? 'ring-2 ring-accent/40' : ''}`}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-sm font-bold"
          style={{ backgroundColor: identityColor('badge', dept.id), color: IDENTITY.badge.text ?? undefined }}
        >
          {initials}
        </span>
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          <p className="line-clamp-2 font-semibold leading-snug">{dept.name}</p>
          <p className="text-xs text-muted">{t('home.departments.preset', { preset: presetLabel(record.presetId) })}</p>
          <Badge variant={record.setupComplete ? 'ok' : 'muted'} dot>
            {record.setupComplete ? t('home.departments.setupComplete') : t('home.departments.setupIncomplete')}
          </Badge>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-lg bg-surface-2/60 p-3 text-center">
        <Stat value={dept.doctors.length} label={t('design.home.stats.doctors')} />
        <Stat value={dept.slots.length} label={t('design.home.stats.slots')} />
        <Stat value={Object.keys(record.months).length} label={t('design.home.stats.months')} />
      </dl>
      <div className="flex items-center gap-2">
        <Button onClick={onOpen} icon={<ArrowRight className="rtl:-scale-x-100" />}>
          {t('home.departments.open')}
        </Button>
        <Button variant="ghost" onClick={onDelete} className="ms-auto text-muted hover:text-hard" icon={<Trash2 />}>
          {t('home.departments.delete')}
        </Button>
      </div>
    </Card>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col">
      <dt className="order-2 text-[11px] text-muted">{label}</dt>
      <dd className="tabular order-1 text-lg font-semibold">{value}</dd>
    </div>
  );
}

/** A small decorative rota: what the product makes, drawn with made-up initials. */
function MiniRota() {
  const rows = [
    ['AK', 'SM', 'RH'],
    ['NB', 'FT', 'OJ'],
    ['LQ', 'AK', 'MZ'],
    ['SM', 'NB', 'RH'],
    ['OJ', 'LQ', 'FT'],
    ['MZ', 'SM', 'AK'],
  ];
  return (
    <div aria-hidden="true" className="relative hidden select-none lg:block">
      <div className="absolute inset-0 -rotate-2 rounded-2xl bg-accent/10" />
      <div className="relative rotate-1 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-raised)]">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-hard/60" />
            <span className="h-2.5 w-2.5 rounded-full bg-strict/60" />
            <span className="h-2.5 w-2.5 rounded-full bg-ok/60" />
          </div>
          <span className="flex items-center gap-1 rounded-full bg-ok/12 px-2 py-0.5 text-[10px] font-semibold text-ok">
            <Check className="h-3 w-3" />
          </span>
        </div>
        <div className="grid grid-cols-[2.25rem_repeat(3,minmax(0,1fr))] gap-1.5">
          {rows.map((row, i) => (
            <div key={i} className="contents">
              <span className={`tabular grid place-items-center rounded-md text-[11px] font-semibold ${i === 3 || i === 4 ? 'bg-surface-2 text-muted' : 'text-muted'}`}>
                {i + 1}
              </span>
              {row.map((who, j) => (
                <span
                  key={j}
                  className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-1.5 py-1.5 text-[11px] font-semibold"
                  style={{ animationDelay: `${(i * 3 + j) * 40}ms` }}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: identityColor('dot', who) }} />
                  {who}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
