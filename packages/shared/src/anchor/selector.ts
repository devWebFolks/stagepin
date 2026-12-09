import { cssEscape } from './css';

// Webflow-generated ids and classes that change between publishes.
const GENERATED = /^w-node-|^w-[a-z0-9]{8,}$/;
// Classes that only reflect interaction state.
const STATE_CLASS =
  /^w--|^(?:is-|has-)?(?:active|current|open|opened|selected|hover|hovered|focus|focused|expanded|collapsed|checked|disabled)$/;
const MAX_CLASSES = 3;

export function isStableId(id: string): boolean {
  return id.length > 0 && !GENERATED.test(id);
}

export function stableClasses(el: Element): string[] {
  const out: string[] = [];
  for (const cls of Array.from(el.classList)) {
    if (GENERATED.test(cls) || STATE_CLASS.test(cls)) continue;
    out.push(cls);
    if (out.length === MAX_CLASSES) break;
  }
  return out;
}

function countMatches(root: ParentNode, selector: string): number {
  try {
    return root.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

/** Segment for one element, unique among its siblings. */
function segmentFor(el: Element): string {
  const tag = el.localName;
  let seg = tag + stableClasses(el).map((c) => `.${cssEscape(c)}`).join('');
  const parent = el.parentElement;
  if (!parent) return seg;
  const siblings = Array.from(parent.children);
  const sameSeg = siblings.filter((s) => s.matches(seg));
  if (sameSeg.length > 1) {
    const sameTag = siblings.filter((s) => s.localName === tag);
    seg += `:nth-of-type(${sameTag.indexOf(el) + 1})`;
  }
  return seg;
}

function uniqueIdSegment(el: Element, doc: Document): string | null {
  const id = el.getAttribute('id');
  if (!id || !isStableId(id)) return null;
  const seg = `#${cssEscape(id)}`;
  return countMatches(doc, seg) === 1 ? seg : null;
}

/**
 * Shortest unique CSS path for an element: prefers a stable #id, then stable classes,
 * then :nth-of-type. Never uses inline styles or data-w-id.
 */
export function buildSelector(el: Element, doc: Document = el.ownerDocument): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur) {
    const idSeg = uniqueIdSegment(cur, doc);
    if (idSeg) {
      parts.unshift(idSeg);
      break;
    }
    parts.unshift(cur === doc.documentElement ? 'html' : segmentFor(cur));
    if (cur === doc.documentElement) break;
    cur = cur.parentElement;
  }
  // Every segment is unique among its siblings and the path starts at a unique root,
  // so the full path is unique. Return the shortest unique suffix.
  for (let k = 1; k <= parts.length; k++) {
    const candidate = parts.slice(-k).join(' > ');
    if (countMatches(doc, candidate) === 1) return candidate;
  }
  return parts.join(' > ');
}
