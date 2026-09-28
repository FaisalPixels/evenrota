import type { HTMLAttributes, ReactNode } from 'react';

export interface TableProps extends HTMLAttributes<HTMLTableElement> {
  children: ReactNode;
}

/** A thin wrapper that keeps a <table> horizontally scrollable on narrow screens. */
export function Table({ className = '', children, ...rest }: TableProps) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={`w-full border-collapse text-start text-sm ${className}`} {...rest}>
        {children}
      </table>
    </div>
  );
}
