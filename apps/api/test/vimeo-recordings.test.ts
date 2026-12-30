import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeVimeo } from '../../../e2e/fake-vimeo';
import { phrasesOf } from '../src/vimeo';
import { anchor, BASE, dash, DASHBOARD, signIn, STAGING, widget } from './helpers';

// Recordings in Vimeo: connecting it, a video from upload to comment, its words, and deleting it.
// The dashboard does not offer it yet. Google Drive: drive-recordings.test.ts.

const vimeo = new FakeVimeo();
let owner: string;
let stranger: string;
let project: { id: string; publicKey: string };
let other: { id: string; publicKey: string };
let member: string;
let guest: string;

const base = (id = project.id) => `/projects/${id}/recordings/vimeo`;
const account = async (session = owner, id = project.id) => (await dash('GET', `/projects/${id}/recordings`, session)).body;
const authorize = async (session = owner, id = project.id) => dash('POST', `${base(id)}/authorize`, session);
const connect = async () => {
  const state = new URL((await authorize()).body.url).searchParams.get('state');
  return dash('POST', `${base()}/oauth`, owner, { code: 'good', state });
};
const record = (token: string, extra: Record<string, unknown> = {}) =>
  widget('POST', '/recordings', token, { projectKey: project.publicKey, size: 5, seconds: 42.4, voice: true, ...extra });
const put = (url: string) => fetch(url, { method: 'PATCH', headers: { 'Upload-Offset': '0' }, body: 'video' });
const post = (token: string, extra: Record<string, unknown>) =>
  widget('POST', '/comments', token, { projectKey: project.publicKey, pageUrl: `${STAGING}/`, body: '', anchor, ...extra });
const boot = async () => (await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey, pageUrl: `${STAGING}/` })).body;
const videoOf = (url: string) => vimeo.videos.get(Number(url.split('/').pop()))!;

const WORDS = `WEBVTT

1
00:00:01.200 --> 00:00:03.000
This button is

2
00:00:03.000 --> 00:00:05.000
hard to notice.

3
00:00:09.500 --> 00:00:12.000
And here the names &amp; prices are too close.
`;

