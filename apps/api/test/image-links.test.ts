import { beforeAll, expect, it } from 'vitest';
import { anchor, dash, PNG, signIn, STAGING, upload, widget } from './helpers';

// Pictures come straight from the storage, by links the API gives only for what the caller may see.

let owner: string;
let stranger: string;
let project: { id: string; publicKey: string };
let other: { id: string; publicKey: string };
let member: string;
let otherMember: string;
let comment: string;

const links = async (token: string, paths: string[]) => (await dash('POST', '/projects/image-links', token, { paths })).body.links as Record<string, string>;
const ask = (token: string | undefined, key: string, paths: string[]) => widget('POST', `/image-links?projectKey=${key}`, token, { paths });

beforeAll(async () => {
  owner = await signIn('links-owner@example.com', '10.7.0.2');
  stranger = await signIn('links-stranger@example.com', '10.7.0.2');
  const site = async (who: string) => (await dash('POST', '/projects', who, { name: 'Links', allowedHosts: ['localhost'] })).body.project;
  const join = async (who: string, key: string) => (await dash('POST', '/widget/member-token', who, { projectKey: key, origin: STAGING })).body.token;
  [project, other] = [await site(owner), await site(stranger)];
  [member, otherMember] = [await join(owner, project.publicKey), await join(stranger, other.publicKey)];
  const paths: string[] = [];
  for (let i = 0; i < 4; i++) paths.push((await upload(project.publicKey, member, PNG)).body.screenshotPath as string);
  const made = await widget('POST', '/comments', member, {
    projectKey: project.publicKey,
    pageUrl: `${STAGING}/`,
    body: 'With pictures',
    anchor,
    screenshotPath: paths[0],
    imagePaths: [paths[1], paths[2]],
  });
  expect(made.status).toBe(201);
  comment = made.body.comment.id;
  expect((await widget('POST', `/site-preview?projectKey=${project.publicKey}`, member, { screenshotPath: paths[3], width: 1440 })).status).toBe(200);
});

it('gives the dashboard a working link for each picture of its sites, in one request', async () => {
  const base = `/projects/${project.id}`;
  const paths = [`${base}/preview/some-name`, `${base}/comments/${comment}/screenshot`, `${base}/comments/${comment}/images/0`, `${base}/comments/${comment}/images/1`];
  const found = await links(owner, [...paths, `${base}/comments/${comment}/images/4`, `${base}/comments/none/screenshot`, '/auth/me', 'nonsense']);
  expect(Object.keys(found).sort()).toEqual([...paths].sort());
  expect(new Set(Object.values(found)).size).toBe(4);
  for (const link of Object.values(found)) {
    const picture = await fetch(link);
    expect(picture.headers.get('Content-Type')).toBe('image/png');
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PNG);
  }
});

it('gives nobody links to the pictures of a site that is not theirs', async () => {
  const mine = `/projects/${project.id}/comments/${comment}/screenshot`;
  expect(await links(stranger, [mine, `/projects/${project.id}/preview`])).toEqual({});
  // Naming one's own site does not help with someone else's comment.
  expect(await links(stranger, [`/projects/${other.id}/comments/${comment}/screenshot`])).toEqual({});
  expect((await dash('POST', '/projects/image-links', undefined, { paths: [mine] })).status).toBe(401);
  expect((await dash('POST', '/projects/image-links', owner, { paths: Array(61).fill(mine) })).status).toBe(400);
});

it('gives the widget links for its own site only', async () => {
  const paths = [`/comments/${comment}/screenshot`, `/comments/${comment}/images/1`];
  const res = await ask(member, project.publicKey, [...paths, `/comments/${comment}/images/3`]);
  expect(Object.keys(res.body.links).sort()).toEqual([...paths].sort());
  expect((await ask(otherMember, other.publicKey, paths)).body.links).toEqual({});
  expect((await ask(otherMember, project.publicKey, paths)).status).toBe(403);
  expect((await ask(undefined, project.publicKey, paths)).status).toBe(401);
});
