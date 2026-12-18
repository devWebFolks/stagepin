import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, context, dash, PNG, signIn, STAGING, upload, widget } from './helpers';

// A project has one list of comments: the team and its clients see the same threads, open
// and resolved, until a thread is deleted.

let owner: string;
let project: { id: string; publicKey: string };
let member: string;
let guest: string;

const q = (path: string) => `${path}?projectKey=${project.publicKey}`;
const list = (token: string, query = '&path=/v/') => widget('GET', `/comments?projectKey=${project.publicKey}${query}`, token);
const ids = (res: { body: { comments: { id: string }[] } }) => res.body.comments.map((c) => c.id);

async function root(token: string, body = 'Root', extra: Record<string, unknown> = {}) {
  const res = await widget('POST', '/comments', token, {
    projectKey: project.publicKey,
    pageUrl: `${STAGING}/v/`,
    body,
    anchor,
    context,
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body.comment as { id: string; number: number };
}

beforeAll(async () => {
  owner = await signIn('list-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'One list', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/v/` });
  guest = (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: link.body.token })).body.token;
  await widget('PATCH', '/guest/me', guest, { projectKey: project.publicKey, displayName: 'Gail' });
});

describe('the list', () => {
  let kept: { id: string };
  let settled: { id: string; number: number };
  let shot: { id: string };

  it('members and guests see open and resolved threads alike', async () => {
    kept = await root(guest, 'Still open');
    await widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl: `${STAGING}/v/`, body: 'On it', parentId: kept.id });
    const { screenshotPath } = (await upload(project.publicKey, member, PNG)).body;
    shot = await root(member, 'With a screenshot', { screenshotPath });
    settled = await root(member, 'Done');
    await widget('PATCH', q(`/comments/${settled.id}`), member, { status: 'resolved' });
    await widget('PATCH', q(`/comments/${shot.id}`), member, { status: 'resolved' });

    for (const token of [member, guest]) {
      const page = await list(token);
      expect(ids(page)).toEqual([kept.id, shot.id, settled.id]);
      expect(page.body.comments[0].replies).toHaveLength(1);
      const all = await list(token, '');
      expect(ids(all)).toEqual([kept.id, shot.id, settled.id]);
      expect(all.body.pages).toEqual([expect.objectContaining({ pagePath: '/v/', open: 1, total: 3 })]);
      expect((await widget('GET', q(`/comments/${shot.id}/screenshot`), token)).status).toBe(200);
    }
  });

  it('the project shows a picture of the site: the newest screenshot, from a wide screen if there is one', async () => {
    const preview = async () => (await dash('GET', `/projects/${project.id}`, owner)).body.project.previewCommentId;
    expect(await preview()).toBe(shot.id);
    const withShot = async (viewport: { w: number; h: number }) =>
      root(member, 'For the picture', {
        screenshotPath: (await upload(project.publicKey, member, PNG)).body.screenshotPath,
        context: { ...context, viewport },
      });
    const wide = await withShot({ w: 1440, h: 900 });
    const narrow = await withShot({ w: 390, h: 844 });
    expect(await preview()).toBe(wide.id);
    const del = await dash('POST', `/projects/${project.id}/comments/delete`, owner, { ids: [wide.id, narrow.id] });
    expect(del.status).toBe(200);
    expect(await preview()).toBe(shot.id);
  });

  it('a resolved thread can still be answered and reopened', async () => {
    const reply = await widget('POST', '/comments', guest, { projectKey: project.publicKey, pageUrl: `${STAGING}/v/`, body: 'Late', parentId: settled.id });
    expect(reply.status).toBe(201);
    const reopened = await widget('PATCH', q(`/comments/${settled.id}`), guest, { status: 'open' });
    expect(reopened.body.comment).toMatchObject({ status: 'open', number: settled.number });
  });

  it('a thread deleted in the dashboard leaves the site for everyone', async () => {
    const res = await dash('POST', `/projects/${project.id}/comments/delete`, owner, { ids: [settled.id] });
    expect(ids(res)).not.toContain(settled.id);
    for (const token of [member, guest]) expect(ids(await list(token))).toEqual([kept.id, shot.id]);
  });

  it('the dashboard reads one thread with its replies and its screenshot', async () => {
    const res = await dash('GET', `/projects/${project.id}/comments/${kept.id}`, owner);
    expect(res.body.comment).toMatchObject({ id: kept.id, body: 'Still open', replies: [expect.objectContaining({ body: 'On it' })] });
    const shotRes = await fetch(`http://localhost:8788/v1/projects/${project.id}/comments/${shot.id}/screenshot`, {
      headers: { Origin: 'http://localhost:5173', Authorization: `Bearer ${owner}` },
    });
    expect(shotRes.status).toBe(200);
    expect(shotRes.headers.get('content-type')).toBe('image/png');

    const stranger = await signIn('list-stranger@example.com');
    expect((await dash('GET', `/projects/${project.id}/comments/${kept.id}`, stranger)).status).toBe(403);
  });
});

describe('review links', () => {
  it('count the comments each guest wrote, without what went with a deleted thread', async () => {
    const res = await dash('GET', `/projects/${project.id}/review-links`, owner);
    const guests = res.body.links.flatMap((l: { guests: unknown[] }) => l.guests);
    expect(guests).toEqual(expect.arrayContaining([expect.objectContaining({ displayName: 'Gail', comments: 1 })]));
  });
});
