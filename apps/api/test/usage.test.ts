import { beforeAll, expect, it } from 'vitest';
import type { UsageResponse } from '@stagepin/shared/schemas';
import { anchor, call, dash, PNG, signIn, STAGING, upload, widget } from './helpers';

// What the Billing page shows: everything on the caller's own sites, and nothing of anyone else's.

const IP = '10.7.0.31';
let owner: string;
let dev: string;
const usage = async (who: string): Promise<UsageResponse> => {
  const res = await dash('GET', '/usage', who);
  expect(res.status).toBe(200);
  return res.body;
};
const site = async (name: string) => (await dash('POST', '/projects', owner, { name, allowedHosts: ['localhost'] })).body.project as { id: string; publicKey: string };

beforeAll(async () => {
  owner = await signIn('usage-owner@example.com', IP);
  dev = await signIn('usage-dev@example.com', IP);
});

it('starts with only the person', async () => {
  const { teamMembers, ...rest } = await usage(owner);
  expect(teamMembers).toBe(1);
  expect(Object.values(rest).every((n) => n === 0)).toBe(true);
  expect((await dash('GET', '/usage', undefined)).status).toBe(401);
  expect((await call('GET', '/usage', { origin: STAGING, cookie: owner })).status).toBe(403);
});

it('counts what is on the sites, and each person once', async () => {
  const one = await site('One');
  const two = await site('Two');
  // The same person on both sites, and one who has not joined yet.
  for (const { id } of [one, two]) {
    const invite = await dash('POST', `/projects/${id}/invites`, owner, { email: 'usage-dev@example.com' });
    expect((await dash('POST', `/invites/${invite.body.invite.url.split('/invite/')[1]}/accept`, dev)).status).toBe(200);
    expect((await dash('POST', `/projects/${id}/invites`, owner, { email: 'usage-later@example.com' })).status).toBe(201);
  }
  const { token } = (await dash('POST', '/widget/member-token', owner, { projectKey: one.publicKey, origin: STAGING })).body;
  const post = async (body: object) => {
    const res = await widget('POST', '/comments', token, { projectKey: one.publicKey, pageUrl: `${STAGING}/`, body: 'Hi', ...body });
    expect(res.status).toBe(201);
    return res.body;
  };
  const picture = async () => (await upload(one.publicKey, token, PNG)).body.screenshotPath as string;
  const { comment } = await post({ anchor, screenshotPath: await picture(), imagePaths: [await picture()] });
  await post({ anchor, pageUrl: `${STAGING}/about/` });
  await post({ parentId: comment.id });

  // Two people open the link; only one says who they are.
  const review = (await dash('POST', `/projects/${one.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/` })).body.token;
  const guest = async () => (await widget('POST', '/guest/session', undefined, { projectKey: one.publicKey, reviewToken: review })).body.token as string;
  await guest();
  expect((await widget('PATCH', '/guest/me', await guest(), { projectKey: one.publicKey, displayName: 'Gina', email: 'usage-gina@example.com' })).status).toBe(200);

  expect((await dash('POST', `/projects/${one.id}/agent-key`, owner)).status).toBeLessThan(300);
  await dash('PATCH', `/projects/${two.id}`, owner, { archived: true });

  expect(await usage(owner)).toEqual({
    activeSites: 1,
    archivedSites: 1,
    uploadedSites: 0,
    teamMembers: 2,
    pendingInvites: 1,
    guests: 1,
    comments: 2,
    replies: 1,
    recentComments: 3,
    pages: 2,
    attachments: 1,
    screenshots: 1,
    commentBytes: 2 * PNG.length,
    siteBytes: 0,
    slackSites: 0,
    agentKeys: 1,
  } satisfies UsageResponse);
});

it('leaves sites shared with a person to their owner', async () => {
  expect(await usage(dev)).toMatchObject({ activeSites: 0, archivedSites: 0, teamMembers: 1, comments: 0, commentBytes: 0 });
});

it('counts uploaded sites with their size', async () => {
  const zipper = await signIn('zip-usage@example.com', IP);
  const { project } = (await dash('POST', '/projects', zipper, { name: 'Zip', hosted: true })).body;
  const start = (await dash('POST', `/projects/${project.id}/uploads`, zipper, { fileName: 'site.zip', size: 5, indexStart: 3 })).body;
  expect(await usage(zipper)).toMatchObject({ activeSites: 1, uploadedSites: 0, siteBytes: 0 });
  await fetch(start.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: 'ABC{}' });
  expect((await dash('POST', `/projects/${project.id}/uploads/${start.id}/finish`, zipper)).status).toBe(200);
  expect(await usage(zipper)).toMatchObject({ uploadedSites: 1, siteBytes: 5 });
});
