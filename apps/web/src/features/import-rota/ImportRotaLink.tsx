import { useState } from 'react';
import { t } from '../../i18n';
import { useAppStore } from '../../state/store';
import { ImportRotaWizard } from './ImportRotaWizard';

/** The Settings entry point for the rota import: a link that opens the wizard dialog. */
export function ImportRotaLink() {
  const activeDepartmentId = useAppStore((s) => s.state.activeDepartmentId);
  const [open, setOpen] = useState(false);
  if (!activeDepartmentId) return null;
  return (
    <>
      {open && <ImportRotaWizard onClose={() => setOpen(false)} />}
      <button type="button" onClick={() => setOpen(true)} className="text-start text-sm font-medium text-accent underline">
        {t('importRota.settingsLink')}
      </button>
    </>
  );
}
