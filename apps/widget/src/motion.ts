import { useEffect, useState } from 'preact/hooks';

/** One rhythm for the bar, the sidebar and the page beside them. Keep in step with styles.ts. */
export const OPEN_MS = 360;
export const CLOSE_MS = 260;
export const EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** True while open and a moment longer, so that what closes can be seen leaving. */
export function useLinger(open: boolean): boolean {
  const [still, setStill] = useState(open);
  useEffect(() => {
    if (open) return setStill(true);
    // A little early: better than a frame of it at full strength after the way out.
    const timer = setTimeout(() => setStill(false), reducedMotion() ? 0 : CLOSE_MS - 20);
    return () => clearTimeout(timer);
  }, [open]);
  return open || still;
}
