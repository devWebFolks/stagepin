// Part of review-capture.js. Whether the commented spot can be seen. Pages with scroll effects keep elements on screen
// while others slide over them (a sticky hero, a pinned section) or move them out of a box
// that clips them (a slider), and the pin must come and go with its spot.

/** Hides what lies under it: a fill, a picture or a solid gradient, not a clear box or a tint. */
function opaque(el: Element): boolean {
  const s = getComputedStyle(el);
  const alpha = /^rgba|\/|^transparent/.test(s.backgroundColor) ? parseFloat(/[\d.]+(?=\)$)/.exec(s.backgroundColor)?.[0] ?? '0') : 1;
  const image = /url\(|gradient\((?!.*(rgba|transparent| \/ ))/.test(s.backgroundImage);
  if (alpha < 0.9 && !image && !/^(img|video|iframe)$/.test(el.localName)) return false;
  let shown = 1;
  for (let up: Element | null = el; up; up = up.parentElement) shown *= Number(getComputedStyle(up).opacity);
  return shown > 0.5;
}

/** Cut off by a box around the element whose overflow is one of `kinds`. */
export function isClipped(el: Element, x: number, y: number, kinds = /hidden|clip|auto|scroll/): boolean {
  for (let at = el; at.parentElement && at.parentElement !== document.body; at = at.parentElement) {
    if (getComputedStyle(at).position === 'fixed') return false;
    const r = at.parentElement.getBoundingClientRect();
    if ((x < r.left || x > r.right || y < r.top || y > r.bottom) && kinds.test(getComputedStyle(at.parentElement).overflow)) return true;
  }
  return false;
}

/** Something of the page is over this spot of the element, or the spot is cut off. */
export function isCovered(host: Element, el: Element, { x, y }: { x: number; y: number }): boolean {
  if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false; // no pin to hide there
  // A spot on the very edge belongs to the neighbour as far as the browser is concerned.
  const r = el.getBoundingClientRect();
  const inside = (v: number, from: number, to: number) => Math.max(from + 1, Math.min(v, to - 1));
  const hits = document.elementsFromPoint(inside(x, r.left, r.right), inside(y, r.top, r.bottom)).filter((hit) => hit !== host);
  const own = hits.findIndex((hit) => el.contains(hit));
  // Not there at all: cut off, or a shape with a gap at this spot, which still counts as seen.
  if (own < 0) return isClipped(el, x, y);
  return hits.slice(0, own).some((hit) => !hit.contains(el) && opaque(hit));
}
