import { beforeAll, describe, expect, it } from 'vitest';
import { call, dash, signIn } from './helpers';

// Sites uploaded as a .zip: what the API lets through on the way to the storage and to the server that shows them.

let alice: string;
let bob: string;
const MB = 1024 * 1024;

const createHosted = async (cookie: string, name = 'My Café site!') => {
  const res = await dash('POST', '/projects', cookie, { name, hosted: true });
  expect(res.status).toBe(201);
  return res.body.project as { id: string; allowedHosts: string[]; publicKey: string };
};
const start = (cookie: string | undefined, id: string, size = 5, indexStart = 3) =>
  dash('POST', `/projects/${id}/uploads`, cookie, { fileName: 'site.zip', size, indexStart });
const finish = (cookie: string, id: string, upload: string) => dash('POST', `/projects/${id}/uploads/${upload}/finish`, cookie);
const send = (url: string, body = 'ABC{}') => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body });
const hosted = async (host: string) => (await call('GET', `/hosted/${host}`)).body;
const project = async (cookie: string, id: string) => (await dash('GET', `/projects/${id}`, cookie)).body.project;

async function online(cookie: string, id: string, body?: string) {
  const { body: upload } = await start(cookie, id, body?.length);
  await send(upload.uploadUrl, body);
  return finish(cookie, id, upload.id);
}

beforeAll(async () => {
  alice = await signIn('zip-alice@example.com');
  bob = await signIn('zip-bob@example.com');
});

