import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';

/** Keep in step with the toolbar's `right` transition in styles.ts. */
const OPEN_MS = 320;
const CLOSE_MS = 220;
const EASING = 'cubic-bezier(0.2, 0.9, 0.25, 1)';

type Shape = { width: number; radius: string; /** The switch's centre, from the toolbar's centre. */ offset: number };

const centre = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.left + r.width / 2;
};

function shapeOf(bar: HTMLElement): Shape {
  const control = bar.querySelector('.mode-switch');
  return {
    width: bar.getBoundingClientRect().width,
    radius: getComputedStyle(bar).borderTopLeftRadius,
    offset: control ? centre(control) - centre(bar) : 0,
  };
}

/**
 * Grows the pill into the toolbar and back: the surface changes width around the switch,
 * which glides from its old place to the new one, and the tools beside it fade. A press in
 * the middle of it turns around from where things are. Returns whether the tools are to be
 * rendered: they stay for the way back.
 */
export function useMorph(ref: RefObject<HTMLElement | null>, open: boolean): boolean {
  const [tools, setTools] = useState(open);
  const was = useRef(open);
  const from = useRef<Shape | null>(null);
  const running = useRef<Animation[]>([]);

  // Read while the old state is still on screen.
  if (was.current !== open) {
    was.current = open;
    from.current = ref.current ? shapeOf(ref.current) : null;
  }

  useLayoutEffect(() => {
    const bar = ref.current;
    const start = from.current;
    from.current = null;
    if (!bar || !start) return;
    for (const a of running.current) a.cancel();
    running.current = [];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // On the way back the tools hang on to the switch, see `.leaving` in styles.ts.
    bar.style.setProperty('--half-switch', `${(bar.querySelector<HTMLElement>('.mode-switch')?.offsetWidth ?? 0) / 2}px`);
    const end = shapeOf(bar);
    const timing = { duration: open ? OPEN_MS : CLOSE_MS, easing: EASING };
    const slide = `translateX(${start.offset - end.offset}px)`;
    const sides = [...bar.querySelectorAll<HTMLElement>('.side')];
    // The tools keep their own size while the surface around them is still narrow.
    const widths = sides.map((el) => `${el.getBoundingClientRect().width}px`);
    running.current = [
      bar.animate(
        [
          { width: `${start.width}px`, borderRadius: start.radius, overflow: 'hidden' },
          { width: `${end.width}px`, borderRadius: end.radius, overflow: 'hidden' },
        ],
        timing,
      ),
      ...[...bar.querySelectorAll('.mode-switch')].map((el) => el.animate([{ transform: slide }, { transform: 'none' }], timing)),
      ...sides.map((el, i) =>
        el.animate(
          [
            { transform: slide, opacity: open ? 0 : 1, width: widths[i]!, flexShrink: 0 },
            { transform: 'none', opacity: open ? 1 : 0, width: widths[i]!, flexShrink: 0 },
          ],
          timing,
        ),
      ),
    ];
  }, [open]);

  useEffect(() => {
    if (open) return setTools(true);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // A little early: better than a frame of the tools at full strength after the fade.
    const timer = setTimeout(() => setTools(false), still ? 0 : CLOSE_MS - 20);
    return () => clearTimeout(timer);
  }, [open]);

  return open || tools;
}
