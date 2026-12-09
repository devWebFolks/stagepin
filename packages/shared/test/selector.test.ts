import { beforeEach, describe, expect, it } from 'vitest';
import { buildSelector, stableClasses } from '../src/anchor';

function q(selector: string): Element {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`fixture element not found: ${selector}`);
  return el;
}

describe('buildSelector', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('prefers a unique stable id', () => {
    document.body.innerHTML = '<main><div class="hero"><button id="cta" class="btn">Go</button></div></main>';
    expect(buildSelector(q('button'))).toBe('#cta');
  });

  it('uses stable classes when they are unique', () => {
    document.body.innerHTML = '<div><a class="nav-link">A</a><button class="btn primary">B</button></div>';
    expect(buildSelector(q('button'))).toBe('button.btn.primary');
  });

  it('skips Webflow-generated ids and classes', () => {
    document.body.innerHTML =
      '<section><div id="w-node-abc123" class="w-abcdef1234 card"><a class="link w--current">Go</a></div></section>';
    const sel = buildSelector(q('a'));
    expect(sel).not.toContain('w-node');
    expect(sel).not.toContain('w-abcdef1234');
    expect(sel).not.toContain('w--current');
    expect(document.querySelectorAll(sel)).toHaveLength(1);
  });

  it('skips state classes but keeps combo classes', () => {
    document.body.innerHTML = '<button class="btn is-primary is-active">B</button>';
    expect(stableClasses(q('button'))).toEqual(['btn', 'is-primary']);
  });

  it('uses :nth-of-type for identical siblings', () => {
    document.body.innerHTML =
      '<ul class="list"><li><a class="item">One</a></li><li><a class="item">Two</a></li><li><a class="item">Three</a></li></ul>';
    const third = document.querySelectorAll('a.item')[2]!;
    const sel = buildSelector(third);
    expect(sel).toContain(':nth-of-type(3)');
    expect(document.querySelector(sel)).toBe(third);
    expect(document.querySelectorAll(sel)).toHaveLength(1);
  });

  it('anchors the path at the nearest stable id ancestor', () => {
    document.body.innerHTML =
      '<div id="pricing"><div class="row"><span>a</span><span>b</span></div></div><div class="row"><span>a</span><span>b</span></div>';
    const target = document.querySelectorAll('#pricing span')[1]!;
    const sel = buildSelector(target);
    expect(sel.startsWith('#pricing')).toBe(true);
    expect(document.querySelector(sel)).toBe(target);
  });

  it('never uses inline styles or data-w-id', () => {
    document.body.innerHTML =
      '<div><p data-w-id="123-abc" style="color:red">x</p><p data-w-id="456-def" style="color:blue">y</p></div>';
    const sel = buildSelector(document.querySelectorAll('p')[1]!);
    expect(sel).not.toMatch(/style|data-w-id/);
    expect(document.querySelectorAll(sel)).toHaveLength(1);
  });

  it('escapes ids that are not valid identifiers', () => {
    document.body.innerHTML = '<div id="1st:item">x</div>';
    const el = q('div');
    expect(document.querySelector(buildSelector(el))).toBe(el);
  });
});
