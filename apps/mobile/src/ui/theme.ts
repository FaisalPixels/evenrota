/** One palette, shared by every screen, so the app reads as a single surface. */
export const theme = {
  bg: '#f4f5f7',
  card: '#ffffff',
  border: '#e3e6ea',
  text: '#14181d',
  muted: '#5c6672',
  faint: '#8b95a1',
  accent: '#1c4ed8',
  accentSoft: '#e8efff',
  good: '#15803d',
  goodSoft: '#e6f4ea',
  warn: '#b45309',
  warnSoft: '#fdf1e0',
  bad: '#b91c1c',
  badSoft: '#fdeaea',
  radius: 12,
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;
