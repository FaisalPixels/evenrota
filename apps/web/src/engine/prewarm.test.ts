import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EngineClient } from './client';
import { prewarmEngine } from './prewarm';

/**
 * Plan 018c finding 17: the app warms the engine at start, and says how it
 * went on <html data-engine>, which the offline E2E test waits for.
 */
function engineWith(ready: () => Promise<void>): EngineClient {
  return {
    generate: vi.fn(),
    validate: vi.fn(),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(),
    warmup: vi.fn(),
    ready: vi.fn(ready),
    cancel: vi.fn(),
  };
}

afterEach(() => {
  delete document.documentElement.dataset.engine;
});

describe('prewarmEngine', () => {
  it('marks the page loading, then ready once the solver has loaded', async () => {
    let finish: () => void = () => undefined;
    const engine = engineWith(() => new Promise<void>((resolve) => (finish = resolve)));
    const done = prewarmEngine(engine);
    expect(document.documentElement.dataset.engine).toBe('loading');
    finish();
    await done;
    expect(document.documentElement.dataset.engine).toBe('ready');
  });

  it('marks a failed load and never throws: the next use retries', async () => {
    const engine = engineWith(async () => Promise.reject(new Error('offline')));
    await expect(prewarmEngine(engine)).resolves.toBeUndefined();
    expect(document.documentElement.dataset.engine).toBe('error');
  });
});
