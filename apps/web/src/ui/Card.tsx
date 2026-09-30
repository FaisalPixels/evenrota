import type { HTMLAttributes, ReactNode } from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ className = '', children, ...rest }: CardProps) {
  return (
    <div className={`rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] ${className}`} {...rest}>
      {children}
    </div>
  );
}
