// Makes room for the bar and the sidebar next to the page, so they never lie over it. The
// page keeps its own window and scrolling: it is made narrower and looks as it would in a
// window of that width. Its media queries and vw units are adjusted (narrow.ts), and what is
// laid out by the window itself (fixed elements, 100vh boxes) is placed anew one by one.
// Everything is put back when the room is no longer needed.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { CLOSE_MS, EASING, OPEN_MS, reducedMotion } from './motion';
import { NarrowSheets, narrowUnits } from './narrow';

type Room = { left: number; bottom: number };
type Styled = HTMLElement | SVGElement;
type Saved = Map<string, [value: string, priority: string]>;

const RESCAN_MS = 400;
const NONE: Room = { left: 0, bottom: 0 };
const same = (a: number, b: number) => Math.abs(a - b) < 0.6;
const px = (v: string) => parseFloat(v) || 0;

/** The value as the page wrote it, with its percentages. Null in browsers that only tell pixels. */
function written(el: Element, name: string): string | null {
  const map = (el as Element & { computedStyleMap?: () => { get(name: string): unknown } }).computedStyleMap?.();
  return map ? String(map.get(name) ?? '') : null;
}

/** Runs without the page's CSS transitions, so that what is measured is the final layout. */
function withoutTransitions(run: () => void) {
  let sheet: CSSStyleSheet;
  try {
    sheet = new CSSStyleSheet();
    sheet.replaceSync('*,*::before,*::after{transition:none !important}');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  } catch {
    return run();
  }
  run();
  document.documentElement.getBoundingClientRect();
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
}

/** True when a fixed element is placed by an ancestor, as inside anything with a transform. */
function held(el: Element): boolean {
  for (let up = el.parentElement; up; up = up.parentElement) {
    const s = getComputedStyle(up);
    if ([s.transform, s.translate, s.rotate, s.scale, s.perspective, s.filter, s.backdropFilter].some((v) => v && v !== 'none')) return true;
    if (/transform|perspective|filter/.test(s.willChange) || /paint|layout|strict|content/.test(s.contain)) return true;
  }
  return false;
}

class Dock {
  private room = NONE;
  private saved = new Map<Styled, Saved>();
  private running: Animation[] = [];
  private sheets = new NarrowSheets();
  /** Elements placed by the window that have their place in the narrower page. */
  private boxes = new Set<Styled>();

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
      return { left: s.left, width: s.width };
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
      withoutTransitions(() => this.scan());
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
            { left: start.left, width: start.width, maxWidth: start.width },
            { left: end.left, width: end.width, maxWidth: end.width },
          ],
          timing,
        ),
      );
    }
    slide.onfinish = settled;
  }

  clear() {
    withoutTransitions(() => {
      this.sheets.restore();
      for (const el of [...this.saved.keys()]) this.still(el, () => this.restore(el));
    });
    this.boxes.clear();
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
      if (position === 'fixed') return !held(el);
      if (position !== 'absolute' || !loose) return false;
      const parent = (el as HTMLElement).offsetParent;
      return parent === document.body || parent === null;
    });
  }

  /** Percentages of the window become the same part of the page, counted from its left edge. */
  private narrowBox(el: Styled, left: number, ratio: number): boolean {
    const at = written(el, 'left');
    if (at === null) return false;
    const part = (v: string) => v.replace(/(\d*\.?\d+)%/g, (_, n: string) => `${+(Number(n) * ratio).toFixed(5)}%`);
    const starts = same(el.getBoundingClientRect().left, left);
    this.still(el, () => {
      let wide = false;
      for (const name of ['width', 'min-width', 'max-width', 'right', 'margin-left', 'margin-right', 'padding-left', 'padding-right']) {
        const was = written(el, name) ?? '';
        if (!was.includes('%')) continue;
        this.set(el, name, part(was));
        wide = true;
      }
      if (at !== 'auto') this.set(el, 'left', `calc(${part(at)} + ${left}px)`);
      // Said aloud, so that it glides together with the page.
      else if (wide && starts) this.set(el, 'left', `${left}px`);
    });
    return true;
  }

  /** Finds what still reaches under the bar or the sidebar. Runs again when the page changes. */
  scan() {
    const { left, bottom } = this.room;
    if (!left && !bottom) return;
    const width = document.documentElement.clientWidth;
    const full = window.innerHeight;
    const height = full - bottom;
    if (left) this.sheets.apply(left);

    for (const [el, props] of [...this.saved]) {
      if (!el.isConnected) {
        this.saved.delete(el);
        this.boxes.delete(el);
      } else if ((this.boxes.has(el) || props.has('left') || props.has('bottom')) && !/^(fixed|absolute)$/.test(getComputedStyle(el).position)) {
        this.still(el, () => this.restore(el));
        this.boxes.delete(el);
      }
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
    if (left) {
      for (const el of all) {
        if (!/v[wi]\b/i.test(el.style.cssText)) continue;
        for (const name of Array.from(el.style)) {
          const was = el.style.getPropertyValue(name);
          const next = narrowUnits(was, 1 - left / window.innerWidth);
          if (next !== was && !this.saved.get(el)?.has(name)) this.still(el, () => this.set(el, name, next));
        }
      }
    }
    // 100vw in a stylesheet that cannot be changed: <html> is narrower already, so what still
    // has the window's width asked for it.
    if (left && this.sheets.unreadable) {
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
      if (left && !this.boxes.has(el) && this.narrowBox(el, left, (width - left) / width)) this.boxes.add(el);
      if (style.display === 'none') continue;
      const r = el.getBoundingClientRect();
      // Parked outside the window, like a closed drawer.
      if (r.width === 0 || r.height === 0 || r.right <= 1 || r.left >= width || r.top >= full || (style.position === 'fixed' && r.bottom <= 1)) continue;
      if (left && !this.boxes.has(el) && r.left >= left - 1 && r.right > width + 1) {
        // No place of its own: it starts where the page does, but is as wide as the window.
        this.still(el, () => this.set(el, 'max-width', `${width - r.left}px`));
      } else if (left && !this.boxes.has(el) && r.left < left - 1 && !done?.has('left')) {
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

  // From the same moment on: what the page adds before the next paint counts too.
  useLayoutEffect(() => {
    if (!left && !bottom) return;
    const own = dock.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        own.scan();
        observer.takeRecords(); // its own changes
      }, RESCAN_MS);
    };
    const observer = new MutationObserver(later);
    // A stylesheet has its rules only once it has loaded.
    const onLoad = (e: Event) => e.target instanceof HTMLLinkElement && later();
    document.addEventListener('load', onLoad, true);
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
      document.removeEventListener('load', onLoad, true);
      window.removeEventListener('resize', onResize);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [left, bottom]);

  useEffect(() => () => dock.current?.clear(), []);
}
