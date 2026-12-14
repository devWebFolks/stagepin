import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, context, dash, signIn, STAGING, widget } from './helpers';

// Project invites (one-time links into one project) and "resolved by" on threads.

// Own address, away from the shared per-IP magic-link limit.
const IP = '203.0.113.71';

let owner: string;
let dev: string;
let stranger: string;
let project: { id: string; publicKey: string };
let other: { id: string };
let devUserId: string;

const tokenOf = (url: string) => url.split('/invite/')[1] ?? '';

beforeAll(async () => {
  owner = await signIn('team-owner@example.com', IP);
  dev = await signIn('team-dev@example.com', IP);
  stranger = await signIn('team-stranger@example.com', IP);
  await dash('PATCH', '/auth/me', owner, { displayName: 'Alex Lebid' });
  await dash('PATCH', '/auth/me', dev, { displayName: 'Dana Dev' });
  project = (await dash('POST', '/projects', owner, { name: 'Team', allowedHosts: ['localhost'] })).body.project;
  other = (await dash('POST', '/projects', owner, { name: 'Other client', allowedHosts: ['localhost'] })).body.project;
  devUserId = (await dash('GET', '/auth/me', dev)).body.user.id;
});

describe('invites', () => {
  let url: string;

  it('only the owner creates invite links', async () => {
    expect((await dash('POST', `/projects/${project.id}/invites`, stranger)).status).toBe(403);
    const res = await dash('POST', `/projects/${project.id}/invites`, owner);
    expect(res.status).toBe(201);
    url = res.body.invite.url;
    expect(url).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
    expect(res.body.team.invites).toHaveLength(1);
    expect(res.body.team.members).toEqual([expect.objectContaining({ name: 'Alex Lebid', role: 'owner', me: true })]);
  });

  it('shows a preview before sign-in', async () => {
    const res = await dash('GET', `/invites/${tokenOf(url)}`, undefined);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ projectName: 'Team', inviterName: 'Alex Lebid', status: 'valid' });
    expect((await dash('GET', '/invites/not-a-token', undefined)).status).toBe(400);
  });

  it('lets the invited dev into that project only', async () => {
    expect((await dash('GET', `/projects/${project.id}`, dev)).status).toBe(403);
    const accepted = await dash('POST', `/invites/${tokenOf(url)}/accept`, dev);
    expect(accepted.status).toBe(200);
    expect(accepted.body.projectId).toBe(project.id);

    const shared = await dash('GET', `/projects/${project.id}`, dev);
    expect(shared.status).toBe(200);
    expect(shared.body.project).toMatchObject({ role: 'member', ownerName: 'Alex Lebid' });
    const list = await dash('GET', '/projects', dev);
    expect(list.body.projects.map((p: { id: string }) => p.id)).toEqual([project.id]);
    expect((await dash('GET', `/projects/${other.id}`, dev)).status).toBe(403);
    const mine = await dash('GET', `/projects/${project.id}`, owner);
    expect(mine.body.project.role).toBe('owner');
  });

  it('works once', async () => {
    const again = await dash('POST', `/invites/${tokenOf(url)}/accept`, stranger);
    expect(again.status).toBe(400);
    expect((await dash('GET', `/invites/${tokenOf(url)}`, undefined)).body.status).toBe('used');
    // The person who used it can open it again and just lands on the project.
    expect((await dash('POST', `/invites/${tokenOf(url)}/accept`, dev)).status).toBe(200);
  });

  it('members work on comments but not on owner settings', async () => {
    expect((await dash('GET', `/projects/${project.id}/comments`, dev)).status).toBe(200);
    expect((await dash('PATCH', `/projects/${project.id}`, dev, { name: 'Hijack' })).status).toBe(403);
    expect((await dash('POST', `/projects/${project.id}/invites`, dev)).status).toBe(403);
    const team = await dash('GET', `/projects/${project.id}/team`, dev);
    expect(team.status).toBe(200);
    expect(team.body.invites).toEqual([]);
    expect(team.body.members.map((m: { name: string }) => m.name)).toEqual(['Alex Lebid', 'Dana Dev']);
    // Widget sign-in works for the invited dev.
    const token = await dash('POST', '/widget/member-token', dev, { projectKey: project.publicKey, origin: STAGING });
    expect(token.status).toBe(200);
  });

  it('revoked links stop working', async () => {
    const created = await dash('POST', `/projects/${project.id}/invites`, owner);
    const revoked = await dash('DELETE', `/projects/${project.id}/invites/${created.body.invite.id}`, owner);
    expect(revoked.body.invites).toHaveLength(0);
    expect((await dash('POST', `/invites/${tokenOf(created.body.invite.url)}/accept`, stranger)).status).toBe(400);
    expect((await dash('GET', `/projects/${project.id}`, stranger)).status).toBe(403);
  });
});

