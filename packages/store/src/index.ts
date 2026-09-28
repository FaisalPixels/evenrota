import { create } from 'zustand';
import { persist, type PersistStorage } from 'zustand/middleware';
import {
  createSampleState,
  emptyState,
  generateMonth,
  mergeStates,
  parseBackup,
  serializeBackup,
  todayISO,
  type AppState,
  type Consultant,
  type EditKind,
  type EditLogEntry,
  type ISODate,
  type Leave,
  type MonthKey,
  type Resident,
  type Role,
  type Settings,
  type StaffingPlan,
  type Team,
} from '@rota/core';
import { applyStaffingPlan } from '@rota/core';

const UNDO_LIMIT = 25;

export interface GenerateSummary {
  complete: boolean;
  uncovered: ISODate[];
  hardCount: number;
  softCount: number;
  violations: number;
}

/**
 * The rota's own month record is the single source of truth for what calls have
 * been made, so history is rebuilt from it after every edit. Storing calls twice
 * would eventually let the two disagree and quietly corrupt the fairness maths.
 */
function syncHistory(state: AppState): AppState {
  const history = Object.entries(state.months).flatMap(([month, rota]) =>
    Object.entries(rota.assignments)
      .filter(([date]) => date.startsWith(month))
      .map(([date, day]) => ({ date, residentId: day.residentId, consultantId: day.consultantId })),
  );
  history.sort((a, b) => a.date.localeCompare(b.date));
  return { ...state, history };
}

