import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

/** "⋯" beside a card's main action: the actions that are not needed now (plan §5.3). Closes on Escape or a click outside. */
export function MoreMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="pas-more" ref={ref}>
      <button type="button" className="pas-btn pas-btn--ghost pas-btn--small pas-more__toggle" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
      {open && <div className="pas-more__menu" role="menu" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}
