import { Link } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const ARROW_CLASSES =
  'grid h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 place-items-center rounded-lg border border-line bg-surface text-muted shadow-[var(--shadow-card)] hover:bg-surface-2 hover:text-text';

/** The previous / next month buttons used at the top of every monthly screen. */
export function MonthArrow({ to, label, direction }: { to: string; label: string; direction: 'prev' | 'next' }) {
  const Icon = direction === 'prev' ? ChevronLeft : ChevronRight;
  return (
    <Link to={to} aria-label={label} className={ARROW_CLASSES}>
      <Icon aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" />
    </Link>
  );
}

/** The month title in the display face, shared by the monthly screens. */
export const MONTH_TITLE_CLASSES = 'font-display text-2xl leading-tight font-semibold tracking-tight';
