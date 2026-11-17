import { expect, type Page } from '@playwright/test';

/** Fixed first-generation seed for the affected Playwright checks. */
export const GENERATION_E2E_SEED = 7;

export interface PersistedGeneration {
  seed?: number;
  status: string;
  stages: Array<{ stage: string; status: string; objective: number; seconds: number }>;
}

export async function installDeterministicGenerationSeed(page: Page, initialSeed = GENERATION_E2E_SEED): Promise<void> {
  // Intercept only newSeed's Uint32Array(1); seed 7 is reproducible input, not an easy-schedule search.
  // Session storage carries later values across page.goto/reload so Another version still varies.
  await page.addInitScript((seed) => {
    const stateKey = 'evenrota.e2e.generationSeedState';
    const historyKey = 'evenrota.e2e.generationSeedHistory';
    const read = (key: string, fallback: string): string => {
      try { return sessionStorage.getItem(key) ?? fallback; } catch { return fallback; }
    };
    const write = (key: string, value: string): void => {
      try { sessionStorage.setItem(key, value); } catch { /* about:blank has no session storage */ }
    };
    const storedState = Number(read(stateKey, String(seed)));
    let state = Number.isInteger(storedState) ? storedState >>> 0 : seed >>> 0;
    let issued: number[];
    try {
      const parsed: unknown = JSON.parse(read(historyKey, '[]'));
      issued = Array.isArray(parsed) ? parsed as number[] : [];
    } catch {
      issued = [];
    }
    const nativeGetRandomValues = crypto.getRandomValues.bind(crypto);
    Object.defineProperty(crypto, 'getRandomValues', {
      configurable: true,
      value: (array: ArrayBufferView) => {
        if (array instanceof Uint32Array && array.constructor === Uint32Array && array.length === 1) {
          const next = state;
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          array[0] = next;
          issued.push(next);
          write(stateKey, String(state));
          write(historyKey, JSON.stringify(issued));
          return array;
        }
        return nativeGetRandomValues(array as Uint8Array<ArrayBuffer>);
      },
    });
  }, initialSeed);
}

export async function generationSeedHistory(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    try {
      const parsed: unknown = JSON.parse(sessionStorage.getItem('evenrota.e2e.generationSeedHistory') ?? '[]');
      return Array.isArray(parsed) ? parsed as number[] : [];
    } catch {
      return [];
    }
  });
}

export async function persistedLastGeneration(page: Page, month: string): Promise<PersistedGeneration | null> {
  return page.evaluate(async (targetMonth) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('keyval-store');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise<any>((resolve, reject) => {
      const request = db.transaction('keyval').objectStore('keyval').get('rota:state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const active = state?.departments?.find((record: any) => record.department.id === state.activeDepartmentId);
    return active?.months?.[targetMonth]?.lastGeneration ?? null;
  }, month);
}

export function expectSeedSevenOptimalGeneration(generation: PersistedGeneration | null): void {
  expect(generation).toMatchObject({
    seed: GENERATION_E2E_SEED,
    status: 'optimal',
    stages: [
      { stage: 'cover', status: 'optimal' },
      { stage: 'strict', status: 'optimal' },
      { stage: 'soft', status: 'optimal' },
    ],
  });
}
