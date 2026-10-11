import type { Call, CandidateNote, GenerateInput, GenerateResult, ISODate, ValidateInput, ValidationResult, WhatWouldItTake } from '@rota/engine';
import type { EngineRequest, EngineResponse } from './protocol';

/**
 * The only way the UI reaches the scheduling engine. Every later plan calls
 * getEngine() rather than importing @rota/engine or the worker directly, so
 * adding an engine capability only means: one new `kind` in protocol.ts, one
 * branch in engine.worker.ts, and one method here.
 */
export interface EngineClient {
  generate(input: GenerateInput): Promise<GenerateResult>;
  validate(input: ValidateInput): Promise<ValidationResult>;
  whatWouldItTake(input: GenerateInput, current: Call[], date: ISODate, slotId: string): Promise<WhatWouldItTake>;
  candidates(input: ValidateInput, date: ISODate, slotId: string): Promise<CandidateNote[]>;
  /** Starts the worker (and its WebAssembly compile) before the first request, e.g. on Rota-page mount. A no-op when the worker already exists. */
  warmup(): void;
  /**
   * Starts the worker if needed and loads the solver's WebAssembly now, while
   * the network is there (plan 018c finding 17). Resolves once the engine can
   * solve with no network; rejects when loading failed — calling it (or any
   * solve) again retries. The worker client always has it; it is optional
   * only so the test fakes that stand in for the engine need not.
   */
  ready?(): Promise<void>;
  /** Stops any running solve: pending promises reject with Error('cancelled'); a fresh worker starts. */
  cancel(): void;
}

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  request: EngineRequest;
}

/** Must match the engine's own default stage limit (packages/engine/src/generate.ts). */
const DEFAULT_STAGE_SECONDS = 20;
/** Timeouts for requests that do not solve: validation, candidates, warmup. */
const QUICK_TIMEOUT_MS = 30_000;

/**
 * How long a request may go unanswered: for a solve, three whole stages at
 * the stage limit plus 30 s headroom; anything else gets 30 s.
 */
function timeoutMs(req: EngineRequest): number {
  if (req.kind === 'generate' || req.kind === 'whatWouldItTake') {
    const stage = req.input.options?.stageTimeLimitSeconds ?? DEFAULT_STAGE_SECONDS;
    return (3 * stage + 30) * 1000;
  }
  return QUICK_TIMEOUT_MS;
}

class WorkerEngineClient implements EngineClient {
  /** Null after a crash; send() spawns the replacement lazily. */
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  /**
   * The single watchdog timer. The worker answers serially in practice (each
   * HiGHS solve blocks its thread), so a request queued behind a running
   * solve must not be timed from its own send time — that would kill the
   * solve it is waiting for. Only the oldest pending request owns a clock,
   * and its budget runs from the worker's last reply.
   */
  private watchdog: ReturnType<typeof setTimeout> | null = null;

  private spawn(): Worker {
    const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<EngineResponse>) => {
      const res = event.data;
      const pending = this.pending.get(res.id);
      if (!pending) return;
      this.pending.delete(res.id);
      if (res.ok) pending.resolve(res.result);
      else pending.reject(new Error(res.error));
      // Any reply proves the worker is alive: the new head gets a fresh budget.
      this.armWatchdog();
    };
    worker.onerror = (event: ErrorEvent) => {
      // Errors from a worker that has already been replaced (by cancel() or a
      // newer spawn) must not reject the current worker's requests.
      if (this.worker !== worker) return;
      const error = new Error(event.message || 'The engine worker failed to load or crashed.');
      this.failAll(error, 'lazy');
    };
    worker.onmessageerror = () => {
      if (this.worker !== worker) return;
      const error = new Error('The engine worker sent a message that could not be read.');
      this.disarmWatchdog();
      for (const p of this.pending.values()) {
        p.reject(error);
      }
      this.pending.clear();
    };
    return worker;
  }

  /** Stops the watchdog without touching the pending requests. */
  private disarmWatchdog(): void {
    if (this.watchdog !== null) {
      clearTimeout(this.watchdog);
      this.watchdog = null;
    }
  }

  /**
   * (Re)starts the watchdog for the oldest pending request with that
   * request's own budget, counted from now — the send time when the queue
   * was empty, or the worker's last reply otherwise. Clears it when nothing
   * is pending. Never relies on replies arriving in send order.
   */
  private armWatchdog(): void {
    this.disarmWatchdog();
    for (const [id, head] of this.pending) {
      this.watchdog = setTimeout(() => this.timeOut(id), timeoutMs(head.request));
      break;
    }
  }

  /** Rejects every pending request, clears the watchdog, and replaces the worker. */
  private failAll(error: Error, respawn: 'eager' | 'lazy'): void {
    this.disarmWatchdog();
    for (const p of this.pending.values()) {
      p.reject(error);
    }
    this.pending.clear();
    // cancel() swaps in a fresh worker immediately; only onerror goes lazy.
    this.worker?.terminate();
    this.worker = respawn === 'eager' ? this.spawn() : null;
  }

  /** The head request saw no reply for its whole budget: stop the worker and reject everything, like cancel(). */
  private timeOut(id: number): void {
    const head = this.pending.keys().next();
    if (head.done || head.value !== id) return;
    this.failAll(new Error('timeout'), 'eager');
  }

  private send<T>(req: EngineRequest): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const worker = this.worker ?? this.spawn();
      this.worker = worker;
      const wasHead = this.pending.size === 0;
      this.pending.set(req.id, { resolve: resolve as (result: unknown) => void, reject, request: req });
      worker.postMessage(req);
      // A request sent behind pending work owns no clock yet: its budget
      // starts when it becomes the head, via the next reply's re-arm.
      if (wasHead) this.armWatchdog();
    });
  }

  generate(input: GenerateInput): Promise<GenerateResult> {
    return this.send({ id: this.nextId++, kind: 'generate', input });
  }

  validate(input: ValidateInput): Promise<ValidationResult> {
    return this.send({ id: this.nextId++, kind: 'validate', input });
  }

  whatWouldItTake(input: GenerateInput, current: Call[], date: ISODate, slotId: string): Promise<WhatWouldItTake> {
    return this.send({ id: this.nextId++, kind: 'whatWouldItTake', input, current, date, slotId });
  }

  candidates(input: ValidateInput, date: ISODate, slotId: string): Promise<CandidateNote[]> {
    return this.send({ id: this.nextId++, kind: 'candidates', input, date, slotId });
  }

  warmup(): void {
    this.worker ??= this.spawn();
  }

  async ready(): Promise<void> {
    await this.send<boolean>({ id: this.nextId++, kind: 'warmup' });
  }

  cancel(): void {
    this.failAll(new Error('cancelled'), 'eager');
  }
}

let instance: EngineClient | null = null;
let testOverride: EngineClient | null = null;

/** Lazily creates (and reuses) one worker-backed engine client. */
export function getEngine(): EngineClient {
  if (testOverride) return testOverride;
  instance ??= new WorkerEngineClient();
  return instance;
}

/** Unit tests inject a fake client here instead of spawning a real worker. Pass null to restore the real one. */
export function setEngineForTests(client: EngineClient | null): void {
  testOverride = client;
}