function log(state: AppState, entry: Omit<EditLogEntry, 'id' | 'at'>): AppState {
  return {
    ...state,
    editLog: [
      {
        ...entry,
        id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: new Date().toISOString(),
      },
      ...state.editLog,
    ].slice(0, 500),
  };
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function emptyTeam(id: string, name: string): Team {
  return {
    id,
    name,
    consultantIds: [],
    residentIds: [],
    orDays: [],
    orExceptions: [],
    opdDays: [],
    opdExceptions: [],
  };
}

export interface RotaStore {
  state: AppState;
  departmentName: string;
  /** ISO timestamp of the last backup the app wrote on the user's behalf. */
  lastBackupAt: string | null;
  past: AppState[];

  setDepartmentName: (name: string) => void;

  /** Saves the planned headcount without touching people. */
  setStaffingPlan: (plan: StaffingPlan) => void;
  /** Creates placeholder people until the department matches the plan. */
  applyStaffingSlots: () => void;

  generate: (month: MonthKey, options: { relaxMinGap?: boolean; seed?: number }) => GenerateSummary;
  assign: (month: MonthKey, date: ISODate, role: Role, personId: string | null) => void;
  swapDays: (month: MonthKey, dateA: ISODate, dateB: ISODate, role: Role) => void;
  clearDay: (month: MonthKey, date: ISODate) => void;
  publish: (month: MonthKey) => void;
  revertToPublished: (month: MonthKey) => void;
  undo: () => void;

  addTeam: (name: string) => void;
  updateTeam: (id: string, patch: Partial<Team>) => void;
  removeTeam: (id: string) => void;
  addConsultant: (name: string, teamId: string) => void;
  removeConsultant: (id: string) => void;
  addResident: (name: string, teamId: string) => void;
  updateResident: (id: string, patch: Partial<Resident>) => void;
  removeResident: (id: string) => void;
  addLeave: (leave: Omit<Leave, 'id'>) => void;
  removeLeave: (id: string) => void;
  addHolidays: (dates: ISODate[]) => void;
  removeHoliday: (date: ISODate) => void;
  updateSettings: (patch: Partial<Settings>) => void;

  loadSample: (month: MonthKey) => void;
  clearAll: () => void;
  exportBackup: () => string;
  importBackup: (json: string, mode: 'replace' | 'merge') => { ok: boolean; message: string };
}

export interface CreateStoreOptions {
  /** Key the persisted state is written under. Must differ per app. */
  name: string;
  /**
   * Where to persist. Web passes localStorage, iOS passes AsyncStorage. Omit
   * for a plain in-memory store, which is what tests want.
   */
  storage?: PersistStorage<PersistedRota> | undefined;
  /**
   * Called after every successful publish with the serialized backup. This is
   * the auto-backup hook: each app saves it its own way (a download on web, a
   * file on iOS), so the store never needs to know about either filesystem.
   */
  onPublish?: ((backupJson: string, month: MonthKey) => void) | undefined;
}

/** The slice of the store that is written to disk; undo history is not. */
export interface PersistedRota {
  state: AppState;
  departmentName: string;
  lastBackupAt: string | null;
}

/**
 * Creates the rota store. The web app and the iOS app each call this with their
 * own storage, which is the only thing that differs between them — the rota
 * rules, the generator and the history bookkeeping are the same code, so the
 * two apps cannot drift apart.
 */
export function createRotaStore(options: CreateStoreOptions) {
  return create<RotaStore>()(
    persist(
      (set, get) => {
        /** Wrap a mutation: snapshot for undo, sync history, write the edit log. */
        const mutate = (
          recipe: (state: AppState) => AppState,
          entry?: Omit<EditLogEntry, 'id' | 'at'>,
        ) => {
          set((store) => {
            const before = store.state;
            let next = recipe(before);
            next = syncHistory(next);
            if (entry) next = log(next, entry);
            return {
              state: next,
              past: [before, ...store.past].slice(0, UNDO_LIMIT),
            };
          });
        };

        return {
          state: emptyState(),
          departmentName: 'Surgery department',
          lastBackupAt: null,
          past: [],

          setDepartmentName: (name) => set({ departmentName: name }),

          setStaffingPlan: (plan) =>
            mutate((state) => ({ ...state, staffingPlan: plan })),

          applyStaffingSlots: () =>
            mutate((state) => {
              if (!state.staffingPlan) return state;
              return applyStaffingPlan(state, state.staffingPlan);
            }),

          generate: (month, options) => {
            const result = generateMonth(get().state, month, {
              relaxMinGap: options.relaxMinGap ?? false,
              ...(options.seed !== undefined ? { seed: options.seed } : {}),
            });
            mutate(
              (state) => ({
                ...state,
                months: {
                  ...state.months,
                  [month]: {
                    month,
                    assignments: result.assignments,
                    // A fresh generation is a new draft: publishing is a deliberate
                    // act, so it can never be mistaken for the circulated rota.
                    publishedAt: null,
                    isRevised: false,
                  },
                },
              }),
              {
                month,
                kind: 'generate',
                summary: `Generated ${month}${options.relaxMinGap ? ' (relaxed rest gap)' : ''}${
                  result.uncovered.length
                    ? ` — ${result.uncovered.length} date(s) could not be covered`
                    : ''
                }`,
              },
            );
            return {
              complete: result.complete,
              uncovered: result.uncovered,
              hardCount: result.violations.filter((v) => v.severity === 'hard').length,
              softCount: result.violations.filter((v) => v.severity === 'soft').length,
              violations: result.violations.length,
            };
          },

          assign: (month, date, role, personId) => {
            const state = get().state;
            const person = [...state.residents, ...state.consultants].find((p) => p.id === personId);
            mutate(
              (current) => {
                const rota = current.months[month] ?? {
                  month,
                  assignments: {},
                  publishedAt: null,
                  isRevised: false,
                };
                const key = role === 'resident' ? 'residentId' : 'consultantId';
                const day = { ...(rota.assignments[date] ?? {}), [key]: personId ?? undefined };
                return {
                  ...current,
                  months: {
                    ...current.months,
                    [month]: {
                      ...rota,
                      assignments: { ...rota.assignments, [date]: day },
                      isRevised: rota.publishedAt !== null,
                    },
                  },
                };
              },
              {
                month,
                kind: personId ? 'assign' : 'clear',
                date,
                summary: `${date}: ${role} ${person ? `→ ${person.name}` : '→ unassigned'}`,
              },
            );
          },

          swapDays: (month, dateA, dateB, role) => {
            const key = role === 'resident' ? 'residentId' : 'consultantId';
            mutate(
              (state) => {
                const rota = state.months[month];
                if (!rota) return state;
                const a = rota.assignments[dateA]?.[key];
                const b = rota.assignments[dateB]?.[key];
                return {
                  ...state,
                  months: {
                    ...state.months,
                    [month]: {
                      ...rota,
                      isRevised: rota.publishedAt !== null,
                      assignments: {
                        ...rota.assignments,
                        [dateA]: { ...(rota.assignments[dateA] ?? {}), [key]: b },
                        [dateB]: { ...(rota.assignments[dateB] ?? {}), [key]: a },
                      },
                    },
                  },
                };
              },
              {
                month,
                kind: 'swap',
                date: dateA,
                summary: `Swapped ${role} calls between ${dateA} and ${dateB}`,
              },
            );
          },

          clearDay: (month, date) => {
            mutate(
              (state) => {
                const rota = state.months[month];
                if (!rota) return state;
                const assignments = { ...rota.assignments };
                delete assignments[date];
                return {
                  ...state,
                  months: {
                    ...state.months,
                    [month]: { ...rota, assignments, isRevised: rota.publishedAt !== null },
                  },
                };
              },
              { month, kind: 'clear', date, summary: `${date}: cleared` },
            );
          },

          publish: (month) => {
            // Nothing to publish: no rota, no state change, no backup.
            if (!get().state.months[month]) return;
            mutate(
              (state) => {
                const rota = state.months[month];
                if (!rota) return state;
                return {
                  ...state,
                  months: {
                    ...state.months,
                    [month]: { ...rota, publishedAt: new Date().toISOString(), isRevised: false },
                  },
                };
              },
              { month, kind: 'publish', summary: `Published ${month}` },
            );
            // Serialized after the state change so the backup carries the
            // publish stamp. The hook is the app's chance to save the file its
            // own way; a failure there must not roll back the publish itself.
            try {
              options.onPublish?.(serializeBackup(get().state), month);
              set({ lastBackupAt: new Date().toISOString() });
            } catch {
              set({ lastBackupAt: null });
            }
          },

          revertToPublished: (month) => {
            mutate(
              (state) => {
                const rota = state.months[month];
                if (!rota) return state;
                return {
                  ...state,
                  months: {
                    ...state.months,
                    [month]: { ...rota, isRevised: false },
                  },
                };
              },
              { month, kind: 'revert', summary: `Marked ${month} as published` },
            );
          },

          undo: () =>
            set((store) => {
              const [previous, ...rest] = store.past;
              if (!previous) return store;
              return { state: previous, past: rest };
            }),

          addTeam: (name) =>
            mutate((state) => ({ ...state, teams: [...state.teams, emptyTeam(newId('team'), name)] })),

          updateTeam: (id, patch) =>
            mutate((state) => ({
              ...state,
              teams: state.teams.map((team) => (team.id === id ? { ...team, ...patch } : team)),
            })),

          removeTeam: (id) =>
            mutate((state) => ({
              ...state,
              teams: state.teams.filter((team) => team.id !== id),
              // People keep their record but lose a team, so nothing is silently
              // deleted out from under a published rota.
              residents: state.residents.map((r) => (r.teamId === id ? { ...r, teamId: '' } : r)),
              consultants: state.consultants.map((c) => (c.teamId === id ? { ...c, teamId: '' } : c)),
            })),

          addConsultant: (name, teamId) =>
            mutate((state) => ({
              ...state,
              consultants: [...state.consultants, { id: newId('c'), name, teamId } as Consultant],
            })),

          removeConsultant: (id) =>
            mutate((state) => ({
              ...state,
              consultants: state.consultants.filter((c) => c.id !== id),
              teams: state.teams.map((team) => ({
                ...team,
                consultantIds: team.consultantIds.filter((cid) => cid !== id),
              })),
            })),

          addResident: (name, teamId) =>
            mutate((state) => ({
              ...state,
              residents: [...state.residents, { id: newId('r'), name, teamId } as Resident],
            })),

          updateResident: (id, patch) =>
            mutate((state) => ({
              ...state,
              residents: state.residents.map((r) => (r.id === id ? { ...r, ...patch } : r)),
            })),

          removeResident: (id) =>
            mutate((state) => ({
              ...state,
              residents: state.residents.filter((r) => r.id !== id),
              teams: state.teams.map((team) => ({
                ...team,
                residentIds: team.residentIds.filter((rid) => rid !== id),
              })),
            })),

          addLeave: (leave) =>
            mutate((state) => ({ ...state, leaves: [...state.leaves, { ...leave, id: newId('l') }] })),
          removeLeave: (id) =>
            mutate((state) => ({ ...state, leaves: state.leaves.filter((l) => l.id !== id) })),

          addHolidays: (dates) =>
            mutate((state) => ({
              ...state,
              holidays: [...new Set([...state.holidays, ...dates])].sort(),
            })),

          removeHoliday: (date) =>
            mutate((state) => ({ ...state, holidays: state.holidays.filter((h) => h !== date) })),

          updateSettings: (patch) =>
            mutate((state) => ({ ...state, settings: { ...state.settings, ...patch } })),

          loadSample: (month) =>
            mutate(
              () => {
                const sample = createSampleState(month);
                return { ...sample, editLog: [], months: {}, history: [] };
              },
              { month, kind: 'import', summary: `Loaded sample department for ${month}` },
            ),

          clearAll: () =>
            mutate(
              () => ({ ...emptyState(), settings: get().state.settings }),
              {
                month: todayISO().slice(0, 7),
                kind: 'import',
                summary: 'Cleared all data',
              },
            ),

          exportBackup: () => serializeBackup(get().state),

          importBackup: (json, mode) => {
            const parsed = parseBackup(json);
            if (!parsed.ok) return { ok: false, message: parsed.error };
            const next = mode === 'merge' ? mergeStates(get().state, parsed.state) : parsed.state;
            set((store) => ({
              state: syncHistory(next),
              past: [store.state, ...store.past].slice(0, UNDO_LIMIT),
            }));
            const note = parsed.warnings.length ? ` (${parsed.warnings.join('; ')})` : '';
            return {
              ok: true,
              message: `Imported ${parsed.state.residents.length} residents and ${
                Object.keys(parsed.state.months).length
              } month(s) of rota${note}.`,
            };
          },
        };
      },
      {
        name: options.name,
        storage: options.storage,
        partialize: (store): PersistedRota => ({
          state: store.state,
          departmentName: store.departmentName,
          lastBackupAt: store.lastBackupAt,
        }),
      },
    ),
  );
}

export { syncHistory };

/**
 * Dated filename for an auto-backup, shared by both apps so the copies line up
 * in the department's records. Accurate to the minute: two publishes in one
 * hour must not overwrite each other.
 */
export function backupFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `rota-backup-${date}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

export type { Consultant, EditKind, Leave, Resident, Team };
/** The concrete store handle, including the `persist` API `rehydrate` needs. */
export type RotaStoreApi = ReturnType<typeof createRotaStore>;
