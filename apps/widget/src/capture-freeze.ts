// A picture of the page from a copy of its DOM and its own stylesheets. The copy goes into
// an SVG <foreignObject> of the same size as the window, so the browser lays it out by the
// same rules as the page itself: text wraps the same way, flex and grid resolve the same.
//
// Everything that changes with time (the DOM, animations, canvas and video frames) is read
// in one go when freezePage is called. Images, fonts and the drawing come after that.
import { narrowCss } from './narrow';

const SVG = 'http://www.w3.org/2000/svg';
const ASSET_TIMEOUT_MS = 8000;
/** Images this close to the visible area are still loaded: shadows, blurs, late shifts. */
const MARGIN = 200;

type Styled = Element & ElementCSSInlineStyle;
/** CSS text, or a promise of it, with the address its relative URLs start from. */
type Sheet = { css: string | Promise<string>; base: string };

/** Where an element was on screen, and how it looked, when the page was copied. flows: it scrolls with the page. */
type Placed = { el: Styled; rect: DOMRect; look: string; flows: boolean };

const look = (s: CSSStyleDeclaration) => [s.color, s.backgroundColor, s.fontFamily, s.fontSize, s.borderTopWidth, s.opacity].join('|');

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function absolute(url: string, base: string): string {
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
}

/** The page's window size in CSS units: on phones 100vh is taller than the visible part. */
function cssViewport(): { w: number; h: number } {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;visibility:hidden;pointer-events:none';
  document.documentElement.append(probe);
  const { width, height } = probe.getBoundingClientRect();
  probe.remove();
  return { w: Math.round(width) || window.innerWidth, h: Math.round(height) || window.innerHeight };
}

// ---- Assets ----

async function fetchOnce(url: string, cache: RequestCache): Promise<Blob> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ASSET_TIMEOUT_MS);
  try {
    const res = await fetch(url, { cache, credentials: url.startsWith(location.origin) ? 'same-origin' : 'omit', signal: abort.signal });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return await res.blob();
  } finally {
    clearTimeout(timer);
  }
}

/** The browser may hold a copy saved without CORS headers, which fetch refuses: ask again. */
const fetchBlob = (url: string) => fetchOnce(url, 'force-cache').catch(() => fetchOnce(url, 'reload'));

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Loads each address once. Resolves with null when the host does not let us read it. */
function assetLoader() {
  const seen = new Map<string, Promise<string | null>>();
  return (url: string): Promise<string | null> => {
    if (url.startsWith('data:')) return Promise.resolve(url);
    let loading = seen.get(url);
    if (!loading) {
      loading = fetchBlob(url).then(toDataUrl).catch(() => null);
      seen.set(url, loading);
    }
    return loading;
  };
}

// ---- Stylesheets ----

const URL_IN_CSS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g;

function mapUrls(css: string, map: (url: string) => string): string {
  return css.replace(URL_IN_CSS, (whole, a?: string, b?: string, c?: string) => {
    const url = a ?? b ?? c ?? '';
    return !url || url.startsWith('#') || url.startsWith('data:') ? whole : `url("${map(url)}")`;
  });
}

function rulesText(sheet: CSSStyleSheet): string {
  return Array.from(sheet.cssRules, (r) => r.cssText).join('\n');
}

/**
 * The source text is preferred to the parsed rules: browsers lose declarations that mix
 * shorthands and variables when they write rules back as text.
 */
function readSheet(sheet: CSSStyleSheet, narrow: (css: string) => string): Sheet | null {
  if (sheet.disabled) return null;
  const owner = sheet.ownerNode;
  if (sheet.href) {
    const href = sheet.href;
    const css = fetchBlob(href)
      .then((b) => b.text())
      .then(narrow)
      // Throws for a sheet on another host without CORS.
      .catch(() => rulesText(sheet));
    return { css, base: href };
  }
  const source = owner?.textContent ?? '';
  // Scripts that insert rules one by one leave the element empty.
  return { css: source.trim() ? narrow(source) : rulesText(sheet), base: document.baseURI };
}

