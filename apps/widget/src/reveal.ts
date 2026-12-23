// Part of review-capture.js. Brings a commented spot into view. Scrolling to the element is enough on a plain page, but
// a sticky or pinned element is on screen all the time while other sections cover it, and a
// panel that moves sideways with the scroll is only seen at one point of it.
import { isClipped } from './cover';

type Spot = () => { x: number; y: number };
type Reveal = (el: Element, spot: Spot, seen: () => boolean, scroll?: number) => Promise<void>;

let run = 0;

/** Resolves when the page has stopped scrolling. */
function settled(): Promise<void> {
  return new Promise((resolve) => {
    const until = performance.now() + 2000;
    let last = NaN;
    let same = 0;
    const look = () => {
      same = window.scrollY === last ? same + 1 : 0;
      last = window.scrollY;
      if (same > 8 || performance.now() > until) resolve();
      else requestAnimationFrame(look);
    };
    look();
  });
}

/** Where the page is scrolled when a sticky element is still in its own place. */
function ownPlace(sticky: HTMLElement): number {
  const { style } = sticky;
  const was = [style.getPropertyValue('position'), style.getPropertyPriority('position')] as const;
  style.setProperty('position', 'static', 'important');
  const { top } = sticky.getBoundingClientRect();
  style.setProperty('position', ...was);
  return top + window.scrollY;
}

/**
 * spot: where the pin goes now. seen: nothing covers it.
 * scroll: how far the page was scrolled when the comment was left, if it was laid out like now.
 */
export const reveal: Reveal = async (el, spot, seen, scroll) => {
  const id = ++run;
  const stop = () => void (run = id + 1);
  const inView = () => {
    const { x, y } = spot();
    return x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight && seen();
  };
  let held: Element | null = el;
  while (held && !/sticky|fixed/.test(getComputedStyle(held).position)) held = held.parentElement;
  const { x, y } = spot();
  const middle = window.scrollY + y - window.innerHeight / 2;
  const places: (number | undefined)[] = [scroll];
  if (held) {
    if (inView()) return;
    if (held instanceof HTMLElement && getComputedStyle(held).position === 'sticky') places.push(ownPlace(held));
    // Pinned by a script: the space kept for it stays in the flow.
    else if (held.parentElement) places.push(window.scrollY + held.parentElement.getBoundingClientRect().top);
  } else if (isClipped(el, x, y, /hidden|clip/)) places.push(middle);
  else {
    // Not for the cases above: it would also scroll boxes that only a script should move.
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    places.unshift(undefined);
  }
  window.addEventListener('wheel', stop, { once: true, passive: true });
  window.addEventListener('touchmove', stop, { once: true, passive: true });
  for (const [i, top] of places.entries()) {
    if (top !== undefined) window.scrollTo({ top, behavior: 'smooth' });
    else if (i || held) continue;
    await settled();
    // Someone scrolls on their own, or went to another comment.
    if (run !== id || inView()) break;
  }
  window.removeEventListener('wheel', stop);
  window.removeEventListener('touchmove', stop);
};
