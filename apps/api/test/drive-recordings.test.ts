import { afterAll, beforeAll, expect, it } from 'vitest';
import { FakeDrive } from '../../../e2e/fake-drive';
import { anchor, BASE, dash, DASHBOARD, signIn, STAGING, widget } from './helpers';

// Recordings in Google Drive: connecting it, a video from upload to comment, its words, and deleting it.

const drive = new FakeDrive();
let owner: string;
let stranger: string;
let project: { id: string; publicKey: string };
let member: string;
let guest: string;

const base = () => `/projects/${project.id}/recordings`;
const authorize = async () => dash('POST', `${base()}/drive/authorize`, owner);
const connect = async (code = 'good') => {
  const state = new URL((await authorize()).body.url).searchParams.get('state');
  return dash('POST', `${base()}/drive/oauth`, owner, { code, state });
};
const account = async () => (await dash('GET', base(), owner)).body;
const record = (token: string, extra: Record<string, unknown> = {}) =>
  widget('POST', '/recordings', token, { projectKey: project.publicKey, size: 5, seconds: 42.4, voice: true, type: 'video/webm', ...extra });
const put = (url: string) => fetch(url, { method: 'PUT', headers: { 'Content-Range': 'bytes 0-4/5', Origin: STAGING }, body: 'video' });
const say = (token: string, id: string, type = 'audio/webm') =>
  fetch(`${BASE}/v1/recordings/${id}/voice?projectKey=${project.publicKey}`, { method: 'POST', headers: { Origin: STAGING, Authorization: `Bearer ${token}`, 'Content-Type': type }, body: 'sound' });
const post = (token: string, extra: Record<string, unknown>) =>
  widget('POST', '/comments', token, { projectKey: project.publicKey, pageUrl: `${STAGING}/`, body: '', anchor, ...extra });
const canRecord = async () => (await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey, pageUrl: `${STAGING}/` })).body.recording;
const thread = async (id: string) => (await dash('GET', `/projects/${project.id}/comments/${id}`, owner)).body.comment;
const exported = async (id: string) => (await dash('POST', `/projects/${project.id}/comments/export`, owner, { ids: [id] })).body.markdown as string;

const SAID = [
  { start: 1.2, end: 3, text: ' This button is', no_speech_prob: 0.01 },
  { start: 3, end: 5, text: ' hard to notice.', no_speech_prob: 0.01 },
  { start: 9.5, end: 12, text: ' And the prices are too close.', no_speech_prob: 0.02 },
  // What Whisper makes up when it is quiet.
  { start: 30, end: 40, text: ' Thank you for watching!', no_speech_prob: 0.93 },
];
const TEXT = 'This button is hard to notice. And the prices are too close.';

