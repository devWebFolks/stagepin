import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, BASE, call, context, dash, signIn, STAGING, widget } from './helpers';

// Member profile: display name and avatar, shown on comments in the widget and dashboard.

// A 1x1 transparent PNG.
const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let owner: string;
let project: { id: string; publicKey: string };
let member: string;

beforeAll(async () => {
  owner = await signIn('profile-owner@example.com', '203.0.113.82'); // own address, away from the shared per-IP limit
  project = (await dash('POST', '/projects', owner, { name: 'Profile', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
});

describe('profile', () => {
  it('starts without a name or avatar', async () => {
    const me = await dash('GET', '/auth/me', owner);
    expect(me.body.user).toMatchObject({ email: 'profile-owner@example.com', displayName: null, avatarUrl: null });
  });

  it('renames earlier comments and serves the avatar', async () => {
    const posted = await widget('POST', '/comments', member, {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/p/`,
      body: 'Before the profile',
      anchor,
      context,
    });
    expect(posted.status).toBe(201);
    expect(posted.body.comment).toMatchObject({ authorName: 'profile-owner', authorAvatar: null });

    const saved = await dash('PATCH', '/auth/me', owner, { displayName: '  Alex Lebid ', avatar: AVATAR });
    expect(saved.status).toBe(200);
    expect(saved.body.user.displayName).toBe('Alex Lebid');
    const avatarUrl: string = saved.body.user.avatarUrl;
    expect(avatarUrl).toMatch(/^\/v1\/avatars\//);

    const list = await widget('GET', `/comments?projectKey=${project.publicKey}&path=/p/`, member);
    expect(list.body.comments[0]).toMatchObject({ authorName: 'Alex Lebid', authorAvatar: avatarUrl });
    const rows = await dash('GET', `/projects/${project.id}/comments`, owner);
    expect(rows.body.comments[0]).toMatchObject({ authorName: 'Alex Lebid', authorAvatar: avatarUrl });

    const image = await fetch(`${BASE}${avatarUrl}`);
    expect(image.status).toBe(200);
    expect(image.headers.get('Content-Type')).toBe('image/png');

    const token = await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING });
    expect(token.body).toMatchObject({ displayName: 'Alex Lebid', avatarUrl });
  });

  it('removes the avatar and rejects other formats', async () => {
    const bad = await dash('PATCH', '/auth/me', owner, { avatar: 'data:image/svg+xml;base64,PHN2Zy8+' });
    expect(bad.status).toBe(400);
    const removed = await dash('PATCH', '/auth/me', owner, { avatar: null });
    expect(removed.body.user.avatarUrl).toBeNull();
  });

  it('needs a dashboard session', async () => {
    const res = await call('PATCH', '/auth/me', { body: { displayName: 'X' } });
    expect(res.status).toBe(401);
  });
});
