import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, context, dash, PNG, signIn, STAGING, upload, widget } from './helpers';

// Versions are review rounds: new comments go to the current one, a new version takes the
// unresolved threads with it, earlier versions are read only and visible to the team only.

let owner: string;
let project: { id: string; publicKey: string };
let member: string;
let guest: string;

const q = (path: string) => `${path}?projectKey=${project.publicKey}`;
const list = (token: string, version?: number) =>
  widget('GET', `/comments?projectKey=${project.publicKey}&path=/v/${version ? `&version=${version}` : ''}`, token);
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
  owner = await signIn('versions-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'Versions', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/v/` });
  guest = (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: link.body.token })).body.token;
  await widget('PATCH', '/guest/me', guest, { projectKey: project.publicKey, displayName: 'Gail' });
});

describe('versions', () => {
  let kept: { id: string };
  let settled: { id: string };
  let shot: { id: string };

  it('a new project starts at Round 1', async () => {
    const res = await dash('GET', `/projects/${project.id}/versions`, owner);
    expect(res.body.versions).toEqual([expect.objectContaining({ number: 1, name: 'Round 1', open: 0, total: 0 })]);
    expect((await widget('GET', q('/versions'), guest)).body).toEqual({
      versions: [{ number: 1, name: 'Round 1' }],
      current: 1,
      approval: { open: 0, approvedAt: null },
    });
  });

  it('a new version carries unresolved threads with their replies and leaves resolved ones', async () => {
    kept = await root(guest, 'Still open');
    await widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl: `${STAGING}/v/`, body: 'On it', parentId: kept.id });
    const { screenshotPath } = (await upload(project.publicKey, member, PNG)).body;
    shot = await root(member, 'With a screenshot', { screenshotPath });
    settled = await root(member, 'Done');
    await widget('PATCH', q(`/comments/${settled.id}`), member, { status: 'resolved' });
    await widget('PATCH', q(`/comments/${shot.id}`), member, { status: 'resolved' });

    const created = await dash('POST', `/projects/${project.id}/versions`, owner, { name: 'After the call' });
    expect(created.status).toBe(201);
    expect(created.body.versions.map((v: { number: number; name: string; open: number; total: number }) => [v.number, v.name, v.open, v.total])).toEqual([
      [2, 'After the call', 1, 1],
      [1, 'Round 1', 0, 2],
    ]);

    const current = await list(member);
    expect(ids(current)).toEqual([kept.id]);
    expect(current.body.comments[0].replies).toHaveLength(1);
    expect(ids(await list(member, 1))).toEqual([shot.id, settled.id]);

    const table = await dash('GET', `/projects/${project.id}/comments`, owner);
    const row = (id: string) => table.body.comments.find((c: { id: string }) => c.id === id);
    expect(row(kept.id)).toMatchObject({ versionNumber: 2, versionName: 'After the call' });
    expect(row(settled.id)).toMatchObject({ versionNumber: 1, versionName: 'Round 1' });
  });

  it('new comments go to the current version, with an unnamed version called by its number', async () => {
    await dash('POST', `/projects/${project.id}/versions`, owner, {});
    const fresh = await root(guest, 'In v3');
    expect(ids(await list(member, 3))).toEqual(expect.arrayContaining([kept.id, fresh.id]));
    expect((await widget('GET', q('/versions'), member)).body).toEqual({
      versions: [
        { number: 3, name: 'Round 3' },
        { number: 2, name: 'After the call' },
        { number: 1, name: 'Round 1' },
      ],
      current: 3,
    });
  });

  it('guests see the current version only', async () => {
    expect((await widget('GET', q('/versions'), guest)).body.versions).toEqual([{ number: 3, name: 'Round 3' }]);
    expect((await list(guest, 1)).body.error.code).toBe('forbidden');
    expect(ids(await list(guest))).not.toContain(settled.id);
    expect((await widget('GET', q(`/comments/${shot.id}/screenshot`), guest)).status).toBe(400);
    expect((await widget('GET', q(`/comments/${shot.id}/screenshot`), member)).status).toBe(200);
    expect((await list(member, 9)).body.error.code).toBe('validation');
  });

  it('an earlier version is read only; reopening brings the thread into the current one', async () => {
    const reply = await widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl: `${STAGING}/v/`, body: 'Late', parentId: settled.id });
    expect(reply.body.error.code).toBe('validation');
    expect((await widget('PATCH', q(`/comments/${settled.id}`), member, { body: 'Changed' })).body.error.code).toBe('validation');
    expect((await widget('DELETE', q(`/comments/${settled.id}`), member)).body.error.code).toBe('validation');

    const reopened = await widget('PATCH', q(`/comments/${settled.id}`), member, { status: 'open' });
    expect(reopened.body.comment.status).toBe('open');
    expect(ids(await list(member))).toContain(settled.id);
    expect(ids(await list(member, 1))).toEqual([shot.id]);

    // The dashboard reopens the same way.
    expect((await dash('PATCH', `/projects/${project.id}/comments/${shot.id}`, owner, { status: 'open' })).status).toBe(200);
    expect(ids(await list(guest))).toContain(shot.id);
  });

  it('the dashboard reads one thread with its replies and its screenshot', async () => {
    const res = await dash('GET', `/projects/${project.id}/comments/${kept.id}`, owner);
    expect(res.body.comment).toMatchObject({ id: kept.id, body: 'Still open', replies: [expect.objectContaining({ body: 'On it' })] });
    const shotRes = await fetch(`http://localhost:8788/v1/projects/${project.id}/comments/${shot.id}/screenshot`, {
      headers: { Origin: 'http://localhost:5173', Authorization: `Bearer ${owner}` },
    });
    expect(shotRes.status).toBe(200);
    expect(shotRes.headers.get('content-type')).toBe('image/png');

    const stranger = await signIn('versions-stranger@example.com');
    expect((await dash('GET', `/projects/${project.id}/comments/${kept.id}`, stranger)).status).toBe(403);
    expect((await dash('POST', `/projects/${project.id}/versions`, stranger, {})).status).toBe(403);
  });
});

describe('review links', () => {
  it('count the comments each guest wrote', async () => {
    const res = await dash('GET', `/projects/${project.id}/review-links`, owner);
    const guests = res.body.links.flatMap((l: { guests: unknown[] }) => l.guests);
    expect(guests).toEqual(expect.arrayContaining([expect.objectContaining({ displayName: 'Gail', comments: 2 })]));
  });
});
