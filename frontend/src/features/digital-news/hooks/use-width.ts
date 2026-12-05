import { useEffect, useRef, useState } from 'react';

/**
 * The width a chart gets (from a ResizeObserver on its box), so it is drawn at that size and its text keeps its size on
 * a phone. `fallback` is used until the first measure (and in tests, where nothing is laid out).
 */
export function useWidth(fallback: number, min = 260) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(min, Math.round(entry.contentRect.width))));
    observer.observe(node);
    return () => observer.disconnect();
  }, [min]);
  return [ref, width] as const;
}
