import type { HTMLAttributes, ReactNode } from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ className = '', children, ...rest }: CardProps) {
  return (
    <div className={`rounded-lg border border-surface-2 bg-surface p-4 shadow-sm ${className}`} {...rest}>
      {children}
    </div>
  );
}
