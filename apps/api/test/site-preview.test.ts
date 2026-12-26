import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, BASE, DASHBOARD, dash, PNG, signIn, STAGING, upload, widget } from './helpers';

// The site card: a site with no og:image asks the widget for one screenshot of its home page, and keeps it.

let owner: string;
let project: { id: string; publicKey: string };
let member: string;

beforeAll(async () => {
  owner = await signIn('preview-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'Preview', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
});

const boot = async (path = '/') =>
  (await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey, pageUrl: STAGING + path })).body;

describe('site preview', () => {
  it('is asked for until the widget sends one, and only the first one counts', async () => {
    expect((await boot('/about')).needsPreview).toBe(false);
    expect((await boot('/?review=x')).needsPreview).toBe(true);

    const path = `/site-preview?projectKey=${project.publicKey}`;
    expect((await widget('POST', path, undefined, { screenshotPath: 'x' })).status).toBe(401);
    // Somebody else's upload cannot become the picture.
    expect((await widget('POST', path, member, { screenshotPath: 'not-mine.png' })).status).toBeGreaterThanOrEqual(400);

    // From a phone, or from a widget that does not say, it is not kept.
    for (const width of [390, undefined]) {
      const narrow = (await upload(project.publicKey, member, PNG)).body.screenshotPath as string;
      expect((await widget('POST', path, member, { screenshotPath: narrow, width })).status).toBe(200);
      expect((await boot()).needsPreview).toBe(true);
    }

    const first = (await upload(project.publicKey, member, PNG)).body.screenshotPath as string;
    expect((await widget('POST', path, member, { screenshotPath: first, width: 1440 })).status).toBe(200);
    expect((await boot()).needsPreview).toBe(false);

    const second = (await upload(project.publicKey, member, PNG)).body.screenshotPath as string;
    await widget('POST', path, member, { screenshotPath: second, width: 1440 });

    const site = (await dash('GET', '/projects', owner)).body.projects.find((p: { id: string }) => p.id === project.id);
    // The name of the first one is part of the address, so that a kept picture is never shown for another.
    expect(first).toContain(site.previewShot);
    const picture = await fetch(`${BASE}/v1/projects/${project.id}/preview/${site.previewShot}`, { headers: { Authorization: `Bearer ${owner}`, Origin: DASHBOARD } });
    expect(picture.status).toBe(200);
    expect(picture.headers.get('Content-Type')).toContain('image/');
  });

  it("a comment's screenshot is not the picture of the site", async () => {
    const site = (await dash('POST', '/projects', owner, { name: 'Commented', allowedHosts: ['localhost'] })).body.project;
    const token = (await dash('POST', '/widget/member-token', owner, { projectKey: site.publicKey, origin: STAGING })).body.token;
    const { screenshotPath } = (await upload(site.publicKey, token, PNG)).body;
    const body = { projectKey: site.publicKey, pageUrl: `${STAGING}/`, body: 'Look', anchor, screenshotPath };
    expect((await widget('POST', '/comments', token, body)).status).toBe(201);
    const after = (await dash('GET', `/projects/${site.id}`, owner)).body.project;
    expect(after).toMatchObject({ previewImageUrl: null, previewShot: null });
    expect(after.previewCommentId).toBeUndefined();
    const { needsPreview } = (await widget('POST', '/widget/boot', undefined, { projectKey: site.publicKey, pageUrl: `${STAGING}/` })).body;
    expect(needsPreview).toBe(true);
  });

  it("the site's og:image is found when the widget starts, on any page", async () => {
    const page = createServer((_, res) => res.end('<head><meta property="og:image" content="https://cdn.example.com/og.png"></head>'));
    await new Promise<void>((done) => page.listen(0, 'localhost', done));
    const origin = `http://localhost:${(page.address() as AddressInfo).port}`;
    try {
      const site = (await dash('POST', '/projects', owner, { name: 'Shared', allowedHosts: [origin] })).body.project;
      await widget('POST', '/widget/boot', undefined, { projectKey: site.publicKey, pageUrl: `${origin}/about` }, origin);
      await expect
        .poll(async () => (await dash('GET', `/projects/${site.id}`, owner)).body.project.previewImageUrl)
        .toBe('https://cdn.example.com/og.png');
    } finally {
      page.close();
    }
  });
});
