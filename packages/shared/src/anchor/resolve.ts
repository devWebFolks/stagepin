import { cssEscape } from './css';
import { stableClasses } from './selector';
import { elementText, textSimilarity } from './text';
import type { Anchor, AnchorAttrs, ResolveResult } from './types';

export const TEXT_MATCH_THRESHOLD = 0.6;
/** Candidate search (spec section 6.5, step 4). */
export const CANDIDATE_MIN_SCORE = 0.7;
export const CANDIDATE_MIN_LEAD = 0.15;
const LIST_TEXT_MATCH = 0.9;

const SECTION_SELECTOR = 'section, header, footer, main, [id]';
const LIST_ITEM_SELECTOR = '.w-dyn-item, li, [role=listitem]';

export type ResolveOptions = {
  /** Decides whether a matched element is rendered. Defaults to a layout-based check. */
  isVisible?: (el: Element) => boolean;
};

/** An element is hidden when it has no layout boxes (display: none) or zero size. */
export function isRenderedElement(el: Element): boolean {
  if (el.getClientRects().length === 0) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function queryAll(root: ParentNode, selector: string): Element[] {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

function textMatches(el: Element, anchor: Anchor): boolean {
  return textSimilarity(elementText(el), anchor.text) >= TEXT_MATCH_THRESHOLD;
}

/**
 * When the anchor was inside a list item (a Webflow CMS card, an li), the item around
 * the element must still carry similar text. Otherwise a positional selector such as
 * `.w-dyn-item:nth-of-type(3) a` would land on whatever card moved into that slot.
 */
function listItemAgrees(el: Element, anchor: Anchor): boolean {
  if (!anchor.listItem) return true;
  const item = el.closest(LIST_ITEM_SELECTOR);
  if (!item) return false;
  return textSimilarity(elementText(item), anchor.listItem.text) >= TEXT_MATCH_THRESHOLD;
}

function byReviewId(doc: Document, anchor: Anchor): Element | null {
  if (!anchor.reviewId) return null;
  const carriers = queryAll(doc, `[data-review-id="${cssEscape(anchor.reviewId)}"]`);
  if (carriers.length !== 1) return null;
  const carrier = carriers[0]!;
  // The review id may sit on an ancestor of the commented element: look for the
  // element itself inside the carrier first.
  const inside = queryAll(doc, anchor.selector).filter((el) => carrier.contains(el));
  if (inside.length === 1 && inside[0]!.localName === anchor.tag) return inside[0]!;
  if (carrier.localName === anchor.tag && textMatches(carrier, anchor)) return carrier;
  return null;
}

function bySelector(doc: Document, anchor: Anchor): Element | null {
  const found = queryAll(doc, anchor.selector);
  if (found.length !== 1) return null;
  const el = found[0]!;
  if (el.localName !== anchor.tag) return null;
  // Captured attributes (href, src, alt…) must still agree: a positional selector can
  // land on a sibling with the same text but a different target.
  return textMatches(el, anchor) && attrScore(el, anchor.attrs) === 1 && listItemAgrees(el, anchor) ? el : null;
}

/**
 * Whether an element shows what was commented on, for a page that is the same but for its
 * query (?product=1 and ?product=2). Stricter than finding the element: its text, its picture
 * and the heading over it must be the same.
 */
export function showsSameContent(el: Element, anchor: Anchor): boolean {
  const same = (a: string, b: string) => textSimilarity(a, b) >= LIST_TEXT_MATCH;
  if (!same(elementText(el), anchor.text) || (el.getAttribute('src') ?? undefined) !== anchor.attrs.src) return false;
  if (!anchor.section?.heading) return true;
  const heading = el.parentElement?.closest(SECTION_SELECTOR)?.querySelector('h1, h2, h3, h4, h5, h6');
  return !!heading && same(elementText(heading), anchor.section.heading);
}

// ---- Candidate search ----

/** Classes named in the last segment of the stored selector. */
export function selectorClasses(selector: string): string[] {
  const last = selector.split('>').pop()?.trim() ?? '';
  const out: string[] = [];
  const re = /\.((?:\\.|[^.#:[\s>\\])+)/g;
  for (let m = re.exec(last); m; m = re.exec(last)) out.push(m[1]!.replace(/\\(.)/g, '$1'));
  return out;
}

function resolveSection(doc: Document, anchor: Anchor): ParentNode {
  const section = anchor.section;
  if (!section) return doc;
  const bySel = queryAll(doc, section.selector);
  if (bySel.length === 1) return bySel[0]!;
  if (section.heading) {
    const heading = section.heading;
    const matches = queryAll(doc, SECTION_SELECTOR).filter((el) => {
      const h = el.querySelector('h1, h2, h3, h4, h5, h6');
      return h !== null && textSimilarity(elementText(h), heading) >= LIST_TEXT_MATCH;
    });
    // Innermost match: the sections nest when an ancestor also has an id.
    const innermost = matches.filter((m) => !matches.some((o) => o !== m && m.contains(o)));
    if (innermost.length === 1) return innermost[0]!;
  }
  return doc;
}

const ATTR_NAMES: [keyof AnchorAttrs, string][] = [
  ['id', 'id'],
  ['href', 'href'],
  ['src', 'src'],
  ['alt', 'alt'],
  ['name', 'name'],
  ['ariaLabel', 'aria-label'],
];

function attrScore(el: Element, attrs: AnchorAttrs): number {
  let compared = 0;
  let equal = 0;
  for (const [key, name] of ATTR_NAMES) {
    const expected = attrs[key];
    const actual = el.getAttribute(name) ?? undefined;
    if (expected === undefined && actual === undefined) continue;
    compared++;
    if (expected === actual) equal++;
  }
  return compared === 0 ? 1 : equal / compared;
}

function listScore(el: Element, anchor: Anchor): number {
  const item = el.closest(LIST_ITEM_SELECTOR);
  if (!anchor.listItem) return item ? 0 : 1;
  if (!item || !item.parentElement) return 0;
  const sameText = textSimilarity(elementText(item), anchor.listItem.text) >= LIST_TEXT_MATCH;
  const sameIndex = Array.from(item.parentElement.children).indexOf(item) === anchor.listItem.index;
  return sameText || sameIndex ? 1 : 0;
}

function classScore(el: Element, expected: string[]): number {
  const actual = stableClasses(el);
  if (expected.length === 0 && actual.length === 0) return 1;
  const union = new Set([...expected, ...actual]);
  const shared = expected.filter((c) => actual.includes(c)).length;
  return union.size === 0 ? 1 : shared / union.size;
}

export type ScoredCandidate = { element: Element; score: number };

/** Steps 3 and 4: score same-tag elements in the section; accept only a clear winner. */
export function candidateSearch(doc: Document, anchor: Anchor): { winner: Element | null; scored: ScoredCandidate[] } {
  const scope = resolveSection(doc, anchor);
  const expectedClasses = selectorClasses(anchor.selector);
  const scored = queryAll(scope, anchor.tag)
    .map((element) => ({
      element,
      score:
        0.5 * textSimilarity(elementText(element), anchor.text) +
        0.2 * attrScore(element, anchor.attrs) +
        0.2 * listScore(element, anchor) +
        0.1 * classScore(element, expectedClasses),
    }))
    .sort((a, b) => b.score - a.score);
  const [top, second] = scored;
  if (!top || top.score < CANDIDATE_MIN_SCORE) return { winner: null, scored };
  if (second && top.score - second.score < CANDIDATE_MIN_LEAD) return { winner: null, scored };
  return { winner: top.element, scored };
}

/**
 * Resolve an anchor against a document (spec section 6.5). Pure: reads the DOM only.
 * Anything that is not a confident match is detached, so a pin never lands on a guess.
 */
export function resolveAnchor(doc: Document, anchor: Anchor, options: ResolveOptions = {}): ResolveResult {
  const isVisible = options.isVisible ?? isRenderedElement;
  const finish = (element: Element, method: ResolveResult['method']): ResolveResult => ({
    status: isVisible(element) ? 'matched' : 'hidden',
    element,
    method,
  });

  const viaReviewId = byReviewId(doc, anchor);
  if (viaReviewId) return finish(viaReviewId, 'reviewId');

  const viaSelector = bySelector(doc, anchor);
  if (viaSelector) return finish(viaSelector, 'selector');

  const { winner } = candidateSearch(doc, anchor);
  if (winner) return finish(winner, 'candidate');

  return { status: 'detached', method: 'none' };
}
