import type { HTMLAttributes, ReactNode } from 'react';

export interface TableProps extends HTMLAttributes<HTMLTableElement> {
  children: ReactNode;
}

/**
 * A thin wrapper that keeps a <table> horizontally scrollable on narrow
 * screens, and gives every table in the app the same quiet header, row
 * dividers and hover.
 */
export function Table({ className = '', children, ...rest }: TableProps) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-line bg-surface">
      <table
        className={`w-full border-collapse text-start text-sm [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_tbody_tr:hover]:bg-surface-2/40 [&_thead_th]:bg-surface-2/50 [&_thead_th]:px-3 [&_thead_th]:py-2 [&_thead_th]:text-xs [&_thead_th]:font-semibold [&_thead_th]:tracking-wide [&_thead_th]:text-muted [&_thead_tr]:border-0 ${className}`}
        {...rest}
      >
        {children}
      </table>
    </div>
  );
}
