import { todayISO } from './months';
import type { InputsOpDeps } from './ops';

/** What the web passes to the inputs operations: random ids, the current instant, and the local date. */
export const webOpDeps: InputsOpDeps = {
  newId: () => crypto.randomUUID(),
  now: () => new Date().toISOString(),
  today: () => todayISO(),
};
