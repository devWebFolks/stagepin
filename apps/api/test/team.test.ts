import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, context, dash, MAIL_LOG, signIn, STAGING, widget } from './helpers';

// Project invites (one-time links into one project, for one email) and "resolved by" on threads.

// Own address, away from the shared per-IP magic-link limit.
const IP = '203.0.113.71';

let owner: string;
let dev: string;
let stranger: string;
let project: { id: string; publicKey: string };
let other: { id: string };
let devUserId: string;

const notices = (email: string) => readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`notice to=${email} `));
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

  const invite = (session: string, email?: string) => dash('POST', `/projects/${project.id}/invites`, session, email ? { email } : {});

  it('an invite is always for an email', async () => {
    expect((await invite(stranger, 'team-dev@example.com')).status).toBe(403);
    expect((await invite(owner)).status).toBe(400);
    const res = await invite(owner, 'Team-Dev@Example.com');
    expect(res.status).toBe(201);
    url = res.body.invite.url;
    expect(url).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
    expect(res.body.team.invites).toHaveLength(1);
    expect(res.body.team.members).toEqual([expect.objectContaining({ name: 'Alex Lebid', role: 'owner', me: true })]);
  });

  it('shows a preview before sign-in', async () => {
    const res = await dash('GET', `/invites/${tokenOf(url)}`, undefined);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ projectName: 'Team', inviterName: 'Alex Lebid', status: 'valid', email: 't***@example.com', forMe: null });
    expect(JSON.stringify(res.body)).not.toContain('team-dev');
    expect((await dash('GET', '/invites/not-a-token', undefined)).status).toBe(400);
  });

  it('does not let another account in, and stays good for the right one', async () => {
    const res = await dash('POST', `/invites/${tokenOf(url)}/accept`, stranger);
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe('This invite is for t***@example.com. Sign in with that email.');
    expect((await dash('GET', `/projects/${project.id}`, stranger)).status).toBe(403);
    expect((await dash('GET', `/invites/${tokenOf(url)}`, stranger)).body).toMatchObject({ status: 'valid', forMe: false });
    expect((await dash('GET', `/invites/${tokenOf(url)}`, dev)).body.forMe).toBe(true);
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
    expect((await dash('POST', `/projects/${project.id}/link/replace`, dev)).status).toBe(403);
    const team = await dash('GET', `/projects/${project.id}/team`, dev);
    expect(team.status).toBe(200);
    expect(team.body.invites).toEqual([]);
    expect(team.body.members.map((m: { name: string }) => m.name)).toEqual(['Alex Lebid', 'Dana Dev']);
    // Widget sign-in works for the invited dev.
    const token = await dash('POST', '/widget/member-token', dev, { projectKey: project.publicKey, origin: STAGING });
    expect(token.status).toBe(200);
  });

  it('revoked links stop working', async () => {
    const created = await invite(owner, 'team-stranger@example.com');
    const revoked = await dash('DELETE', `/projects/${project.id}/invites/${created.body.invite.id}`, owner);
    expect(revoked.body.invites).toHaveLength(0);
    expect((await dash('POST', `/invites/${tokenOf(created.body.invite.url)}/accept`, stranger)).status).toBe(400);
    expect((await dash('GET', `/projects/${project.id}`, stranger)).status).toBe(403);
  });
});

describe('suggestions', () => {
  it('offers people from the caller\'s other sites until they are invited', async () => {
    const team = async (id: string, session: string) => (await dash('GET', `/projects/${id}/team`, session)).body;
    expect((await team(other.id, owner)).suggestions).toEqual([{ name: 'Dana Dev', email: 'team-dev@example.com' }]);
    expect((await team(project.id, owner)).suggestions).toEqual([]);
    // Someone else's sites are not theirs to pick from.
    expect((await team(project.id, dev)).suggestions).toEqual([]);
    const sent = (await dash('POST', `/projects/${other.id}/invites`, owner, { email: 'team-dev@example.com' })).body;
    expect(sent.team.suggestions).toEqual([]);
    await dash('DELETE', `/projects/${other.id}/invites/${sent.invite.id}`, owner);
  });
});

