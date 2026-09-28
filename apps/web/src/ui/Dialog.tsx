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
      className={`rounded-lg border border-surface-2 bg-surface p-4 text-text backdrop:bg-black/50 ${className}`}
    >
      {children}
    </dialog>
  );
}
