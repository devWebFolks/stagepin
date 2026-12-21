import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { digestMail } from '../src/digest';
import { anchor, BASE, context, CRON_SECRET, dash, MAIL_LOG, signIn, STAGING, widget } from './helpers';

// What the dashboard's project list and inbox are built on: install status, last activity,
// the same change on several comments, and the email digest for the team.

const OWNER = 'inbox-owner@example.com';
let owner: string;
let project: { id: string; publicKey: string };
let guest: string;

async function comment(token: string, body: string, parentId?: string) {
  const res = await widget('POST', '/comments', token, {
    projectKey: project.publicKey,
    pageUrl: `${STAGING}/inbox/`,
    body,
    ...(parentId ? { parentId } : { anchor, context }),
  });
  expect(res.status).toBe(201);
  return (res.body.comment ?? res.body.reply) as { id: string; number: number };
}
const load = async () => (await dash('GET', `/projects/${project.id}`, owner)).body.project;
const bulk = (ids: string[], change: object, who = owner) => dash('PATCH', `/projects/${project.id}/comments`, who, { ids, ...change });
const digest = async (secret = CRON_SECRET) =>
  fetch(`${BASE}/v1/internal/digest`, { method: 'POST', headers: { 'X-Cron-Secret': secret } });
const digests = () => readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`notice to=${OWNER}`));

beforeAll(async () => {
  owner = await signIn(OWNER);
  project = (await dash('POST', '/projects', owner, { name: 'Inbox', allowedHosts: ['localhost'] })).body.project;
  const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/inbox/` });
  guest = (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: link.body.token })).body.token;
  await widget('PATCH', '/guest/me', guest, { projectKey: project.publicKey, displayName: 'Ivy' });
});

describe('project status', () => {
  it('becomes installed when the widget starts on a staging host, and only there', async () => {
    expect(await load()).toMatchObject({ widgetSeenAt: null, lastCommentAt: null, lastGuestCommentAt: null });
    expect((await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey }, 'https://elsewhere.example')).status).toBe(403);
    expect((await load()).widgetSeenAt).toBeNull();
    expect((await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey })).status).toBe(200);
    const { widgetSeenAt } = await load();
    expect(Date.now() - Date.parse(widgetSeenAt)).toBeLessThan(60_000);
    // Further page views within five minutes do not write again.
    await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey });
    expect((await load()).widgetSeenAt).toBe(widgetSeenAt);
  });
});

describe('the same change on several comments', () => {
  it('resolves, reopens and deletes them, in this project only', async () => {
    const ids = [(await comment(guest, 'One')).id, (await comment(guest, 'Two')).id];
    const other = (await comment(guest, 'Three')).id;
    const pick = (res: { body: { comments: { id: string }[] } }) => res.body.comments.filter((c) => ids.includes(c.id));

    const resolved = await bulk(ids, { status: 'resolved' });
    expect(resolved.status).toBe(200);
    expect(pick(resolved)).toEqual(ids.map(() => expect.objectContaining({ status: 'resolved', hasScreenshot: false })));
    expect(resolved.body.comments.find((c: { id: string }) => c.id === other).status).toBe('open');

    expect(pick(await bulk(ids, { status: 'open' }))).toEqual(ids.map(() => expect.objectContaining({ status: 'open' })));

    expect((await bulk([], { status: 'resolved' })).body.error.code).toBe('validation');
    expect((await bulk(ids, {})).body.error.code).toBe('validation');

    const stranger = await signIn('inbox-stranger@example.com');
    expect((await bulk(ids, { status: 'resolved' }, stranger)).status).toBe(403);
    const theirs = (await dash('POST', '/projects', stranger, { name: 'Theirs', allowedHosts: ['localhost'] })).body.project;
    await dash('PATCH', `/projects/${theirs.id}/comments`, stranger, { ids, status: 'resolved' });
    const after = await dash('GET', `/projects/${project.id}/comments`, owner);
    expect(pick(after).map((c) => (c as unknown as { status: string }).status)).toEqual(['open', 'open']);

    const extra = [(await comment(guest, 'Four')).id, (await comment(guest, 'Five')).id];
    const remove = (from: string, who: string, gone: string[]) => dash('POST', `/projects/${from}/comments/delete`, who, { ids: gone });
    const left = (res: { body: { comments: { id: string }[] } }) => res.body.comments.map((c) => c.id).sort();
    expect((await remove(project.id, stranger, extra)).status).toBe(403);
    await remove(theirs.id, stranger, extra);
    expect(left(await dash('GET', `/projects/${project.id}/comments`, owner))).toEqual([...ids, other, ...extra].sort());
    expect(left(await remove(project.id, owner, extra))).toEqual([...ids, other].sort());
    // Again, as when two people delete the same comments.
    expect((await remove(project.id, owner, extra)).status).toBe(200);
    expect((await remove(project.id, owner, [])).body.error.code).toBe('validation');

    const { lastCommentAt, lastGuestCommentAt } = await load();
    expect(lastCommentAt).toEqual(expect.any(String));
    expect(lastGuestCommentAt).toBe(lastCommentAt);
  });
});

describe('email digest', () => {
  it('needs the cron secret', async () => {
    expect((await digest('wrong')).status).toBe(401);
  });

  it('sends one email per project for what guests wrote, once', async () => {
    const member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
    expect((await digest()).status).toBe(200);
    expect(digests()).toHaveLength(1);
    expect(digests()[0]).toContain('subject=Inbox: 3 new comments from Ivy');

    await digest();
    expect(digests()).toHaveLength(1);

    // The team's own comments are not news to the team.
    const own = await comment(member, 'From us');
    await digest();
    expect(digests()).toHaveLength(1);

    await comment(guest, 'Thanks', own.id);
    await digest();
    expect(digests()).toHaveLength(2);
    expect(digests()[1]).toContain('subject=Inbox: 1 new reply from Ivy');
  });

  it('keeps what a guest types on one line and shortens long lists', () => {
    const item = { author: 'Eve\nBcc: x', body: 'Hi\n\nSubject: y', pagePath: '/', number: 4, isReply: false };
    const mail = digestMail({ projectId: 'p1', projectName: 'Acme', items: Array.from({ length: 12 }, () => item) }, 'https://dash.test');
    expect(mail.subject).toBe('Acme: 12 new comments from Eve Bcc: x');
    expect(mail.text).toContain('Eve Bcc: x left comment #4 on home\nHi Subject: y');
    expect(mail.text).toContain('And 2 more.');
    expect(mail.text).toContain('https://dash.test/projects/p1');
  });
});
