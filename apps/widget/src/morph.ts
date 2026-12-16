import { useLayoutEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import { CLOSE_MS, EASING, OPEN_MS, reducedMotion, useLinger } from './motion';

type Shape = { width: string; height: string; bottom: string; borderRadius: string };

function shapeOf(bar: HTMLElement): Shape {
  const { width, height } = bar.getBoundingClientRect();
  const style = getComputedStyle(bar);
  return { width: `${width}px`, height: `${height}px`, bottom: style.bottom, borderRadius: style.borderTopLeftRadius };
}

/**
 * Grows the floating pill into the bar along the bottom edge and back. Both are centred on
 * the switch, so it stays where it is while the surface opens to the sides and the tools
 * fade. A press in the middle of it turns around from where things are. Returns whether the
 * tools are to be rendered: they stay for the way back.
 */
export function useMorph(ref: RefObject<HTMLElement | null>, open: boolean): boolean {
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
    if (reducedMotion()) return;
    const timing = { duration: open ? OPEN_MS : CLOSE_MS, easing: EASING };
    const clip = { overflow: 'hidden' };
    running.current = [
      bar.animate([{ ...start, ...clip }, { ...shapeOf(bar), ...clip }], timing),
      ...[...bar.querySelectorAll('.side')].map((el) =>
        el.animate(open ? [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], timing),
      ),
    ];
  }, [open]);

  return useLinger(open);
}
