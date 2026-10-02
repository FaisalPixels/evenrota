import { IDENTITY } from '../styles/tokens.generated';

/** Where a per-doctor or per-department colour is used; each has its own token. */
export type IdentityUse = keyof typeof IDENTITY;

/**
 * A stable hue (0–359) for any id or name, so the same doctor always gets the
 * same colour chip on every screen and in every session. The hue is spread
 * with a golden-ratio step so neighbouring ids rarely look alike.
 */
export function doctorHue(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unit = ((hash >>> 0) % 1000) / 1000;
  return Math.round(((unit + 0.61803398875) % 1) * 360);
}

/**
 * The colour of `key` (a doctor's or department's id) for one use. The
 * lightness and chroma come from `identity` in design/tokens.json; the hue from
 * the id.
 */
export function identityColor(use: IdentityUse, key: string): string {
  const { l, c } = IDENTITY[use];
  return `oklch(${l} ${c} ${doctorHue(key)})`;
}

/** The chip colour for a doctor, readable on both light and dark surfaces. */
export function doctorColor(key: string): string {
  return identityColor('chip', key);
}