describe('resolved by', () => {
  it('records the member who resolved, in the widget and the dashboard', async () => {
    const token = (await dash('POST', '/widget/member-token', dev, { projectKey: project.publicKey, origin: STAGING })).body.token;
    const posted = await widget('POST', '/comments', token, {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/team/`,
      body: 'Fix the button',
      anchor,
      context,
    });
    expect(posted.status).toBe(201);
    expect(posted.body.comment.resolvedBy).toBeNull();
    const id = posted.body.comment.id;

    const resolved = await widget('PATCH', `/comments/${id}?projectKey=${project.publicKey}`, token, { status: 'resolved' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.comment.resolvedBy).toEqual({ name: 'Dana Dev', avatar: null });

    const rows = await dash('GET', `/projects/${project.id}/comments`, owner);
    expect(rows.body.comments.find((r: { id: string }) => r.id === id)).toMatchObject({
      status: 'resolved',
      resolvedBy: { name: 'Dana Dev' },
      resolvedAt: expect.any(String),
    });

    // Reopening clears it; resolving from the dashboard records the owner.
    await dash('PATCH', `/projects/${project.id}/comments/${id}`, owner, { status: 'open' });
    await dash('PATCH', `/projects/${project.id}/comments/${id}`, owner, { status: 'resolved' });
    const thread = await dash('GET', `/projects/${project.id}/comments/${id}`, owner);
    expect(thread.body.comment.resolvedBy).toMatchObject({ name: 'Alex Lebid' });
  });
});

describe('in review', () => {
  it('a member marks an open thread; rounds, resolving and reopening treat it as unresolved', async () => {
    const memberToken = async (session: string) =>
      (await dash('POST', '/widget/member-token', session, { projectKey: project.publicKey, origin: STAGING })).body.token as string;
    const token = await memberToken(dev);
    const posted = await widget('POST', '/comments', token, {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/review/`,
      body: 'Check the footer',
      anchor,
      context,
    });
    expect(posted.body.comment.inReview).toBeNull();
    const id = posted.body.comment.id as string;
    const patch = (body: object, as = token) => widget('PATCH', `/comments/${id}?projectKey=${project.publicKey}`, as, body);
    const row = async () =>
      (await dash('GET', `/projects/${project.id}/comments`, owner)).body.comments.find((r: { id: string }) => r.id === id);

    const marked = await patch({ inReview: true });
    const mark = { name: 'Dana Dev', avatar: null, at: expect.any(String) };
    expect(marked.body.comment).toMatchObject({ status: 'open', inReview: mark });
    expect(await row()).toMatchObject({ status: 'open', inReview: mark });
    // A second press by someone else does not take it over.
    expect((await patch({ inReview: true }, await memberToken(owner))).body.comment.inReview.name).toBe('Dana Dev');

    // Resolving hides the mark; undoing the resolve brings it back, a plain reopen does not.
    const inbox = (change: object) => dash('PATCH', `/projects/${project.id}/comments`, owner, { ids: [id], ...change });
    await inbox({ status: 'resolved' });
    expect(await row()).toMatchObject({ status: 'resolved', inReview: null });
    await inbox({ status: 'open', inReview: true });
    expect(await row()).toMatchObject({ status: 'open', inReview: { name: 'Dana Dev' } });
    await inbox({ status: 'resolved' });
    await inbox({ status: 'open' });
    expect(await row()).toMatchObject({ status: 'open', inReview: null });

    await inbox({ inReview: true });
    expect((await row()).inReview.name).toBe('Alex Lebid');
    await inbox({ inReview: false });
    expect((await row()).inReview).toBeNull();
  });
});

describe('removing people', () => {
  it('the owner removes a member, who then loses access', async () => {
    const removed = await dash('DELETE', `/projects/${project.id}/members/${devUserId}`, owner);
    expect(removed.status).toBe(200);
    expect(removed.body.members).toHaveLength(1);
    expect((await dash('GET', `/projects/${project.id}`, dev)).status).toBe(403);
    const token = await dash('POST', '/widget/member-token', dev, { projectKey: project.publicKey, origin: STAGING });
    expect(token.status).toBe(403);
  });
});
