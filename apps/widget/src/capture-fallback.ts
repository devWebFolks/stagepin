// The old renderer, for pages whose styles cannot be read (a stylesheet on another host
// without CORS). It copies computed styles onto every element, so sizes are frozen in
// pixels and text can wrap differently. capture-page.ts is the main path.
import { createContext, destroyContext, domToCanvas } from 'modern-screenshot';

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

export async function renderComputed(exclude: Element, scale: number): Promise<HTMLCanvasElement> {
  const root = document.documentElement;
  const width = root.clientWidth || window.innerWidth;
  const height = window.innerHeight;
  const onScreen = onScreenImages(height);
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
  try {
    return await domToCanvas(context);
  } finally {
    destroyContext(context);
  }
}
