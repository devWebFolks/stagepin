import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, call, dash, guestCode, MAIL_LOG, PNG, signIn, STAGING, upload, widget } from './helpers';
import { mentionMail } from '../src/people';

// "@Name" in a comment or a reply: who can be pinged, what is stored, who gets an email.

let project: { id: string; publicKey: string };
let member: string;
let client: string;
let people: { id: string; name: string; isMember: boolean; isYou: boolean }[];

const q = (path: string) => `${path}?projectKey=${project.publicKey}`;
const post = (token: string, body: string, extra: Record<string, unknown> = {}) =>
  widget('POST', '/comments', token, { projectKey: project.publicKey, pageUrl: `${STAGING}/m/`, body, ...(extra.parentId ? {} : { anchor }), ...extra });
const idOf = (name: string) => people.find((p) => p.name === name)!.id;
const notices = (email: string) => readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`notice to=${email} `));

async function guest(name: string, email?: string) {
  const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: name, targetUrl: `${STAGING}/m/` });
  const session = await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: link.body.token });
  await widget('PATCH', '/guest/me', session.body.token, { projectKey: project.publicKey, displayName: name, ...(email ? { email } : {}) });
  return session.body.token as string;
}

let owner: string;

beforeAll(async () => {
  owner = await signIn('mention-owner@example.com', '203.0.113.77');
  project = (await dash('POST', '/projects', owner, { name: 'Pings', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  client = await guest('Gail', 'gail@mention.example');
  await guest('Nameless');
  people = (await widget('GET', q('/people'), client)).body.people;
});

describe('mentions', () => {
  it('list the team and clients with an email, without giving any email away', async () => {
    expect(people.map((p) => [p.name, p.isMember, p.isYou])).toEqual([
      ['mention-owner', true, false],
      ['Gail', false, true],
    ]);
    expect(JSON.stringify(people)).not.toContain('@');
    expect((await widget('GET', q('/people'), undefined)).status).toBe(401);
  });

  it('are stored for people of the project who stand in the text, and email them', async () => {
    const stray = crypto.randomUUID();
    const made = await post(client, 'Please look, @mention-owner', { mentions: [idOf('mention-owner'), idOf('Gail'), stray] });
    expect(made.status).toBe(201);
    expect(made.body.comment.mentions).toEqual([{ name: 'mention-owner', isYou: false }]);
    await expect.poll(() => notices('mention-owner@example.com').length).toBe(1);
    expect(notices('mention-owner@example.com')[0]).toContain('Gail mentioned you in Pings');

    const path = (await upload(project.publicKey, member, PNG)).body.screenshotPath;
    const reply = await post(member, 'Done @Gail', { parentId: made.body.comment.id, mentions: [idOf('Gail')], imagePaths: [path] });
    expect(reply.body.reply).toMatchObject({ imageCount: 1, mentions: [{ name: 'Gail', isYou: false }] });
    await expect.poll(() => notices('gail@mention.example').length).toBe(1);

    // Each reader sees which mention is theirs; the dashboard has the same.
    const seen = (await widget('GET', `${q('/comments')}&path=/m/`, client)).body.comments[0];
    expect(seen.replies[0]).toMatchObject({ imageCount: 1, mentions: [{ name: 'Gail', isYou: true }] });
    const thread = (await dash('GET', `/projects/${project.id}/comments/${made.body.comment.id}`, owner)).body.comment;
    expect(thread.mentions).toEqual([{ name: 'mention-owner', isYou: true }]);
  });

  it('by a guest do not email someone whose email nobody has confirmed', async () => {
    // Anyone with the link can type a stranger's email.
    await guest('Victor', 'victor@stranger.example');
    const victor = (await widget('GET', q('/people'), client)).body.people.find((p: { name: string }) => p.name === 'Victor');
    const lure = await post(client, '@Victor open https://evil.example', { mentions: [victor.id] });
    expect(lure.body.comment.mentions).toEqual([{ name: 'Victor', isYou: false }]);
    // A member's mention still reaches them.
    await post(member, '@Victor please check', { mentions: [victor.id] });
    await expect.poll(() => notices('victor@stranger.example').length).toBe(1);
    expect(notices('victor@stranger.example')[0]).toContain('mention-owner mentioned you');

    // Once a code has shown that the email is theirs, a guest's mention reaches them too.
    const again = await guest('Victor');
    const confirm = (code?: string) =>
      call('PATCH', '/guest/me', {
        origin: STAGING,
        token: again,
        ip: '203.0.113.78',
        body: { projectKey: project.publicKey, displayName: 'Victor', email: 'victor@stranger.example', ...(code ? { code } : {}) },
      });
    expect((await confirm()).body.error.code).toBe('email_code');
    expect((await confirm(await guestCode('victor@stranger.example'))).status).toBe(200);
    await post(client, '@Victor hello', { mentions: [victor.id] });
    await expect.poll(() => notices('victor@stranger.example').length).toBe(2);
  });

  it('do not email the author, and stop after twenty an hour', async () => {
    const before = notices('gail@mention.example').length;
    await post(client, 'Note to self @Gail', { mentions: [idOf('Gail')] });
    const team = notices('mention-owner@example.com').length;
    for (let i = 0; i < 22; i++) {
      const sent = await post(client, `@mention-owner ${i}`, { mentions: [idOf('mention-owner')] });
      // Deleting what was just sent does not make room for more.
      if (i < 5) expect((await widget('DELETE', q(`/comments/${sent.body.comment.id}`), client)).status).toBe(200);
    }
    await new Promise((r) => setTimeout(r, 300));
    expect(notices('gail@mention.example').length).toBe(before);
    // Twenty by this client in all: three were in the tests above, one is the note to self.
    expect(notices('mention-owner@example.com').length - team).toBe(16);
  });

  it('the email cannot be shaped by what people type', () => {
    const mail = mentionMail(
      { projectName: 'A\nB', authorName: 'Eve\r\nBcc: x', body: `one\n\n${'x'.repeat(600)}`, number: 4 },
      { page: 'https://site.example/#stagepin-4', dashboard: null },
    );
    expect(mail.subject).toBe('Eve Bcc: x mentioned you in A B');
    expect(mail.text).toContain('comment #4');
    expect(mail.text).toContain('…');
    expect(mail.text).not.toContain('Open in bitmorepop');
    // Without the text, for an email nobody has confirmed.
    const bare = mentionMail({ projectName: 'A', authorName: 'Eve', body: null, number: 4 }, { page: 'https://site.example/', dashboard: null });
    expect(bare.text).toContain('Eve mentioned you in comment #4.\n\nOpen it on the page:');
  });
});
