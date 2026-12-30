import { describe, expect, it } from 'vitest';
import { signInHtml, textToHtml } from '../../src/mail-html';
import { mentionMail } from '../../src/people';
import { inviteMail } from '../../src/team';

const dashboardUrl = 'https://example.com/stagepin/';

describe('email HTML', () => {
  it('shows the sign-in code and links the button to the sign-in link', () => {
    const html = signInHtml({ dashboardUrl, code: '123456', link: 'https://api.example.com/v1/auth/verify?token=a&next=%2F' });
    expect(html).toContain('>123456</td>');
    expect(html).toContain('href="https://api.example.com/v1/auth/verify?token=a&amp;next=%2F"');
    expect(html).toContain('src="https://example.com/stagepin/apple-touch-icon.png"');
  });

  it('turns a "Label:" line followed by a URL into a button and escapes names', () => {
    const mail = inviteMail({ projectName: 'Site <b>x</b>', inviterName: 'Ann & Co', url: 'https://example.com/invite/abc' });
    const html = textToHtml({ dashboardUrl, ...mail });
    expect(html).toContain('>Join the site</a>');
    expect(html).toContain('href="https://example.com/invite/abc"');
    expect(html).toContain('Ann &amp; Co');
    expect(html).not.toContain('<b>x</b>');
    // The "ignore this email" line moves under the card.
    expect(html).toContain('If you did not expect it, ignore this email.');
  });

  it('a client gets the agency name and no product logo, with the reason under the card', () => {
    const mail = mentionMail({ projectName: 'Acme', authorName: 'Ann', body: 'Look', number: 3 }, { page: 'https://a.example/#x', dashboard: null });
    const html = textToHtml({ dashboardUrl, brand: 'WebFolks', ...mail });
    expect(html).toContain('>WebFolks</td>');
    expect(html).not.toMatch(/bitmorepop<|apple-touch-icon/);
    expect(html).toContain('You get this email because Ann mentioned you.</td>');
  });
});
