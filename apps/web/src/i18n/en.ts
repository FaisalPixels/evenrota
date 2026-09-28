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

  'state.saveFailed': 'Your changes could not be saved. Keep this tab open, or download a backup before closing it.',
  'state.loadFailed': 'Could not load your saved data: {message}',
  'state.versionTooNew': 'This data was saved by a newer version of Rota (version {stored}; this app understands up to version {current}). Update the app, or restore an older backup.',

  'backup.invalid': 'This file is not a Rota backup.',

  'revision.published': 'Published',
  'revision.revise': '{ordinal} revise',
} as const;
