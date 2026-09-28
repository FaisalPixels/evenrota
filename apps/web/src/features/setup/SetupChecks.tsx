import { checkDepartment } from '@rota/engine';
import { t } from '../../i18n';
import { Card } from '../../ui';
import type { Department } from '@rota/engine';

/**
 * The engine's set-up checks, shown on every wizard step. Warnings only:
 * they never block the Scheduler from moving on (spec §2).
 */
export function SetupChecks({ dept }: { dept: Department }) {
  const problems = checkDepartment(dept);
  return (
    <Card className="text-sm">
      <h3 className="font-medium">{t('setup.checks.heading')}</h3>
      {problems.length === 0 ? (
        <p className="mt-2 text-muted">{t('setup.checks.none')}</p>
      ) : (
        <ul className="mt-2 flex list-disc flex-col gap-1 ps-5">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
