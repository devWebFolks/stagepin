import { beforeAll, expect, it } from 'vitest';
import { call, dash, guestCode, signIn, STAGING, widget } from './helpers';

// The widget's bar: who has the site open.

let owner: string;
let project: { id: string; publicKey: string };
let member: string;
let reviewToken: string;

const q = (path: string) => `${path}?projectKey=${project.publicKey}`;
const guestSession = async () =>
  (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken })).body.token as string;
const name = (token: string, displayName: string, email: string, code?: string) =>
  call('PATCH', '/guest/me', { origin: STAGING, token, ip: '198.51.100.30', body: { projectKey: project.publicKey, displayName, email, ...(code ? { code } : {}) } });

beforeAll(async () => {
  owner = await signIn('viewers-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'Viewers', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/v/` });
  reviewToken = link.body.token;
});

it('lists everyone on the site once, marks the caller and gives no email away', async () => {
  const alone = await widget('POST', q('/viewers'), member);
  expect(alone.status).toBe(200);
  expect(alone.body.viewers).toEqual([
    expect.objectContaining({ name: 'viewers-owner', isMember: true, isYou: true, online: true, avatarUrl: null }),
  ]);

  // A client who has just arrived has no name yet.
  const laptop = await guestSession();
  expect((await widget('POST', q('/viewers'), laptop)).body.viewers).toContainEqual(
    expect.objectContaining({ name: null, isMember: false, isYou: true, online: true }),
  );

  // The same client on a second device is still one person.
  await name(laptop, 'Gail', 'gail@client.example');
  const phone = await guestSession();
  await name(phone, 'Gail', 'gail@client.example');
  await name(phone, 'Gail', 'gail@client.example', await guestCode('gail@client.example'));
  await widget('POST', q('/viewers'), phone);
  const seen = await widget('POST', q('/viewers'), member);
  expect(seen.body.viewers.map((v: { name: string; isYou: boolean }) => [v.name, v.isYou])).toEqual([
    ['viewers-owner', true],
    ['Gail', false],
  ]);
  expect(JSON.stringify(seen.body)).not.toContain('@');
});

it('needs a widget session', async () => {
  expect((await widget('POST', q('/viewers'), undefined)).status).toBe(401);
});
