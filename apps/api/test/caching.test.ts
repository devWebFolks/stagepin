import { beforeAll, expect, it } from 'vitest';
import { anchor, BASE, dash, DASHBOARD, signIn, STAGING, widget } from './helpers';

// Fewer and lighter requests: preflights and unchanged lists the browser may reuse, and
// changes to many comments at once.

let owner: string;
let stranger: string;
let project: { id: string; publicKey: string };
let member: string;

const rows = async () => (await dash('GET', `/projects/${project.id}/comments`, owner)).body.comments as { id: string; status: string; inReview: unknown }[];

beforeAll(async () => {
  owner = await signIn('caching-owner@example.com', '10.7.0.1');
  stranger = await signIn('caching-stranger@example.com', '10.7.0.1');
  project = (await dash('POST', '/projects', owner, { name: 'Caching', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
});

it('answers an unchanged list with an empty 304 that the page may still read, and a changed one in full', async () => {
  const get = (path: string, token: string, origin: string, tag?: string | null) =>
    fetch(`${BASE}/v1${path}`, { headers: { Origin: origin, Authorization: `Bearer ${token}`, ...(tag ? { 'If-None-Match': tag } : {}) } });
  const list = `/projects/${project.id}/comments`;
  const first = await get(list, owner, DASHBOARD);
  expect(first.headers.get('Cache-Control')).toBe('private, no-cache');
  const tag = first.headers.get('ETag');
  expect(tag).toBeTruthy();

  const again = await get(list, owner, DASHBOARD, tag);
  expect(again.status).toBe(304);
  expect(again.headers.get('Access-Control-Allow-Origin')).toBe(DASHBOARD);
  expect(again.headers.get('Access-Control-Allow-Credentials')).toBe('true');
  expect(await again.text()).toBe('');

  // Knowing the tag does not get anyone past the access check.
  expect((await get(list, stranger, DASHBOARD, tag)).status).toBe(403);
  expect((await get(list, 'nobody', DASHBOARD, tag)).status).toBe(401);
  expect((await get(`/projects/no-such-site/comments`, owner, DASHBOARD)).status).toBe(403);

  const page = `/comments?projectKey=${project.publicKey}&path=/`;
  const pageTag = (await get(page, member, STAGING)).headers.get('ETag');
  expect((await get(page, member, STAGING, pageTag)).status).toBe(304);
  const made = await widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl: `${STAGING}/`, body: 'New', anchor });
  expect(made.status).toBe(201);
  expect((await get(page, member, STAGING, pageTag)).status).toBe(200);
  expect((await get(list, owner, DASHBOARD, tag)).status).toBe(200);
});

it('lets the browser keep a preflight answer for two hours', async () => {
  const res = await fetch(`${BASE}/v1/projects`, { method: 'OPTIONS', headers: { Origin: DASHBOARD } });
  expect(res.headers.get('Access-Control-Max-Age')).toBe('7200');
});

it('changes many comments at once and touches only this site and only what differs', async () => {
  for (const body of ['Two', 'Three']) {
    await widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl: `${STAGING}/`, body, anchor });
  }
  const ids = (await rows()).map((r) => r.id);
  expect(ids).toHaveLength(3);
  const patch = (list: string[], change: object, who = owner, id = project.id) => dash('PATCH', `/projects/${id}/comments`, who, { ids: list, ...change });

  // One is resolved already: resolving all of them keeps its time.
  await patch([ids[0]!], { status: 'resolved' });
  const at = async () => ((await rows()) as unknown as { id: string; resolvedAt: string }[]).find((r) => r.id === ids[0])!.resolvedAt;
  const before = await at();
  const all = await patch(ids, { status: 'resolved' });
  expect(all.body.comments.map((r: { status: string }) => r.status)).toEqual(['resolved', 'resolved', 'resolved']);
  expect(await at()).toBe(before);

  // Reopened and put in review in one go.
  const review = await patch(ids, { status: 'open', inReview: true });
  expect(review.body.comments.every((r: { status: string; inReview: unknown }) => r.status === 'open' && r.inReview)).toBe(true);
  const out = await patch(ids, { inReview: false });
  expect(out.body.comments.some((r: { inReview: unknown }) => r.inReview)).toBe(false);

  // Someone else's site: no way in, and its owner cannot reach these comments through their own.
  expect((await patch(ids, { status: 'resolved' }, stranger)).status).toBe(403);
  const theirs = (await dash('POST', '/projects', stranger, { name: 'Theirs', allowedHosts: ['localhost'] })).body.project;
  await patch(ids, { status: 'resolved' }, stranger, theirs.id);
  expect((await rows()).every((r) => r.status === 'open')).toBe(true);
});
