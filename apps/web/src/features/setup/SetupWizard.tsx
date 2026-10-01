import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, Building2, Check } from 'lucide-react';
import { t } from '../../i18n';
import { Button, EmptyState } from '../../ui';
import { useDepartmentEditor } from './useDepartment';
import { unitLabelPlural } from './labels';
import { SetupChecks } from './SetupChecks';
import { DepartmentStep } from './DepartmentStep';
import { PeopleStep } from './PeopleStep';
import { ResidentsStep } from './ResidentsStep';
import { SlotsStep } from './SlotsStep';
import { RulesStep } from './RulesStep';
import { OpeningBalanceStep } from './OpeningBalanceStep';

/**
 * The set-up wizard: one step at a time, driven by the ?step= query
 * parameter, so a step can be linked to or bookmarked. Steps 1–3 belong to
 * plan 003, Slots and Rules to plan 004; the Opening Balance (plan 006) is
 * a placeholder for now.
 */
const STEP_IDS = ['department', 'people', 'residents', 'slots', 'rules', 'opening'] as const;
export type SetupStepId = (typeof STEP_IDS)[number];

function isStepId(value: string | null): value is SetupStepId {
  return (STEP_IDS as readonly string[]).includes(value ?? '');
}

export function SetupWizard() {
  const { record, dept } = useDepartmentEditor();
  const [searchParams, setSearchParams] = useSearchParams();
  const stepParam = searchParams.get('step');
  const step: SetupStepId = isStepId(stepParam) ? stepParam : 'department';
  const index = STEP_IDS.indexOf(step);

  function goTo(next: SetupStepId) {
    setSearchParams({ step: next });
  }

  if (!record || !dept) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('page.setup.title')}</h2>
        <EmptyState
          icon={<Building2 />}
          title={t('setup.noDepartment.title')}
          description={t('setup.noDepartment.description')}
          action={
            <Link to="/" className="text-sm font-medium text-accent underline">
              {t('setup.noDepartment.goHome')}
            </Link>
          }
        />
      </div>
    );
  }

  const units = unitLabelPlural(record);
  const titles: Record<SetupStepId, string> = {
    department: t('setup.step.department'),
    people: t('setup.step.people', { units }),
    residents: t('setup.step.residents'),
    slots: t('setup.step.slots'),
    rules: t('setup.step.rules'),
    opening: t('setup.step.opening'),
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-xs font-semibold tracking-[0.12em] text-accent uppercase">{t('page.setup.title')}</h2>
        <p className="font-display text-2xl font-semibold tracking-tight">{dept.name}</p>
      </div>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav
          aria-label={t('setup.stepsNav')}
          className="flex flex-row gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-2 shadow-[var(--shadow-card)] md:sticky md:top-6 md:w-64 md:shrink-0 md:flex-col md:overflow-visible"
        >
          {STEP_IDS.map((id, i) => {
            const current = id === step;
            const done = i < index;
            return (
              <button
                key={id}
                type="button"
                aria-current={current ? 'step' : undefined}
                onClick={() => goTo(id)}
                className={`group flex items-center gap-3 rounded-xl px-2.5 py-2 text-start text-sm font-medium whitespace-nowrap transition-colors ${
                  current ? 'bg-accent-soft text-accent-strong' : 'text-muted hover:bg-surface-2 hover:text-text'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`tabular grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                    current
                      ? 'bg-accent text-on-accent'
                      : done
                        ? 'bg-accent/15 text-accent'
                        : 'border border-line bg-surface text-muted'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                {titles[id]}
              </button>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <div className="flex items-center gap-3">
            <span className="tabular rounded-full bg-surface-2 px-2.5 py-1 text-xs font-semibold text-muted">
              {t('design.setup.stepOf', { n: index + 1, total: STEP_IDS.length })}
            </span>
            <h3 className="font-display text-xl font-semibold tracking-tight">{titles[step]}</h3>
          </div>
          <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${((index + 1) / STEP_IDS.length) * 100}%` }} />
          </div>
          {step === 'department' && <DepartmentStep />}
          {step === 'people' && <PeopleStep />}
          {step === 'residents' && <ResidentsStep />}
          {step === 'slots' && <SlotsStep />}
          {step === 'rules' && <RulesStep />}
          {step === 'opening' && <OpeningBalanceStep />}
          <div className="flex justify-between border-t border-line pt-4">
            <Button variant="secondary" disabled={index === 0} onClick={() => goTo(STEP_IDS[index - 1]!)} icon={<ArrowLeft className="rtl:-scale-x-100" />}>
              {t('setup.back')}
            </Button>
            <Button disabled={index === STEP_IDS.length - 1} onClick={() => goTo(STEP_IDS[index + 1]!)}>
              {t('setup.next')}
              <ArrowRight aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" />
            </Button>
          </div>
          <SetupChecks dept={dept} />
        </div>
      </div>
    </div>
  );
}
