import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

export interface TabItem {
  id: string;
  label: string;
  content: ReactNode;
}

export interface TabsProps {
  items: TabItem[];
  defaultTabId?: string;
}

/** The WAI-ARIA tabs pattern: roving tabIndex, arrow keys that respect document.dir, Home/End. */
export function Tabs({ items, defaultTabId }: TabsProps) {
  const [activeId, setActiveId] = useState(defaultTabId ?? items[0]?.id);
  const uid = useId();
  const active = items.find((item) => item.id === activeId) ?? items[0];
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());

  function activate(id: string) {
    setActiveId(id);
    tabRefs.current.get(id)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (items.length === 0 || !active) return;
    // In right-to-left text, Right Arrow moves to the previous tab.
    const rtl = document.documentElement.dir === 'rtl';
    const index = items.findIndex((item) => item.id === active.id);
    let next: string | undefined;
    if (event.key === 'ArrowRight') {
      next = items[(index + (rtl ? -1 : 1) + items.length) % items.length]?.id;
    } else if (event.key === 'ArrowLeft') {
      next = items[(index + (rtl ? 1 : -1) + items.length) % items.length]?.id;
    } else if (event.key === 'Home') {
      next = items[0]?.id;
    } else if (event.key === 'End') {
      next = items[items.length - 1]?.id;
    }
    if (next !== undefined) {
      event.preventDefault();
      activate(next);
    }
  }

  return (
    <div>
      <div role="tablist" className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface-2/60 p-1">
        {items.map((item) => (
          <button
            key={item.id}
            ref={(el) => {
              if (el) tabRefs.current.set(item.id, el);
            }}
            type="button"
            role="tab"
            id={`${uid}-tab-${item.id}`}
            aria-controls={`${uid}-panel-${item.id}`}
            aria-selected={item.id === active?.id}
            tabIndex={item.id === active?.id ? 0 : -1}
            onClick={() => setActiveId(item.id)}
            onKeyDown={onKeyDown}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:min-h-11 ${
              item.id === active?.id
                ? 'bg-surface text-text shadow-[var(--shadow-card)]'
                : 'text-muted hover:text-text'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${uid}-panel-${active?.id}`}
        aria-labelledby={`${uid}-tab-${active?.id}`}
        className="pt-5"
      >
        {active?.content}
      </div>
    </div>
  );
}
