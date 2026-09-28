/**
 * The English text catalogue. Every user-facing string in the app goes
 * through `t()` (see ./index.ts) rather than being written inline in a
 * component, so the app can later add an Arabic catalogue without touching
 * component code.
 */
export const en = {
  'app.title': 'Rota',

  'nav.home': 'Home',
  'nav.setup': 'Setup',
  'nav.inputs': 'Monthly Inputs',
  'nav.rota': 'Rota',
  'nav.fairness': 'Fairness',
  'nav.compare': 'Compare',
  'nav.settings': 'Settings',

  'page.home.title': 'Home',
  'page.setup.title': 'Setup',
  'page.inputs.title': 'Monthly Inputs',
  'page.rota.title': 'Rota',
  'page.fairness.title': 'Fairness',
  'page.compare.title': 'Compare',
  'page.settings.title': 'Settings',
  'page.diagnostics.title': 'Diagnostics',

  'emptyState.comingSoon.title': 'Coming soon',
  'emptyState.comingSoon.description': 'This screen is not built yet.',

  'settings.diagnosticsLink': 'Run the engine self-test',

  'diagnostics.intro': 'Runs the scheduling engine on a sample department, entirely in this browser, to confirm the solver works here.',
  'diagnostics.runButton': 'Run engine self-test',
  'diagnostics.cancelButton': 'Cancel',
  'diagnostics.elapsed': 'Elapsed: {seconds} s',
  'diagnostics.result.status': 'Status: {status}',
  'diagnostics.result.calls': 'Calls: {count}',
  'diagnostics.result.empty': 'Empty Slots: {count}',
  'diagnostics.result.strictCost': 'Strict cost: {cost}',
  'diagnostics.result.time': 'Time: {seconds} s',
  'diagnostics.error': 'Error: {message}',

  'state.saving': 'Saving…',
  'state.saved': 'All changes saved',
  'state.saveFailed': 'Your changes could not be saved. Keep this tab open, or download a backup before closing it.',
  'state.loadFailed': 'Could not load your saved data: {message}',
  'state.versionTooNew': 'This data was saved by a newer version of Rota (version {stored}; this app understands up to version {current}). Update the app, or restore an older backup.',

  'backup.invalid': 'This file is not a Rota backup.',
  'backup.last': 'Last backup: {when}',
  'backup.none': 'No backup taken yet',

  'revision.published': 'Published',
  'revision.revise': '{ordinal} revise',

  'header.noDepartment': 'No department selected',
  'header.switcherLabel': 'Active department',
  'header.manage': 'Manage…',
  'header.loading': 'Loading your data…',
  'header.goToSettings': 'Go to Settings',

  'preset.saudiScfhs': 'Saudi Arabia (SCFHS)',
  'preset.generic': 'Generic',

  'home.trySample': 'Try a sample department',
  'home.departments.heading': 'Your departments',
  'home.departments.empty': 'No departments yet. Try a sample department, or create one below.',
  'home.departments.preset': 'Preset: {preset}',
  'home.departments.setupComplete': 'Setup complete',
  'home.departments.setupIncomplete': 'Setup incomplete',
  'home.departments.open': 'Open',
  'home.departments.delete': 'Delete',

  'home.newDepartment.heading': 'New department',
  'home.newDepartment.name': 'Name',
  'home.newDepartment.preset': 'Preset',
  'home.newDepartment.create': 'Create department',

  'home.delete.title': 'Delete department',
  'home.delete.prompt': 'Type "{name}" to confirm. This cannot be undone.',
  'home.delete.confirmField': 'Department name',
  'home.delete.confirm': 'Delete',
  'home.delete.cancel': 'Cancel',

  'settings.backup.heading': 'Backups',
  'settings.download.button': 'Download backup',
  'settings.restore.heading': 'Restore from backup',
  'settings.restore.fileLabel': 'Backup file',
  'settings.restore.summary': 'This replaces everything on this computer: {count} departments, last saved {when}.',
  'settings.restore.unknownTime': 'an unknown time',
  'settings.restore.confirmTitle': 'Restore from backup?',
  'settings.restore.confirm': 'Restore',
  'settings.restore.cancel': 'Cancel',
  'settings.restore.error': 'Could not restore this file: {message}',
} as const;
