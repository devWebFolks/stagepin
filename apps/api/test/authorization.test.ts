import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, call, context, dash, DASHBOARD, requestMagicLink, signIn, STAGING, widget, linkToken } from './helpers';

// Covers the authorization rules of spec section 5.

let alice: string;
let bob: string;
let projectA: { id: string; publicKey: string };
let projectB: { id: string; publicKey: string };

async function createProject(cookie: string, name: string, hosts = ['localhost']) {
  const res = await dash('POST', '/projects', cookie, { name, allowedHosts: hosts });
  expect(res.status).toBe(201);
  return res.body.project as { id: string; publicKey: string };
}

async function createLink(cookie: string, projectId: string) {
  const res = await dash('POST', `/projects/${projectId}/review-links`, cookie, {
    label: 'Client',
    targetUrl: `${STAGING}/plain/`,
  });
  expect(res.status).toBe(201);
  return res.body as { token: string; url: string; link: { id: string } };
}

async function guestSession(projectKey: string, reviewToken: string) {
  return widget('POST', '/guest/session', undefined, { projectKey, reviewToken });
}

async function memberToken(cookie: string, projectKey: string, origin = STAGING) {
  return dash('POST', '/widget/member-token', cookie, { projectKey, origin });
}

const comment = (projectKey: string, body = 'Looks off') => ({
  projectKey,
  pageUrl: `${STAGING}/plain/`,
  body,
  anchor,
});

beforeAll(async () => {
  alice = await signIn('alice@example.com');
  bob = await signIn('bob@example.com');
  projectA = await createProject(alice, 'Alpha');
  projectB = await createProject(bob, 'Bravo');
});

describe('errors', () => {
  it('use {error: {code, message}}', async () => {
    const res = await dash('GET', '/projects', undefined);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'unauthorized', message: expect.any(String) } });
  });
});

describe('member sign-in', () => {
  it('answers 200 for an unknown email', async () => {
    const res = await dash('POST', '/auth/magic-link', undefined, { email: 'nobody@example.com' });
    expect(res.status).toBe(200);
  });

  it('opening the emailed link uses nothing up; the page it leads to signs in once', async () => {
    const link = await requestMagicLink('carol@example.com');
    // A mail scanner opens it first, more than once.
    for (let i = 0; i < 3; i++) {
      const opened = await fetch(link, { redirect: 'manual' });
      expect(opened.status).toBe(302);
      // The token goes in the fragment, never in the query or a cookie.
      expect(opened.headers.get('location')).toBe(`${DASHBOARD}/auth/confirm#token=${linkToken(link)}`);
      expect(opened.headers.get('set-cookie')).toBeNull();
    }
    const verify = () => call('POST', '/auth/verify', { origin: DASHBOARD, body: { token: linkToken(link) } });
    const first = await verify();
    expect(first.status).toBe(200);
    expect(first.body.session).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await verify()).status).toBe(401);
    const empty = await fetch(link.split('?')[0]!, { redirect: 'manual' });
    expect(empty.headers.get('location')).toBe(`${DASHBOARD}/sign-in?error=link_invalid`);
  });

  it('passes on the requested relative path only', async () => {
    const link = await requestMagicLink('dave@example.com', '/projects');
    const ok = await fetch(link, { redirect: 'manual' });
    expect(new URLSearchParams(new URL(ok.headers.get('location')!).hash.slice(1)).get('next')).toBe('/projects');
    const bad = await dash('POST', '/auth/magic-link', undefined, { email: 'dave@example.com', next: '//evil.com' });
    expect(bad.status).toBe(400);
  });

  it('/auth/me returns the user and workspace; logout ends the session', async () => {
    const cookie = await signIn('erin@example.com');
    const me = await dash('GET', '/auth/me', cookie);
    expect(me.body.user.email).toBe('erin@example.com');
    expect(me.body.workspace.id).toEqual(expect.any(String));
    expect((await dash('POST', '/auth/logout', cookie)).status).toBe(200);
    expect((await dash('GET', '/auth/me', cookie)).status).toBe(401);
  });
});

