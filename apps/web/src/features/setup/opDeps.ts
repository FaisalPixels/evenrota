import { localDate } from '../../lib/month';
import type { OpDeps } from './ops';

/** What the web passes to the setup operations: random ids and the local date. */
export const webOpDeps: OpDeps = {
  newId: () => crypto.randomUUID(),
  today: () => localDate(),
};
