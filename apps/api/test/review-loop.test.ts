import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, BASE, context, dash, PNG, signIn, STAGING, upload, widget, CRON_SECRET } from './helpers';

// M2 rules: replies, resolve/reopen (members and clients), edit (author only), delete (author or
// member), context, screenshots through the authenticated route only.

let owner: string;
let project: { id: string; publicKey: string };
let other: { id: string; publicKey: string };
let memberToken: string;
let guestA: string;
let guestB: string;
/** Signed in, without access to the project. */
let stranger: string;

async function guest(name: string) {
  const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: name, targetUrl: `${STAGING}/p/` });
  const session = await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: link.body.token });
  const token = session.body.token as string;
  await widget('PATCH', '/guest/me', token, { projectKey: project.publicKey, displayName: name });
  return token;
}

const q = (path: string) => `${path}?projectKey=${project.publicKey}`;

async function root(token: string, extra: Record<string, unknown> = {}) {
  const res = await widget('POST', '/comments', token, {
    projectKey: project.publicKey,
    pageUrl: `${STAGING}/p/#stagepin-9`,
    body: 'Root',
    anchor,
    context,
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body.comment as { id: string; number: number };
}

beforeAll(async () => {
  owner = await signIn('loop-owner@example.com');
  project = (await dash('POST', '/projects', owner, { name: 'Loop', allowedHosts: ['localhost'] })).body.project;
  other = (await dash('POST', '/projects', owner, { name: 'Other', allowedHosts: ['localhost'] })).body.project;
  memberToken = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  guestA = await guest('Ann');
  guestB = await guest('Ben');
  stranger = await signIn('loop-stranger@example.com');
});

describe('comments', () => {
  it('store context and drop the hash from page_url', async () => {
    const c = await root(guestA);
    const list = await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, memberToken);
    const found = list.body.comments.find((x: { id: string }) => x.id === c.id);
    expect(found.context.viewport).toEqual({ w: 390, h: 844 });
    expect(found.pageUrl).toBe(`${STAGING}/p/`);
    expect(found.mine).toBe(false);
    expect(found.authorKind).toBe('guest');
  });

  it('replies attach to a root and cannot nest', async () => {
    const c = await root(memberToken);
    const reply = await widget('POST', '/comments', guestA, {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/p/`,
      body: 'Agreed',
      parentId: c.id,
    });
    expect(reply.status).toBe(201);
    expect(reply.body.reply).toMatchObject({ parentId: c.id, authorName: 'Ann', mine: true });

    const nested = await widget('POST', '/comments', guestA, {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/p/`,
      body: 'Nested',
      parentId: reply.body.reply.id,
    });
    expect(nested.body.error.code).toBe('validation');

    const list = await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, guestA);
    const thread = list.body.comments.find((x: { id: string }) => x.id === c.id);
    expect(thread.replies.map((r: { body: string }) => r.body)).toEqual(['Agreed']);
  });

  it('a guest resolves and reopens any comment, under their own name', async () => {
    const c = await root(memberToken);
    const patch = (token: string, status: string) => widget('PATCH', q(`/comments/${c.id}`), token, { status });
    const byGuest = await patch(guestA, 'resolved');
    expect(byGuest.body.comment).toMatchObject({ status: 'resolved', resolvedBy: { name: 'Ann', avatar: null } });
    const row = (await dash('GET', `/projects/${project.id}/comments`, owner)).body.comments.find((x: { id: string }) => x.id === c.id);
    expect(row.resolvedBy).toEqual({ name: 'Ann', avatar: null });

    expect((await patch(guestA, 'open')).body.comment).toMatchObject({ status: 'open', resolvedAt: null, resolvedBy: null });
    // In work is the team's word for "someone is on it"; the client sees it but cannot set it.
    const byClient = await widget('PATCH', q(`/comments/${c.id}`), guestA, { inReview: true });
    expect(byClient.body.error.code).toBe('forbidden');
    await widget('PATCH', q(`/comments/${c.id}`), memberToken, { inReview: true });
    const seen = await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, guestA);
    expect(seen.body.comments.find((x: { id: string }) => x.id === c.id).inReview.name).toEqual(expect.any(String));

    // The last one to resolve is the one on record, also when the team does it after the client.
    expect((await patch(memberToken, 'resolved')).body.comment.resolvedBy.name).not.toBe('Ann');
  });

  it("a guest's reply opens a resolved comment again; the team's reply does not", async () => {
    const c = await root(guestA);
    const say = (token: string, body: string) =>
      widget('POST', '/comments', token, { projectKey: project.publicKey, pageUrl: `${STAGING}/p/`, body, parentId: c.id });
    const now = async () =>
      (await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, memberToken)).body.comments.find((x: { id: string }) => x.id === c.id);
    expect((await say(guestA, 'Any news?')).body.reopened).toBe(false);
    await widget('PATCH', q(`/comments/${c.id}`), memberToken, { inReview: true });
    await widget('PATCH', q(`/comments/${c.id}`), memberToken, { status: 'resolved' });

    expect((await say(memberToken, 'It is on the site')).body.reopened).toBe(false);
    expect(await now()).toMatchObject({ status: 'resolved', unread: true });

    expect((await say(guestB, 'Still wrong on my phone')).body.reopened).toBe(true);
    // Work on it starts anew, so the old mark is gone as well.
    expect(await now()).toMatchObject({ status: 'open', resolvedAt: null, resolvedBy: null, inReview: null, unread: true });
  });

  it('a member resolves and reopens', async () => {
    const c = await root(guestA);
    const resolved = await widget('PATCH', q(`/comments/${c.id}`), memberToken, { status: 'resolved' });
    expect(resolved.body.comment.status).toBe('resolved');
    expect(resolved.body.comment.resolvedAt).toEqual(expect.any(String));

    const reopened = await widget('PATCH', q(`/comments/${c.id}`), memberToken, { status: 'open' });
    expect(reopened.body.comment).toMatchObject({ status: 'open', resolvedAt: null });
  });

  it('only the author edits the body', async () => {
    const c = await root(guestA);
    expect((await widget('PATCH', q(`/comments/${c.id}`), guestA, { body: 'Edited' })).body.comment.body).toBe('Edited');
    expect((await widget('PATCH', q(`/comments/${c.id}`), guestB, { body: 'Nope' })).status).toBe(403);
    expect((await widget('PATCH', q(`/comments/${c.id}`), memberToken, { body: 'Nope' })).status).toBe(403);
  });

  it('the author or a member deletes; others cannot', async () => {
    const a = await root(guestA);
    expect((await widget('DELETE', q(`/comments/${a.id}`), guestB)).status).toBe(403);
    expect((await widget('DELETE', q(`/comments/${a.id}`), guestA)).status).toBe(200);
    const b = await root(guestB);
    expect((await widget('DELETE', q(`/comments/${b.id}`), memberToken)).status).toBe(200);

    const list = await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, memberToken);
    const ids = list.body.comments.map((x: { id: string }) => x.id);
    expect(ids).not.toContain(a.id);
    expect(ids).not.toContain(b.id);
    expect((await widget('PATCH', q(`/comments/${a.id}`), guestA, { body: 'x' })).body.error.code).toBe('validation');
  });

  it('deleting leaves nothing behind: replies and files go too', async () => {
    const { screenshotPath } = (await upload(project.publicKey, guestA, PNG)).body;
    const { screenshotPath: image } = (await upload(project.publicKey, guestA, PNG)).body;
    const c = await root(guestA, { screenshotPath, imagePaths: [image] });
    const answer = { projectKey: project.publicKey, pageUrl: `${STAGING}/p/`, body: 'Reply', parentId: c.id };
    const reply = (await widget('POST', '/comments', guestB, answer)).body.reply as { id: string };
    expect((await widget('GET', q(`/comments/${c.id}/screenshot`), guestA)).status).toBe(200);

    expect((await widget('DELETE', q(`/comments/${c.id}`), guestA)).status).toBe(200);
    for (const path of [`/comments/${c.id}/screenshot`, `/comments/${c.id}/images/0`]) {
      expect((await widget('GET', q(path), guestA)).body.error.code).toBe('validation');
    }
    expect((await widget('PATCH', q(`/comments/${reply.id}`), guestB, { body: 'Edit' })).body.error.code).toBe('validation');
    expect((await widget('POST', '/comments', guestB, answer)).body.error.code).toBe('validation');
    // The files are gone, not just loose: they cannot be attached to another comment.
    const again = { projectKey: project.publicKey, pageUrl: `${STAGING}/p/`, body: 'Again', anchor, screenshotPath };
    expect((await widget('POST', '/comments', guestA, again)).body.error.code).toBe('validation');
  });

  it('path omitted returns page counts and comments across pages', async () => {
    const res = await widget('GET', `/comments?projectKey=${project.publicKey}`, memberToken);
    expect(res.body.pages).toEqual(expect.arrayContaining([expect.objectContaining({ pagePath: '/p' })]));
    expect(res.body.comments.length).toBeGreaterThan(0);
  });

  it('the dashboard table lists root comments with their viewport', async () => {
    const res = await dash('GET', `/projects/${project.id}/comments`, owner);
    expect(res.body.comments[0]).toMatchObject({
      pagePath: '/p',
      viewport: { w: 390, h: 844 },
      browser: 'Safari 18.2',
      os: 'iOS 18.2',
      device: 'iPhone (mobile)',
      screen: 'mobile',
    });
    expect((await dash('GET', `/projects/${project.id}/comments`, stranger)).status).toBe(403);
  });
});

