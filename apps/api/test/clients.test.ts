import { beforeAll, describe, expect, it } from 'vitest';
import { slackMessage } from '../src/slack';
import { anchor, call, context, dash, guestCode, signIn, STAGING, widget } from './helpers';

// Client profiles: a guest gives a name and an email; the email identifies the client in the
// workspace, so one person on several browsers is not split into copies.

let owner: string;
let project: { id: string; publicKey: string };
let reviewToken: string;

async function guestSession(token = reviewToken, key = project.publicKey): Promise<string> {
  const res = await widget('POST', '/guest/session', undefined, { projectKey: key, reviewToken: token });
  expect(res.status).toBe(201);
  return res.body.token;
}
// From an address of its own: the codes sent to guests count towards the limit per address.
const me = (token: string, body: object, key = project.publicKey) =>
  call('PATCH', '/guest/me', { origin: STAGING, token, ip: '198.51.100.20', body: { projectKey: key, ...body } });
/** Gives an email that is in use already, with the code sent to it. */
async function confirmed(token: string, body: { displayName: string; email: string }, key = project.publicKey) {
  const asked = await me(token, body, key);
  expect(asked.status).toBe(409);
  expect(asked.body.error.code).toBe('email_code');
  const res = await me(token, { ...body, code: await guestCode(body.email.toLowerCase()) }, key);
  expect(res.status).toBe(200);
  return res;
}
async function comment(token: string, body: string) {
  const res = await widget('POST', '/comments', token, { projectKey: project.publicKey, pageUrl: `${STAGING}/clients/`, body, anchor, context });
  expect(res.status).toBe(201);
  return res.body.comment as { id: string; authorName: string; mine: boolean };
}
const pageComments = async (token: string) =>
  (await widget('GET', `/comments?projectKey=${project.publicKey}&path=/clients/`, token)).body.comments as {
    id: string;
    authorName: string;
    mine: boolean;
  }[];