beforeAll(async () => {
  await vimeo.start();
  owner = await signIn('video-owner@example.com', '203.0.113.95');
  stranger = await signIn('video-stranger@example.com', '203.0.113.95');
  project = (await dash('POST', '/projects', owner, { name: 'Filmed', allowedHosts: ['localhost'] })).body.project;
  other = (await dash('POST', '/projects', stranger, { name: 'Other', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  const link = (await dash('POST', `/projects/${project.id}/review-links`, owner, { targetUrl: `${STAGING}/`, label: 'x' })).body;
  const reviewToken = new URL(link.url).searchParams.get('review') ?? new URL(link.url).hash.split('=').pop();
  guest = (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken })).body.token;
  await widget('PATCH', '/guest/me', guest, { projectKey: project.publicKey, displayName: 'Olena', email: 'video-olena@client.com' });
});
afterAll(() => vimeo.stop());

describe('connecting Vimeo', () => {
  it('is off until connected', async () => {
    expect(await account()).toEqual({ available: true, kind: null, account: null, connectedAt: null });
    expect((await boot()).recording).toBe(false);
    expect((await record(member)).body.error.message).toBe('Recording is turned off for this site');
  });

  it('is for the owner, with a state of their own', async () => {
    expect((await authorize(stranger)).status).toBe(403);
    const url = new URL((await authorize()).body.url);
    expect(url.searchParams.get('scope')).toBe('public private upload edit delete');
    expect(url.searchParams.get('redirect_uri')).toBe(`${DASHBOARD}/vimeo/callback`);
    const theirs = new URL((await authorize(stranger, other.id)).body.url).searchParams.get('state');
    // Short enough for any service that keeps it, and its end cannot be moved.
    const mine = url.searchParams.get('state')!;
    expect(mine.length).toBeLessThan(100);
    const [until, signature] = mine.split('.');
    const later = `${Number(until) + 60}.${signature}`;
    const over = `${Number(until) - 3600}.${signature}`;
    for (const state of [theirs, later, over, 'a.b.c']) expect((await dash('POST', `${base()}/oauth`, owner, { code: 'good', state })).status).toBe(400);
  });

  it('refuses an account that cannot upload or cannot hide videos, and says why', async () => {
    vimeo.scope = 'public private';
    expect((await connect()).body.error.message).toContain('does not let this app upload');
    vimeo.scope = 'public private upload edit delete';
    vimeo.onlyPublic = true;
    expect((await connect()).body.error.message).toContain('cannot keep videos private');
    vimeo.onlyPublic = false;
    expect(vimeo.videos.size).toBe(0);
    expect((await boot()).recording).toBe(false);
  });

  it('connects once for all sites of the owner, and never shows the token', async () => {
    const res = await connect();
    expect(res.body).toMatchObject({ kind: 'vimeo', account: 'WebFolks Video' });
    expect(JSON.stringify(res.body)).not.toContain('vimeo-token');
    expect(vimeo.videos.size).toBe(0); // the test video is gone
    const second = (await dash('POST', '/projects', owner, { name: 'Second', allowedHosts: ['localhost'] })).body.project;
    expect((await account(owner, second.id)).kind).toBe('vimeo');
    expect((await account(stranger, other.id)).kind).toBe(null);
    expect((await boot()).recording).toBe(true);
  });
});

describe('a recording', () => {
  it('goes from a guest to a comment, whose text becomes what they said', async () => {
    const made = await record(guest);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ via: 'tus', sendVoice: false });
    const video = videoOf(made.body.uploadUrl);
    expect(video).toMatchObject({ view: 'unlisted', size: 5 });
    expect(video.name).toMatch(/^Filmed: Olena, \d{4}-/);
    expect((await put(made.body.uploadUrl)).status).toBe(204);

    const moments = [
      { at: 0, kind: 'page', path: '/' },
      { at: 2, kind: 'point', path: '/', tag: 'button', text: 'Order now', selector: '#order' },
      { at: 8, kind: 'page', path: '/shop' },
      { at: 10, kind: 'click', path: '/shop', tag: 'h2', text: 'Chair', selector: '.name' },
    ];
    const { comment } = (await post(guest, { recordingId: made.body.id, moments })).body;
    expect(comment.body).toBe('Screen recording, 0:42');
    expect(comment.video).toEqual({ player: null, seconds: 42, state: 'processing', transcript: null, transcribing: true, hasNote: false });
    // Once.
    expect((await post(guest, { recordingId: made.body.id })).status).toBe(400);

    video.ready = true;
    video.words = WORDS;
    const { markdown } = (await dash('POST', `/projects/${project.id}/comments/export`, owner, { ids: [comment.id] })).body;
    expect(markdown).toContain(`Screen recording, 0:42, http://localhost:8797/player/${video.id}?h=abc123. What was said:`);
    expect(markdown).toContain('- 0:01 on `/`: "This button is hard to notice."\n  - Pointed at `<button>` "Order now", selector `#order`\n  - Picture: https://i.vimeocdn.com/');
    expect(markdown).toContain('- 0:09 on `/shop`: "And here the names & prices are too close."\n  - Clicked `<h2>` "Chair", selector `.name`');
    expect(markdown).not.toContain('> Screen recording');

    const seen = (await dash('GET', `/projects/${project.id}/comments/${comment.id}`, owner)).body.comment;
    expect(seen.body).toBe('This button is hard to notice. And here the names & prices are too close.');
    expect(seen.video).toEqual({
      player: `http://localhost:8797/player/${video.id}?h=abc123`,
      seconds: 42,
      state: 'ready',
      transcript: [{ at: 1.2, text: 'This button is hard to notice.' }, { at: 9.5, text: 'And here the names & prices are too close.' }],
      transcribing: false,
      hasNote: false,
    });
    expect((await dash('GET', `/projects/${project.id}/comments`, owner)).body.comments[0].videoSeconds).toBe(42);

    // The comment takes its video along.
    expect((await widget('DELETE', `/comments/${comment.id}?projectKey=${project.publicKey}`, guest)).status).toBe(200);
    expect(vimeo.deleted).toContain(`/videos/${video.id}`);
  });

  it('keeps a note as the text', async () => {
    const made = (await record(member, { voice: false })).body;
    const { comment } = (await post(member, { recordingId: made.id, body: 'Look at the menu' })).body;
    expect(comment).toMatchObject({ body: 'Look at the menu', video: { hasNote: true, transcribing: false } });
  });

  it("belongs to whoever made it, and an empty comment needs one", async () => {
    const made = (await record(guest)).body;
    expect((await post(member, { recordingId: made.id })).body.error.message).toBe('Unknown recording');
    expect((await post(member, {})).status).toBe(400);
    await widget('DELETE', `/recordings/${made.id}?projectKey=${project.publicKey}`, member);
    const video = videoOf(made.uploadUrl);
    expect(vimeo.videos.has(video.id)).toBe(true);
    await widget('DELETE', `/recordings/${made.id}?projectKey=${project.publicKey}`, guest);
    expect(vimeo.videos.has(video.id)).toBe(false);
    expect((await post(guest, { recordingId: made.id })).status).toBe(400);
  });

  it('is limited in length and per hour', async () => {
    expect((await record(guest, { seconds: 400 })).status).toBe(400);
    expect((await record(guest, { size: 400 * 1024 * 1024 })).status).toBe(400);
    let last = 0;
    for (let i = 0; i < 20 && last !== 429; i++) last = (await record(guest)).status;
    expect(last).toBe(429);
    expect((await record(member)).status).toBe(201);
  });
});

