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
}

class WorkerEngineClient implements EngineClient {
  /** Null after a crash; send() spawns the replacement lazily. */
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  private spawn(): Worker {
    const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<EngineResponse>) => {
      const res = event.data;
      const pending = this.pending.get(res.id);
      if (!pending) return;
      this.pending.delete(res.id);
      if (res.ok) pending.resolve(res.result);
      else pending.reject(new Error(res.error));
    };
    worker.onerror = (event: ErrorEvent) => {
      // Errors from a worker that has already been replaced (by cancel() or a
      // newer spawn) must not reject the current worker's requests.
      if (this.worker !== worker) return;
      const error = new Error(event.message || 'The engine worker failed to load or crashed.');
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
      // A crashed worker never answers again. Null the slot so the next
      // send() spawns a fresh one.
      worker.terminate();
      this.worker = null;
    };
    worker.onmessageerror = () => {
      if (this.worker !== worker) return;
      const error = new Error('The engine worker sent a message that could not be read.');
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
    };
    return worker;
  }

  private send<T>(req: EngineRequest): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const worker = this.worker ?? this.spawn();
      this.worker = worker;
      this.pending.set(req.id, { resolve: resolve as (result: unknown) => void, reject });
      worker.postMessage(req);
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
    const error = new Error('cancelled');
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
    // cancel() swaps in a fresh worker immediately; only onerror goes lazy.
    this.worker?.terminate();
    this.worker = this.spawn();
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
