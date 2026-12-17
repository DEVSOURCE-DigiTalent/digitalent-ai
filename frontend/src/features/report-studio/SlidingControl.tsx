import { useLayoutEffect, useRef, type ReactNode } from 'react';

// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
export function SlidingControl({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = track.current;
    const selected = element?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (!element || !selected) return;

    function move() {
      if (!element || !selected) return;
      element.style.setProperty('--rs-pill-x', `${selected.offsetLeft}px`);
      element.style.setProperty('--rs-pill-y', `${selected.offsetTop}px`);
      element.style.setProperty('--rs-pill-width', `${selected.offsetWidth}px`);
      element.style.setProperty('--rs-pill-height', `${selected.offsetHeight}px`);
    }

    move();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(move);
    observer.observe(element);
    observer.observe(selected);
    return () => observer.disconnect();
  }, [value]);

  return <div ref={track} className="rs-toggle rs-sliding" role="group" aria-label={label}>
    <span className="rs-sliding-indicator" aria-hidden="true" />
    {children}
  </div>;
}