it("puts each team's recordings in that team's own account", async () => {
  // Another team connects its own Vimeo; the first team's stays as it was.
  const state = new URL((await authorize(stranger, other.id)).body.url).searchParams.get('state');
  const res = await dash('POST', `${base(other.id)}/oauth`, stranger, { code: 'good-too', state });
  expect(res.body).toMatchObject({ kind: 'vimeo', account: 'Another Team' });
  expect((await account()).account).toBe('WebFolks Video');

  // A client of the other team records through that team's link.
  const link = (await dash('POST', `/projects/${other.id}/review-links`, stranger, { targetUrl: `${STAGING}/`, label: 'x' })).body;
  const reviewToken = new URL(link.url).searchParams.get('review') ?? new URL(link.url).hash.split('=').pop();
  const client = (await widget('POST', '/guest/session', undefined, { projectKey: other.publicKey, reviewToken })).body.token;
  await widget('PATCH', '/guest/me', client, { projectKey: other.publicKey, displayName: 'Taras', email: 'video-taras@client.com' });
  const theirs = await record(client, { projectKey: other.publicKey });
  expect(theirs.status).toBe(201);
  expect(videoOf(theirs.body.uploadUrl).account).toBe('/users/2');
  const { comment } = (await post(client, { projectKey: other.publicKey, recordingId: theirs.body.id })).body;
  expect(comment.video.seconds).toBe(42);

  const ours = await record(member);
  expect(videoOf(ours.body.uploadUrl).account).toBe('/users/1');
  // One team's client cannot record on the other team's site.
  expect((await record(client)).status).toBeGreaterThanOrEqual(400);
});

it('is part of Unlimited: on Free nothing is connected or recorded', async () => {
  const setPlan = (plan: 'free' | 'unlimited') => fetch(`${BASE}/test/plan`, { method: 'POST', body: JSON.stringify({ email: 'video-owner@example.com', plan }) });
  const state = new URL((await authorize()).body.url).searchParams.get('state');
  expect((await setPlan('free')).status).toBe(204);
  expect((await authorize()).body.error.message).toBe('Screen recordings are part of the Unlimited plan');
  expect((await dash('POST', `${base()}/oauth`, owner, { code: 'good', state })).status).toBe(400);
  expect((await boot()).recording).toBe(false);
  expect((await record(member)).status).toBe(400);
  // The account itself stays, for when the plan is back.
  expect((await setPlan('unlimited')).status).toBe(204);
  expect((await boot()).recording).toBe(true);
});

it('disconnects: our access is given back and nobody can record', async () => {
  expect((await dash('DELETE', `/projects/${project.id}/recordings`, stranger)).status).toBe(403);
  const videos = vimeo.videos.size;
  expect((await dash('DELETE', `/projects/${project.id}/recordings`, owner)).body.kind).toBe(null);
  expect(vimeo.revoked).toBe(3); // with the two refused above
  expect(vimeo.videos.size).toBe(videos);
  expect((await boot()).recording).toBe(false);
});

it('joins lines of captions into sentences', () => {
  expect(phrasesOf(WORDS)).toHaveLength(2);
  expect(phrasesOf('WEBVTT\n\n01:02:03.500 --> 01:02:05.000 align:start\n<v Anna>Hello</v>')).toEqual([{ at: 3723.5, text: 'Hello' }]);
  // Nobody stops for breath: a new phrase all the same.
  const long = Array.from({ length: 10 }, (_, i) => `00:00:${String(i * 4).padStart(2, '0')}.000 --> 00:00:${String(i * 4 + 3).padStart(2, '0')}.000\nword`).join('\n\n');
  expect(phrasesOf(long).map((p) => p.at)).toEqual([0, 16, 32]);
});