beforeAll(async () => {
  owner = await signIn('clients-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'Clients', allowedHosts: ['localhost'] })).body.project;
  reviewToken = (await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/clients/` })).body.token;
});

describe('client profile by email', () => {
  it('stores the email lower-cased and rejects a malformed one', async () => {
    const token = await guestSession();
    expect((await me(token, { displayName: 'Bad', email: 'not-an-email' })).status).toBe(400);
    const res = await me(token, { displayName: 'Olena', email: '  Olena@Client.COM ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ displayName: 'Olena', email: 'olena@client.com' });
  });

  it('treats the same email on another browser as the same client', async () => {
    const laptop = await guestSession();
    await me(laptop, { displayName: 'Petro', email: 'petro@client.com' });
    const first = await comment(laptop, 'From the laptop');

    const phone = await guestSession();
    await confirmed(phone, { displayName: 'Petro K.', email: 'PETRO@client.com' });
    const second = await comment(phone, 'From the phone');

    // One person: both comments are theirs on the phone, which has shown the email is theirs.
    const both = (list: { id: string; authorName: string; mine: boolean }[]) => [first.id, second.id].map((id) => list.find((c) => c.id === id)!);
    const onPhone = both(await pageComments(phone));
    expect(onPhone.every((c) => c.mine && c.authorName === 'Petro K.')).toBe(true);
    // The laptop never has, so it keeps its own only, until it enters a code as well.
    expect(both(await pageComments(laptop)).map((c) => c.mine)).toEqual([true, false]);
    await confirmed(laptop, { displayName: 'Petro K.', email: 'petro@client.com' });
    expect(both(await pageComments(laptop)).every((c) => c.mine)).toBe(true);
    // The phone may edit what the laptop wrote.
    const edit = await widget('PATCH', `/comments/${first.id}?projectKey=${project.publicKey}`, phone, { body: 'Edited on the phone' });
    expect(edit.status).toBe(200);

    // The dashboard lists one person with the email, and shows it on the comment.
    const links = (await dash('GET', `/projects/${project.id}/review-links`, owner)).body.links;
    const petro = links.flatMap((l: { guests: { email?: string; clientId?: string }[] }) => l.guests).filter((g: { email?: string }) => g.email === 'petro@client.com');
    expect(petro).toHaveLength(2);
    expect(new Set(petro.map((g: { clientId?: string }) => g.clientId)).size).toBe(1);
    const rows = (await dash('GET', `/projects/${project.id}/comments`, owner)).body.comments;
    expect(rows.find((r: { id: string }) => r.id === second.id)).toMatchObject({ authorName: 'Petro K.', authorEmail: 'petro@client.com' });
  });

  it("does not let anyone in on another guest's email", async () => {
    const ceo = await guestSession();
    await me(ceo, { displayName: 'Ceo', email: 'ceo@client.com' });
    const theirs = await comment(ceo, 'Written by the CEO');

    const stranger = await guestSession();
    await me(stranger, { displayName: 'Stranger', email: 'stranger@client.com' });
    const claim = { displayName: 'Not the CEO', email: 'ceo@client.com' };
    expect((await me(stranger, claim)).body.error.code).toBe('email_code');
    const code = await guestCode('ceo@client.com');
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    expect((await me(stranger, { ...claim, code: wrong })).status).toBe(400);

    const seen = (await pageComments(stranger)).find((c) => c.id === theirs.id);
    expect(seen).toMatchObject({ authorName: 'Ceo', mine: false });
    expect((await widget('PATCH', `/comments/${theirs.id}?projectKey=${project.publicKey}`, stranger, { body: 'nope' })).status).toBe(403);

    // The code is for this site's guests, not a way in to the dashboard.
    expect((await dash('POST', '/auth/code', undefined, { email: 'ceo@client.com', code })).status).toBe(401);
    // The guest themselves is not asked again.
    expect((await me(ceo, { displayName: 'The CEO', email: 'ceo@client.com' })).status).toBe(200);
  });

  it('whoever gives an email first gets nothing of what its owner writes later', async () => {
    const squatter = await guestSession();
    await me(squatter, { displayName: 'Squatter', email: 'late@client.com' });
    const real = await guestSession();
    await confirmed(real, { displayName: 'Real', email: 'late@client.com' });
    const later = await comment(real, 'From the real one');
    expect((await pageComments(squatter)).find((c) => c.id === later.id)?.mine).toBe(false);
    // Nor may they rename them, with or without the email.
    expect((await me(squatter, { displayName: 'Changed', email: 'late@client.com' })).status).toBe(409);
    expect((await me(squatter, { displayName: 'Changed' })).status).toBe(409);
  });

  it('keeps two clients with the same name apart', async () => {
    const a = await guestSession();
    await me(a, { displayName: 'Anna', email: 'anna@one.com' });
    const fromA = await comment(a, 'Anna one');
    const b = await guestSession();
    await me(b, { displayName: 'Anna', email: 'anna@two.com' });
    expect((await pageComments(b)).find((c) => c.id === fromA.id)?.mine).toBe(false);
    expect((await widget('PATCH', `/comments/${fromA.id}?projectKey=${project.publicKey}`, b, { body: 'nope' })).status).toBe(403);
  });

  it('links name-only comments when that browser later gives an email', async () => {
    const old = await guestSession();
    await me(old, { displayName: 'Iryna' });
    const before = await comment(old, 'Before the email');
    await me(old, { displayName: 'Iryna', email: 'iryna@client.com' });
    const other = await guestSession();
    await confirmed(other, { displayName: 'Iryna S.', email: 'iryna@client.com' });
    expect((await pageComments(other)).find((c) => c.id === before.id)).toMatchObject({ mine: true, authorName: 'Iryna S.' });
  });

  it('renames the client without an email from a widget that does not send one', async () => {
    const token = await guestSession();
    await me(token, { displayName: 'Taras', email: 'taras@client.com' });
    const res = await me(token, { displayName: 'Taras B.' });
    expect(res.body).toMatchObject({ displayName: 'Taras B.', email: 'taras@client.com' });
  });

  it('is one client across projects of the workspace', async () => {
    const other = (await dash('POST', '/projects', owner, { name: 'Clients 2', allowedHosts: ['localhost'] })).body.project;
    const link = (await dash('POST', `/projects/${other.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/clients/` })).body.token;
    const token = await guestSession(link, other.publicKey);
    await confirmed(token, { displayName: 'Olena Renamed', email: 'olena@client.com' }, other.publicKey);
    const links = (await dash('GET', `/projects/${project.id}/review-links`, owner)).body.links;
    const olena = links.flatMap((l: { guests: { email?: string; displayName: string }[] }) => l.guests).find((g: { email?: string }) => g.email === 'olena@client.com');
    expect(olena.displayName).toBe('Olena Renamed');
  });
});

describe('Slack alert', () => {
  it("shows a guest's email next to the name", () => {
    const msg = slackMessage(
      { projectId: 'p', projectName: 'Site', number: 3, isReply: false, isGuest: true, author: 'Olena', authorEmail: 'olena@client.com', body: 'Hi', pageUrl: 'https://s/x', pagePath: '/x' },
      'https://dash',
    );
    expect(JSON.stringify(msg.blocks)).toContain('Olena (guest, olena@client.com)');
  });
});

describe('guest limits', () => {
  it('one address cannot open the link without end', async () => {
    const open = (ip: string) => call('POST', '/guest/session', { origin: STAGING, ip, body: { projectKey: project.publicKey, reviewToken } });
    for (let i = 0; i < 40; i++) expect((await open('198.51.100.7')).status).toBe(201);
    const blocked = await open('198.51.100.7');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('rate_limited');
    expect((await open('198.51.100.8')).status).toBe(201);
  });
});
