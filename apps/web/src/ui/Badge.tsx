import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeVariant = 'hard' | 'strict' | 'soft' | 'ok' | 'muted';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  hard: 'bg-hard/10 text-hard',
  strict: 'bg-strict/10 text-strict',
  soft: 'bg-soft/10 text-soft',
  ok: 'bg-ok/10 text-ok',
  muted: 'bg-surface-2 text-muted',
};

export function Badge({ variant = 'muted', className = '', children, ...rest }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
