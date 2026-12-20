import { useEffect, useRef } from 'react';

/** The longest a closing moment may hold the page (plan §6.2: 700 ms). */
export const MOMENT_MS = 700;

/** Reduced motion asked for, or no way to ask (a test DOM): the moment is skipped. */
export const prefersReducedMotion = () =>
  typeof window === 'undefined' || typeof window.matchMedia !== 'function'
  || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A closing moment (Mở đợt, Giao bài, Công bố, Nộp bài): runs `onDone` once, after `ms`, or at once on a click or a key
 * (the moment never stands in the way), or straight away under reduced motion.
 */
export function useMoment(active: boolean, onDone: () => void, ms: number = MOMENT_MS) {
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);

  useEffect(() => {
    if (!active) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      done.current();
    };
    if (prefersReducedMotion()) {
      finish();
      return;
    }
    const timer = window.setTimeout(finish, Math.min(ms, MOMENT_MS));
    window.addEventListener('pointerdown', finish);
    window.addEventListener('keydown', finish);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', finish);
      window.removeEventListener('keydown', finish);
    };
  }, [active, ms]);
}
