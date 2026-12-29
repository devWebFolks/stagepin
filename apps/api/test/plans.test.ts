import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { FREE_LIMITS } from '@stagepin/shared/plans';
import { anchor, BASE, dash, MAIL_LOG, PNG, signIn, STAGING, upload, widget } from './helpers';

// Free and Unlimited: what Free has room for, and the way to Unlimited. Everyone else in the
// tests is on Unlimited, see TEST_PLANS in src/runtime/node.ts.

const setPlan = (email: string, plan: 'free' | 'unlimited') => fetch(`${BASE}/test/plan`, { method: 'POST', body: JSON.stringify({ email, plan }) });
async function freeUser(email: string): Promise<string> {
  const session = await signIn(email);
  expect((await setPlan(email, 'free')).status).toBe(204);
  return session;
}
const addSite = (who: string, name = 'Site') => dash('POST', '/projects', who, { name, allowedHosts: ['localhost'] });
const invite = (who: string, id: string, email: string) => dash('POST', `/projects/${id}/invites`, who, { email });
const mails = (to: string) => readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`notice to=${to} `));

describe('Free', () => {
  let ann: string;
  let first: string;
  beforeAll(async () => {
    ann = await freeUser('plan-ann@example.com');
  });

  it('has room for one active site, also when two are asked for at once', async () => {
    const both = await Promise.all([addSite(ann, 'One'), addSite(ann, 'Two')]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    first = both.find((r) => r.status === 201)!.body.project.id;
    expect(both.find((r) => r.status === 400)!.body.error.message).toContain('1 active site');
    const list = (await dash('GET', '/projects', ann)).body;
    expect(list).toMatchObject({ plan: 'free', hosting: false });
    expect(list.projects).toHaveLength(1);
    expect(list.projects[0].plan).toBe('free');
  });

  it('counts a site from the archive again once it is back', async () => {
    expect((await dash('PATCH', `/projects/${first}`, ann, { archived: true })).status).toBe(200);
    const second = (await addSite(ann, 'Second')).body.project.id;
    expect((await dash('PATCH', `/projects/${first}`, ann, { archived: false })).status).toBe(400);
    // Other changes to a site go on as before.
    expect((await dash('PATCH', `/projects/${second}`, ann, { name: 'Renamed' })).status).toBe(200);
    expect((await dash('PATCH', `/projects/${second}`, ann, { archived: true })).status).toBe(200);
    expect((await dash('PATCH', `/projects/${first}`, ann, { archived: false })).status).toBe(200);
  });

  it('has room for three people, open invites included', async () => {
    expect((await invite(ann, first, 'plan-b@example.com')).status).toBe(201);
    expect((await invite(ann, first, 'plan-c@example.com')).status).toBe(201);
    const refused = await invite(ann, first, 'plan-d@example.com');
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toContain('3 people');
    // The same person again takes no place of their own, and the first invite stops working.
    const again = await invite(ann, first, 'plan-c@example.com');
    expect(again.status).toBe(201);
    expect(again.body.team.invites).toHaveLength(2);
    expect((await dash('GET', '/plan', ann)).body.plan).toEqual({ name: 'free', since: null, requestedAt: null, people: 3 });
    await dash('DELETE', `/projects/${first}/invites/${again.body.invite.id}`, ann);
    expect((await invite(ann, first, 'plan-d@example.com')).status).toBe(201);
  });

  it('cannot upload a site, and the extension does not start on its sites', async () => {
    expect((await dash('POST', '/projects', ann, { name: 'Zip', hosted: true })).body.error.message).toContain('Unlimited');
    const { publicKey: projectKey } = (await dash('GET', `/projects/${first}`, ann)).body.project;
    const boot = async (body: object) => (await widget('POST', '/widget/boot', undefined, { projectKey, pageUrl: `${STAGING}/`, ...body })).body.enabled;
    expect(await boot({ extension: true })).toBe(false);
    expect(await boot({})).toBe(true);
  });

  it('takes files up to 100 MB in all, and comments after that', async () => {
    const { publicKey } = (await dash('GET', `/projects/${first}`, ann)).body.project;
    const { token } = (await dash('POST', '/widget/member-token', ann, { projectKey: publicKey, origin: STAGING })).body;
    expect((await upload(publicKey, token, PNG)).status).toBe(201);
    // As if the first picture were almost all there is room for.
    await fetch(`${BASE}/test/upload-size`, { method: 'POST', body: JSON.stringify({ project: first, size: FREE_LIMITS.bytes - PNG.length }) });
    expect((await upload(publicKey, token, PNG)).status).toBe(201);
    const refused = await upload(publicKey, token, PNG);
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toContain('no room for more files');
    expect((await widget('POST', '/comments', token, { projectKey: publicKey, pageUrl: `${STAGING}/`, body: 'Hi', anchor })).status).toBe(201);
  });
});

it('leaves Unlimited without limits', async () => {
  const una = await signIn('plan-una@example.com');
  for (const name of ['1', '2', '3']) expect((await addSite(una, name)).status).toBe(201);
  const { id } = (await dash('GET', '/projects', una)).body.projects[0];
  for (const n of [1, 2, 3, 4]) expect((await invite(una, id, `plan-una-${n}@example.com`)).status).toBe(201);
  expect((await dash('GET', '/plan', una)).body.plan).toMatchObject({ name: 'unlimited', people: 5 });
});

describe('asking for Unlimited', () => {
  let rob: string;
  let token: string;
  beforeAll(async () => {
    rob = await freeUser('plan-rob@example.com');
    await addSite(rob);
  });

  it('sends one email with a link, however often it is asked', async () => {
    for (const note of ['Five client sites\nhttps://evil.example.com', 'again']) {
      const res = await dash('POST', '/plan/request', rob, { note });
      expect(res.status).toBe(200);
      expect(res.body.plan).toMatchObject({ name: 'free', requestedAt: expect.any(String) });
    }
    const sent = mails('plans@example.com').filter((l) => l.includes('plan-rob asks for Unlimited'));
    expect(sent).toHaveLength(1);
    token = sent[0]!.match(/\/approve-plan#token=([\w-]{43})/)![1]!;
    expect((await dash('POST', '/plan/request', undefined, {})).status).toBe(401);
  });

  it('shows who asks, and changes nothing by that', async () => {
    const { status, body } = await dash('POST', '/plan/find', undefined, { token });
    expect(status).toBe(200);
    expect(body).toMatchObject({ email: 'plan-rob@example.com', approvedAt: null, sites: 1, people: 1, comments: 0 });
    expect(body.note).toContain('Five client sites');
    expect((await dash('GET', '/plan', rob)).body.plan.name).toBe('free');
    for (const path of ['find', 'approve']) expect((await dash('POST', `/plan/${path}`, undefined, { token: 'x'.repeat(43) })).status).toBe(400);
  });

  it('opens Unlimited once by the link, and tells the person', async () => {
    for (let i = 0; i < 2; i++) expect((await dash('POST', '/plan/approve', undefined, { token })).body.approvedAt).toEqual(expect.any(String));
    expect((await dash('GET', '/plan', rob)).body.plan).toMatchObject({ name: 'unlimited', since: expect.any(String), requestedAt: null });
    expect(mails('plan-rob@example.com').filter((l) => l.includes('You have Unlimited'))).toHaveLength(1);
    expect((await addSite(rob, 'Two')).status).toBe(201);
    // Taken back by hand, the old link does not open it again.
    await setPlan('plan-rob@example.com', 'free');
    await dash('POST', '/plan/approve', undefined, { token });
    expect((await dash('GET', '/plan', rob)).body.plan.name).toBe('free');
  });
});
