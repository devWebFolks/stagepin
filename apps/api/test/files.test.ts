import { beforeAll, expect, it } from 'vitest';
import { ole, sampleFile, zip } from '../../../packages/shared/test/sample-files';
import { anchor, BASE, dash, PNG, signIn, STAGING, upload, widget } from './helpers';

// Files next to the images of a comment: which are taken, how much, and how they come back.

let owner: string;
let project: { id: string; publicKey: string };
let member: string;

const MB = 1024 * 1024;
const send = async (ext: string, bytes: Uint8Array = sampleFile(`a.${ext}`)) => upload(project.publicKey, member, bytes, 'application/octet-stream', STAGING, ext);
const sent = async (ext: string, bytes?: Uint8Array) => (await send(ext, bytes)).body.screenshotPath as string;
const post = (extra: Record<string, unknown>) =>
  widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl: `${STAGING}/`, body: 'See the files', anchor, ...extra });

beforeAll(async () => {
  owner = await signIn('files-owner@example.com', '10.7.0.9');
  project = (await dash('POST', '/projects', owner, { name: 'Files', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
});

it('takes documents and videos, but nothing a browser or a computer would run', async () => {
  for (const ext of ['pdf', 'docx', 'zip', 'rar', 'md', 'csv', 'xlsx', 'pptx', 'mp4', 'mov']) expect((await send(ext)).status, ext).toBe(201);
  for (const ext of ['html', 'js', 'exe', 'docm', 'constructor', '../pdf']) expect((await send(ext)).body.error.code, ext).toBe('validation');
  expect((await send('pdf', new Uint8Array(10 * MB + 1))).body.error.code).toBe('validation');
});

it('looks inside: a file must be what it says and hold nothing that runs', async () => {
  const message = async (ext: string, bytes: Uint8Array) => (await send(ext, bytes)).body.error?.message;
  expect(await message('pdf', new TextEncoder().encode('MZ program'))).toBe('The file is not a real PDF file');
  expect(await message('zip', zip({ 'setup.exe': 'x' }))).toBe("The file has setup.exe inside, which can't be added");
  expect(await message('doc', ole('WordDocument', '_VBA_PROJECT'))).toContain('macros');
});

it('keeps files after the images, with their names and sizes', async () => {
  const image = (await upload(project.publicKey, member, PNG)).body.screenshotPath;
  const files = [
    { path: await sent('pdf'), name: 'Бриф.pdf' },
    { path: await sent('svg'), name: 'a/b\u202Elogo.SVG' },
  ];
  const made = await post({ imagePaths: [image], files });
  const expected = [
    { path: 'files/1', name: 'Бриф.pdf', size: sampleFile('a.pdf').length },
    { path: 'files/2', name: 'a_b_logo.SVG', size: sampleFile('a.svg').length },
  ];
  expect(made.body.comment).toMatchObject({ imageCount: 1, files: expected });
  const { id } = made.body.comment;
  const base = `/projects/${project.id}/comments`;
  expect((await dash('GET', `${base}/${id}`, owner)).body.comment).toMatchObject({ imageCount: 1, files: expected });
  expect((await dash('GET', base, owner)).body.comments[0]).toMatchObject({ imageCount: 1, fileCount: 2 });
  const reply = await widget('POST', '/comments', member, { projectKey: project.publicKey, pageUrl: `${STAGING}/`, body: 'x', parentId: id, files: [{ path: await sent('csv'), name: 'a.csv' }] });
  expect(reply.body.reply).toMatchObject({ imageCount: 0, files: [{ path: 'files/0', name: 'a.csv', size: sampleFile('a.csv').length }] });

  // By a link to the storage and through the API. An SVG is never served as one.
  const paths = [`${base}/${id}/files/1`, `${base}/${id}/files/2`];
  const { links } = (await dash('POST', '/projects/image-links', owner, { paths })).body;
  for (const [path, type, name] of [[paths[0]!, 'application/pdf', 'a.pdf'], [paths[1]!, 'application/octet-stream', 'a.svg']] as const) {
    expect((await fetch(links[path])).headers.get('Content-Type')).toBe(type);
    const direct = await fetch(`${BASE}/v1${path}`, { headers: { Authorization: `Bearer ${owner}`, Origin: 'http://localhost:5173' } });
    expect(direct.headers.get('Content-Type')).toBe(type);
    expect(new Uint8Array(await direct.arrayBuffer())).toEqual(sampleFile(name));
  }
  expect((await fetch(`${BASE}/v1/comments/${id}/files/1?projectKey=${project.publicKey}`, { headers: { Origin: STAGING } })).status).toBe(401);
});

it('refuses a name of another kind, too many files and more than 10 MB together', async () => {
  const path = await sent('pdf');
  expect((await post({ files: [{ path, name: 'brief.exe' }] })).body.error.code).toBe('validation');
  expect((await post({ files: [{ path, name: 'a.pdf' }, { path, name: 'b.pdf' }] })).body.error.code).toBe('validation');
  const many = await Promise.all(Array.from({ length: 6 }, () => sent('txt')));
  expect((await post({ files: many.map((p) => ({ path: p, name: 'a.txt' })) })).body.error.code).toBe('validation');
  const large = [await sent('zip', sampleFile('a.zip', 6 * MB)), await sent('zip', sampleFile('a.zip', 6 * MB))];
  expect((await post({ files: large.map((p) => ({ path: p, name: 'a.zip' })) })).body.error.message).toContain('10 MB');
  // Nothing was used up.
  expect((await post({ files: [{ path: large[0], name: 'a.zip' }] })).status).toBe(201);
});
