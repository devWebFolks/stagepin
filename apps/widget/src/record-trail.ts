// Part of review-record.js. Follows the person over the site while they record: a page change
// would end the recording, so the next page opens in a frame over this one, and what they
// open, click and point at is noted with its time for whoever reads the transcript later.
import { captureAnchor, type Anchor } from '@stagepin/shared/anchor';
import { pagePathOf } from '@stagepin/shared/page';
import { MAX_MOMENTS, type Moment } from '@stagepin/shared/recordings';
import { RECORDING_FRAME } from './frame';
import { fetchPage, writePage } from './written-frame';

/** A pointer that stays this long is pointing at something. */
const REST_MS = 700;
const REST_PX = 8;
/** Marks our entries in the browser's history. */
const STEP = 'stagepinStep';

type Win = Window & typeof globalThis;
type NavigateEvent = Event & {
  hashChange: boolean;
  downloadRequest: string | null;
  formData: FormData | null;
  navigationType: string;
  userInitiated: boolean;
  destination: { url: string; sameDocument: boolean };
};

const pathOf = (win: Window) => pagePathOf(win.location.pathname);

export class Trail {
  readonly moments: Moment[] = [];
  readonly pageUrl = location.origin + location.pathname + location.search;
  private readonly startPath = pathOf(window);
  private frame: HTMLIFrameElement | null = null;
  /** This site forbids frames, so its pages are written into them by hand. */
  private byHand = false;
  /** Pages written by hand, for the browser's Back button, and the one on screen. The first is the page underneath. */
  private readonly visited: string[] = [location.href];
  private step = 0;
  /** Grows with each page asked for: only the last one is shown. */
  private asked = 0;
  private seen: Document | null = null;
  private path = '';
  /** Where the pointer has been standing. */
  private rest: { el: Element; x: number; y: number; at: number; since: number; anchor: Anchor | null } | null = null;
  private best: { anchor: Anchor; ms: number };
  private stops = new AbortController();
  private watch: ReturnType<typeof setInterval>;

  /**
   * box: where the frame goes. clock: seconds in the video, or null while paused.
   * onBlocked: the page cannot be shown here, so the recording has to end.
   * onAway: a link to another site has opened in a new tab.
   */
  constructor(
    private readonly host: Element,
    private readonly box: HTMLElement,
    private readonly clock: () => number | null,
    private readonly onBlocked: () => void,
    private readonly onAway: () => void,
  ) {
    // The place of the pin when they point at nothing: the middle of what was on screen.
    const x = innerWidth / 2;
    const y = innerHeight / 2;
    const middle = document.elementsFromPoint(x, y).find((el) => el !== host) ?? document.body;
    this.best = { anchor: captureAnchor(middle, { clientX: x, clientY: y }), ms: 0 };
    const { signal } = this.stops;
    if (window.navigation) window.navigation.addEventListener('navigate', this.onNavigate as (e: Event) => void, { signal });
    else window.addEventListener('click', this.onLink, { signal });
    window.addEventListener('keydown', this.onKey, { signal, capture: true });
    window.addEventListener('popstate', this.onBack, { capture: true });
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
    this.asked++;
    this.frame?.remove();
    this.frame = null;
    // The steps made for the Back button go as well; the page itself does not hear of them.
    const { step } = this;
    if (step > 0) history.go(-step);
    this.step = 0;
    setTimeout(() => window.removeEventListener('popstate', this.onBack, { capture: true }), step > 0 ? 500 : 0);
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
      if (this.frame) {
        // A link out of the frame would close the page that records.
        doc.addEventListener('click', this.stayInside, options);
        doc.addEventListener('keydown', this.onKey, { signal: this.stops.signal, capture: true });
        this.win.navigation?.addEventListener('navigate', this.onNavigate as (e: Event) => void, { signal: this.stops.signal });
      }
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
    if (e.defaultPrevented || !e.cancelable || e.hashChange || e.downloadRequest !== null || e.formData) return;
    const inside = e.target !== window.navigation;
    if (e.navigationType === 'reload') {
      if (inside && !this.byHand) return;
      e.preventDefault();
      return this.reload();
    }
    const to = new URL(e.destination.url);
    // In a written page a link to itself counts as a step within it.
    if (e.destination.sameDocument) return;
    if (to.origin !== location.origin) {
      // Another site cannot be recorded from here, but it need not end the recording.
      if (!e.userInitiated || !/^https?:$/.test(to.protocol)) return;
      e.preventDefault();
      window.open(to.href, '_blank', 'noopener');
      return this.onAway();
    }
    if (inside && !this.byHand) return;
    e.preventDefault();
    // The page in the frame wants the whole window: it does not work in one.
    if (!inside && this.frame) this.blocked();
    else this.open(to.href);
  };