beforeAll(async () => {
  await drive.start();
  owner = await signIn('drive-owner@example.com', '203.0.113.96');
  stranger = await signIn('drive-stranger@example.com', '203.0.113.96');
  project = (await dash('POST', '/projects', owner, { name: 'Filmed', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  const link = (await dash('POST', `/projects/${project.id}/review-links`, owner, { targetUrl: `${STAGING}/`, label: 'x' })).body;
  const reviewToken = new URL(link.url).searchParams.get('review') ?? new URL(link.url).hash.split('=').pop();
  guest = (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken })).body.token;
  await widget('PATCH', '/guest/me', guest, { projectKey: project.publicKey, displayName: 'Olena', email: 'drive-olena@client.com' });
});
afterAll(() => drive.stop());

it('asks Google for our own files only, with access that lasts', async () => {
  expect(await account()).toEqual({ available: true, kind: null, account: null, connectedAt: null });
  expect(await canRecord()).toBe(false);
  expect((await dash('POST', `${base()}/drive/authorize`, stranger)).status).toBe(403);
  expect((await dash('GET', base(), stranger)).status).toBe(403);
  expect((await dash('POST', `${base()}/dropbox/authorize`, owner)).status).toBe(400);
  const { searchParams } = new URL((await authorize()).body.url);
  expect(Object.fromEntries(searchParams)).toMatchObject({
    scope: 'https://www.googleapis.com/auth/drive.file',
    redirect_uri: `${DASHBOARD}/drive/callback`,
    access_type: 'offline',
    prompt: 'consent select_account',
  });
  // A state for another service is no use here.
  const state = new URL((await dash('POST', `${base()}/vimeo/authorize`, owner)).body.url).searchParams.get('state');
  expect((await dash('POST', `${base()}/drive/oauth`, owner, { code: 'good', state })).body.error.message).toBe('This Google Drive connection expired. Try again.');
});

it('refuses an account without the permission or without sharing, and says why', async () => {
  const { scope } = drive;
  drive.scope = 'openid';
  expect((await connect()).body.error.message).toContain('Google Drive was not allowed');
  drive.scope = scope;
  drive.noSharing = true;
  expect((await connect()).body.error.message).toContain('cannot share files by link');
  drive.noSharing = false;
  expect((await connect('wrong')).body.error.message).toBe('Google Drive did not finish connecting. Try again.');
  expect(await account()).toMatchObject({ kind: null });
  expect(drive.revoked).toEqual(['refresh-1']);
});

it('connects, makes one private folder, and never shows the token', async () => {
  const res = await connect();
  expect(res.body).toMatchObject({ kind: 'drive', account: 'videos@webfolks.test' });
  expect(JSON.stringify(res.body)).not.toContain('refresh-1');
  // Two tries, one folder, and the test file is gone.
  expect([...drive.files.values()].map(({ name, shared }) => [name, shared])).toEqual([['bitmorepop recordings', false]]);
  expect(await canRecord()).toBe(true);
});

it('goes from a guest to a comment, whose text becomes what they said', async () => {
  drive.segments = SAID;
  const made = await record(guest);
  expect(made.status).toBe(201);
  expect(made.body).toMatchObject({ via: 'put', sendVoice: true });
  expect((await say(member, made.body.id)).status).toBe(400); // not theirs
  expect((await say(guest, made.body.id, 'text/html')).status).toBe(400);
  expect((await put(made.body.uploadUrl)).status).toBe(200);
  const video = drive.videos[0]!;
  expect(video).toMatchObject({ parents: [drive.folders[0]!.id], shared: false, origin: STAGING });
  expect(video.name).toMatch(/^Filmed: Olena, \d{4}-\d\d-\d\d\.webm$/);

  const moments = [
    { at: 0, kind: 'page', path: '/' },
    { at: 2, kind: 'point', path: '/', tag: 'button', text: 'Order now', selector: '#order' },
  ];
  const { comment } = (await post(guest, { recordingId: made.body.id, moments })).body;
  expect(comment.body).toBe('Screen recording, 0:42');
  expect(comment.video).toMatchObject({ player: null, state: 'processing', transcribing: true });

  // Drive has looked at the video by the first question.
  video.ready = true;
  // The words come after the comment. The sound is taken once.
  expect((await say(guest, made.body.id)).status).toBe(202);
  expect((await say(guest, made.body.id)).status).toBe(400);
  await expect.poll(async () => (await thread(comment.id)).body).toBe(TEXT);
  expect(drive.sounds).toEqual([{ type: 'audio/webm', size: expect.any(Number) }]);

  await expect.poll(async () => (await thread(comment.id)).video.state).toBe('ready');
  const markdown = await exported(comment.id);
  expect(video.shared).toBe(true);
  expect(markdown).toContain(`Screen recording, 0:42, http://localhost:8796/file/d/${video.id}/preview. What was said:`);
  expect(markdown).toContain('- 0:01 on `/`: "This button is hard to notice."\n  - Pointed at `<button>` "Order now", selector `#order`\n- 0:09');
  expect((await thread(comment.id)).video).toEqual({
    player: `http://localhost:8796/file/d/${video.id}/preview`,
    seconds: 42,
    state: 'ready',
    transcript: [{ at: 1.2, text: 'This button is hard to notice.' }, { at: 9.5, text: 'And the prices are too close.' }],
    transcribing: false,
    hasNote: false,
  });

  expect((await widget('DELETE', `/comments/${comment.id}?projectKey=${project.publicKey}`, guest)).status).toBe(200);
  expect(drive.deleted).toContain(video.id);
});

it('has the words in the comment at once when they are known by then', async () => {
  const made = (await record(member, { type: 'video/mp4' })).body;
  await say(member, made.id, 'audio/mp4');
  await expect.poll(() => drive.sounds.length).toBe(2);
  await new Promise((r) => setTimeout(r, 300));
  await put(made.uploadUrl);
  expect(drive.videos.at(-1)!.name).toMatch(/\.mp4$/);
  const { comment } = (await post(member, { recordingId: made.id })).body;
  expect(comment).toMatchObject({ body: TEXT, video: { hasNote: false, transcribing: false } });
});

it('keeps a note as the text, and does not wait for words when nobody speaks', async () => {
  drive.segments = SAID.slice(3);
  const made = (await record(member)).body;
  await put(made.uploadUrl);
  await say(member, made.id);
  const { comment } = (await post(member, { recordingId: made.id, body: 'Look at the menu' })).body;
  await expect.poll(async () => (await thread(comment.id)).video.transcribing).toBe(false);
  expect(await thread(comment.id)).toMatchObject({ body: 'Look at the menu', video: { hasNote: true, transcript: null } });
});

it('says when the video cannot be watched, or the Drive is full', async () => {
  const made = (await record(member, { voice: false })).body;
  expect(made.sendVoice).toBe(false);
  await put(made.uploadUrl);
  const { comment } = (await post(member, { recordingId: made.id })).body;
  drive.noSharing = true;
  await exported(comment.id);
  drive.noSharing = false;
  expect((await thread(comment.id)).video.state).toBe('failed');

  drive.full = true;
  expect((await record(member)).body.error.message).toBe('The Google Drive for recordings is full');
  drive.full = false;
});

it('deletes what was not posted, and gives a new folder for a deleted one', async () => {
  const made = (await record(guest)).body;
  await put(made.uploadUrl);
  const { id } = drive.videos.at(-1)!;
  await widget('DELETE', `/recordings/${made.id}?projectKey=${project.publicKey}`, guest);
  expect(drive.files.has(id)).toBe(false);

  const old = drive.folders[0]!.id;
  drive.files.delete(old);
  await put((await record(guest)).body.uploadUrl);
  expect(drive.folders).toHaveLength(1);
  expect(drive.videos.at(-1)!.parents).toEqual([drive.folders[0]!.id]);
});

it('is not connected any more once the access is taken away in Google', async () => {
  const made = (await record(member, { voice: false })).body;
  await put(made.uploadUrl);
  const { comment } = (await post(member, { recordingId: made.id, body: 'Too late' })).body;
  drive.takeBack('refresh-1');
  // The access we still remember fails first, and then there is no new one.
  await record(member);
  expect((await record(member)).status).toBe(400);
  expect(await account()).toMatchObject({ kind: null, account: null });
  expect(await canRecord()).toBe(false);
  // The comment can be deleted all the same; its video is out of our reach.
  expect((await widget('DELETE', `/comments/${comment.id}?projectKey=${project.publicKey}`, member)).status).toBe(200);

  // Deleting may also be what finds it out.
  await connect();
  const again = (await record(member, { voice: false })).body;
  await put(again.uploadUrl);
  const second = (await post(member, { recordingId: again.id, body: 'Too late' })).body.comment;
  drive.takeBack('refresh-1');
  const gone = () => widget('DELETE', `/comments/${second.id}?projectKey=${project.publicKey}`, member);
  await gone();
  await gone();
  expect((await dash('GET', `/projects/${project.id}/comments/${second.id}`, owner)).status).not.toBe(200);
});

it('changes to another service, and disconnects', async () => {
  expect((await connect('good-too')).body).toMatchObject({ kind: 'drive', account: 'studio@another.test' });
  expect((await dash('DELETE', base(), stranger)).status).toBe(403);
  expect((await dash('DELETE', base(), owner)).body).toMatchObject({ kind: null });
  expect(drive.revoked).toContain('refresh-2');
  expect(await canRecord()).toBe(false);
});