const IMPORT = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/g;

/** Replaces @import with the imported text, which an SVG image could not load. */
async function withImports(css: string, base: string, narrow: (css: string) => string, depth = 0): Promise<string> {
  const found = Array.from(css.matchAll(IMPORT));
  if (!found.length || depth > 4) return mapUrls(css, (u) => absolute(u, base));
  const parts = await Promise.all(
    found.map(async ([, url = '', rest = '']) => {
      const href = absolute(url, base);
      const text = await withImports(narrow(await (await fetchBlob(href)).text()), href, narrow, depth + 1);
      const layer = /^\s*layer(?:\(([^)]*)\))?/.exec(rest);
      const media = rest.slice(layer?.[0].length ?? 0).trim();
      const inner = layer ? `@layer ${layer[1] ?? ''} {${text}}` : text;
      return media ? `${narrow(`@media ${media} `)}{${inner}}` : inner;
    }),
  );
  let i = 0;
  const own = mapUrls(css.replace(IMPORT, () => `/*import-${i++}*/`), (u) => absolute(u, base));
  return own.replace(/\/\*import-(\d+)\*\//g, (_, n: string) => parts[Number(n)]!);
}

const FONT_FACE = /@font-face\s*\{[^}]*\}/g;

/** Makes rules written for a document match its copy inside the SVG. */
function adaptCss(css: string): string {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const is = (on: boolean) => (on ? '(min-width:0)' : '(max-width:0)');
  return (
    css
      .replace(/@charset[^;]*;/g, '')
      // <html> is no longer the root element of the document it is drawn in.
      .replace(/:root\b/g, ':is(:root,html)')
      .replace(/\(\s*prefers-color-scheme\s*:\s*dark\s*\)/g, is(dark))
      .replace(/\(\s*prefers-color-scheme\s*:\s*light\s*\)/g, is(!dark))
  );
}

