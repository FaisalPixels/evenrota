// generated from design/tokens.json; do not edit

/** The browser chrome colour (index.html's theme-color): the light sidebar. */
export const THEME_COLOR = '#10302b';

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
