import { checkDepartment, weekendDaysProblem } from '@rota/engine';
import { t } from '../../i18n';
import { ShieldCheck, TriangleAlert } from 'lucide-react';
import { Card } from '../../ui';
import type { Department } from '@rota/engine';
import { readable } from './ops';

/**
 * The engine's set-up checks, shown on every wizard step. Warnings only:
 * they never block the Scheduler from moving on (spec §2).
 */
export function SetupChecks({ dept }: { dept: Department }) {
  const names = new Map(dept.doctors.map((doc) => [doc.id, doc.name]));
  const weekendProblem = weekendDaysProblem(dept.weekendDays);
  const problems = checkDepartment(dept).map((problem) =>
    problem === weekendProblem ? t('setup.department.weekendDays.error') : readable(problem, names),
  );
  return (
    <Card className={`text-sm ${problems.length === 0 ? 'border-ok/25' : 'border-strict/30'}`}>
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className={`grid h-8 w-8 place-items-center rounded-lg [&>svg]:h-4 [&>svg]:w-4 ${
            problems.length === 0 ? 'bg-ok/12 text-ok' : 'bg-strict/12 text-strict'
          }`}
        >
          {problems.length === 0 ? <ShieldCheck /> : <TriangleAlert />}
        </span>
        <h3 className="font-semibold">{t('setup.checks.heading')}</h3>
        {problems.length > 0 && (
          <span className="tabular ms-auto rounded-full bg-strict/12 px-2 py-0.5 text-xs font-semibold text-strict">{problems.length}</span>
        )}
      </div>
      {problems.length === 0 ? (
        <p className="mt-2 text-muted">{t('setup.checks.none')}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-1.5">
          {problems.map((problem, i) => (
            // Names replaced ids, so two problems can now read identically
            // (e.g. two residents with the same name); the index keeps keys unique.
            <li key={`${i}-${problem}`} className="flex gap-2">
              <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-strict" />
              {problem}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
