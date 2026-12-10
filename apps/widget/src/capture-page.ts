// Separate bundle (review-capture.js), loaded only when a reviewer turns on the
// automatic screenshot. Renders the visible part of the page to PNG from the DOM, so
// there is no browser prompt and it works on mobile too.
import { createContext, destroyContext, domToCanvas } from 'modern-screenshot';
import { MAX_EDGE } from './image';

export type CapturePin = { x: number; y: number; label: string; resolved?: boolean };

/**
 * mark: viewport rect of the commented element, outlined on the image.
 * pins: numbered comment pins (viewport coordinates) drawn the way the widget shows them.
 */
export type CaptureViewport = (exclude: Element, mark?: DOMRect | null, pins?: CapturePin[]) => Promise<Blob>;

const MARK_COLOR = '#4f46e5';

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const IMAGE_URL = /\.(png|jpe?g|webp|gif|svg|avif)(?:[?#]|$)/i;

function absolute(url: string): string {
  try {
    return new URL(url, location.href).href;
  } catch {
    return url;
  }
}

/**
 * Image URLs used by elements on screen (plus a margin). The renderer would otherwise
 * download and inline every image on the page, which takes seconds on a long page.
 */
function onScreenImages(height: number): Set<string> {
  const on = new Set<string>();
  const margin = 200;
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    const r = el.getBoundingClientRect();
    if (r.bottom < -margin || r.top > height + margin || (r.width === 0 && r.height === 0)) continue;
    if (el instanceof HTMLImageElement) {
      for (const url of [el.currentSrc, el.src]) if (url) on.add(absolute(url));
      for (const part of el.srcset.split(',')) {
        const url = part.trim().split(/\s+/)[0];
        if (url) on.add(absolute(url));
      }
    }
    const bg = getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none') for (const m of bg.matchAll(/url\(["']?([^"')]+)["']?\)/g)) on.add(absolute(m[1]!));
  }
  return on;
}

const captureViewport: CaptureViewport = async (exclude, mark, pins = []) => {
  const root = document.documentElement;
  const width = root.clientWidth || window.innerWidth;
  const height = window.innerHeight;
  const onScreen = onScreenImages(height);
  const scale = Math.min(window.devicePixelRatio || 1, 2, MAX_EDGE / Math.max(width, height));
  const bg = getComputedStyle(document.body).backgroundColor;
  const rootBg = getComputedStyle(root).backgroundColor;
  const transparent = (c: string) => c === 'transparent' || c === 'rgba(0, 0, 0, 0)';
  // The library first waits for every <img> on the page, and lazy images far below
  // the fold never load. Keep that wait short, then give asset fetches a longer limit.
  const context = await createContext(root, {
    width,
    height,
    scale,
    backgroundColor: !transparent(rootBg) ? rootBg : !transparent(bg) ? bg : '#ffffff',
    filter: (node) => node !== exclude,
    // Off-screen images become a blank pixel; everything else (fonts too) loads as usual.
    fetchFn: async (url) => (IMAGE_URL.test(url) && !onScreen.has(absolute(url)) ? BLANK : false),
    // Shift the page up by the scroll offset. A relative offset (not a transform)
    // keeps position: fixed elements, such as sticky headers, pinned to the viewport.
    onCloneNode: (cloned) => {
      if (!(cloned instanceof HTMLElement)) return;
      cloned.style.overflow = 'hidden';
      cloned.style.height = `${height}px`;
      const body = cloned.querySelector('body');
      if (body) {
        body.style.position = 'relative';
        body.style.top = `${-window.scrollY}px`;
        body.style.left = `${-window.scrollX}px`;
      }
    },
    timeout: 50,
  });
  context.timeout = 8000;
  let canvas: HTMLCanvasElement;
  try {
    canvas = await domToCanvas(context);
  } finally {
    destroyContext(context);
  }
  const ctx = canvas.getContext('2d');
  if (ctx && mark && mark.width > 0 && mark.height > 0) {
    const k = canvas.width / width;
    ctx.strokeStyle = MARK_COLOR;
    ctx.lineWidth = 3 * k;
    ctx.strokeRect(mark.left * k, mark.top * k, mark.width * k, mark.height * k);
  }
  if (ctx) {
    const k = canvas.width / width;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${13 * k}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
    for (const pin of pins) {
      ctx.beginPath();
      // The same bubble as the live pin: its sharp bottom-left corner is the commented spot.
      const size = 30 * k;
      ctx.roundRect(pin.x * k, pin.y * k - size, size, size, [size / 2, size / 2, size / 2, 0]);
      ctx.fillStyle = pin.resolved ? '#ffffff' : MARK_COLOR;
      ctx.fill();
      ctx.lineWidth = 2 * k;
      ctx.strokeStyle = pin.resolved ? MARK_COLOR : '#ffffff';
      ctx.stroke();
      ctx.fillStyle = pin.resolved ? MARK_COLOR : '#ffffff';
      ctx.fillText(pin.label, pin.x * k + size / 2, pin.y * k - size / 2 + 0.5 * k);
    }
  }
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render the screenshot'))), 'image/png'),
  );
};

(window as unknown as { __stagepinCapture?: CaptureViewport }).__stagepinCapture = captureViewport;
