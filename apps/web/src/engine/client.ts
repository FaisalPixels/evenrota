import type { Call, GenerateInput, GenerateResult, ISODate, ValidateInput, ValidationResult, WhatWouldItTake } from '@rota/engine';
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
  /** Stops any running solve: pending promises reject with Error('cancelled'); a fresh worker starts. */
  cancel(): void;
}

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

class WorkerEngineClient implements EngineClient {
  private worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor() {
    this.worker = this.spawn();
  }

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
      const error = new Error(event.message || 'The engine worker failed to load or crashed.');
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
      // A crashed worker never answers again: replace it so the next
      // request gets a fresh one instead of hanging forever.
      worker.terminate();
      this.worker = this.spawn();
    };
    worker.onmessageerror = () => {
      const error = new Error('The engine worker sent a message that could not be read.');
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
    };
    return worker;
  }

  private send<T>(req: EngineRequest): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.set(req.id, { resolve: resolve as (result: unknown) => void, reject });
      this.worker.postMessage(req);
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

  cancel(): void {
    const error = new Error('cancelled');
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
    this.worker.terminate();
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
