import { beforeAll, expect, it } from 'vitest';
import { anchor, context, dash, signIn, STAGING, widget } from './helpers';

// Unread marks: each person has their own, a thread becomes unread again with a reply by
// someone else, and nobody's own words are news to them.

let owner: string;
let member: string;
let project: { id: string; publicKey: string };
let reviewToken: string;
let ann: string;

type Comment = { id: string; unread: boolean; newReplies: number; createdAt: string; replies: { createdAt: string }[] };

const q = (path: string, more = '') => `${path}?projectKey=${project.publicKey}${more}`;

async function guest(name: string, email?: string) {
  const { token } = (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken })).body;
  await widget('PATCH', '/guest/me', token, { projectKey: project.publicKey, displayName: name, ...(email ? { email } : {}) });
  return token as string;
}

async function post(token: string, body: string, { parentId, page = '/a/' }: { parentId?: string; page?: string } = {}) {
  const res = await widget('POST', '/comments', token, {
    projectKey: project.publicKey,
    pageUrl: STAGING + page,
    body,
    ...(parentId ? { parentId } : { anchor, context }),
  });
  expect(res.status).toBe(201);
  return (res.body.comment ?? res.body.reply) as Comment;
}

const page = async (token: string, path = '/a/') =>
  (await widget('GET', q('/comments', `&path=${path}`), token)).body as { comments: Comment[]; unreadElsewhere: number };
const marks = async (token: string, id: string) => {
  const { unread, newReplies } = (await page(token)).comments.find((c) => c.id === id)!;
  return { unread, newReplies };
};
const row = async (id: string) => (await dash('GET', `/projects/${project.id}/comments`, owner)).body.comments.find((c: Comment) => c.id === id) as Comment;
const siteUnread = async () => (await dash('GET', '/projects', owner)).body.projects.find((p: { id: string }) => p.id === project.id).unread;
const read = (token: string, body: object) => widget('POST', q('/comments/read'), token, body);

beforeAll(async () => {
  owner = await signIn('reads-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'Reads', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  reviewToken = (await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'All', targetUrl: `${STAGING}/a/` })).body.token;
  ann = await guest('Ann');
});

it('a comment is unread for everyone but its author, until each opens it', async () => {
  const c = await post(ann, 'First');
  const ben = await guest('Ben');
  expect(c).toMatchObject({ unread: false });
  expect(await marks(ann, c.id)).toEqual({ unread: false, newReplies: 0 });
  expect(await marks(member, c.id)).toEqual({ unread: true, newReplies: 0 });
  expect(await row(c.id)).toMatchObject({ unread: true, newReplies: 0 });
  expect(await siteUnread()).toBe(1);

  expect((await read(member, { id: c.id, until: c.createdAt })).status).toBe(200);
  expect(await marks(member, c.id)).toEqual({ unread: false, newReplies: 0 });
  // The widget and the dashboard are the same person.
  expect(await row(c.id)).toMatchObject({ unread: false });
  expect(await siteUnread()).toBe(0);
  expect(await marks(ben, c.id)).toEqual({ unread: true, newReplies: 0 });
});

it('a reply makes it unread again, also when resolved, and counts the new ones', async () => {
  const c = await post(ann, 'Second');
  const first = await post(member, 'On it', { parentId: c.id });
  await read(ann, { id: c.id, until: first.createdAt });
  await post(member, 'Done', { parentId: c.id });
  await post(ann, 'Thanks', { parentId: c.id });
  await widget('PATCH', q(`/comments/${c.id}`), member, { status: 'resolved' });
  expect(await marks(ann, c.id)).toEqual({ unread: true, newReplies: 1 });

  // Marking up to an older message takes nothing back and covers nothing newer.
  await read(ann, { id: c.id, until: c.createdAt });
  expect(await marks(ann, c.id)).toEqual({ unread: true, newReplies: 1 });

  await dash('POST', `/projects/${project.id}/comments/read`, owner, { id: c.id, until: c.createdAt });
  expect(await row(c.id)).toMatchObject({ unread: true, newReplies: 1 });
});

it('counts other pages apart, and marks the whole site as read at once', async () => {
  await post(ann, 'Elsewhere', { page: '/b/' });
  expect((await page(member)).unreadElsewhere).toBe(1);
  expect((await page(ann)).unreadElsewhere).toBe(0);
  expect((await page(member, '/b/')).unreadElsewhere).toBeGreaterThan(0);

  expect((await read(member, { all: true })).status).toBe(200);
  expect(await page(member)).toMatchObject({ unreadElsewhere: 0 });
  expect((await page(member)).comments.some((c) => c.unread)).toBe(false);
  expect(await siteUnread()).toBe(0);
  const next = await post(ann, 'After that');
  expect(await marks(member, next.id)).toEqual({ unread: true, newReplies: 0 });
});

it('a guest keeps what they had read when they give an email', async () => {
  const c = await post(member, 'For Cat');
  const cat = await guest('Cat');
  await read(cat, { id: c.id, until: c.createdAt });
  await widget('PATCH', '/guest/me', cat, { projectKey: project.publicKey, displayName: 'Cat', email: 'reads-cat@example.com' });
  expect(await marks(cat, c.id)).toEqual({ unread: false, newReplies: 0 });
});

it('takes marks only from people on the site, and only for its comments', async () => {
  const c = await post(ann, 'Private');
  expect((await widget('POST', q('/comments/read'), undefined, { all: true })).status).toBe(401);
  expect((await read(member, { id: c.id, until: 'yesterday' })).status).toBe(400);
  const stranger = await signIn('reads-stranger@example.com');
  expect((await dash('POST', `/projects/${project.id}/comments/read`, stranger, { all: true })).status).toBe(403);
  // A time to come does not hide what is written later.
  await read(member, { id: c.id, until: '2999-01-01T00:00:00.000Z' });
  await post(ann, 'One more', { parentId: c.id });
  expect(await marks(member, c.id)).toEqual({ unread: true, newReplies: 1 });
});
