import { useEffect, useRef, useState } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';

export interface TableProps extends HTMLAttributes<HTMLTableElement> {
  children: ReactNode;
  /** Set false when a surrounding card already supplies the border and shadow. */
  framed?: boolean;
}

/**
 * A thin wrapper that keeps a <table> horizontally scrollable on narrow
 * screens, and gives every table in the app the same quiet header, row
 * dividers and hover.
 *
 * When the table is wider than its box, the scroll box joins the tab order
 * (as a named region when the table has an aria-label) so keyboard users can
 * scroll it (axe scrollable-region-focusable, WCAG 2.1.1). A table that fits
 * adds no extra tab stop.
 */
export function Table({ className = '', children, framed = true, ...rest }: TableProps) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScrolls(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);

  const label = rest['aria-label'];
  return (
    <div
      ref={box}
      className={`w-full overflow-x-auto bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${framed ? 'rounded-lg border border-line' : ''}`}
      {...(scrolls ? { tabIndex: 0, ...(label ? { role: 'region', 'aria-label': label } : {}) } : {})}
    >
      <table
        className={`w-full border-collapse text-start text-sm [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_tbody_tr:hover]:bg-surface-2/40 [&_thead_th]:bg-surface-2/50 [&_thead_th]:px-3 [&_thead_th]:py-2 [&_thead_th]:text-xs [&_thead_th]:font-semibold [&_thead_th]:tracking-wide [&_thead_th]:text-muted [&_thead_tr]:border-0 ${className}`}
        {...rest}
      >
        {children}
      </table>
    </div>
  );
}
