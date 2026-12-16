// Makes room for the bar and the sidebar next to the page, so they never lie over it. The
// page keeps its own window and scrolling: it is made narrower, and what is laid out by the
// window itself (fixed elements, 100vh and 100vw boxes) is moved out of the way one by one.
// Every inline style is put back when the room is no longer needed.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { CLOSE_MS, EASING, OPEN_MS, reducedMotion } from './motion';

type Room = { left: number; bottom: number };
type Styled = HTMLElement | SVGElement;
type Saved = Map<string, [value: string, priority: string]>;

const RESCAN_MS = 400;
const NONE: Room = { left: 0, bottom: 0 };
const same = (a: number, b: number) => Math.abs(a - b) < 0.6;
const px = (v: string) => parseFloat(v) || 0;

class Dock {
  private room = NONE;
  private saved = new Map<Styled, Saved>();
  private running: Animation[] = [];

  constructor(private readonly host: Element) {}

  /** Changes an inline style and remembers what the page had there. */
  private set(el: Styled, name: string, value: string) {
    let saved = this.saved.get(el);
    if (!saved) this.saved.set(el, (saved = new Map()));
    if (!saved.has(name)) saved.set(name, [el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]);
    const style = getComputedStyle(el);
    const before = style.getPropertyValue(name);
    el.style.setProperty(name, value);
    // A rule of the page with !important wins over a plain inline style. Left plain
    // otherwise, as only then the change can be animated.
    if (style.getPropertyValue(name) === before && before !== value) el.style.setProperty(name, value, 'important');
  }

  private unset(el: Styled, name: string) {
    const was = this.saved.get(el)?.get(name);
    if (!was) return;
    el.style.setProperty(name, was[0], was[1]);
    this.saved.get(el)!.delete(name);
  }

  private restore(el: Styled) {
    for (const name of [...(this.saved.get(el)?.keys() ?? [])]) this.unset(el, name);
    this.saved.delete(el);
  }

  /** Runs a measurement or a change without the page's own CSS transitions in between. */
  private still(el: Styled, run: () => void) {
    const was = [el.style.getPropertyValue('transition'), el.style.getPropertyPriority('transition')] as const;
    el.style.setProperty('transition', 'none', 'important');
    run();
    el.getBoundingClientRect();
    el.style.setProperty('transition', was[0], was[1]);
    if (!el.getAttribute('style')) el.removeAttribute('style');
  }

  apply(next: Room, animate: boolean) {
    const from = this.room;
    if (from.left === next.left && from.bottom === next.bottom) return;
    const moving = animate && from.left !== next.left && !reducedMotion();
    const shape = (el: Styled) => {
      const s = getComputedStyle(el);
      return { left: s.left, width: `${el.getBoundingClientRect().width}px` };
    };
    // Fixed elements glide with the page; the rest of it follows <html> by itself.
    const before = new Map<Styled, ReturnType<typeof shape>>();
    const note = () => {
      for (const [el, props] of this.saved) if (props.has('left')) before.set(el, shape(el));
    };
    if (moving) note();
    for (const a of this.running) a.cancel();
    this.running = [];
    this.clear();
    const root = document.documentElement;
    const natural = new Map<Styled, ReturnType<typeof shape>>();
    if (moving && next.left) for (const el of this.windowBoxes()) natural.set(el, shape(el));
    this.room = next;
    if (next.left || next.bottom) {
      if (next.left) {
        this.set(root, 'margin-left', `${next.left}px`);
        this.set(root, 'max-width', `calc(100% - ${next.left}px)`);
      }
      if (next.bottom) this.set(document.body, 'padding-bottom', `${px(getComputedStyle(document.body).paddingBottom) + next.bottom}px`);
      this.scan();
    }
    // Sliders and scroll effects measure the page again, as after a real resize.
    const settled = () => window.dispatchEvent(new Event('resize'));
    if (!moving) return settled();

    const timing = { duration: next.left > from.left ? OPEN_MS : CLOSE_MS, easing: EASING };
    const frame = (left: number) => ({ marginLeft: `${left}px`, maxWidth: `calc(100% - ${left}px)` });
    const slide = root.animate([frame(from.left), frame(next.left)], timing);
    this.running.push(slide);
    const gliding = new Set([...before.keys(), ...[...this.saved].filter(([, p]) => p.has('left')).map(([el]) => el)]);
    for (const el of gliding) {
      const start = before.get(el) ?? natural.get(el);
      if (!start || !el.isConnected) continue;
      const end = shape(el);
      this.running.push(
        el.animate(
          [
            { left: start.left, maxWidth: start.width },
            { left: end.left, maxWidth: end.width },
          ],
          timing,
        ),
      );
    }
    slide.onfinish = settled;
  }

  clear() {
    for (const el of [...this.saved.keys()]) this.still(el, () => this.restore(el));
    this.room = NONE;
  }

  /** Every element of the page itself that can be styled. */
  private elements(): Styled[] {
    return [document.documentElement, document.body, ...Array.from(document.body.querySelectorAll<Styled>('*'))].filter(
      (el) => el.style && el !== this.host && !/^(script|style|template|br|option)$/i.test(el.localName) && !(el instanceof SVGElement && el.ownerSVGElement),
    );
  }