describe('dashboard routes', () => {
  it('require a session', async () => {
    expect((await dash('GET', '/projects', undefined)).status).toBe(401);
    expect((await dash('POST', '/projects', undefined, { name: 'x' })).status).toBe(401);
  });

  it('refuse origins other than the dashboard', async () => {
    const res = await call('GET', '/projects', { origin: STAGING, cookie: alice });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('allow the dashboard origin with credentials', async () => {
    const res = await dash('GET', '/projects', alice);
    expect(res.headers.get('access-control-allow-origin')).toBe(DASHBOARD);
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');
    expect(res.body.projects.map((p: { id: string }) => p.id)).toEqual([projectA.id]);
  });

  it('never expose another workspace project', async () => {
    expect((await dash('GET', `/projects/${projectA.id}`, bob)).status).toBe(403);
    expect((await dash('PATCH', `/projects/${projectA.id}`, bob, { name: 'Mine' })).status).toBe(403);
    expect((await dash('GET', `/projects/${projectA.id}/review-links`, bob)).status).toBe(403);
    const link = await dash('POST', `/projects/${projectA.id}/review-links`, bob, { label: 'x', targetUrl: `${STAGING}/` });
    expect(link.status).toBe(403);
  });

  it('accept exact hostnames only', async () => {
    const res = await dash('PATCH', `/projects/${projectA.id}`, alice, { allowedHosts: ['*.webflow.io'] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation');
  });

  it('keep the review link copyable for members, never in plain text in the database', async () => {
    const created = await createLink(alice, projectA.id);
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new URL(created.url).searchParams.get('review')).toBe(created.token);
    const list = await dash('GET', `/projects/${projectA.id}/review-links`, alice);
    const listed = list.body.links.find((l: { id: string }) => l.id === created.link.id);
    expect(listed.url).toBe(created.url);
    // After revoking, the URL is no longer handed out.
    const revoked = await dash('PATCH', `/projects/${projectA.id}/review-links/${created.link.id}`, alice, { revoked: true });
    expect(revoked.body.links.find((l: { id: string }) => l.id === created.link.id).url).toBeNull();
  });

  it('refuse review links to pages outside the staging hosts', async () => {
    const res = await dash('POST', `/projects/${projectA.id}/review-links`, alice, {
      label: 'x',
      targetUrl: 'https://production.example.com/',
    });
    expect(res.body.error.code).toBe('host_not_allowed');
  });
});

describe('widget host check', () => {
  it('rejects an Origin host outside allowed_hosts without CORS headers', async () => {
    const res = await widget('POST', '/widget/boot', undefined, { projectKey: projectA.publicKey }, 'https://prod.example.com');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('host_not_allowed');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('allows a staging host and echoes only that origin', async () => {
    const res = await widget('POST', '/widget/boot', undefined, { projectKey: projectA.publicKey });
    expect(res.body).toMatchObject({ enabled: true, projectName: 'Alpha', autoScreenshot: true });
    expect(res.headers.get('access-control-allow-origin')).toBe(STAGING);
  });

  it('applies to every widget route', async () => {
    const foreign = 'https://prod.example.com';
    const created = await createLink(alice, projectA.id);
    const session = await widget('POST', '/guest/session', undefined, { projectKey: projectA.publicKey, reviewToken: created.token }, foreign);
    expect(session.body.error.code).toBe('host_not_allowed');
    const list = await widget('GET', `/comments?projectKey=${projectA.publicKey}&path=/`, undefined, undefined, foreign);
    expect(list.body.error.code).toBe('host_not_allowed');
  });

  it('a site with a path prefix starts the widget only on that path and the pages under it', async () => {
    // Two sites on one host, as on GitHub Pages: user.github.io/site-v2 is not user.github.io/site-v1.
    const tmp = await createProject(alice, 'Prefixed', ['localhost/site-v2/']);
    const boot = (pageUrl?: string) =>
      widget('POST', '/widget/boot', undefined, { projectKey: tmp.publicKey, ...(pageUrl ? { pageUrl } : {}) });
    expect((await boot(`${STAGING}/site-v2`)).body.enabled).toBe(true);
    expect((await boot(`${STAGING}/site-v2/contact`)).body.enabled).toBe(true);
    expect((await boot(`${STAGING}/site-v1/`)).body.enabled).toBe(false);
    expect((await boot(`${STAGING}/site-v2-old/`)).body.enabled).toBe(false);
    // Older widget builds send no page: the host check alone applies.
    expect((await boot()).body.enabled).toBe(true);

    // Review links and comments must point inside the prefix too.
    const outside = await dash('POST', `/projects/${tmp.id}/review-links`, alice, { label: 'Client', targetUrl: `${STAGING}/site-v1/` });
    expect(outside.body.error.code).toBe('host_not_allowed');
    const inside = await dash('POST', `/projects/${tmp.id}/review-links`, alice, { label: 'Client', targetUrl: `${STAGING}/site-v2/` });
    expect(inside.status).toBe(201);
    const { token } = (await guestSession(tmp.publicKey, inside.body.token)).body;
    await widget('PATCH', '/guest/me', token, { projectKey: tmp.publicKey, displayName: 'Olena', email: 'olena@client.com' });
    const post = (pageUrl: string) =>
      widget('POST', '/comments', token, { projectKey: tmp.publicKey, pageUrl, body: 'Hi', anchor, context });
    expect((await post(`${STAGING}/site-v2/contact`)).status).toBe(201);
    expect((await post(`${STAGING}/site-v1/`)).body.error.code).toBe('host_not_allowed');
    await dash('PATCH', `/projects/${tmp.id}`, alice, { archived: true });
  });

  it('rejects archived projects', async () => {
    const tmp = await createProject(alice, 'Temp');
    await dash('PATCH', `/projects/${tmp.id}`, alice, { archived: true });
    const res = await widget('POST', '/widget/boot', undefined, { projectKey: tmp.publicKey });
    expect(res.body.error.code).toBe('host_not_allowed');
  });
});

describe('widget tokens', () => {
  it('reads need a token', async () => {
    const res = await widget('GET', `/comments?projectKey=${projectA.publicKey}&path=/plain/`, undefined);
    expect(res.status).toBe(401);
    const bad = await widget('GET', `/comments?projectKey=${projectA.publicKey}&path=/plain/`, 'not.a.jwt');
    expect(bad.body.error.code).toBe('unauthorized');
  });

  it('member tokens need membership and a staging origin', async () => {
    expect((await memberToken(alice, projectA.publicKey)).status).toBe(200);
    expect((await memberToken(bob, projectA.publicKey)).body.error.code).toBe('forbidden');
    expect((await memberToken(alice, projectA.publicKey, 'https://prod.example.com')).body.error.code).toBe('host_not_allowed');
    expect((await memberToken(undefined as unknown as string, projectA.publicKey)).status).toBe(401);
  });

  it('a token for project A never reads project B', async () => {
    const { token } = (await memberToken(alice, projectA.publicKey)).body;
    const res = await widget('GET', `/comments?projectKey=${projectB.publicKey}&path=/plain/`, token);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    const write = await widget('POST', '/comments', token, comment(projectB.publicKey));
    expect(write.body.error.code).toBe('forbidden');
  });

  it('members comment and read back', async () => {
    const { token } = (await memberToken(alice, projectA.publicKey)).body;
    const created = await widget('POST', '/comments', token, comment(projectA.publicKey));
    expect(created.status).toBe(201);
    expect(created.body.comment.authorName).toBe('alice');
    const list = await widget('GET', `/comments?projectKey=${projectA.publicKey}&path=/plain/`, token);
    expect(list.body.comments.map((c: { id: string }) => c.id)).toContain(created.body.comment.id);
  });
});

describe('guests', () => {
  it('need a display name before commenting', async () => {
    const link = await createLink(alice, projectA.id);
    const session = await guestSession(projectA.publicKey, link.token);
    expect(session.status).toBe(201);
    const token = session.body.token as string;

    const early = await widget('POST', '/comments', token, comment(projectA.publicKey));
    expect(early.body.error.code).toBe('validation');

    const tooLong = await widget('PATCH', '/guest/me', token, { projectKey: projectA.publicKey, displayName: 'x'.repeat(61) });
    expect(tooLong.body.error.code).toBe('validation');

    const named = await widget('PATCH', '/guest/me', token, { projectKey: projectA.publicKey, displayName: 'Dana' });
    expect(named.body.displayName).toBe('Dana');

    const ok = await widget('POST', '/comments', token, comment(projectA.publicKey));
    expect(ok.status).toBe(201);
    expect(ok.body.comment.authorName).toBe('Dana');
  });

  it('cannot use a review link of another project', async () => {
    const link = await createLink(alice, projectA.id);
    const res = await guestSession(projectB.publicKey, link.token);
    expect(res.status).toBe(401);
  });

  it('members have no guest profile', async () => {
    const { token } = (await memberToken(alice, projectA.publicKey)).body;
    const res = await widget('PATCH', '/guest/me', token, { projectKey: projectA.publicKey, displayName: 'x' });
    expect(res.body.error.code).toBe('forbidden');
  });

  it('revoking a link ends every guest session created from it', async () => {
    const link = await createLink(alice, projectA.id);
    const token = (await guestSession(projectA.publicKey, link.token)).body.token as string;
    const path = `/comments?projectKey=${projectA.publicKey}&path=/plain/`;
    expect((await widget('GET', path, token)).status).toBe(200);

    const revoke = await dash('PATCH', `/projects/${projectA.id}/review-links/${link.link.id}`, alice, { revoked: true });
    expect(revoke.status).toBe(200);

    const read = await widget('GET', path, token);
    expect(read.status).toBe(401);
    expect(read.body.error.code).toBe('link_revoked');
    expect((await guestSession(projectA.publicKey, link.token)).body.error.code).toBe('link_revoked');
  });

  it('the dashboard lists guests per link', async () => {
    const list = await dash('GET', `/projects/${projectA.id}/review-links`, alice);
    const names = list.body.links.flatMap((l: { guests: { displayName: string | null }[] }) => l.guests.map((g) => g.displayName));
    expect(names).toContain('Dana');
  });
});

describe('rate limits', () => {
  it('allow 30 comment writes per minute per author', async () => {
    const { token } = (await memberToken(bob, projectB.publicKey)).body;
    for (let i = 0; i < 30; i++) {
      const res = await widget('POST', '/comments', token, comment(projectB.publicKey, `n${i}`));
      expect(res.status).toBe(201);
    }
    const over = await widget('POST', '/comments', token, comment(projectB.publicKey));
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('rate_limited');
  });

  it('allow 5 magic links per email per hour', async () => {
    const email = 'limit@example.com';
    for (let i = 0; i < 5; i++) {
      expect((await dash('POST', '/auth/magic-link', undefined, { email })).status).toBe(200);
    }
    const over = await dash('POST', '/auth/magic-link', undefined, { email });
    expect(over.status).toBe(429);
  });

  it('allow 20 magic links per IP per hour', async () => {
    // A dedicated client IP keeps this burst from starving the other suites.
    const ip = '198.51.100.7';
    for (let i = 0; i < 20; i++) {
      const res = await call('POST', '/auth/magic-link', { origin: DASHBOARD, ip, body: { email: `ip${i}@example.com` } });
      expect(res.status).toBe(200);
    }
    const over = await call('POST', '/auth/magic-link', { origin: DASHBOARD, ip, body: { email: 'ip-last@example.com' } });
    expect(over.status).toBe(429);
  });
});
