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

/** The chip colour for a doctor, readable on both light and dark surfaces. */
export function doctorColor(key: string): string {
  return `oklch(0.64 0.13 ${doctorHue(key)})`;
}
