import { getEngine, type EngineClient } from './client';

/** How far the start-up warm-up got, on `<html data-engine>`: the offline E2E test waits for "ready". */
export type EngineWarmState = 'loading' | 'ready' | 'error';

function mark(state: EngineWarmState): void {
  document.documentElement.dataset.engine = state;
}

/**
 * Warms the engine (plan 018c, finding 17): spawns the worker and loads the
 * solver's WebAssembly while the network is there, so the first Generate
 * works even if the connection drops afterwards. Never throws: a failed load
 * is marked and retried by the next use of the engine.
 */
export async function prewarmEngine(engine: EngineClient = getEngine()): Promise<void> {
  mark('loading');
  try {
    await engine.ready?.();
    mark('ready');
  } catch {
    mark('error');
  }
}

/** Starts the warm-up soon after first render, when the browser is idle, never blocking the page. */
export function schedulePrewarm(): void {
  const start = () => void prewarmEngine();
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(start, { timeout: 2000 });
  else window.setTimeout(start, 0);
}
