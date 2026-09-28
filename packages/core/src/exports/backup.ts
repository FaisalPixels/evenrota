import { SCHEMA_VERSION, emptyState, type AppState } from '../types';

export const BACKUP_KIND = 'rota-backup';

export interface BackupFile {
  kind: typeof BACKUP_KIND;
  schemaVersion: number;
  exportedAt: string;
  state: AppState;
}

export function serializeBackup(state: AppState, now: Date = new Date()): string {
  const file: BackupFile = {
    kind: BACKUP_KIND,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    state,
  };
  return JSON.stringify(file, null, 2);
}

export type ParseResult =
  | { ok: true; state: AppState; exportedAt?: string; warnings: string[] }
  | { ok: false; error: string };

/**
 * Reads a backup defensively: the file may come from another device, an older
 * schema, or be something else entirely (someone picked the wrong JSON), so
 * every field is checked before it is trusted and unknown extra keys are kept
 * out of the app state.
 */
export function parseBackup(json: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, error: 'That file does not contain a rota backup.' };
  }

  const file = parsed as Partial<BackupFile> & { state?: unknown };
  const state = (file.state ?? parsed) as Partial<AppState> | undefined;
  if (!state || typeof state !== 'object') {
    return { ok: false, error: 'The backup file has no rota data in it.' };
  }

  const warnings: string[] = [];
  const version = typeof state.schemaVersion === 'number' ? state.schemaVersion : 0;
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `This backup was made by a newer version of the app (format ${version}). Update the app, then import again.`,
    };
  }
  if (version < SCHEMA_VERSION) warnings.push(`Backup was format ${version}; migrated to ${SCHEMA_VERSION}.`);

  const base = emptyState();
  const merged: AppState = {
    ...base,
    ...state,
    schemaVersion: SCHEMA_VERSION,
    teams: Array.isArray(state.teams) ? state.teams : [],
    consultants: Array.isArray(state.consultants) ? state.consultants : [],
    residents: Array.isArray(state.residents) ? state.residents : [],
    leaves: Array.isArray(state.leaves) ? state.leaves : [],
    holidays: Array.isArray(state.holidays) ? state.holidays : [],
    history: Array.isArray(state.history) ? state.history : [],
    editLog: Array.isArray(state.editLog) ? state.editLog : [],
    months: (state.months && typeof state.months === 'object' ? state.months : {}) as AppState['months'],
    settings: { ...base.settings, ...(state.settings ?? {}) },
  };

  if (merged.teams.length === 0 && merged.residents.length === 0 && merged.consultants.length === 0) {
    warnings.push('The backup contains no people — check you exported the right file.');
  }

  return { ok: true, state: merged, exportedAt: file.exportedAt, warnings };
}

function byId<T extends { id: string }>(a: T[], b: T[]): T[] {
  const map = new Map(a.map((item) => [item.id, item]));
  for (const item of b) map.set(item.id, item);
  return [...map.values()];
}

/** Union two states by id, for the "merge into this device" import option. */
export function mergeStates(base: AppState, incoming: AppState): AppState {
  return {
    ...base,
    teams: byId(base.teams, incoming.teams),
    consultants: byId(base.consultants, incoming.consultants),
    residents: byId(base.residents, incoming.residents),
    leaves: byId(base.leaves, incoming.leaves),
    holidays: [...new Set([...base.holidays, ...incoming.holidays])].sort(),
    history: [...base.history, ...incoming.history].filter(
      (call, position, all) =>
        all.findIndex((other) => other.date === call.date && other.residentId === call.residentId) ===
        position,
    ),
    editLog: [...incoming.editLog, ...base.editLog].slice(0, 500),
    months: { ...base.months, ...incoming.months },
    settings: { ...base.settings, ...incoming.settings },
    // The plan is a single authored fact, not a collection to union: whichever
    // device last edited it is the one that meant it.
    staffingPlan: incoming.staffingPlan ?? base.staffingPlan,
    schemaVersion: SCHEMA_VERSION,
  };
}
