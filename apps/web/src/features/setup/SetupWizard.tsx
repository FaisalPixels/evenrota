import { Link, useSearchParams } from 'react-router';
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

function StepPlaceholder() {
  return <EmptyState title={t('emptyState.comingSoon.title')} description={t('emptyState.comingSoon.description')} />;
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
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('page.setup.title')}</h2>
      <div className="flex flex-col gap-4 md:flex-row">
        <nav aria-label={t('setup.stepsNav')} className="flex flex-row gap-1 overflow-x-auto md:w-56 md:flex-col md:overflow-visible">
          {STEP_IDS.map((id) => (
            <button
              key={id}
              type="button"
              aria-current={id === step ? 'step' : undefined}
              onClick={() => goTo(id)}
              className={`rounded-md px-3 py-2 text-start text-sm font-medium whitespace-nowrap ${
                id === step ? 'bg-surface-2 text-accent' : 'text-muted hover:bg-surface-2'
              }`}
            >
              {titles[id]}
            </button>
          ))}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h3 className="text-lg font-medium">{titles[step]}</h3>
          {step === 'department' && <DepartmentStep />}
          {step === 'people' && <PeopleStep />}
          {step === 'residents' && <ResidentsStep />}
          {step === 'slots' && <SlotsStep />}
          {step === 'rules' && <RulesStep />}
          {step === 'opening' && <StepPlaceholder />}
          <div className="flex justify-between">
            <Button variant="secondary" disabled={index === 0} onClick={() => goTo(STEP_IDS[index - 1]!)}>
              {t('setup.back')}
            </Button>
            <Button disabled={index === STEP_IDS.length - 1} onClick={() => goTo(STEP_IDS[index + 1]!)}>
              {t('setup.next')}
            </Button>
          </div>
          <SetupChecks dept={dept} />
        </div>
      </div>
    </div>
  );
}
