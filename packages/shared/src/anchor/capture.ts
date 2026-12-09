import { buildSelector } from './selector';
import { collapseWhitespace, elementText, ANCHOR_TEXT_LIMIT } from './text';
import type { Anchor, AnchorAttrs } from './types';

const SECTION_SELECTOR = 'section, header, footer, main, [id]';
const LIST_ITEM_SELECTOR = '.w-dyn-item, li, [role=listitem]';

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(1, Math.max(0, n));
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function captureAttrs(el: Element): AnchorAttrs {
  const attrs: AnchorAttrs = {};
  const read = (name: string) => el.getAttribute(name) ?? undefined;
  const id = read('id');
  const href = read('href');
  const src = read('src');
  const alt = read('alt');
  const name = read('name');
  const ariaLabel = read('aria-label');
  if (id !== undefined) attrs.id = id;
  if (href !== undefined) attrs.href = href;
  if (src !== undefined) attrs.src = src;
  if (alt !== undefined) attrs.alt = alt;
  if (name !== undefined) attrs.name = name;
  if (ariaLabel !== undefined) attrs.ariaLabel = ariaLabel;
  return attrs;
}

function captureSection(el: Element, doc: Document): Anchor['section'] {
  const section = el.parentElement?.closest(SECTION_SELECTOR);
  if (!section || section === doc.body || section === doc.documentElement) return undefined;
  const headingEl = section.querySelector('h1, h2, h3, h4, h5, h6');
  const heading = headingEl ? elementText(headingEl) : '';
  return heading
    ? { selector: buildSelector(section, doc), heading }
    : { selector: buildSelector(section, doc) };
}

function captureListItem(el: Element, doc: Document): Anchor['listItem'] {
  const item = el.closest(LIST_ITEM_SELECTOR);
  if (!item || !item.parentElement) return undefined;
  return {
    selector: buildSelector(item, doc),
    index: Array.from(item.parentElement.children).indexOf(item),
    text: elementText(item),
  };
}

export type CapturePoint = { clientX: number; clientY: number };

/** Build an anchor for an element and a click point given in viewport coordinates. */
export function captureAnchor(el: Element, point: CapturePoint, doc: Document = el.ownerDocument): Anchor {
  const win = doc.defaultView;
  const rect = el.getBoundingClientRect();
  const scrollX = win?.scrollX ?? 0;
  const scrollY = win?.scrollY ?? 0;
  const root = doc.documentElement;

  const anchor: Anchor = {
    selector: buildSelector(el, doc),
    tag: el.localName,
    text: elementText(el),
    attrs: captureAttrs(el),
    offset: {
      x: round4(rect.width > 0 ? clamp01((point.clientX - rect.left) / rect.width) : 0.5),
      y: round4(rect.height > 0 ? clamp01((point.clientY - rect.top) / rect.height) : 0.5),
    },
    fallback: {
      pageX: Math.round(point.clientX + scrollX),
      pageY: Math.round(point.clientY + scrollY),
      docWidth: root.scrollWidth,
      docHeight: root.scrollHeight,
    },
  };

  const reviewId = el.closest('[data-review-id]')?.getAttribute('data-review-id');
  if (reviewId) anchor.reviewId = collapseWhitespace(reviewId).slice(0, ANCHOR_TEXT_LIMIT);
  const section = captureSection(el, doc);
  if (section) anchor.section = section;
  const listItem = captureListItem(el, doc);
  if (listItem) anchor.listItem = listItem;
  return anchor;
}
