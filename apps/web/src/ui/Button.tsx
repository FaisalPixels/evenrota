import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** An icon shown before the label (decorative; the label names the button). */
  icon?: ReactNode;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-on-accent shadow-[var(--shadow-card)] hover:bg-accent-strong active:translate-y-px disabled:hover:bg-accent',
  secondary:
    'border border-line bg-surface text-text shadow-[var(--shadow-card)] hover:border-muted/40 hover:bg-surface-2 active:translate-y-px',
  danger:
    'border border-hard/25 bg-hard/10 text-hard hover:border-hard hover:bg-hard hover:text-on-hard active:translate-y-px disabled:hover:bg-hard/10 disabled:hover:text-hard',
  ghost: 'bg-transparent text-text hover:bg-surface-2',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-8 pointer-coarse:min-h-11 gap-1.5 px-2.5 py-1 text-xs',
  md: 'min-h-9 pointer-coarse:min-h-11 gap-2 px-3.5 py-1.5 text-sm',
};

export function Button({ variant = 'primary', size = 'md', icon, className = '', type = 'button', children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex max-w-full items-center justify-center rounded-lg text-start font-medium transition-[background-color,border-color,opacity,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {icon && (
        <span aria-hidden="true" className="-ms-0.5 inline-flex [&>svg]:h-4 [&>svg]:w-4">
          {icon}
        </span>
      )}
      {children}
    </button>
  );
}
