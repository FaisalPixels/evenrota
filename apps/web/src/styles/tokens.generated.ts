// generated from design/tokens.json; do not edit

/** The browser chrome colour (index.html's theme-color): the light sidebar. */
export const THEME_COLOR = '#0b3440';

/** The PDF sheet's colours (features/export/pdf.ts). */
export const PDF_FILLS: Readonly<Record<'weekendFill' | 'holidayFill' | 'headerFill' | 'gridLine' | 'draftLabel' | 'watermark', string>> = {
  weekendFill: '#eceff3',
  holidayFill: '#fdf3e3',
  headerFill: '#d9dee5',
  gridLine: '#9aa2ad',
  draftLabel: '#8a8a8a',
  watermark: '#c8c8c8',
};

/** The HTML page file's light-dark() pairs (features/export/html.ts). */
export const HTML_PAGE_COLOURS: Readonly<Record<'weekend' | 'holiday' | 'mark', { readonly light: string; readonly dark: string }>> = {
  weekend: { light: '#eceff3', dark: '#262a31' },
  holiday: { light: '#fcf3e3', dark: '#33302a' },
  mark: { light: '#ffe9a8', dark: '#6b5b1e' },
};

/**
 * The per-doctor and per-department colours (components/doctorColor.ts):
 * oklch(l c hue), the hue from doctorHue(id). text is the colour of the text
 * drawn on it, or null for a decorative dot that carries none.
 */
export const IDENTITY: Readonly<Record<'badge' | 'avatar' | 'chip' | 'dot', { readonly l: number; readonly c: number; readonly text: string | null }>> = {
  badge: { l: 0.53, c: 0.11, text: '#ffffff' },
  avatar: { l: 0.53, c: 0.13, text: '#ffffff' },
  chip: { l: 0.64, c: 0.13, text: null },
  dot: { l: 0.62, c: 0.13, text: null },
};

/**
 * The brand mark's colours (components/Logo.tsx): the tile, the seven-day
 * ring and the "today" centre, light and dark. The app draws the
 * scheme-following logo with the fill-mark-* classes; onDark (the sidebar)
 * pins the dark values, which the scheme-swapping custom properties cannot
 * express.
 */
export const MARK_COLOURS: Readonly<Record<'tile' | 'ring' | 'centre', { readonly light: string; readonly dark: string }>> = {
  tile: { light: '#12333e', dark: '#0a2028' },
  ring: { light: '#e7eeea', dark: '#e7eeea' },
  centre: { light: '#eeac78', dark: '#eeac78' },
};
