import { useState } from 'react';
import { t } from '../i18n';
import { ImportRotaWizard } from '../features/import-rota/ImportRotaWizard';

/** The Settings entry point for the rota import: a link that opens the wizard dialog. */
export function ImportRotaLink() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && <ImportRotaWizard onClose={() => setOpen(false)} />}
      <button type="button" onClick={() => setOpen(true)} className="text-start text-sm font-medium text-accent underline">
        {t('importRota.settingsLink')}
      </button>
    </>
  );
}