describe('invites by email', () => {
  const q = (path: string) => `${path}?projectKey=${project.publicKey}`;
  const memberToken = async (session: string) =>
    (await dash('POST', '/widget/member-token', session, { projectKey: project.publicKey, origin: STAGING })).body.token as string;
  const invite = (session: string, email: string) => dash('POST', `/projects/${project.id}/invites`, session, { email });

  it('a member invites by email, and the link in it lets that person in', async () => {
    const res = await invite(dev, ' New.Dev@Example.com ');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ emailed: true, invite: { email: 'new.dev@example.com' } });
    expect(notices('new.dev@example.com')).toHaveLength(1);
    expect(notices('new.dev@example.com')[0]).toContain('Dana Dev invited you to Team');
    expect((await invite(stranger, 'x@example.com')).status).toBe(403);
    expect((await invite(dev, 'not-an-email')).status).toBe(400);
    expect((await invite(dev, 'team-owner@example.com')).body.error.message).toBe('team-owner@example.com is already on the team');
  });

  it('a second invite replaces the first; a member sees and revokes only their own', async () => {
    const first = (await invite(dev, 'new.dev@example.com')).body;
    expect(first.team.invites).toHaveLength(1);
    const theirs = (await invite(owner, 'other@example.com')).body;
    expect(theirs.team.invites.map((i: { email: string }) => i.email).sort()).toEqual(['new.dev@example.com', 'other@example.com']);
    const mine = await dash('DELETE', `/projects/${project.id}/invites/${theirs.invite.id}`, dev);
    expect(mine.body.invites.map((i: { email: string }) => i.email)).toEqual(['new.dev@example.com']);
    expect((await dash('GET', `/invites/${tokenOf(theirs.invite.url)}`, undefined)).body.status).toBe('valid');
    await dash('DELETE', `/projects/${project.id}/invites/${theirs.invite.id}`, owner);
    expect((await dash('GET', `/invites/${tokenOf(theirs.invite.url)}`, undefined)).body.status).toBe('revoked');
  });

  it('is shown in the widget to members, who invite in the dashboard; clients see nothing of it', async () => {
    const token = await memberToken(dev);
    const sent = await widget('POST', q('/team/invites'), token, { email: 'from-site@example.com' });
    // Any script of the site can read this token, so it must not be able to let anyone in.
    expect(sent.status).toBe(403);
    expect(notices('from-site@example.com')).toHaveLength(0);
    const team = await widget('GET', q('/team'), token);
    expect(team.body.members.map((m: { email: string }) => m.email)).toEqual(['team-owner@example.com', 'team-dev@example.com']);
    expect(JSON.stringify(team.body)).not.toContain('/invite/');

    const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'c', targetUrl: `${STAGING}/t/` });
    const guest = (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: link.body.token })).body.token;
    expect((await widget('GET', q('/team'), guest)).status).toBe(403);
    expect((await widget('POST', q('/team/invites'), guest, { email: 'a@example.com' })).status).toBe(403);
    expect((await widget('GET', q('/team'), undefined)).status).toBe(401);
  });

  it('stops after twenty emails an hour, revoked invites included', async () => {
    let last = 201;
    for (let i = 0; i < 20 && last === 201; i++) last = (await invite(dev, 'again@example.com')).status;
    expect(last).toBe(429);
    // Two were sent in the tests above.
    expect(notices('again@example.com')).toHaveLength(18);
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

describe('in work', () => {
  it('a member marks an open thread; resolving hides the mark and a plain reopen clears it', async () => {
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

describe('full access', () => {
  const level = (session: string, userId: string, role: string) => dash('PATCH', `/projects/${project.id}/members/${userId}`, session, { role });

  it('a member cannot take it, and nobody can change the owner', async () => {
    const ownerId = (await dash('GET', '/auth/me', owner)).body.user.id;
    expect((await level(dev, devUserId, 'full')).status).toBe(403);
    expect((await level(stranger, devUserId, 'full')).status).toBe(403);
    expect((await level(owner, devUserId, 'owner')).status).toBe(400);
    expect((await level(owner, ownerId, 'member')).status).toBe(400);
  });

  it('opens the setup, the link and the people, but not archiving or the owner', async () => {
    const given = await level(owner, devUserId, 'full');
    expect(given.status).toBe(200);
    expect(given.body.members.map((m: { role: string }) => m.role)).toEqual(['owner', 'full']);
    const mine = await dash('GET', `/projects/${project.id}`, dev);
    expect(mine.body.project).toMatchObject({ role: 'full', ownerName: 'Alex Lebid' });
    const listed = (await dash('GET', '/projects', dev)).body.projects.find((p: { id: string }) => p.id === project.id);
    expect(listed.role).toBe('full');

    expect((await dash('PATCH', `/projects/${project.id}`, dev, { name: 'Team' })).status).toBe(200);
    expect((await dash('POST', `/projects/${project.id}/link/replace`, dev)).status).toBe(200);
    expect((await dash('DELETE', `/projects/${project.id}/notifications/slack`, dev)).status).toBe(200);
    expect((await dash('PATCH', `/projects/${project.id}`, dev, { archived: true })).status).toBe(403);
    expect((await dash('DELETE', `/projects/${project.id}`, dev)).status).toBe(403);
    // Only this site: another one of the same owner stays closed.
    expect((await dash('PATCH', `/projects/${other.id}`, dev, { name: 'Hijack' })).status).toBe(403);

    const ownerId = (await dash('GET', '/auth/me', owner)).body.user.id;
    expect((await level(dev, ownerId, 'member')).status).toBe(400);
    expect((await dash('DELETE', `/projects/${project.id}/members/${ownerId}`, dev)).status).toBe(400);
  });

  it('ends at once when it is taken back', async () => {
    expect((await level(owner, devUserId, 'member')).body.members[1].role).toBe('member');
    expect((await dash('PATCH', `/projects/${project.id}`, dev, { name: 'Hijack' })).status).toBe(403);
    expect((await dash('GET', `/projects/${project.id}/comments`, dev)).status).toBe(200);
  });
});

describe('removing people', () => {
  it('the owner removes a member, who then loses access', async () => {
    const kept = (await dash('GET', `/projects/${project.id}/team`, dev)).body.invites[0];
    const removed = await dash('DELETE', `/projects/${project.id}/members/${devUserId}`, owner);
    expect(removed.status).toBe(200);
    expect(removed.body.members).toHaveLength(1);
    expect((await dash('GET', `/projects/${project.id}`, dev)).status).toBe(403);
    const token = await dash('POST', '/widget/member-token', dev, { projectKey: project.publicKey, origin: STAGING });
    expect(token.status).toBe(403);
    // An invite they sent does not let them back in.
    expect((await dash('POST', `/invites/${tokenOf(kept.url)}/accept`, dev)).status).toBe(400);
  });
});
