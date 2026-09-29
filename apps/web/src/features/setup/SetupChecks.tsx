import { checkDepartment } from '@rota/engine';
import { t } from '../../i18n';
import { Card } from '../../ui';
import type { Department } from '@rota/engine';

/**
 * The engine's Attachment messages quote doctor ids. Where the id belongs to
 * a doctor in the department, show the name instead; genuinely unknown ids
 * stay as ids, and id-duplicate messages keep the id (the id is the point).
 */
function readable(problem: string, names: Map<string, string>): string {
  return problem
    .replace(/Resident "([^"]+)"/g, (match, id: string) => (names.has(id) ? `Resident "${names.get(id)}"` : match))
    .replace(/An Attachment for "([^"]+)"/g, (match, id: string) =>
      names.has(id) ? `An Attachment for "${names.get(id)}"` : match,
    );
}

/**
 * The engine's set-up checks, shown on every wizard step. Warnings only:
 * they never block the Scheduler from moving on (spec §2).
 */
export function SetupChecks({ dept }: { dept: Department }) {
  const names = new Map(dept.doctors.map((doc) => [doc.id, doc.name]));
  const problems = checkDepartment(dept).map((problem) => readable(problem, names));
  return (
    <Card className="text-sm">
      <h3 className="font-medium">{t('setup.checks.heading')}</h3>
      {problems.length === 0 ? (
        <p className="mt-2 text-muted">{t('setup.checks.none')}</p>
      ) : (
        <ul className="mt-2 flex list-disc flex-col gap-1 ps-5">
          {problems.map((problem, i) => (
            // Names replaced ids, so two problems can now read identically
            // (e.g. two residents with the same name); the index keeps keys unique.
            <li key={`${i}-${problem}`}>{problem}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
