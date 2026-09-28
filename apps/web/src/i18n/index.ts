import { en } from './en';

export type TextKey = keyof typeof en;

/** Every user-facing string goes through t(). Placeholders look like {name}. */
export function t(key: TextKey, vars?: Record<string, string | number>): string {
  let s: string = en[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export const direction: 'ltr' | 'rtl' = 'ltr';