  /** Reloading the tab would end the recording: only the page is loaded again. */
  private onKey = (e: KeyboardEvent) => {
    if (e.key !== 'F5' && !(e.key.toLowerCase() === 'r' && (e.metaKey || e.ctrlKey) && !e.altKey)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) this.reload();
  };

  private reload() {
    if (!this.frame) this.open(location.href);
    else if (this.byHand) void this.show(this.win.location.href);
    else this.win.location.reload();
  }

  /** Back and Forward among the pages written by hand, which the browser knows nothing of. */
  private onBack = (e: PopStateEvent) => {
    if (!this.byHand) return;
    e.stopImmediatePropagation();
    const step = Number((e.state as Record<string, unknown> | null)?.[STEP] ?? 0);
    if (step === this.step) return;
    this.step = step;
    if (step > 0) return void this.show(this.visited[step]!);
    this.leave();
    this.asked++;
    this.frame?.remove();
    this.frame = null;
  };

  /** For browsers without the Navigation API. The page's own handlers have had their say by now. */
  private onLink = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element | null)?.closest?.('a');
    if (!link?.href || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const to = new URL(link.href);
    if (to.origin !== location.origin || to.href.split('#')[0] === location.href.split('#')[0]) return;
    e.preventDefault();
    if (this.frame) this.blocked();
    else this.open(to.href);
  };

  private open(url: string) {
    this.leave();
    if (this.byHand) {
      // Unpatched: the page's router must not take it for a step of its own.
      History.prototype.pushState.call(history, { [STEP]: ++this.step }, '');
      this.visited.splice(this.step, Infinity, url);
      return void this.show(url);
    }
    const frame = this.newFrame();
    frame.addEventListener('load', () => {
      if (this.frame !== frame) return;
      if (this.reachable(frame)) return this.look();
      if (!window.navigation || this.byHand) return this.blocked();
      this.byHand = true;
      frame.remove();
      this.frame = null;
      this.open(url);
    });
    frame.src = url;
    this.frame = frame;
    this.box.append(frame);
    frame.focus();
  }

  /** Not another site, nor a page that must not be in a frame. */
  private reachable(frame: HTMLIFrameElement): boolean {
    try {
      return !!frame.contentDocument && frame.contentDocument.URL !== 'about:blank';
    } catch {
      return false;
    }
  }

  private newFrame() {
    const frame = document.createElement('iframe');
    frame.name = RECORDING_FRAME;
    frame.className = 'rec-page';
    frame.title = 'The page you are recording';
    return frame;
  }

  /** The page on screen stays until the next one is there. */
  private async show(url: string) {
    const turn = ++this.asked;
    const page = await fetchPage(url);
    if (turn !== this.asked || this.stops.signal.aborted) return;
    if (!page) return this.blocked();
    this.leave();
    const frame = this.newFrame();
    const before = this.frame;
    await writePage(frame, this.box, page);
    before?.remove();
    if (turn !== this.asked) return frame.remove();
    this.byHand = true;
    this.frame = frame;
    this.look();
    // A form that was sent leads to a page of the server's own, which this site keeps out of frames.
    frame.addEventListener('load', () => this.frame === frame && !this.reachable(frame) && this.blocked());
    frame.focus();
  }

  private blocked() {
    this.close();
    this.onBlocked();
  }
}
