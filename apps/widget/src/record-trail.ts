// Part of review-record.js. Follows the person over the site while they record: a page change
// would end the recording, so the next page opens in a frame over this one, and what they
// open, click and point at is noted with its time for whoever reads the transcript later.
import { captureAnchor, type Anchor } from '@stagepin/shared/anchor';
import { pagePathOf } from '@stagepin/shared/page';
import { MAX_MOMENTS, type Moment } from '@stagepin/shared/recordings';
import { RECORDING_FRAME } from './frame';

/** A pointer that stays this long is pointing at something. */
const REST_MS = 700;
const REST_PX = 8;

type Win = Window & typeof globalThis;
type NavigateEvent = Event & {
  hashChange: boolean;
  downloadRequest: string | null;
  formData: FormData | null;
  navigationType: string;
  destination: { url: string; sameDocument: boolean };
};

const pathOf = (win: Window) => pagePathOf(win.location.pathname);

export class Trail {
  readonly moments: Moment[] = [];
  readonly pageUrl = location.origin + location.pathname + location.search;
  private readonly startPath = pathOf(window);
  private frame: HTMLIFrameElement | null = null;
  private seen: Document | null = null;
  private path = '';
  /** Where the pointer has been standing. */
  private rest: { el: Element; x: number; y: number; at: number; since: number; anchor: Anchor | null } | null = null;
  private best: { anchor: Anchor; ms: number };
  private stops = new AbortController();
  private watch: ReturnType<typeof setInterval>;

  /**
   * box: where the frame goes. clock: seconds in the video, or null while paused.
   * onBlocked: this site does not open in a frame, so the recording has to end here.
   */
  constructor(
    private readonly host: Element,
    private readonly box: HTMLElement,
    private readonly clock: () => number | null,
    private readonly onBlocked: () => void,
  ) {
    // The place of the pin when they point at nothing: the middle of what was on screen.
    const x = innerWidth / 2;
    const y = innerHeight / 2;
    const middle = document.elementsFromPoint(x, y).find((el) => el !== host) ?? document.body;
    this.best = { anchor: captureAnchor(middle, { clientX: x, clientY: y }), ms: 0 };
    const { signal } = this.stops;
    if (window.navigation) window.navigation.addEventListener('navigate', this.onNavigate as (e: Event) => void, { signal });
    else window.addEventListener('click', this.onLink, { signal });
    this.watch = setInterval(this.look, 200);
    this.look();
  }

  /** The spot on the first page they pointed at the longest. */
  get anchor(): Anchor {
    this.leave();
    return this.best.anchor;
  }

  /** The recording is over. The page in the frame stays until `close`. */
  stop() {
    this.leave();
    clearInterval(this.watch);
    this.stops.abort();
  }

  /** Back to the page where it began. */
  close() {
    this.frame?.remove();
    this.frame = null;
  }

  private get win(): Win {
    return (this.frame?.contentWindow as Win | null) ?? window;
  }

  private note(moment: Omit<Moment, 'at' | 'path'>, at = this.clock()) {
    if (at === null || this.moments.length >= MAX_MOMENTS) return;
    this.moments.push({ at: Math.round(at * 10) / 10, path: this.path, ...moment });
  }

  /** A few times a second: is it another page, and is the pointer standing still? */
  private look = () => {
    let doc: Document | null = null;
    try {
      doc = this.win.document;
    } catch {
      // The frame has gone to another site, or shows the browser's own error page.
    }
    if (!doc || doc.URL === 'about:blank') return;
    const path = pathOf(doc.defaultView ?? window);
    // Changed during a pause: noted once the recording goes on.
    if (path !== this.path && this.clock() !== null) {
      this.leave();
      this.path = path;
      this.note({ kind: 'page' });
    }
    if (doc !== this.seen && doc.documentElement) {
      this.seen = doc;
      const options = { signal: this.stops.signal, capture: true, passive: true };
      doc.addEventListener('pointermove', this.onMove, options);
      doc.addEventListener('click', this.onClick, options);
      // A link out of the frame would close the page that records.
      if (this.frame) doc.addEventListener('click', this.stayInside, options);
    }
    const { rest } = this;
    if (rest && !rest.anchor && rest.el.isConnected && Date.now() - rest.since >= REST_MS) {
      rest.anchor = captureAnchor(rest.el, { clientX: rest.x, clientY: rest.y });
      this.note({ kind: 'point', ...this.about(rest.anchor) }, rest.at);
    }
  };

  private about = ({ tag, text, selector }: Anchor) => ({ tag, ...(text ? { text } : {}), selector });

  /** The pointer has moved on. */
  private leave() {
    const { rest } = this;
    this.rest = null;
    if (!rest?.anchor || this.frame || this.path !== this.startPath) return;
    const ms = Date.now() - rest.since;
    if (ms > this.best.ms) this.best = { anchor: rest.anchor, ms };
  }

  /** The element under the pointer, unless it is ours or the page as a whole. */
  private target(e: Event): Element | null {
    const el = e.target as Element | null;
    return !el || el === this.host || el.nodeType !== 1 || el.matches('html, body') ? null : el;
  }

  private onMove = (e: PointerEvent) => {
    const { rest } = this;
    if (rest && Math.hypot(e.clientX - rest.x, e.clientY - rest.y) < REST_PX) return;
    this.leave();
    const el = this.target(e);
    const at = this.clock();
    if (el && at !== null) this.rest = { el, x: e.clientX, y: e.clientY, at, since: Date.now(), anchor: null };
  };

  private onClick = (e: MouseEvent) => {
    const el = this.target(e);
    if (el) this.note({ kind: 'click', ...this.about(captureAnchor(el, e)) });
  };

  private stayInside = (e: Event) => {
    const link = (e.target as Element | null)?.closest?.('a[target]');
    if (link && /^_(top|parent)$/i.test(link.getAttribute('target') ?? '')) link.setAttribute('target', '_self');
  };

  private onNavigate = (e: NavigateEvent) => {
    if (e.defaultPrevented || !e.cancelable || e.hashChange || e.destination.sameDocument || e.downloadRequest !== null || e.formData || e.navigationType === 'reload') return;
    if (new URL(e.destination.url).origin !== location.origin) return;
    e.preventDefault();
    this.open(e.destination.url);
  };

  /** For browsers without the Navigation API. The page's own handlers have had their say by now. */
  private onLink = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element | null)?.closest?.('a');
    if (!link?.href || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const to = new URL(link.href);
    if (to.origin !== location.origin || to.href.split('#')[0] === location.href.split('#')[0]) return;
    e.preventDefault();
    this.open(to.href);
  };

  private open(url: string) {
    // The page in the frame wants the whole window: it does not work in one.
    if (this.frame) return this.blocked();
    this.leave();
    const frame = document.createElement('iframe');
    frame.name = RECORDING_FRAME;
    frame.className = 'rec-page';
    frame.title = 'The page you are recording';
    frame.addEventListener('load', () => {
      let shown = false;
      try {
        shown = !!frame.contentDocument && frame.contentDocument.URL !== 'about:blank';
      } catch {
        // Another site.
      }
      if (this.frame !== frame) return;
      if (shown) this.look();
      else this.blocked();
    });
    frame.src = url;
    this.frame = frame;
    this.box.append(frame);
    frame.focus();
  }

  private blocked() {
    this.close();
    this.onBlocked();
  }
}
