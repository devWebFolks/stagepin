import { describe, expect, it } from 'vitest';
import { findPreviewImage } from '../../src/preview-image';

const page = new URL('https://acme.webflow.io/about/');

describe('findPreviewImage', () => {
  it('reads og:image in any attribute order and makes it absolute', () => {
    expect(findPreviewImage('<head><meta content="/img/og.png" property="og:image"></head>', page)).toBe('https://acme.webflow.io/img/og.png');
  });
  it('falls back to twitter:image and decodes &amp;', () => {
    expect(findPreviewImage(`<meta name='twitter:image' content='https://cdn.example.com/a.jpg?w=1&amp;h=2'>`, page)).toBe(
      'https://cdn.example.com/a.jpg?w=1&h=2',
    );
  });
  it('prefers og:image over twitter:image', () => {
    const html = '<meta name="twitter:image" content="https://x.com/t.png"><meta property="og:image" content="https://x.com/o.png">';
    expect(findPreviewImage(html, page)).toBe('https://x.com/o.png');
  });
  it('ignores plain http and pages without one', () => {
    expect(findPreviewImage('<meta property="og:image" content="http://x.com/o.png">', page)).toBeNull();
    expect(findPreviewImage('<title>Acme</title>', page)).toBeNull();
  });
});
