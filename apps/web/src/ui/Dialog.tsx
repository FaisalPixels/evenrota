import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

/** Wraps the native <dialog> element as a controlled modal. */
export function Dialog({ open, onClose, children, className = '' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className={`m-auto max-h-[88vh] max-w-[min(92vw,56rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-6 text-text shadow-[var(--shadow-raised)] ${className}`}
    >
      {children}
    </dialog>
  );
}
