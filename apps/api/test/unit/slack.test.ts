import { describe, expect, it } from 'vitest';
import { slackMessage, type SlackCommentAlert } from '../../src/slack';

const alert: SlackCommentAlert = {
  projectId: 'p1',
  projectName: 'Acme <site>',
  number: 7,
  isReply: false,
  isGuest: true,
  author: 'Anna & Co',
  body: 'Button is\n\n<b>too</b> small',
  pageUrl: 'https://staging.acme.dev/pricing/',
  pagePath: '/pricing/',
};

describe('slackMessage', () => {
  it('escapes what people typed and links the page and dashboard', () => {
    const { text, blocks } = slackMessage(alert, 'https://u.github.io/stagepin/');
    const mrkdwn = (blocks[0] as { text: { text: string } }).text.text;
    expect(mrkdwn).toContain('*Acme &lt;site&gt;* · Anna &amp; Co (guest) left comment #7 on <https://staging.acme.dev/pricing/|/pricing/>');
    expect(mrkdwn).toContain('>Button is &lt;b&gt;too&lt;/b&gt; small');
    expect(mrkdwn).toContain('<https://u.github.io/stagepin/projects/p1|Open in');
    expect(text).toBe('Acme <site>: Anna & Co left comment #7 on /pricing/');
  });

  it('says reply for replies and cuts long text', () => {
    const { blocks } = slackMessage({ ...alert, isReply: true, isGuest: false, body: 'x'.repeat(600) }, 'https://d');
    const mrkdwn = (blocks[0] as { text: { text: string } }).text.text;
    expect(mrkdwn).toContain('Anna &amp; Co replied in #7');
    expect(mrkdwn).toContain(`>${'x'.repeat(500)}…`);
  });

  it('says so when a reply opens a resolved comment again', () => {
    expect(slackMessage({ ...alert, isReply: true, reopened: true }, 'https://d').text).toBe('Acme <site>: Anna & Co reopened #7 on /pricing/');
  });
});