describe('screenshots', () => {
  it('accept PNG, JPEG and WebP only, up to 10 MB', async () => {
    expect((await upload(project.publicKey, guestA, PNG)).status).toBe(201);
    const text = await upload(project.publicKey, guestA, new TextEncoder().encode('<svg></svg>'), 'image/png');
    expect(text.body.error.code).toBe('validation');
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(PNG.slice(0, 8));
    expect((await upload(project.publicKey, guestA, big)).body.error.code).toBe('validation');
  });

  it('can be attached once by the author after the comment exists', async () => {
    const c = await root(guestA);
    const { screenshotPath } = (await upload(project.publicKey, guestA, PNG)).body;
    expect((await widget('PATCH', q(`/comments/${c.id}`), guestB, { screenshotPath })).status).toBe(403);
    const attached = await widget('PATCH', q(`/comments/${c.id}`), guestA, { screenshotPath });
    expect(attached.body.comment.hasScreenshot).toBe(true);
    // A second screenshot is refused, and so is an upload that is already in use.
    const second = (await upload(project.publicKey, guestA, PNG)).body.screenshotPath;
    expect((await widget('PATCH', q(`/comments/${c.id}`), guestA, { screenshotPath: second })).body.error.code).toBe('validation');
    const other = await root(guestA);
    expect((await widget('PATCH', q(`/comments/${other.id}`), guestA, { screenshotPath })).body.error.code).toBe('validation');
  });

  it('are served only through the authenticated route', async () => {
    const { screenshotPath } = (await upload(project.publicKey, guestA, PNG)).body;
    const c = await root(guestA, { screenshotPath });
    const url = `${BASE}/v1/comments/${c.id}/screenshot?projectKey=${project.publicKey}`;

    const ok = await fetch(url, { headers: { Origin: STAGING, Authorization: `Bearer ${memberToken}` } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(PNG);

    expect((await fetch(url, { headers: { Origin: STAGING } })).status).toBe(401);
    const otherToken = (await dash('POST', '/widget/member-token', owner, { projectKey: other.publicKey, origin: STAGING })).body.token;
    const wrong = await fetch(`${BASE}/v1/comments/${c.id}/screenshot?projectKey=${other.publicKey}`, {
      headers: { Origin: STAGING, Authorization: `Bearer ${otherToken}` },
    });
    expect(wrong.status).toBe(400);
  });

  it('a comment takes up to five added images, kept apart from the automatic screenshot', async () => {
    const send = async (token: string) => (await upload(project.publicKey, token, PNG)).body.screenshotPath as string;
    const paths = [await send(guestA), await send(guestA), await send(guestA), await send(guestA), await send(guestA)];
    const post = (extra: Record<string, unknown>) =>
      widget('POST', '/comments', guestA, { projectKey: project.publicKey, pageUrl: `${STAGING}/p/`, body: 'x', anchor, ...extra });

    // Six, the same one twice or somebody else's: refused, and nothing is used up.
    const foreign = await send(guestB);
    for (const extra of [
      { imagePaths: [...paths, await send(guestA)] },
      { imagePaths: [paths[0], paths[0]] },
      { imagePaths: [paths[0]], screenshotPath: paths[0] },
      { imagePaths: [paths[0], foreign] },
    ]) {
      expect((await post(extra)).body.error.code).toBe('validation');
    }

    const c = (await root(guestA, { imagePaths: paths })) as { id: string; number: number; imageCount?: number; hasScreenshot?: boolean };
    expect(c).toMatchObject({ imageCount: 5, hasScreenshot: false });
    const shot = await widget('PATCH', q(`/comments/${c.id}`), guestA, { screenshotPath: await send(guestA) });
    expect(shot.body.comment).toMatchObject({ imageCount: 5, hasScreenshot: true });
    expect((await post({ imagePaths: [paths[4]] })).body.error.code).toBe('validation');
    expect((await post({ screenshotPath: paths[4] })).body.error.code).toBe('validation');
    const rows = (await dash('GET', `/projects/${project.id}/comments`, owner)).body.comments;
    expect(rows.find((r: { id: string }) => r.id === c.id)).toMatchObject({ imageCount: 5, hasScreenshot: true });

    // Served by position to people with access only, in the widget and in the dashboard.
    const image = (position: string, token?: string) =>
      fetch(`${BASE}/v1/comments/${c.id}/images/${position}?projectKey=${project.publicKey}`, {
        headers: { Origin: STAGING, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
    expect((await image('4', memberToken)).headers.get('content-type')).toBe('image/png');
    expect((await image('0')).status).toBe(401);
    for (const position of ['5', '-1', 'x']) expect((await image(position, memberToken)).status).toBe(400);
    const inDashboard = (token: string) =>
      fetch(`${BASE}/v1/projects/${project.id}/comments/${c.id}/images/4`, { headers: { Authorization: `Bearer ${token}` } });
    expect((await inDashboard(owner)).status).toBe(200);
    expect((await inDashboard(stranger)).status).toBe(403);
  });

  it('the owner turns the automatic screenshot off for the project', async () => {
    const boot = async () => (await widget('POST', '/widget/boot', undefined, { projectKey: project.publicKey })).body.autoScreenshot;
    expect(await boot()).toBe(true);
    const off = await dash('PATCH', `/projects/${project.id}`, owner, { autoScreenshot: false });
    expect(off.body.project.autoScreenshot).toBe(false);
    expect(await boot()).toBe(false);
    // Another change leaves it alone.
    expect((await dash('PATCH', `/projects/${project.id}`, owner, { name: 'Loop' })).body.project.autoScreenshot).toBe(false);
    await dash('PATCH', `/projects/${project.id}`, owner, { autoScreenshot: true });
    expect(await boot()).toBe(true);
  });

  it('a comment can only attach its author’s unused upload', async () => {
    const { screenshotPath } = (await upload(project.publicKey, guestA, PNG)).body;
    const stolen = await widget('POST', '/comments', guestB, {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/p/`,
      body: 'x',
      anchor,
      screenshotPath,
    });
    expect(stolen.body.error.code).toBe('validation');
    await root(guestA, { screenshotPath });
    const reused = await widget('POST', '/comments', guestA, {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/p/`,
      body: 'x',
      anchor,
      screenshotPath,
    });
    expect(reused.body.error.code).toBe('validation');
  });

  it('allow 30 uploads per minute per author', async () => {
    let status = 0;
    for (let i = 0; i < 31; i++) status = (await upload(project.publicKey, guestB, PNG)).status;
    expect(status).toBe(429);
  });
});

describe('the dashboard', () => {
  it('resolves and reopens a comment with the same effect as in the widget', async () => {
    const c = await root(guestA);
    const path = `/projects/${project.id}/comments/${c.id}`;
    const rowOf = (res: { body: { comments: { id: string }[] } }) => res.body.comments.find((x) => x.id === c.id);

    const resolved = await dash('PATCH', path, owner, { status: 'resolved' });
    expect(resolved.status).toBe(200);
    expect(rowOf(resolved)).toMatchObject({ status: 'resolved' });
    const seen = await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, guestA);
    expect(seen.body.comments.find((x: { id: string }) => x.id === c.id).status).toBe('resolved');
    expect(rowOf(await dash('PATCH', path, owner, { status: 'open' }))).toMatchObject({ status: 'open' });

    // Guards: empty change, unknown comment, another workspace.
    expect((await dash('PATCH', path, owner, {})).body.error.code).toBe('validation');
    expect((await dash('PATCH', `/projects/${project.id}/comments/nope`, owner, { status: 'resolved' })).body.error.code).toBe('validation');
    expect((await dash('PATCH', path, stranger, { status: 'resolved' })).status).toBe(403);
  });
});

describe('retention', () => {
  it('the daily job runs and keeps recent resolved comments', async () => {
    const c = await root(guestA);
    await widget('PATCH', q(`/comments/${c.id}`), memberToken, { status: 'resolved' });
    const denied = await fetch(`${BASE}/v1/internal/retention`, { method: 'POST', headers: { 'X-Cron-Secret': 'wrong' } });
    expect(denied.status).toBe(401);
    const run = await fetch(`${BASE}/v1/internal/retention`, { method: 'POST', headers: { 'X-Cron-Secret': CRON_SECRET } });
    expect(run.status).toBe(200);
    const list = await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, memberToken);
    expect(list.body.comments.map((x: { id: string }) => x.id)).toContain(c.id);
  });
});

describe('share token for comment links', () => {
  const share = (token: string | undefined) => widget('POST', q('/share-token'), token);

  it('a guest shares the review link they came through', async () => {
    const link = await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'Round 9', targetUrl: `${STAGING}/p/` });
    const session = await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: link.body.token });
    const res = await share(session.body.token);
    expect(res.body.reviewToken).toBe(link.body.token);
  });

  it('a member gets the one link of the project, the same as in the dashboard, and a new one when it was revoked', async () => {
    const known = (await dash('GET', `/projects/${project.id}/review-links`, owner)).body.links as { createdAt: string; url: string }[];
    const oldest = known.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]!;
    expect((await share(memberToken)).body.reviewToken).toBe(new URL(oldest.url).searchParams.get('review'));

    const fresh = (await dash('POST', '/projects', owner, { name: 'No link yet', allowedHosts: ['localhost'] })).body.project;
    const token = (await dash('POST', '/widget/member-token', owner, { projectKey: fresh.publicKey, origin: STAGING })).body.token;
    const ask = () => widget('POST', `/share-token?projectKey=${fresh.publicKey}`, token);
    const opens = async (reviewToken: string) =>
      (await widget('POST', '/guest/session', undefined, { projectKey: fresh.publicKey, reviewToken })).status;
    const first = await ask();
    expect(first.body.reviewToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.body.reviewToken).toBe(fresh.linkToken);
    expect(await opens(first.body.reviewToken)).toBe(201);
    expect((await ask()).body.reviewToken).toBe(first.body.reviewToken);
    const links = (await dash('GET', `/projects/${fresh.id}/review-links`, owner)).body.links as { id: string; label: string }[];
    expect(links.map((l) => l.label)).toEqual(['Project link']);

    // Revoked through the API, it is replaced.
    await dash('PATCH', `/projects/${fresh.id}/review-links/${links[0]!.id}`, owner, { revoked: true });
    expect(await opens(first.body.reviewToken)).toBeGreaterThanOrEqual(400);
    const next = await ask();
    expect(next.body.reviewToken).not.toBe(first.body.reviewToken);
    expect(await opens(next.body.reviewToken)).toBe(201);
  });

  it('needs a widget session', async () => {
    expect((await share(undefined)).status).toBe(401);
  });
});

