import { beforeEach, describe, expect, it } from 'vitest';
import { captureAnchor, resolveAnchor, type Anchor } from '../src/anchor';
import { AnchorSchema } from '../src/schemas';

const visible = { isVisible: () => true };

function q(selector: string): Element {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`fixture element not found: ${selector}`);
  return el;
}

const PAGE = `
  <header id="top"><nav><a href="/">Home</a></nav></header>
  <section class="hero">
    <h1>Ship reviews faster</h1>
    <div class="actions">
      <button class="btn">Get started</button>
      <button class="btn">Book a demo</button>
    </div>
  </section>
  <section id="features" data-review-id="features">
    <h2>Features</h2>
    <ul class="cards">
      <li class="card"><a href="/a" class="more">Learn more</a></li>
      <li class="card"><a href="/b" class="more">Learn more</a></li>
    </ul>
  </section>`;

describe('captureAnchor', () => {
  beforeEach(() => {
    document.body.innerHTML = PAGE;
  });

  it('captures selector, tag, text, section and offset', () => {
    const el = q('.actions .btn:nth-of-type(2)');
    const anchor = captureAnchor(el, { clientX: 0, clientY: 0 });
    expect(anchor.tag).toBe('button');
    expect(anchor.text).toBe('Book a demo');
    expect(document.querySelector(anchor.selector)).toBe(el);
    expect(anchor.section?.heading).toBe('Ship reviews faster');
    expect(anchor.offset.x).toBeGreaterThanOrEqual(0);
    expect(anchor.offset.x).toBeLessThanOrEqual(1);
    expect(AnchorSchema.safeParse(anchor).success).toBe(true);
  });

  it('captures attributes, review id and list item', () => {
    const el = document.querySelectorAll('a.more')[1]!;
    const anchor = captureAnchor(el, { clientX: 0, clientY: 0 });
    expect(anchor.attrs.href).toBe('/b');
    expect(anchor.reviewId).toBe('features');
    expect(anchor.listItem).toMatchObject({ index: 1, text: 'Learn more' });
  });

  it('truncates text to 120 characters', () => {
    document.body.innerHTML = `<p>${'word '.repeat(60)}</p>`;
    expect(captureAnchor(q('p'), { clientX: 0, clientY: 0 }).text).toHaveLength(120);
  });
});

describe('resolveAnchor', () => {
  let anchor: Anchor;

  beforeEach(() => {
    document.body.innerHTML = PAGE;
    anchor = captureAnchor(q('.actions .btn:nth-of-type(1)'), { clientX: 0, clientY: 0 });
  });

  it('matches by selector on the same document', () => {
    const result = resolveAnchor(document, anchor, visible);
    expect(result).toMatchObject({ status: 'matched', method: 'selector' });
    expect(result.element).toBe(q('.actions .btn:nth-of-type(1)'));
  });

  it('matches after a small text edit', () => {
    q('.actions .btn:nth-of-type(1)').textContent = 'Get started now';
    expect(resolveAnchor(document, anchor, visible).status).toBe('matched');
  });

  it('detaches when the text changed beyond the threshold', () => {
    q('.actions .btn:nth-of-type(1)').textContent = 'Contact sales';
    expect(resolveAnchor(document, anchor, visible)).toMatchObject({ status: 'detached', method: 'none' });
  });

  it('detaches when the tag changed', () => {
    q('.actions .btn:nth-of-type(1)').outerHTML = '<a class="btn">Get started</a>';
    expect(resolveAnchor(document, anchor, visible).status).toBe('detached');
  });

  it('detaches when the element was removed', () => {
    q('.hero').remove();
    expect(resolveAnchor(document, anchor, visible).status).toBe('detached');
  });

  it('matches when both texts are empty', () => {
    document.body.innerHTML = '<div class="wrap"><img class="logo" src="/l.png" alt=""></div>';
    const img = captureAnchor(q('img'), { clientX: 0, clientY: 0 });
    expect(resolveAnchor(document, img, visible).status).toBe('matched');
  });

  it('reports hidden when the element is not rendered', () => {
    expect(resolveAnchor(document, anchor, { isVisible: () => false }).status).toBe('hidden');
  });

  it('prefers data-review-id over the selector', () => {
    const link = document.querySelectorAll('a.more')[0]!;
    const a = captureAnchor(link, { clientX: 0, clientY: 0 });
    // Insert content before the section so positional selectors would shift.
    q('#features').insertAdjacentHTML('beforebegin', '<section><ul><li>x</li></ul></section>');
    const result = resolveAnchor(document, a, visible);
    expect(result.status).toBe('matched');
    expect(result).toMatchObject({ method: 'reviewId' });
    expect(result.element).toBe(link);
  });

  it('never guesses between identical elements without a unique selector', () => {
    const ambiguous: Anchor = { ...anchor, selector: 'button.btn' };
    q('.actions .btn:nth-of-type(2)').textContent = 'Get started';
    expect(resolveAnchor(document, ambiguous, visible).status).toBe('detached');
  });
});
