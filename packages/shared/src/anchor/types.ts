// Anchor stored in comments.anchor (spec section 6.4).
export type AnchorAttrs = {
  id?: string;
  href?: string;
  src?: string;
  alt?: string;
  name?: string;
  ariaLabel?: string;
};

export type Anchor = {
  /** Value of the nearest data-review-id on the element or an ancestor. */
  reviewId?: string;
  /** Shortest unique CSS path: prefers #id, then stable classes, then :nth-of-type. */
  selector: string;
  tag: string;
  /** Whitespace-normalised innerText, first 120 chars. */
  text: string;
  attrs: AnchorAttrs;
  section?: { selector: string; heading?: string };
  listItem?: { selector: string; index: number; text: string };
  /** Click position inside the element, 0..1. */
  offset: { x: number; y: number };
  fallback: { pageX: number; pageY: number; docWidth: number; docHeight: number };
};

export type ResolveStatus = 'matched' | 'hidden' | 'detached';
export type ResolveMethod = 'reviewId' | 'selector' | 'candidate' | 'none';

export type ResolveResult = {
  status: ResolveStatus;
  element?: Element;
  method: ResolveMethod;
};
