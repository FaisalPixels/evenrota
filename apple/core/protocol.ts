/**
 * The Evenrota core's message protocol (plan 204). It mirrors the web's
 * `apps/web/src/engine/protocol.ts`, with two differences that suit the
 * Swift bridge: kinds are named after the functions they call, and payloads
 * and results travel as JSON text, so Swift keeps department data as raw
 * JSON and never re-encodes it (ADR 0002: no Codable domain model).
 *
 * Swift → host page → worker: CoreRequest. Worker → host page → Swift: CoreReply.
 */
export const CORE_KINDS = [
  'warmup',
  'generate',
  'validateRota',
  'whatWouldItTake',
  'slotCandidates',
  'checkDepartment',
  'migrate',
  'parseRotaGrid',
  'canonicalResult',
] as const;

export type CoreKind = (typeof CORE_KINDS)[number];

/** The kinds that run HiGHS. Each gets a fresh Web Worker (plan 204, hygiene). */
export const SOLVE_KINDS: readonly CoreKind[] = ['generate', 'whatWouldItTake'];

export interface CoreRequest {
  id: number;
  kind: CoreKind;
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
