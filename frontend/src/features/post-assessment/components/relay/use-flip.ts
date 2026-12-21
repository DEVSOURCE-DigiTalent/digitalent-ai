import { useLayoutEffect, useRef, type RefObject } from 'react';

interface Options {
  /** Milliseconds of the slide (plan §6: 220 for list rows, 260 for lanes). */
  duration?: number;
  /** At most this many elements slide at once; the rest move straight to their place. */
  max?: number;
  /**
   * Milliseconds between two elements starting (plan §5.4: 30 for the chips of "Giao bài"). Only the elements that change
   * column (moved sideways) wait their turn; the ones that only close a gap move at once.
   */
  stagger?: number;
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * FLIP with the Web Animations API: the children of `ref` marked `data-flip="<key>"` that moved since the last render
 * slide from where they were to where they are now (transform only). Nothing moves on the first render, so a page never
 * animates on load; the slide is skipped under reduced motion and where `Element.animate` is missing (tests).
 */
export function useFlip(ref: RefObject<HTMLElement | null>, signature: string, { duration = 220, max = 12, stagger = 0 }: Options = {}) {
  const places = useRef<Map<string, { x: number; y: number }> | null>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>('[data-flip]')];
    const before = places.current;
    // measured against the container, so a page scrolled between two renders does not read as a move
    const origin = root.getBoundingClientRect();
    const now = new Map(items.map((el) => {
      const box = el.getBoundingClientRect();
      return [el.dataset.flip!, { x: box.left - origin.left, y: box.top - origin.top }];
    }));
    places.current = now;
    if (!before || reducedMotion()) return;
    let moving = 0;
    let crossing = 0;
    for (const el of items) {
      const was = before.get(el.dataset.flip!);
      const is = now.get(el.dataset.flip!)!;
      if (!was || typeof el.animate !== 'function') continue;
      const dx = was.x - is.x;
      const dy = was.y - is.y;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      if (moving >= max) break;
      el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration, delay: Math.abs(dx) > 40 ? crossing++ * stagger : 0, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
      );
      moving += 1;
    }
  }, [ref, signature, duration, max, stagger]);
}