  /** Elements placed by the window, not by the page around them. */
  private windowBoxes(): Styled[] {
    const root = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    const loose = [root, body].every((s) => s.position === 'static' && s.transform === 'none');
    return this.elements().filter((el) => {
      const position = getComputedStyle(el).position;
      if (position === 'fixed') return true;
      if (position !== 'absolute' || !loose) return false;
      const parent = (el as HTMLElement).offsetParent;
      return parent === document.body || parent === null;
    });
  }

  /** Finds what still reaches under the bar or the sidebar. Runs again when the page changes. */
  scan() {
    const { left, bottom } = this.room;
    if (!left && !bottom) return;
    const width = document.documentElement.clientWidth;
    const full = window.innerHeight;
    const height = full - bottom;

    for (const [el, props] of [...this.saved]) {
      if (!el.isConnected) this.saved.delete(el);
      else if ((props.has('left') || props.has('bottom')) && !/^(fixed|absolute)$/.test(getComputedStyle(el).position)) this.still(el, () => this.restore(el));
    }
    const all = this.elements();

    // 100vh: the same, without the bar. Innermost first, so that a box which is only as tall
    // as its content is left alone and follows it.
    if (bottom) {
      for (const el of [...all].reverse()) {
        const style = getComputedStyle(el);
        const min = same(px(style.minHeight), full);
        if (!min && !same(px(style.height), full)) continue;
        this.still(el, () => {
          if (min) this.set(el, 'min-height', `${height}px`);
          if (!same(px(style.height), full)) return;
          this.set(el, 'height', 'auto');
          if (same(px(style.height), full)) this.unset(el, 'height');
          else this.set(el, 'height', `${height}px`);
        });
      }
    }
    // 100vw: <html> is narrower already, so what still has the window's width asked for it.
    if (left) {
      for (const el of all) {
        const style = getComputedStyle(el);
        if (/^(fixed|absolute)$/.test(style.position)) continue;
        const wide = (v: string) => same(px(v), width) || same(px(v), window.innerWidth);
        if (!wide(style.width) && !wide(style.minWidth)) continue;
        this.still(el, () => {
          if (wide(style.minWidth)) this.set(el, 'min-width', `${width - left}px`);
          this.set(el, 'max-width', `${width - left}px`);
          const off = left - el.getBoundingClientRect().left;
          if (off > 1 && off < left) this.set(el, 'margin-left', `${px(style.marginLeft) + off}px`);
        });
      }
    }

    for (const el of this.windowBoxes()) {
      const done = this.saved.get(el);
      const style = getComputedStyle(el);
      if (style.display === 'none') continue;
      const r = el.getBoundingClientRect();
      // Parked outside the window, like a closed drawer.
      if (r.width === 0 || r.height === 0 || r.right <= 1 || r.left >= width || r.top >= full || (style.position === 'fixed' && r.bottom <= 1)) continue;
      if (left && r.left < left - 1 && !done?.has('left')) {
        this.still(el, () => {
          const at = px(style.left);
          const fits = () => {
            const now = el.getBoundingClientRect();
            return now.left >= left - 1 && now.right <= Math.max(width, r.right) + 1;
          };
          this.set(el, 'left', `${at + left}px`);
          if (fits()) return;
          // Centred in the window: centred in what is left of it.
          this.set(el, 'left', `${at + left / 2}px`);
          if (fits()) return;
          this.set(el, 'left', `${at + left}px`);
          this.set(el, 'max-width', `${width - left - Math.max(0, r.left)}px`);
        });
      }
      if (bottom && style.position === 'fixed' && r.bottom > height + 1 && r.bottom <= full + 1 && !done?.has('bottom')) {
        this.still(el, () => {
          this.set(el, 'bottom', `${px(style.bottom) + bottom}px`);
          if (el.getBoundingClientRect().bottom > height + 1) this.unset(el, 'bottom');
        });
      }
    }
  }
}

/** Keeps the page beside the sidebar (`left`) and above the bar (`bottom`). */
export function useDock(host: Element, left: number, bottom: number) {
  const dock = useRef<Dock | null>(null);
  dock.current ??= new Dock(host);
  const first = useRef(true);

  useLayoutEffect(() => {
    dock.current!.apply({ left, bottom }, !first.current);
    first.current = false;
  }, [left, bottom]);

  useEffect(() => {
    if (!left && !bottom) return;
    const own = dock.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver(() => {
      timer ??= setTimeout(() => {
        timer = undefined;
        own.scan();
        observer.takeRecords(); // its own changes
      }, RESCAN_MS);
    });
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
    let size = `${window.innerWidth}x${window.innerHeight}`;
    const onResize = () => {
      const now = `${window.innerWidth}x${window.innerHeight}`;
      if (now === size) return; // the event sent by the dock itself
      size = now;
      own.clear();
      own.apply({ left, bottom }, false);
    };
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [left, bottom]);

  useEffect(() => () => dock.current?.clear(), []);
}