describe('comment numbers', () => {
  it('never repeat within a project, across review links, simultaneous posts and deletes', async () => {
    // Guests A and B came through two different review links of the same project.
    const before = await widget('GET', `/comments?projectKey=${project.publicKey}`, memberToken);
    const taken: number[] = before.body.comments.map((x: { number: number }) => x.number);

    // Twelve comments posted at the same moment through both links and by a member.
    const tokens = [guestA, guestB, memberToken];
    const posted = await Promise.all(Array.from({ length: 12 }, (_, i) => root(tokens[i % 3]!)));
    const numbers = posted.map((c) => c.number);
    expect(new Set(numbers).size).toBe(12);
    expect(numbers.filter((n) => taken.includes(n))).toEqual([]);
    const highest = Math.max(...numbers);
    expect(Math.min(...numbers)).toBeGreaterThan(Math.max(0, ...taken));

    // Deleting the newest comment does not free its number.
    const newest = posted.find((c) => c.number === highest)!;
    expect((await widget('DELETE', q(`/comments/${newest.id}`), memberToken)).status).toBeLessThan(300);
    expect((await root(guestA)).number).toBe(highest + 1);

    // Another project counts on its own.
    const otherToken = (await dash('POST', '/widget/member-token', owner, { projectKey: other.publicKey, origin: STAGING })).body.token;
    const first = await widget('POST', '/comments', otherToken, { projectKey: other.publicKey, pageUrl: `${STAGING}/p/`, body: 'Other', anchor, context });
    expect(first.body.comment.number).toBeLessThan(highest);
  });
});
