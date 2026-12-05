import { useEffect, useRef, useState } from 'react';

/** `static` = no animation (no observer, reduced motion, tests): the final state at once. `armed` = waiting to be seen. */
export type RevealPhase = 'static' | 'armed' | 'in';

const canAnimate = () =>
  typeof window !== 'undefined'
  && typeof IntersectionObserver !== 'undefined'
  && !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

/** Plays an entrance once, when the block scrolls into view. No observer / reduced motion → final state. */
export function useRevealOnce<T extends Element>(threshold = 0.18) {
  const ref = useRef<T>(null);
  const [phase, setPhase] = useState<RevealPhase>(() => (canAnimate() ? 'armed' : 'static'));
  useEffect(() => {
    const node = ref.current;
    if (phase !== 'armed' || !node) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setPhase('in');
        observer.disconnect();
      }
    }, { threshold });
    observer.observe(node);
    return () => observer.disconnect();
  }, [phase, threshold]);
  return { ref, phase };
}

/** Counts from 0 to `target` once the block is in view (ease-out); the plain number when nothing animates. */
export function useCountUp(target: number, phase: RevealPhase, ms = 1300) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (phase !== 'in') return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setValue(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, phase, ms]);
  return phase === 'static' ? target : value;
}
