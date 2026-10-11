import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CandidateNote, ValidateInput } from '@rota/engine';
import { getEngine, setEngineForTests, type EngineClient } from './client';
import type { EngineRequest, EngineResponse } from './protocol';

function fakeEngine(): EngineClient {
  return {
    generate: vi.fn(async () => {
      throw new Error('not implemented in fake');
    }),
    validate: vi.fn(async () => {
      throw new Error('not implemented in fake');
    }),
    whatWouldItTake: vi.fn(async () => {
      throw new Error('not implemented in fake');
    }),
    candidates: vi.fn(async () => {
      throw new Error('not implemented in fake');
    }),
    warmup: vi.fn(),
    ready: vi.fn(async () => undefined),
    cancel: vi.fn(),
  };
}

describe('setEngineForTests', () => {
  afterEach(() => {
    setEngineForTests(null);
  });

  it('makes getEngine() return the injected fake', () => {
    const fake = fakeEngine();
    setEngineForTests(fake);
    expect(getEngine()).toBe(fake);
  });

  it('keeps returning the same fake across calls', () => {
    const fake = fakeEngine();
    setEngineForTests(fake);
    expect(getEngine()).toBe(getEngine());
  });
});

/**
 * A Worker stand-in that records what the client posts and lets tests fire
 * the handlers the real browser would. The real client (not the fake from
 * setEngineForTests) runs against it, so onerror/onmessageerror recovery is
 * exercised end to end.
 */
class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent<EngineResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  posted: EngineRequest[] = [];
  terminated = false;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: EngineRequest) {
    this.posted.push(message);
  }

  terminate() {
    this.terminated = true;
  }

  /** The worker answers a request. */
  respond(ok: boolean, payload: unknown, id?: number) {
    const request = id === undefined ? this.posted[this.posted.length - 1] : this.posted.find((r) => r.id === id);
    if (!request) throw new Error('nothing to respond to');
    const response = ok ? { id: request.id, ok: true, result: payload } : { id: request.id, ok: false, error: payload };
    this.onmessage?.({ data: response } as MessageEvent<EngineResponse>);
  }

  crash(message = 'boom') {
    this.onerror?.({ message } as ErrorEvent);
  }
}

const anyValidationResult = { breaks: [] };

