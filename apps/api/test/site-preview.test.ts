import { beforeAll, describe, expect, it } from 'vitest';
import { BASE, DASHBOARD, dash, PNG, signIn, STAGING, upload, widget } from './helpers';

// The site card: a site with no og:image and no comment screenshot asks the widget for one.

let owner: string;
let project: { id: string; publicKey: string };
let member: string;

beforeAll(async () => {
  owner = await signIn('preview-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'Preview', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
});

const boot = async () => (await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey })).body;

describe('site preview', () => {
  it('is asked for until the widget sends one, and only the first one counts', async () => {
    expect((await boot()).needsPreview).toBe(true);

    const path = `/site-preview?projectKey=${project.publicKey}`;
    expect((await widget('POST', path, undefined, { screenshotPath: 'x' })).status).toBe(401);
    // Somebody else's upload cannot become the picture.
    expect((await widget('POST', path, member, { screenshotPath: 'not-mine.png' })).status).toBeGreaterThanOrEqual(400);

    const first = (await upload(project.publicKey, member, PNG)).body.screenshotPath as string;
    expect((await widget('POST', path, member, { screenshotPath: first })).status).toBe(200);
    expect((await boot()).needsPreview).toBe(false);

    const second = (await upload(project.publicKey, member, PNG)).body.screenshotPath as string;
    await widget('POST', path, member, { screenshotPath: second });

    const site = (await dash('GET', '/projects', owner)).body.projects.find((p: { id: string }) => p.id === project.id);
    expect(site.hasPreviewShot).toBe(true);
    const picture = await fetch(`${BASE}/v1/projects/${project.id}/preview`, { headers: { Authorization: `Bearer ${owner}`, Origin: DASHBOARD } });
    expect(picture.status).toBe(200);
    expect(picture.headers.get('Content-Type')).toContain('image/');
  });
});
