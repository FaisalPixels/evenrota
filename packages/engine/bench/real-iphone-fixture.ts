/** The original plan-204 workload. Never read the private name mapping. */
import type { GenerateInput } from '../src/types';
import { dmcGeneralSurgery, realCalls } from '../test/fixtures/dmc-gs';

export const iphoneSeeds = Array.from({ length: 10 }, (_, i) => i + 1);
export const iphoneStages = ['cover', 'strict', 'soft'] as const;

export function realIphoneInput(seed?: number): GenerateInput {
  return {
    department: dmcGeneralSurgery(),
    month: '2026-07',
    history: ['2026-04', '2026-05', '2026-06'].flatMap((month) => realCalls[month]!),
    ...(seed === undefined ? {} : { options: { seed } }),
  };
}
