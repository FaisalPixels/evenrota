import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeVariant = 'hard' | 'strict' | 'soft' | 'ok' | 'muted' | 'accent';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  /** Shows a small status dot before the text. */
  dot?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  hard: 'bg-hard/12 text-hard ring-hard/20',
  strict: 'bg-strict/12 text-strict ring-strict/25',
  soft: 'bg-soft/12 text-soft ring-soft/20',
  ok: 'bg-ok/12 text-ok ring-ok/20',
  muted: 'bg-surface-2 text-muted ring-line',
  accent: 'bg-accent-soft text-accent-strong ring-accent/20',
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  hard: 'bg-hard',
  strict: 'bg-strict',
  soft: 'bg-soft',
  ok: 'bg-ok',
  muted: 'bg-muted',
  accent: 'bg-accent',
};

export function Badge({ variant = 'muted', dot = false, className = '', children, ...rest }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {dot && <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[variant]}`} />}
      {children}
    </span>
  );
}
