import { cssEscape } from './css';
import { elementText, textSimilarity } from './text';
import type { Anchor, ResolveResult } from './types';

export const TEXT_MATCH_THRESHOLD = 0.6;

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

function queryAll(doc: Document, selector: string): Element[] {
  try {
    return Array.from(doc.querySelectorAll(selector));
  } catch {
    return [];
  }
}

function textMatches(el: Element, anchor: Anchor): boolean {
  return textSimilarity(elementText(el), anchor.text) >= TEXT_MATCH_THRESHOLD;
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
  return textMatches(el, anchor) ? el : null;
}

/**
 * Resolve an anchor against a document (spec section 6.5). Pure: reads the DOM only.
 * Candidate search (steps 3 and 4) arrives in M3; until then anything that is not a
 * confident match is detached, so a pin never lands on a guessed element.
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

  return { status: 'detached', method: 'none' };
}
