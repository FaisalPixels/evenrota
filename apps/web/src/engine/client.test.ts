import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEngine, setEngineForTests, type EngineClient } from './client';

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