const fontKey = (family: string, style: string, weight: string, range: string) =>
  [
    family.replace(/["']/g, '').trim().toLowerCase(),
    style || 'normal',
    (weight || '400').replace('normal', '400').replace('bold', '700'),
    (range || 'U+0-10FFFF').replace(/\s/g, '').toUpperCase(),
  ].join('|');

/** The fonts the page has actually loaded, with their files written into the rule. */
async function embedFonts(css: string, loadedFonts: Set<string>, load: (url: string) => Promise<string | null>): Promise<string> {
  const rules = new Set(css.match(FONT_FACE) ?? []);
  // Let the browser parse the rules: it normalises names, weights and ranges for us.
  const parser = document.implementation.createHTMLDocument('').createElement('style');
  parser.textContent = Array.from(rules).join('\n');
  parser.ownerDocument.head.append(parser);
  const out = await Promise.all(
    Array.from(parser.sheet?.cssRules ?? []).map(async (rule) => {
      const style = (rule as CSSFontFaceRule).style;
      const get = (name: string) => style.getPropertyValue(name);
      if (!loadedFonts.has(fontKey(get('font-family'), get('font-style'), get('font-weight'), get('unicode-range')))) return '';
      const sources = Array.from(get('src').matchAll(URL_IN_CSS), (m) => m[1] ?? m[2] ?? m[3] ?? '');
      const best = sources.find((u) => /woff2/.test(u)) ?? sources.find((u) => !/\.(eot|svg)\b/.test(u));
      const data = best ? await load(best) : null;
      if (!data) return '';
      const rest = ['font-family', 'font-style', 'font-weight', 'font-stretch', 'unicode-range', 'size-adjust', 'ascent-override', 'descent-override', 'line-gap-override', 'font-feature-settings']
        .filter((name) => get(name))
        .map((name) => `${name}:${get(name)}`);
      return `@font-face{${rest.join(';')};src:url("${data}")}`;
    }),
  );
  return out.join('\n');
}

// ---- The copy of the page ----

/** Every computed value as inline style, for elements that no stylesheet rule will reach. */
function inlineAll(from: Element, to: Styled, skip = /^(transition|animation|--)/): void {
  const computed = getComputedStyle(from);
  let css = '';
  for (let i = 0; i < computed.length; i++) {
    const name = computed.item(i);
    if (!skip.test(name)) css += `${name}:${computed.getPropertyValue(name)};`;
  }
  to.style.cssText = css;
}

/** An <img> in place of an element that an SVG image cannot show (canvas, video). */
function standIn(from: Element, to: Element, src: string): HTMLImageElement {
  const img = to.ownerDocument.createElement('img');
  for (const name of ['class', 'id']) if (to.hasAttribute(name)) img.setAttribute(name, to.getAttribute(name)!);
  inlineAll(from, img);
  img.src = src;
  to.replaceWith(img);
  return img;
}

/** The pixels of a canvas or a video frame. Throws when they come from another host. */
function grab(source: HTMLCanvasElement | HTMLVideoElement, w: number, h: number): string {
  const canvas = document.createElement('canvas');
  const k = Math.min(1, 2000 / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.92);
}

/** The frame on screen of a video on another host: loads it again, this time with CORS. */
async function grabRemote(src: string, time: number): Promise<string | null> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.preload = 'auto';
  video.src = src;
  const ready = new Promise<void>((resolve, reject) => {
    video.onerror = () => reject(new Error('video'));
    video.onloadeddata = () => {
      video.onseeked = () => resolve();
      video.currentTime = time || 0.001;
    };
  });
  try {
    await Promise.race([ready, sleep(4000).then(() => Promise.reject(new Error('timeout')))]);
    return grab(video, video.videoWidth, video.videoHeight);
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

/** Flattens an open shadow tree into its host, with computed styles: page rules do not apply there. */
function copyShadow(host: Element, copy: Element, doc: Document, load: (url: string) => Promise<string | null>, work: Promise<unknown>[]): void {
  const build = (node: Node, parent: Element) => {
    if (node instanceof Text) return void parent.append(doc.createTextNode(node.data));
    if (!(node instanceof Element) || /^(style|script|link|template)$/i.test(node.localName)) return;
    const slot = node instanceof HTMLSlotElement ? node.assignedNodes() : [];
    const made = doc.importNode(node, false) as Styled;
    if (node instanceof HTMLImageElement) {
      for (const name of ['srcset', 'sizes', 'src', 'loading']) made.removeAttribute(name);
      const src = node.currentSrc || node.src;
      if (src) work.push(load(absolute(src, document.baseURI)).then((data) => data && made.setAttribute('src', data)));
    }
    if (node instanceof HTMLCanvasElement) {
      parent.append(made);
      try {
        standIn(node, made, grab(node, node.width, node.height));
      } catch {
        inlineAll(node, made);
      }
      return;
    }
    parent.append(made);
    // A closed dialog can hold thousands of elements that nobody sees.
    if (getComputedStyle(node).display === 'none') return void made.style?.setProperty('display', 'none');
    if (made.style) inlineAll(node, made);
    for (const child of slot.length ? slot : Array.from((node.shadowRoot ?? node).childNodes)) build(child, made);
  };
  copy.textContent = '';
  for (const child of Array.from(host.shadowRoot!.childNodes)) build(child, copy);
}

const important = (el: Styled, styles: Record<string, string>) => {
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important');
};

const XML_NAME = /^[a-zA-Z_][\w.-]*$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

/**
 * Copies the page as it is right now and returns a function that draws the copy.
 * exclude: the widget's own element, left out.
 * beside: the width of the sidebar, when the page is laid out for a window without it.
 */
export function freezePage(exclude: Element, beside = 0): (scale: number) => Promise<HTMLCanvasElement> {
  const root = document.documentElement;
  const visible = { w: root.clientWidth || window.innerWidth, h: window.innerHeight };
  const view = cssViewport();
  const scroll = { x: window.scrollX, y: window.scrollY };
  const load = assetLoader();
  const work: Promise<unknown>[] = [];
  const extraCss: string[] = [];
  /** Absolute addresses of CSS images that are on screen; the rest are not worth loading. */
  const cssImages = new Set<string>();

  // The rules in the page are adjusted by the dock already; only their source is not.
  const narrow = (css: string) => (beside ? narrowCss(css, beside) : css);
  const sheets = [...Array.from(document.styleSheets), ...(document.adoptedStyleSheets ?? [])].map((sheet) => ({
    sheet: readSheet(sheet, narrow),
    media: sheet.media?.mediaText ?? '',
  }));
  const loadedFonts = new Set<string>();
  document.fonts?.forEach((f) => {
    if (f.status === 'loaded') loadedFonts.add(fontKey(f.family, f.style, f.weight, f.unicodeRange));
  });

  // An inert document: nothing loads, and custom elements do not start up in the copy.
  const doc = document.implementation.createHTMLDocument('');
  const html = doc.importNode(root, true) as HTMLElement;
  // "--" inside a comment is fine in HTML but breaks the SVG.
  const comments = doc.createTreeWalker(html, NodeFilter.SHOW_COMMENT);
  const drop: Node[] = [];
  while (comments.nextNode()) drop.push(comments.currentNode);
  for (const node of drop) node.parentNode?.removeChild(node);
  const originals = [root, ...Array.from(root.querySelectorAll('*'))];
  const copies = [html, ...Array.from(html.querySelectorAll('*'))];
  const copyOf = new Map<Element, Element>(originals.map((el, i) => [el, copies[i]!]));
  const sticky: Placed[] = [];
  const placed: Placed[] = [];
  const stuck = new Set<Element>();
  /** A stylesheet could not be read, so the copy has to prove that it looks the same. */
  let unsure = false;

  const onScreen = (r: DOMRect) =>
    r.width > 0 && r.height > 0 && r.bottom > -MARGIN && r.top < visible.h + MARGIN && r.right > -MARGIN && r.left < visible.w + MARGIN;

  const noteCssImages = (style: CSSStyleDeclaration) => {
    for (const name of ['background-image', 'mask-image', '-webkit-mask-image', 'border-image-source', 'list-style-image', 'content']) {
      const value = style.getPropertyValue(name);
      if (value.includes('url(')) mapUrls(value, (u) => (cssImages.add(absolute(u, document.baseURI)), u));
    }
  };

  originals.forEach((el, i) => {
    const copy = copies[i]! as Styled;
    if (el === exclude) {
      copy.textContent = '';
      important(copy, { display: 'none' });
      return;
    }
    // Emptied rather than removed, so that :nth-child and sibling rules still count right.
    if (/^(script|noscript|style|template|link|meta)$/i.test(el.localName)) {
      copy.textContent = '';
      for (const name of copy.getAttributeNames()) copy.removeAttribute(name);
      return;
    }
    const rect = el.getBoundingClientRect();
    const seen = onScreen(rect);
    const style = getComputedStyle(el);

    if (seen) {
      noteCssImages(style);
      for (const pseudo of ['::before', '::after']) {
        const p = getComputedStyle(el, pseudo);
        if (p.content && p.content !== 'none') noteCssImages(p);
      }
    }
    if (/^(sticky|fixed)$/.test(style.position) || (el.parentElement && stuck.has(el.parentElement))) stuck.add(el);
    const place = { el: copy, rect, look: look(style), flows: !stuck.has(el) };
    if (seen) placed.push(place);
    if (style.position === 'sticky') sticky.push(place);
    if (el !== root && el !== document.body && (el.scrollTop || el.scrollLeft)) {
      for (const child of Array.from(el.children)) {
        const c = copyOf.get(child) as Styled | undefined;
        if (!c?.style) continue;
        important(c, { translate: `${-el.scrollLeft}px ${-el.scrollTop}px` });
        // The shift makes a layer of it, which must stay under the positioned ones around it,
        // such as a header that sticks to the top of this box.
        if (getComputedStyle(child).position === 'static') important(c, { position: 'relative', inset: 'auto', 'z-index': '-1' });
      }
      if (copy.style) important(copy, { isolation: 'isolate' });
    }

    if (el instanceof HTMLImageElement) {
      const src = el.currentSrc || el.src;
      for (const name of ['srcset', 'sizes', 'src', 'loading']) copy.removeAttribute(name);
      // The copy may be drawn without the file, or from a file of another density.
      if (rect.width || rect.height) important(copy, { width: style.width, height: style.height });
      if (seen && src) work.push(load(absolute(src, document.baseURI)).then((data) => data && copy.setAttribute('src', data)));
      else copy.setAttribute('alt', '');
    } else if (el.localName === 'source') {
      copy.removeAttribute('srcset');
      copy.removeAttribute('src');
    } else if (el instanceof HTMLCanvasElement) {
      if (!seen || !el.width || !el.height) return;
      try {
        standIn(el, copy, grab(el, el.width, el.height));
      } catch {
        // Drawn from another host's images: the browser does not let anyone read it.
      }
    } else if (el instanceof HTMLVideoElement) {
      for (const name of ['src', 'autoplay']) copy.removeAttribute(name);
      const poster = el.poster;
      copy.removeAttribute('poster');
      if (!seen) return;
      const img = standIn(el, copy, '');
      img.removeAttribute('src');
      const time = el.currentTime;
      const src = el.currentSrc;
      const usePoster = async () => (poster ? load(poster) : null);
      work.push(
        (async () => {
          // Before the first frame a video shows its poster.
          if (el.readyState < 2 || (poster && el.paused && !time)) return usePoster();
          return (src ? await grabRemote(src, time) : null) ?? usePoster();
        })().then((data) => data && img.setAttribute('src', data)),
      );
      try {
        // Reading the live frame is exact and instant, but only works with CORS.
        const frame = grab(el, el.videoWidth, el.videoHeight);
        work.pop();
        img.setAttribute('src', frame);
      } catch {
        // The work queued above covers it.
      }
    } else if (el instanceof HTMLIFrameElement) {
      copy.removeAttribute('src');
      copy.removeAttribute('srcdoc');
    } else if (el instanceof SVGImageElement) {
      const href = el.href.baseVal;
      if (seen && href) work.push(load(absolute(href, document.baseURI)).then((data) => data && copy.setAttribute('href', data)));
    } else if (el instanceof HTMLInputElement) {
      copy.toggleAttribute('checked', el.checked);
      if (el.type !== 'file') copy.setAttribute('value', el.type === 'password' ? '•'.repeat(el.value.length) : el.value);
    } else if (el instanceof HTMLTextAreaElement) {
      copy.textContent = el.value;
    } else if (el instanceof HTMLOptionElement) {
      copy.toggleAttribute('selected', el.selected);
    } else if (el.shadowRoot) {
      // Not only when on screen: the host is often an empty box around a fixed popup.
      copyShadow(el, copy, doc, load, work);
    }
  });

  // Animations and transitions stop where they are now.
  let marks = 0;
  for (const animation of document.getAnimations?.() ?? []) {
    const effect = animation.effect;
    if (!(effect instanceof KeyframeEffect) || !effect.target) continue;
    const copy = copyOf.get(effect.target) as Styled | undefined;
    if (!copy?.style) continue;
    const style = getComputedStyle(effect.target, effect.pseudoElement);
    const values: Record<string, string> = {};
    for (const frame of effect.getKeyframes()) {
      for (const key of Object.keys(frame)) {
        if (/^(offset|computedOffset|easing|composite)$/.test(key)) continue;
        const name = key === 'cssFloat' ? 'float' : key.startsWith('--') ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
        const value = style.getPropertyValue(name);
        if (value) values[name] = value;
      }
    }
    if (!effect.pseudoElement) important(copy, values);
    else {
      const id = String(marks++);
      copy.setAttribute(`data-sp-${id}`, '');
      const body = Object.entries(values).map(([n, v]) => `${n}:${v} !important`);
      extraCss.push(`[data-sp-${id}]${effect.pseudoElement}{${body.join(';')}}`);
    }
  }
  extraCss.push('*,*::before,*::after{animation:none !important;transition:none !important;caret-color:transparent !important}');

  // <html> and <body> become ordinary boxes: the window's scrolling, clipping and background
  // that the browser normally takes from them are set by hand.
  const rootStyle = getComputedStyle(root);
  const body = copyOf.get(document.body) as HTMLElement | undefined;
  const bodyStyle = getComputedStyle(document.body);
  const rem = rootStyle.fontSize;
  if (body && rootStyle.overflowX === 'visible' && rootStyle.overflowY === 'visible') important(body, { overflow: 'visible' });
  important(html, {
    overflow: 'visible',
    'font-size': rem,
    position: 'relative',
    top: `${-scroll.y}px`,
    left: `${-scroll.x}px`,
    ...(rootStyle.display === 'block' ? { display: 'flow-root' } : {}),
  });
  const clear = (c: string) => c === 'transparent' || c === 'rgba(0, 0, 0, 0)';
  const backdrop = [rootStyle.backgroundColor, bodyStyle.backgroundColor].find((c) => !clear(c)) ?? '#ffffff';

  for (const el of [html, ...Array.from(html.querySelectorAll('*'))]) {
    for (const { name, prefix } of Array.from(el.attributes)) {
      if (/^on/i.test(name) || (!prefix && !XML_NAME.test(name))) el.removeAttribute(name);
      else if (name === 'style' && el.getAttribute(name)!.includes('url(')) {
        const inline = el as Styled;
        work.push(
          embedCssImages(mapUrls(inline.getAttribute('style')!, (u) => absolute(u, document.baseURI))).then((css) => inline.setAttribute('style', css)),
        );
      }
    }
  }

  /** Writes the on-screen images of some CSS into it. */
  async function embedCssImages(css: string): Promise<string> {
    const found = new Map<string, string | null>();
    mapUrls(css, (u) => (cssImages.has(u) && found.set(u, null), u));
    await Promise.all(Array.from(found.keys(), async (u) => found.set(u, await load(u))));
    return mapUrls(css, (u) => found.get(u) ?? u);
  }

  async function styles(): Promise<string> {
    const parts = await Promise.all(
      sheets.map(async ({ sheet, media }) => {
        if (!sheet) return '';
        let source: string;
        try {
          source = await sheet.css;
        } catch {
          unsure = true;
          return '';
        }
        const css = await withImports(source, sheet.base, narrow);
        return media && media !== 'all' ? `@media ${media}{${css}}` : css;
      }),
    );
    const css = parts.join('\n');
    const [fonts, main] = await Promise.all([embedFonts(css, loadedFonts, load), embedCssImages(css.replace(FONT_FACE, ''))]);
    return [fonts, adaptCss(main), ...extraCss].join('\n');
  }

  return async (scale) => {
    const [css] = await Promise.all([styles(), ...work]);

    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', String(view.w));
    svg.setAttribute('height', String(view.h));
    svg.style.cssText = `all:initial !important;display:block !important;width:${view.w}px !important;height:${view.h}px !important;overflow:hidden !important;font-size:${rem} !important`;
    const style = document.createElementNS(SVG, 'style');
    style.textContent = css;
    const frame = document.createElementNS(SVG, 'foreignObject');
    frame.setAttribute('width', String(visible.w));
    frame.setAttribute('height', String(visible.h));
    frame.style.cssText = `all:initial !important;display:block !important;overflow:hidden !important;width:${visible.w}px !important;height:${visible.h}px !important;background:${backdrop} !important`;
    svg.append(style, frame);
    frame.append(svg.ownerDocument.adoptNode(html));

    await settle(svg, html, sticky, placed, unsure, view, rem);

    const text = new XMLSerializer().serializeToString(svg).replace(CONTROL, '');
    const img = new Image();
    img.decoding = 'sync';
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(visible.w * scale);
    canvas.height = Math.round(visible.h * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = backdrop;
    const draw = () => {
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, view.w * scale, view.h * scale);
    };
    draw();
    // Safari reports the image as ready before its fonts and pictures are: draw again.
    if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) {
      for (let i = 0; i < 3; i++) {
        await sleep(120);
        draw();
      }
    }
    return canvas;
  };
}

/**
 * Lays the copy out in a hidden frame and corrects what differs from the screen: sticky
 * elements, which do not stick where nothing scrolls, and a difference in height that has
 * added up above the visible part. Throws when a stylesheet was missing and it shows.
 */
async function settle(
  svg: SVGSVGElement,
  html: HTMLElement,
  sticky: Placed[],
  placed: Placed[],
  unsure: boolean,
  view: { w: number; h: number },
  rem: string,
) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `all:initial;position:fixed;left:0;top:0;border:0;visibility:hidden;pointer-events:none;z-index:-1;width:${view.w}px;height:${view.h}px`;
  document.documentElement.append(frame);
  try {
    // An empty frame is in quirks mode, where the same styles give another layout.
    frame.contentDocument!.write('<!doctype html><body></body>');
    frame.contentDocument!.close();
    const inner = frame.contentDocument!;
    for (const el of [inner.documentElement, inner.body]) {
      el.style.cssText = `all:initial !important;display:block !important;font-size:${rem} !important`;
    }
    // A sticky element is a layer by itself, a relative one is not: without "isolate" whatever
    // has a z-index inside a sticky hero would lie over the sections that have covered it.
    for (const { el } of sticky) important(el, { position: 'relative', inset: 'auto', isolation: 'isolate' });
    inner.body.append(inner.adoptNode(svg));
    // Fonts start loading with the first layout; until then "ready" says yes.
    svg.getBoundingClientRect();
    await Promise.race([inner.fonts?.ready, sleep(1500)]);
    const shifts = placed
      .filter((p) => p.flows && p.el.isConnected)
      .map(({ el, rect }) => rect.top - el.getBoundingClientRect().top)
      .sort((a, b) => a - b);
    const shift = shifts[shifts.length >> 1] ?? 0;
    if (Math.abs(shift) > 0.5) important(html, { top: `${parseFloat(html.style.top) + shift}px` });
    // In document order, so a sticky parent is in place before its children are measured.
    for (const { el, rect } of sticky) {
      const r = el.getBoundingClientRect();
      if (r.width || r.height) important(el, { left: `${rect.left - r.left}px`, top: `${rect.top - r.top}px` });
    }
    const off = !unsure ? [] : placed.filter(({ el, rect, look: before }) => {
      const r = el.getBoundingClientRect();
      const moved = [r.left - rect.left, r.top - rect.top, r.width - rect.width, r.height - rect.height].some((d) => Math.abs(d) > 24);
      return el.isConnected && (moved || look(frame.contentWindow!.getComputedStyle(el)) !== before);
    });
    if (off.length > placed.length * 0.1) throw new Error(`${off.length} of ${placed.length} elements differ, a stylesheet could not be read`);
    document.adoptNode(svg);
  } finally {
    frame.remove();
  }
}
