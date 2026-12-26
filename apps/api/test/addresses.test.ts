import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, dash, signIn, STAGING, widget } from './helpers';

// Which addresses a site and its comments may have, and where its links lead.

let owner: string;
let project: { id: string; publicKey: string; linkToken: string };
let member: string;

const post = (pageUrl: string) => widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl, body: 'Hi', anchor });
const openLink = async (reviewToken: string, to?: string) => (await dash('POST', '/open-link', undefined, { reviewToken, ...(to ? { to } : {}) })).body.url as string;

beforeAll(async () => {
  owner = await signIn('addresses@example.com', '203.0.113.140');
  project = (await dash('POST', '/projects', owner, { name: 'Addresses', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
});

describe('comment page addresses', () => {
  it('are web pages of the site and nothing else', async () => {
    for (const pageUrl of ['javascript://localhost/%0aalert(1)//', 'data://localhost/x', 'ftp://localhost/x', 'https://example.com/']) {
      const res = await post(pageUrl);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('host_not_allowed');
    }
    expect((await post(`${STAGING}/ok`)).status).toBe(201);
  });

  it('with and without a slash at the end are one page', async () => {
    const a = (await post(`${STAGING}/pricing`)).body.comment;
    const b = (await post(`${STAGING}/pricing/`)).body.comment;
    expect([a.pagePath, b.pagePath]).toEqual(['/pricing', '/pricing']);
    // The address itself stays as it was.
    expect(b.pageUrl).toBe(`${STAGING}/pricing/`);
    for (const path of ['/pricing', '/pricing/']) {
      const { comments } = (await widget('GET', `/comments?projectKey=${project.publicKey}&path=${path}`, member)).body;
      expect(comments.map((c: { id: string }) => c.id)).toEqual([a.id, b.id]);
    }
  });
});

describe('site addresses', () => {
  const create = (address: string) => dash('POST', '/projects', owner, { name: 'New', allowedHosts: [address] });

  it('must be a whole address, not a word or an email', async () => {
    for (const address of ['acme', 'qa@example.com', 'mailto:qa@example.com', 'ftp://example.com']) expect((await create(address)).status).toBe(400);
  });

  it('keep http and a port for the links to the site', async () => {
    const made = (await create('http://dev.example.com:3000/shop')).body.project;
    expect(made.allowedHosts).toEqual(['dev.example.com/shop']);
    expect(await openLink(made.linkToken)).toBe(`http://dev.example.com:3000/shop/?review=${made.linkToken}`);

    // Saving the list again, as the dashboard does, does not lose it; https does.
    const save = async (allowedHosts: string[]) => (await dash('PATCH', `/projects/${made.id}`, owner, { allowedHosts })).body.project;
    expect((await save(['dev.example.com/shop', 'www.example.com'])).origins).toEqual({ 'dev.example.com': 'http://dev.example.com:3000' });
    expect((await save(['https://dev.example.com/shop'])).origins).toEqual({});
  });

  it('of a single page opens that page, also when a link was made with a slash after it', async () => {
    const page = 'https://example.com/app/v2.html';
    const made = (await create(page)).body.project;
    expect(await openLink(made.linkToken)).toBe(`${page}?review=${made.linkToken}`);
    expect(await openLink(made.linkToken, `${page}/`)).toBe(`${page}?review=${made.linkToken}`);
  });

  it('a link to a comment keeps its place on the page', async () => {
    const page = `${STAGING}/ok#stagepin-1`;
    const opened = new URL(await openLink(project.linkToken, page));
    expect(opened.hash).toBe('#stagepin-1');
    expect(opened.searchParams.get('review')).toBe(project.linkToken);
    expect(await openLink(project.linkToken, 'javascript://localhost/%0aalert(1)//')).not.toContain('javascript');
  });
});
