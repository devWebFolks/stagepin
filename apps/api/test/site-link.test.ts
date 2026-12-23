import { beforeAll, describe, expect, it } from 'vitest';
import { dash, signIn, STAGING, widget } from './helpers';

// The site's one link: the team comes in under their own names, everyone else as a guest.

let owner: string;
let stranger: string;
let project: { id: string; publicKey: string; linkToken: string };

const open = async (session: string | undefined, reviewToken = project.linkToken, to?: string) =>
  dash('POST', '/open-link', session, { reviewToken, ...(to ? { to } : {}) });
const codeOf = (url: string) => new URL(url).searchParams.get('stagepin')!;
const swap = (code: string, origin = STAGING, projectKey = project.publicKey) =>
  widget('POST', '/widget/site-code', undefined, { projectKey, code }, origin);

beforeAll(async () => {
  owner = await signIn('link-owner@example.com', '10.77.0.1');
  stranger = await signIn('link-stranger@example.com', '10.77.0.1');
  project = (await dash('POST', '/projects', owner, { name: 'One link', allowedHosts: ['localhost', 'other.localhost'] })).body.project;
});

describe('the one link of a site', () => {
  it('comes with the project and stays the same', async () => {
    expect(project.linkToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const listed = (await dash('GET', '/projects', owner)).body.projects.find((p: { id: string }) => p.id === project.id);
    expect(listed.linkToken).toBe(project.linkToken);
    expect((await dash('GET', `/projects/${project.id}`, owner)).body.project.linkToken).toBe(project.linkToken);
  });

  it('brings a member in with a code that works once', async () => {
    const { status, body } = await open(owner);
    expect(status).toBe(200);
    expect(new URL(body.url).origin).toBe('https://localhost');
    expect(new URL(body.url).searchParams.has('review')).toBe(false);

    const member = await swap(codeOf(body.url));
    expect(member.status).toBe(200);
    expect(member.body.displayName).toBe('link-owner');
    // A member's session: the team list is for members only.
    expect((await widget('GET', `/team?projectKey=${project.publicKey}`, member.body.token)).status).toBe(200);
    expect((await swap(codeOf(body.url))).status).toBe(401);
  });

  it('keeps a code to its site and host', async () => {
    const code = codeOf((await open(owner)).body.url);
    expect((await swap(code, 'http://other.localhost:5174')).status).toBe(401);
    expect((await swap(code, 'http://evil.example')).status).toBe(403);
    const other = (await dash('POST', '/projects', owner, { name: 'Another', allowedHosts: ['localhost'] })).body.project;
    expect((await swap(code, STAGING, other.publicKey)).status).toBe(401);
    // None of these used it up.
    expect((await swap(code)).status).toBe(200);
  });

  it('brings everyone else in as a guest, signed in elsewhere or not', async () => {
    for (const session of [undefined, stranger, 'expired-session']) {
      const { status, body } = await open(session);
      expect(status).toBe(200);
      expect(new URL(body.url).searchParams.get('review')).toBe(project.linkToken);
      expect(new URL(body.url).searchParams.has('stagepin')).toBe(false);
    }
  });

  it('opens the page asked for, and only on the site', async () => {
    const page = await open(undefined, project.linkToken, `${STAGING}/pricing?plan=pro&review=x#stagepin-4`);
    const url = new URL(page.body.url);
    expect(url.origin + url.pathname + url.hash).toBe(`${STAGING}/pricing#stagepin-4`);
    expect(url.searchParams.get('plan')).toBe('pro');
    expect(url.searchParams.getAll('review')).toEqual([project.linkToken]);

    for (const to of ['https://evil.example/', 'javascript:alert(1)//localhost', 'https://localhost@evil.example/', '//evil.example', 'nonsense']) {
      for (const session of [undefined, owner]) {
        expect(new URL((await open(session, project.linkToken, to)).body.url).origin).toBe('https://localhost');
      }
    }
  });

  it('stops for guests when it is revoked, and for all when the site is archived', async () => {
    const site = (await dash('POST', '/projects', owner, { name: 'Closing', allowedHosts: ['localhost'] })).body.project;
    const [link] = (await dash('GET', `/projects/${site.id}/review-links`, owner)).body.links;
    await dash('PATCH', `/projects/${site.id}/review-links/${link.id}`, owner, { revoked: true });
    const guest = await open(undefined, site.linkToken);
    expect(guest.body.error.code).toBe('link_revoked');
    expect((await open(owner, site.linkToken)).status).toBe(200);
    const next = (await dash('GET', `/projects/${site.id}`, owner)).body.project.linkToken;
    expect(next).not.toBe(site.linkToken);
    expect((await open(undefined, next)).status).toBe(200);

    await dash('PATCH', `/projects/${site.id}`, owner, { archived: true });
    expect((await open(owner, next)).body.error.code).toBe('link_revoked');
    expect((await open(undefined, 'A'.repeat(43))).body.error.code).toBe('link_revoked');
  });

  it('is replaced by the owner: every old link stops for guests, sessions included', async () => {
    const site = (await dash('POST', '/projects', owner, { name: 'Replacing', allowedHosts: ['localhost'] })).body.project;
    const byHand = (await dash('POST', `/projects/${site.id}/review-links`, owner, { label: 'c', targetUrl: `${STAGING}/x/` })).body.token;
    const guest = (await widget('POST', '/guest/session', undefined, { projectKey: site.publicKey, reviewToken: site.linkToken })).body.token;
    const comments = () => widget('GET', `/comments?projectKey=${site.publicKey}`, guest);
    expect((await comments()).status).toBe(200);

    const other = await signIn('link-other@example.com', '10.77.0.3');
    expect((await dash('POST', `/projects/${site.id}/link/replace`, other)).status).toBe(403);
    const res = await dash('POST', `/projects/${site.id}/link/replace`, owner);
    expect(res.status).toBe(200);
    const next = res.body.project.linkToken;
    expect(next).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(next).not.toBe(site.linkToken);
    for (const old of [site.linkToken, byHand]) expect((await open(undefined, old)).body.error.code).toBe('link_revoked');
    expect((await comments()).body.error.code).toBe('link_revoked');
    expect((await open(undefined, next)).status).toBe(200);
    // The team is let in by who they are.
    expect((await open(owner, site.linkToken)).status).toBe(200);
  });

  it("ends the member's session on the site with the dashboard session it came from", async () => {
    const session = await signIn('link-leaver@example.com', '10.77.0.2');
    const site = (await dash('POST', '/projects', session, { name: 'Leaving', allowedHosts: ['localhost'] })).body.project;
    const viaLink = (await swap(codeOf((await open(session, site.linkToken)).body.url), STAGING, site.publicKey)).body.token;
    const viaPopup = (await dash('POST', '/widget/member-token', session, { projectKey: site.publicKey, origin: STAGING })).body.token;
    const unused = codeOf((await open(session, site.linkToken)).body.url);
    const comments = (token: string) => widget('GET', `/comments?projectKey=${site.publicKey}`, token);
    expect((await comments(viaLink)).status).toBe(200);
    expect((await comments(viaPopup)).status).toBe(200);

    // Another sign-in of the same person is not touched.
    const elsewhere = await signIn('link-leaver@example.com', '10.77.0.2');
    const other = (await dash('POST', '/widget/member-token', elsewhere, { projectKey: site.publicKey, origin: STAGING })).body.token;
    await dash('POST', '/auth/logout', session);
    expect((await comments(viaLink)).status).toBe(401);
    expect((await comments(viaPopup)).status).toBe(401);
    expect((await swap(unused, STAGING, site.publicKey)).status).toBe(401);
    expect((await comments(other)).status).toBe(200);
  });

  it('answers the dashboard only', async () => {
    expect((await widget('POST', '/open-link', undefined, { reviewToken: project.linkToken })).status).toBe(403);
  });
});

describe('a guest with the email of someone on the team', () => {
  it('is asked to sign in and is not let in on the email', async () => {
    const session = await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: project.linkToken });
    const me = (email: string) =>
      widget('PATCH', '/guest/me', session.body.token, { projectKey: project.publicKey, displayName: 'Someone', email });
    const refused = await me('Link-Owner@example.com');
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('team_email');
    // An account without access to this site is a guest like any other.
    expect((await me('link-stranger@example.com')).status).toBe(200);
  });
});