describe('a site from an archive', () => {
  it('gets an address of its own that nobody can guess', async () => {
    expect((await dash('GET', '/projects', alice)).body.hosting).toBe(true);
    const one = await createHosted(alice);
    const two = await createHosted(alice);
    expect(one.allowedHosts[0]).toMatch(/^my-cafe-site-[a-v0-9]{8}\.preview\.localhost$/);
    expect(two.allowedHosts[0]).not.toBe(one.allowedHosts[0]);
    expect(await project(alice, one.id)).toMatchObject({ hosted: true, upload: null, widgetSeenAt: null });
    // An address that a person types is no reason to host anything there.
    const typed = await dash('POST', '/projects', alice, { name: 'Typed', allowedHosts: [one.allowedHosts[0]] });
    expect(typed.body.project.hosted).toBe(false);
  });

  it('goes online once the whole file is there, and a new version takes its place', async () => {
    const { id, allowedHosts } = await createHosted(alice);
    const host = allowedHosts[0]!;
    const first = await start(alice, id);
    expect(first.status).toBe(201);
    expect(await hosted(host)).toEqual({ state: 'none' });
    expect((await finish(alice, id, first.body.id)).status).toBe(400); // nothing was sent
    await send(first.body.uploadUrl);
    expect(await hosted(host)).toEqual({ state: 'none' });
    const done = await finish(alice, id, first.body.id);
    expect(done.body.project).toMatchObject({ upload: { fileName: 'site.zip' }, widgetSeenAt: expect.any(String) });
    const live = await hosted(host);
    expect(live).toMatchObject({ state: 'live', id: first.body.id, size: 5, indexStart: 3 });
    expect((await fetch(live.url, { headers: { Range: 'bytes=0-2' } })).status).toBe(206);

    expect((await online(alice, id, 'SECOND{}')).status).toBe(200);
    expect(await hosted(host)).toMatchObject({ state: 'live', size: 8 });
    expect((await fetch(live.url)).status).toBe(400); // the first version is gone
  });

  it('refuses a file that is not the size it was said to be', async () => {
    const { id } = await createHosted(alice);
    const { body } = await start(alice, id, 5);
    await send(body.uploadUrl, 'much more than five bytes');
    expect((await finish(alice, id, body.id)).status).toBe(400);
  });

  it('refuses sizes that cannot be', async () => {
    const { id } = await createHosted(alice);
    for (const [size, indexStart] of [[51 * MB, 1], [0, 0], [5, 6], [-1, 0], [1.5, 1], [2 * MB, 1]] as const) expect((await start(alice, id, size, indexStart)).status, `${size}`).toBe(400);
  });

  it('has only so much room for one workspace, counting uploads that did not finish as full', async () => {
    const carol = await signIn('zip-carol@example.com');
    const ids = await Promise.all(Array.from({ length: 5 }, async (_, i) => (await createHosted(carol, `Site ${i}`)).id));
    for (const id of ids.slice(0, 3)) expect((await start(carol, id, 5)).status).toBe(201);
    expect((await start(carol, ids[3]!, 50 * MB, 50 * MB - 2)).status).toBe(201);
    const full = await start(carol, ids[4]!, 5);
    expect(full.status).toBe(400);
    expect(full.body.error.message).toContain('no room');
    expect((await start(carol, ids[0]!, 5)).status).toBe(201); // again in its own place
    // Someone with full access uploads into the owner's room, not into their own.
    const invited = await dash('POST', `/projects/${ids[4]}/invites`, carol, { email: 'zip-bob@example.com' });
    await dash('POST', `/invites/${invited.body.invite.url.split('/invite/')[1]}/accept`, bob);
    const bobId = (await dash('GET', '/auth/me', bob)).body.user.id;
    expect((await start(bob, ids[4]!, 5)).status).toBe(403);
    await dash('PATCH', `/projects/${ids[4]}/members/${bobId}`, carol, { role: 'full' });
    expect((await start(bob, ids[4]!, 5)).body.error.message).toContain('no room');
  });

  it('is for its owner alone to change', async () => {
    const { id } = await createHosted(alice);
    expect((await start(undefined, id)).status).toBe(401);
    expect((await start(bob, id)).status).toBeGreaterThanOrEqual(403);
    const { body } = await start(alice, id);
    await send(body.uploadUrl);
    expect((await finish(bob, id, body.id)).status).toBeGreaterThanOrEqual(403);
    // Nor can an upload be finished under another site.
    const other = await createHosted(bob);
    expect((await finish(bob, other.id, body.id)).status).toBe(400);
  });

  it('keeps its address, and a site at an address of its own takes no uploads', async () => {
    const { id } = await createHosted(alice);
    expect((await dash('PATCH', `/projects/${id}`, alice, { allowedHosts: ['acme.com'] })).status).toBe(400);
    expect((await dash('PATCH', `/projects/${id}`, alice, { name: 'New name' })).status).toBe(200);
    const own = await dash('POST', '/projects', alice, { name: 'Own', allowedHosts: ['acme.com'] });
    expect((await start(alice, own.body.project.id)).status).toBe(400);
  });

  it('goes offline in the archive and comes back', async () => {
    const { id, allowedHosts } = await createHosted(alice);
    await online(alice, id);
    expect((await dash('PATCH', `/projects/${id}`, alice, { archived: true })).status).toBe(200);
    expect(await hosted(allowedHosts[0]!)).toEqual({ state: 'archived' });
    expect((await start(alice, id)).status).toBe(400);
    await dash('PATCH', `/projects/${id}`, alice, { archived: false });
    expect(await hosted(allowedHosts[0]!)).toMatchObject({ state: 'live' });
  });

  it('can be deleted for good from the archive, by its owner alone, and takes its files with it', async () => {
    const { id, allowedHosts } = await createHosted(alice);
    await online(alice, id);
    const { url } = await hosted(allowedHosts[0]!);
    const invite = (await dash('POST', `/projects/${id}/invites`, alice, { email: 'zip-bob@example.com' })).body;
    const token = JSON.stringify(invite).match(/invite\/([A-Za-z0-9_-]{43})/)?.[1];
    expect((await dash('POST', `/invites/${token}/accept`, bob)).status).toBe(200);
    const remove = (cookie?: string) => dash('DELETE', `/projects/${id}`, cookie);

    expect((await remove(alice)).status).toBe(400); // still in use
    expect((await dash('PATCH', `/projects/${id}`, alice, { archived: true })).status).toBe(200);
    expect((await remove()).status).toBe(401);
    expect((await remove(bob)).status).toBe(403); // on the team, but not the owner
    expect((await fetch(url)).status).toBe(200);

    expect((await remove(alice)).status).toBe(204);
    expect((await fetch(url)).status).toBe(400);
    expect(await hosted(allowedHosts[0]!)).toEqual({ state: 'none' });
    for (const cookie of [alice, bob]) {
      expect((await dash('GET', '/projects', cookie)).body.projects.map((p: { id: string }) => p.id)).not.toContain(id);
    }
    expect((await remove(alice)).status).toBeGreaterThanOrEqual(403);
  });

  it('says nothing about hosts it does not know', async () => {
    for (const host of ['acme.com', 'nope-00000000.preview.localhost', "x'%20OR%201=1"]) expect(await hosted(host)).toEqual({ state: 'none' });
  });
});
