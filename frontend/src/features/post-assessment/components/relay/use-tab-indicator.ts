import { useLayoutEffect, type RefObject } from 'react';

/**
 * The underline of a `.pas-tabs` row slides to the selected tab (plan §5.5): the row gets `--tab-x` (px) and `--tab-s`
 * (the tab's width / 100) for its `::after`, moved with transform only. Measured again when the row changes size.
 */
export function useTabIndicator(ref: RefObject<HTMLElement | null>, selected: string) {
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return undefined;
    const place = () => {
      const tab = row.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!tab) return;
      row.style.setProperty('--tab-x', `${tab.offsetLeft}px`);
      row.style.setProperty('--tab-s', String(tab.offsetWidth / 100));
      row.classList.add('has-indicator');
    };
    place();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(place);
    observer.observe(row);
    return () => observer.disconnect();
  }, [ref, selected]);
}
