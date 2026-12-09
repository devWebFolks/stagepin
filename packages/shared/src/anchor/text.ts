export const ANCHOR_TEXT_LIMIT = 120;

/** Collapse whitespace and trim. Case is preserved for storage. */
export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Text of an element as stored in an anchor. */
export function elementText(el: Element): string {
  const raw = 'innerText' in el ? (el as HTMLElement).innerText : el.textContent;
  return collapseWhitespace(raw ?? '').slice(0, ANCHOR_TEXT_LIMIT);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length]!;
}

/** Normalised Levenshtein ratio on lower-cased, whitespace-collapsed text. 1 means equal. */
export function textSimilarity(a: string, b: string): number {
  const x = collapseWhitespace(a).toLowerCase();
  const y = collapseWhitespace(b).toLowerCase();
  if (x.length === 0 && y.length === 0) return 1;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}
