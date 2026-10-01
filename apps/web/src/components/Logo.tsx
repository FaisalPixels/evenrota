/**
 * The Rota mark: a month grid with one cell lit, the Call that someone is
 * covering tonight. Drawn inline so it works offline and in both themes.
 */
export function Logo({ className = 'h-8 w-8', onDark = false }: { className?: string; onDark?: boolean }) {
  const tile = onDark ? 'fill-sidebar-accent' : 'fill-accent';
  const mark = onDark ? 'fill-sidebar' : 'fill-on-accent';
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="30" height="30" rx="9" className={tile} />
      <g className={mark} opacity="0.35">
        <rect x="7" y="8" width="5" height="5" rx="1.5" />
        <rect x="13.5" y="8" width="5" height="5" rx="1.5" />
        <rect x="20" y="8" width="5" height="5" rx="1.5" />
        <rect x="7" y="14.5" width="5" height="5" rx="1.5" />
        <rect x="20" y="14.5" width="5" height="5" rx="1.5" />
        <rect x="7" y="21" width="5" height="5" rx="1.5" />
        <rect x="13.5" y="21" width="5" height="5" rx="1.5" />
        <rect x="20" y="21" width="5" height="5" rx="1.5" />
      </g>
      <rect x="13.5" y="14.5" width="5" height="5" rx="1.5" className={mark} />
    </svg>
  );
}
