import { useEffect, useState } from 'react';

/** The block nearest the top of the screen while the employee scrolls; the first one until something is seen. */
export function useActiveBlock(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(ids[0] ?? null);
  const key = ids.join(',');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const visible = new Set<string>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = entry.target.id.replace(/^block-/, '');
        if (entry.isIntersecting) visible.add(id);
        else visible.delete(id);
      }
      const first = ids.find((id) => visible.has(id));
      if (first) setActive(first);
    }, { rootMargin: '-15% 0px -65% 0px' });
    for (const id of ids) {
      const node = document.getElementById(`block-${id}`);
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
    // `key` stands for `ids`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return active;
}
