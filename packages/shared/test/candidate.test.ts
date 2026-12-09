import { beforeEach, describe, expect, it } from 'vitest';
import { candidateSearch, captureAnchor, resolveAnchor, selectorClasses, type Anchor } from '../src/anchor';

const visible = { isVisible: () => true };

// Shape of a Webflow CMS collection list export.
function cmsList(order: number[]): string {
  const items = order
    .map(
      (n) => `
      <div role="listitem" class="w-dyn-item">
        <div class="card w-node-abc${n}">
          <h3 class="card-title">Case study ${n}</h3>
          <p>Summary of project ${n}.</p>
          <a href="/work/case-${n}" class="link w-inline-block" data-w-id="x-${n}">Learn more</a>
        </div>
      </div>`,
    )
    .join('');
  return `
    <section class="section-work">
      <h2>Our work</h2>
      <div class="w-dyn-list"><div role="list" class="w-dyn-items">${items}</div></div>
    </section>`;
}

function linkOf(n: number): Element {
  const el = document.querySelector(`a[href="/work/case-${n}"]`);
  if (!el) throw new Error(`no link ${n}`);
  return el;
}

describe('selectorClasses', () => {
  it('reads classes of the last segment only', () => {
    expect(selectorClasses('div.card > a.link.is-primary:nth-of-type(2)')).toEqual(['link', 'is-primary']);
    expect(selectorClasses('#a > b')).toEqual([]);
    expect(selectorClasses('a.x\\:y')).toEqual(['x:y']);
  });
});

describe('Webflow CMS list', () => {
  let anchor: Anchor;

  beforeEach(() => {
    document.body.innerHTML = cmsList([1, 2, 3, 4, 5, 6]);
    anchor = captureAnchor(linkOf(3), { clientX: 0, clientY: 0 });
  });

  it('captures the list item', () => {
    expect(anchor.listItem).toMatchObject({ index: 2 });
    expect(anchor.listItem?.text).toContain('Case study 3');
  });

  it('follows the third card when it moves to position five', () => {
    document.body.innerHTML = cmsList([1, 2, 4, 5, 3, 6]);
    const result = resolveAnchor(document, anchor, visible);
    expect(result.status).toBe('matched');
    expect(result.element).toBe(linkOf(3));
  });

  it('does not take the card that moved into the old slot', () => {
    document.body.innerHTML = cmsList([1, 2, 4, 5, 3, 6]);
    const result = resolveAnchor(document, anchor, visible);
    expect(result.element).not.toBe(linkOf(4));
    expect(result.method).toBe('candidate');
  });

  it('detaches when the card is gone', () => {
    document.body.innerHTML = cmsList([1, 2, 4, 5, 6]);
    // Every remaining "Learn more" scores the same apart from the index match: no clear winner.
    expect(resolveAnchor(document, anchor, visible).status).toBe('detached');
  });

  it('detaches when the section is deleted', () => {
    document.body.innerHTML = '<section class="hero"><h1>Hi</h1><a href="/x">Learn more</a></section>';
    expect(resolveAnchor(document, anchor, visible).status).toBe('detached');
  });
});

describe('identical elements', () => {
  // After a redesign the class is renamed, so the stored selector no longer matches.
  const page = (cls: string) => {
    const buttons = `<button class="${cls}">Subscribe</button><button class="${cls}">Subscribe</button>`;
    return `<section class="newsletter"><h2>News</h2><div class="cta">${buttons}</div></section>`;
  };

  it('two identical buttons with a broken selector resolve as detached, not a guess', () => {
    document.body.innerHTML = page('btn');
    const anchor = captureAnchor(document.querySelectorAll('button')[0]!, { clientX: 0, clientY: 0 });
    expect(resolveAnchor(document, anchor, visible).status).toBe('matched');

    document.body.innerHTML = page('button-primary');
    const result = resolveAnchor(document, anchor, visible);
    expect(result).toMatchObject({ status: 'detached', method: 'none' });
    const { scored } = candidateSearch(document, anchor);
    expect(scored[0]!.score).toBeCloseTo(scored[1]!.score);
  });

  it('a distinguishing attribute is enough to pick one', () => {
    document.body.innerHTML =
      '<section class="s"><h2>T</h2><div class="cta"><a class="btn" href="/a">Go</a><a class="btn" href="/b">Go</a></div></section>';
    const anchor = captureAnchor(document.querySelectorAll('a')[1]!, { clientX: 0, clientY: 0 });
    document.body.innerHTML =
      '<section class="s"><h2>T</h2><div class="cta"><div><a class="btn" href="/b">Go</a><a class="btn" href="/a">Go</a></div></div></section>';
    const result = resolveAnchor(document, anchor, visible);
    expect(result.status).toBe('matched');
    expect(result.element?.getAttribute('href')).toBe('/b');
  });
});
