/**
 * The supplied seven-dot grid, matching the generated design/brand/mark.svg.
 * The sidebar pins dark token values; other uses follow the page scheme.
 */
import { MARK_COLOURS } from '../styles/tokens.generated';

const RING = [[9.5, 9.5], [16, 9.5], [9.5, 16], [22.5, 16], [16, 22.5], [22.5, 22.5]] as const;

export function Logo({ className = 'h-8 w-8', onDark = false }: { className?: string; onDark?: boolean }) {
  const tile: { fill?: string; className?: string } = onDark ? { fill: MARK_COLOURS.tile.dark } : { className: 'fill-mark-tile' };
  const ring: { fill?: string; className?: string } = onDark ? { fill: MARK_COLOURS.ring.dark } : { className: 'fill-mark-ring' };
  const centre: { fill?: string; className?: string } = onDark ? { fill: MARK_COLOURS.centre.dark } : { className: 'fill-mark-centre' };
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="30" height="30" rx="9" {...tile} />
      <g {...ring}>{RING.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r="2.85" />)}</g>
      <g {...centre}><circle cx="16" cy="16" r="2.85" /></g>
    </svg>
  );
}
