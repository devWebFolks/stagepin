import { describe, expect, it } from 'vitest';
import { slackApprovalMessage, slackMessage, type SlackCommentAlert } from '../../src/slack';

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
});

describe('slackApprovalMessage', () => {
  const approval = { projectId: 'p1', projectName: 'Acme', author: 'Anna <x>', round: { number: 2, name: 'Round 2' }, approved: true, openComments: 1 };
  const mrkdwn = (message: { blocks: unknown[] }) => (message.blocks[0] as { text: { text: string } }).text.text;

  it('says who approved which round, what is still open, and links the report', () => {
    const message = slackApprovalMessage(approval, 'https://d/');
    expect(message.text).toBe('Acme: Anna <x> approved Round 2');
    expect(mrkdwn(message)).toContain('Anna &lt;x&gt; (guest) approved *Round 2*\n1 comment is still open.');
    expect(mrkdwn(message)).toContain('<https://d/projects/p1/rounds/2|');
  });

  it('says when the approval was taken back', () => {
    const message = slackApprovalMessage({ ...approval, approved: false }, 'https://d');
    expect(message.text).toBe('Acme: Anna <x> withdrew the approval of Round 2');
    expect(mrkdwn(message)).not.toContain('still open');
  });
});