describe('WorkerEngineClient against a stubbed Worker', () => {
  // A fresh './client' module per test: the engine singleton is new, so its
  // first worker is FakeWorker.instances[0] and the tests stay independent.
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.instances = [];
  });

  function stubWorker() {
    vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker);
  }

  it('rejects a pending validate() when the worker errors, and answers the next validate() on a fresh worker', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null); // the real client, never the fake override
    const engine = getEngine();

    const first = engine.validate({} as Parameters<EngineClient['validate']>[0]);
    expect(FakeWorker.instances).toHaveLength(1);
    FakeWorker.instances[0].crash('the worker crashed');
    await expect(first).rejects.toThrow('the worker crashed');
    expect(FakeWorker.instances[0].terminated).toBe(true);

    // The replacement worker answers the second request; the first never hangs.
    const second = engine.validate({} as Parameters<EngineClient['validate']>[0]);
    expect(FakeWorker.instances).toHaveLength(2);
    FakeWorker.instances[1].respond(true, anyValidationResult);
    await expect(second).resolves.toEqual(anyValidationResult);
  });

  it('onmessageerror rejects pending requests with a message that says so', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null); // the real client, never the fake override
    const engine = getEngine();

    const pending = engine.validate({} as Parameters<EngineClient['validate']>[0]);
    FakeWorker.instances[0].onmessageerror?.({} as MessageEvent);
    await expect(pending).rejects.toThrow('The engine worker sent a message that could not be read.');
  });

  it('two onerror events with no request in between create no extra Worker', async () => {
    stubWorker();
    // Dynamic import on purpose: vi.resetModules() must rebuild './client' so
    // this test gets its own client singleton, like the tests above.
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();

    const first = engine.validate({} as Parameters<EngineClient['validate']>[0]);
    FakeWorker.instances[0].crash('first crash');
    await expect(first).rejects.toThrow('first crash');

    // The worker is already gone; a second error event must not spawn again.
    FakeWorker.instances[0].crash('second crash');
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('a late error from a replaced worker does not touch the current worker', async () => {
    stubWorker();
    // Dynamic import on purpose: vi.resetModules() must rebuild './client' so
    // this test gets its own client singleton, like the tests above.
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();

    const superseded = engine.validate({} as Parameters<EngineClient['validate']>[0]);
    engine.cancel(); // replaces the worker; the superseded request rejects with 'cancelled'
    await expect(superseded).rejects.toThrow('cancelled');

    const current = engine.validate({} as Parameters<EngineClient['validate']>[0]);
    expect(FakeWorker.instances).toHaveLength(2);
    FakeWorker.instances[0].crash('late error from the old worker');
    // The current worker's request must be untouched by the old worker's error.
    FakeWorker.instances[1].respond(true, anyValidationResult);
    await expect(current).resolves.toEqual(anyValidationResult);
  });

  it('cancel() rejects pending requests with the message cancelled', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null); // the real client, never the fake override
    const engine = getEngine();

    const pending = engine.validate({} as Parameters<EngineClient['validate']>[0]);
    engine.cancel();
    await expect(pending).rejects.toThrow('cancelled');
    // cancel() also swaps in a fresh worker, like a crash does.
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(FakeWorker.instances).toHaveLength(2);
  });

  it('candidates() posts the candidates kind and a later request survives cancel() on the replacement worker', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();
    const notes: CandidateNote[] = [{ doctorId: 'j1', doctorName: 'J1', status: 'free', reasons: [] }];

    const input = {} as ValidateInput;
    const pending = engine.candidates(input, '2026-04-05', 'jr');
    const request = FakeWorker.instances[0].posted[0]!;
    expect(request.kind).toBe('candidates');
    expect(request).toMatchObject({ date: '2026-04-05', slotId: 'jr' });

    // cancel() rejects the pending candidates request and replaces the worker…
    engine.cancel();
    await expect(pending).rejects.toThrow('cancelled');

    // …and the replacement worker answers the next candidates request.
    const next = engine.candidates(input, '2026-04-06', 'jr');
    FakeWorker.instances[1].respond(true, notes);
    await expect(next).resolves.toEqual(notes);
  });

  it('warmup() spawns the worker before the first request, and a cancelled eager worker is replaced exactly as usual', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();

    expect(FakeWorker.instances).toHaveLength(0);
    engine.warmup();
    expect(FakeWorker.instances).toHaveLength(1);
    engine.warmup(); // idempotent: no second worker
    expect(FakeWorker.instances).toHaveLength(1);

    // cancel() after a warmup replaces the eager worker like any other.
    const pending = engine.candidates({} as ValidateInput, '2026-04-05', 'jr');
    engine.cancel();
    await expect(pending).rejects.toThrow('cancelled');
    expect(FakeWorker.instances).toHaveLength(2);
    const next = engine.candidates({} as ValidateInput, '2026-04-06', 'jr');
    FakeWorker.instances[1].respond(true, []);
    await expect(next).resolves.toEqual([]);
  });

  it('a generate whose worker never answers rejects with timeout and respawns the worker', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();
    vi.useFakeTimers();
    try {
      const input = { options: { stageTimeLimitSeconds: 1 } } as Parameters<EngineClient['generate']>[0];
      const first = engine.generate(input);
      const firstSettled = expect(first).rejects.toThrow('timeout');
      // A second request joins later; the timeout rejects every pending request the same way.
      await vi.advanceTimersByTimeAsync(10_000);
      const second = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      const secondSettled = expect(second).rejects.toThrow('timeout');
      // 3 × 1 s stage limit + 30 s: nothing yet at 32 s, timeout at 33 s.
      await vi.advanceTimersByTimeAsync(22_000);
      expect(FakeWorker.instances[0].terminated).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      await firstSettled;
      await secondSettled;
      // Terminated and respawned, like cancel(): the next request is answered.
      expect(FakeWorker.instances[0].terminated).toBe(true);
      expect(FakeWorker.instances).toHaveLength(2);
      const next = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      FakeWorker.instances[1].respond(true, anyValidationResult);
      await expect(next).resolves.toEqual(anyValidationResult);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a validate that never answers times out after 30 s', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();
    vi.useFakeTimers();
    try {
      const pending = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      const settled = expect(pending).rejects.toThrow('timeout');
      await vi.advanceTimersByTimeAsync(30_000);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });

  // Progress watchdog (plan 206e round 2): only the oldest pending request
  // owns a clock, and its budget runs from the worker's last reply — not
  // from when each request was sent. A request queued behind a long solve
  // must not time out the solve.
  it('(a) a validate queued behind a long generate waits for worker progress, then gets a fresh budget', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();
    vi.useFakeTimers();
    try {
      // Default stage limit 20 s, so the generate budget is 3 × 20 + 30 = 90 s.
      const generate = engine.generate({} as Parameters<EngineClient['generate']>[0]);
      await vi.advanceTimersByTimeAsync(5_000);
      const validate = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      let validateState = 'pending';
      validate.then(
        () => {
          validateState = 'resolved';
        },
        () => {
          validateState = 'rejected';
        },
      );
      const validateDone = expect(validate).rejects.toThrow('timeout');

      await vi.advanceTimersByTimeAsync(35_000); // t = 40 s
      expect(validateState).toBe('pending');
      expect(FakeWorker.instances[0]!.terminated).toBe(false);

      await vi.advanceTimersByTimeAsync(20_000); // t = 60 s: the solve answers
      const generateId = FakeWorker.instances[0]!.posted[0]!.id;
      FakeWorker.instances[0]!.respond(true, { calls: [] }, generateId);
      await expect(generate).resolves.toEqual({ calls: [] });

      await vi.advanceTimersByTimeAsync(25_000); // t = 85 s: fresh 30 s budget still running
      expect(validateState).toBe('pending');
      expect(FakeWorker.instances[0]!.terminated).toBe(false);

      await vi.advanceTimersByTimeAsync(5_000); // t = 90 s: 30 s of silence → timeout
      await validateDone;
      expect(validateState).toBe('rejected');
      expect(FakeWorker.instances[0]!.terminated).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('(b) a lone validate still times out after 30 s of silence', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();
    vi.useFakeTimers();
    try {
      const pending = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      let state = 'pending';
      pending.then(
        () => {
          state = 'resolved';
        },
        () => {
          state = 'rejected';
        },
      );
      const done = expect(pending).rejects.toThrow('timeout');
      await vi.advanceTimersByTimeAsync(29_000);
      expect(state).toBe('pending');
      await vi.advanceTimersByTimeAsync(1_000);
      await done;
      expect(state).toBe('rejected');
      expect(FakeWorker.instances[0]!.terminated).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('(c) a reply to the head restarts the clock while another request stays pending', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();
    vi.useFakeTimers();
    try {
      const first = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      const firstDone = expect(first).resolves.toEqual(anyValidationResult);
      await vi.advanceTimersByTimeAsync(5_000); // t = 5 s
      const second = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      let secondState = 'pending';
      second.then(
        () => {
          secondState = 'resolved';
        },
        () => {
          secondState = 'rejected';
        },
      );
      const secondDone = expect(second).rejects.toThrow('timeout');

      await vi.advanceTimersByTimeAsync(15_000); // t = 20 s: the head answers
      const firstId = FakeWorker.instances[0]!.posted[0]!.id;
      FakeWorker.instances[0]!.respond(true, anyValidationResult, firstId);
      await firstDone;

      await vi.advanceTimersByTimeAsync(25_000); // t = 45 s: fresh 30 s budget still running
      expect(secondState).toBe('pending');
      expect(FakeWorker.instances[0]!.terminated).toBe(false);

      await vi.advanceTimersByTimeAsync(5_000); // t = 50 s: 30 s of silence → timeout
      await secondDone;
      expect(secondState).toBe('rejected');
      expect(FakeWorker.instances[0]!.terminated).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('(d) cancel() leaves no watchdog behind', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();
    vi.useFakeTimers();
    try {
      const pending = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      engine.cancel();
      await expect(pending).rejects.toThrow('cancelled');
      expect(FakeWorker.instances).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(180_000);
      // No stray timeout: nothing else is spawned or terminated …
      expect(FakeWorker.instances).toHaveLength(2);
      expect(FakeWorker.instances[1]!.terminated).toBe(false);
      // … and the replacement worker still answers.
      const next = engine.validate({} as Parameters<EngineClient['validate']>[0]);
      FakeWorker.instances[1]!.respond(true, anyValidationResult);
      await expect(next).resolves.toEqual(anyValidationResult);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ready() asks the worker to load the solver, and a failed load can be retried (plan 018c finding 17)', async () => {
    stubWorker();
    vi.resetModules();
    const { getEngine, setEngineForTests } = await import('./client');
    setEngineForTests(null);
    const engine = getEngine();

    const first = engine.ready!();
    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.instances[0]!.posted.map((r) => r.kind)).toEqual(['warmup']);
    FakeWorker.instances[0]!.respond(false, 'Failed to fetch highs.wasm');
    await expect(first).rejects.toThrow('Failed to fetch highs.wasm');

    // The same worker is asked again (it resets its loader), and this time it loads.
    const second = engine.ready!();
    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.instances[0]!.posted.map((r) => r.kind)).toEqual(['warmup', 'warmup']);
    FakeWorker.instances[0]!.respond(true, true);
    await expect(second).resolves.toBeUndefined();
  });
});
