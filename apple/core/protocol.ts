/**
 * The Evenrota core's message protocol (plan 204). It mirrors the web's
 * `apps/web/src/engine/protocol.ts`, with two differences that suit the
 * Swift bridge: kinds are named after the functions they call, and payloads
 * and results travel as JSON text, so Swift keeps department data as raw
 * JSON and never re-encodes it (ADR 0002: no Codable domain model).
 *
 * Swift → host page → worker: CoreRequest. Worker → host page → Swift: CoreReply.
 *
 * Plan 206 adds the setup kinds (setup.ts): one per shared setup operation
 * and read-only helper. Each replies `{ value, idsUsed }`. Plan 230c adds
 * the extensions-directory kinds (directory.ts) on the same contract.
 */
import { INPUTS_KINDS } from './inputs';
import { IMPORT_KINDS } from './import';
import { SETUP_KINDS } from './setup';
import { ROTA_KINDS } from './rota';
import { COMPARE_KINDS } from './compare';
import { DIRECTORY_KINDS } from './directory';

export const ENGINE_KINDS = [
  'warmup',
  'generate',
  'validateRota',
  'whatWouldItTake',
  'slotCandidates',
  'checkDepartment',
  'migrate',
  'parseRotaGrid',
  'canonicalResult',
  'solveBudget',
  'rotaExport',
  'fairnessView',
] as const;

export const CORE_KINDS: readonly string[] = [...ENGINE_KINDS, ...SETUP_KINDS, ...INPUTS_KINDS, ...IMPORT_KINDS, ...ROTA_KINDS, ...COMPARE_KINDS, ...DIRECTORY_KINDS];

export type EngineKind = (typeof ENGINE_KINDS)[number];

/** The kinds that run HiGHS. Each gets a fresh Web Worker (plan 204, hygiene). */
export const SOLVE_KINDS: readonly EngineKind[] = ['generate', 'whatWouldItTake'];

export interface CoreRequest {
  id: number;
  kind: string;
  /** JSON text of the input; "null" for warmup. */
  payload: string;
}

/**
 * `code`: 'engine' (the engine threw), 'cancelled' (cancel() terminated the
 * worker), 'worker' (the worker failed to load or crashed), 'protocol'
 * (an unknown kind or unreadable JSON).
 */
export type CoreReply =
  | { id: number; ok: true; result: string; ms: number }
  | { id: number; ok: false; code: 'engine' | 'cancelled' | 'worker' | 'protocol'; error: string };
