import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostedSiteResponse, PackedFile } from '@stagepin/shared/site-pack';
import { serve } from '../src/serve';
import { memoryHost } from './memory-host';

const HOST = 'acme-12345678.preview.example.com';
const bytes = (text: string) => new TextEncoder().encode(text);

/** A pack the way the dashboard makes one, or a hostile one with the index as given. */
function pack(files: Record<string, Uint8Array>, gzipped: string[] = [], index?: string) {
  const places: Record<string, PackedFile> = {};
  const parts: Uint8Array[] = [];
  let start = 0;
  for (const [name, body] of Object.entries(files)) {
    const zipped = gzipped.includes(name);
    const part = zipped ? new Uint8Array(gzipSync(body)) : body;
    places[name] = [start, part.length, zipped ? 1 : 0];
    parts.push(part);
    start += part.length;
  }
  return { body: Buffer.concat([...parts, bytes(index ?? JSON.stringify({ files: places }))]), indexStart: start };
}

let site: HostedSiteResponse;
let stored: Buffer;
let asked: string[];
let host: ReturnType<typeof memoryHost>;
let nextId = 0;

function online(files: Record<string, Uint8Array>, gzipped: string[] = [], index?: string) {
  const made = pack(files, gzipped, index);
  stored = made.body;
  site = { state: 'live', id: `upload-${++nextId}`, url: 'https://storage.example.com/pack', size: made.body.length, indexStart: made.indexStart };
}

async function get(path: string, headers: Record<string, string> = {}, method = 'GET') {
  const request = new Request(`https://${HOST}${path}`, { method, headers });
  const res = await serve(request, { API_URL: 'https://api.example.com' }, host);
  const body = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, body, text: body.toString() };
}
const page = (path: string) => get(path, { Accept: 'text/html' });

beforeEach(() => {
  asked = [];
  host = memoryHost();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    asked.push(url);
    if (url.startsWith('https://api.example.com/')) return Response.json(site);
    const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init.headers).get('Range') ?? '')!;
    return new Response(new Uint8Array(stored.subarray(Number(range[1]), Number(range[2]) + 1)), { status: 206 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const video = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);

describe('an uploaded site', () => {
  beforeEach(() => online({ 'index.html': bytes('<h1>Hi</h1>'), 'app.js': bytes('let a = 1;'.repeat(50)), 'film.mp4': video, 'empty.txt': bytes('') }, ['app.js']));

  it('gives files with types and headers of our own', async () => {
    const home = await page('/');
    expect(home).toMatchObject({ status: 200, text: '<h1>Hi</h1>' });
    expect(home.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(home.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(home.headers.get('X-Robots-Tag')).toContain('noindex');
    expect(home.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'self'");
    // Screen recordings need the voice; the camera stays off.
    expect(home.headers.get('Permissions-Policy')).toContain('microphone=(self)');
    expect(home.headers.get('Permissions-Policy')).toContain('camera=()');
    expect(await get('/empty.txt')).toMatchObject({ status: 200, text: '' });
  });

  it('sends text gzipped, and plain to those who cannot unpack it', async () => {
    const zipped = await get('/app.js', { 'Accept-Encoding': 'gzip, br' });
    expect(zipped.headers.get('Content-Encoding')).toBe('gzip');
    expect(zipped.body.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
    const plain = await get('/app.js');
    expect(plain.headers.get('Content-Encoding')).toBeNull();
    expect(plain.text).toBe('let a = 1;'.repeat(50));
  });

  it('gives a video in parts', async () => {
    const part = await get('/film.mp4', { Range: 'bytes=100-199' });
    expect(part.status).toBe(206);
    expect(part.headers.get('Content-Range')).toBe('bytes 100-199/1000');
    expect(part.body).toEqual(Buffer.from(video.subarray(100, 200)));
    expect((await get('/film.mp4', { Range: 'bytes=-50' })).body).toEqual(Buffer.from(video.subarray(950)));
    expect((await get('/film.mp4', { Range: 'bytes=990-' })).body).toEqual(Buffer.from(video.subarray(990)));
    expect((await get('/film.mp4')).body).toEqual(Buffer.from(video));
    expect((await get('/film.mp4', { Range: 'bytes=5000-' })).status).toBe(416);
  });

  it('answers 304 to a browser that has the file, and HEAD without a body', async () => {
    const etag = (await get('/film.mp4')).headers.get('ETag')!;
    expect((await get('/film.mp4', { 'If-None-Match': `W/${etag}` })).status).toBe(304);
    const head = await get('/film.mp4', {}, 'HEAD');
    expect(head).toMatchObject({ status: 200, text: '' });
    expect(head.headers.get('Content-Length')).toBe('1000');
  });

  it('shows a new version, an archived site and a missing one on the next page load', async () => {
    await page('/');
    online({ 'index.html': bytes('Second') });
    expect((await page('/')).text).toBe('Second');
    site = { state: 'archived' };
    expect(await page('/')).toMatchObject({ status: 410, text: expect.stringContaining('archived') });
    site = { state: 'none' };
    expect((await page('/')).status).toBe(404);
  });

  it('stays up on what it knows while the API is down', async () => {
    await page('/');
    const working = fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.includes('api.example.com') ? new Response(null, { status: 500 }) : working(url, init)));
    expect((await page('/')).status).toBe(200);
  });

  it('lets the CDN keep whole files, and neither pages nor parts nor errors', async () => {
    const kept = async (...args: Parameters<typeof get>) => (await get(...args)).headers.get('Vercel-CDN-Cache-Control');
    expect(await kept('/app.js')).toBe('public, max-age=3600');
    expect((await get('/film.mp4')).headers.get('Vercel-Cache-Tag')).toBe(HOST);
    expect(await kept('/')).toBeNull();
    expect(await kept('/index.html')).toBeNull();
    expect(await kept('/film.mp4', { Range: 'bytes=0-9' })).toBeNull();
    expect(await kept('/film.mp4', {}, 'HEAD')).toBeNull();
    expect(await kept('/missing.js')).toBeNull();
  });

  it('has the CDN drop the old files when a page finds a new version, and only then', async () => {
    await page('/');
    host.forgotten.length = 0;
    asked = [];
    await page('/');
    await get('/app.js');
    expect(host.forgotten).toEqual([]);
    expect(asked.filter((url) => url.includes('api.example.com'))).toHaveLength(1); // the page alone
    online({ 'index.html': bytes('Second'), 'app.js': bytes('new') });
    await page('/');
    expect(host.forgotten).toEqual([HOST]);
    expect((await get('/app.js')).text).toBe('new');
    site = { state: 'archived' };
    await page('/');
    expect(host.forgotten).toEqual([HOST, HOST]);
  });

  it('works while the memory and the CDN do not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = async () => {
      throw new Error('down');
    };
    host = { forgotten: [], memory: { get: broken, set: broken }, forget: broken };
    expect((await page('/')).status).toBe(200);
  });

  it('takes no writes and no service workers', async () => {
    expect((await get('/', {}, 'POST')).status).toBe(405);
    expect((await get('/app.js', { 'Service-Worker': 'script' })).status).toBe(403);
  });
});

describe('a pack somebody made by hand', () => {
  it('gives out no programs or server code', async () => {
    online({ 'index.html': bytes('x'), 'setup.exe': bytes('MZ'), 'shell.php': bytes('<?php'), 'run.sh': bytes('#!') });
    for (const path of ['/setup.exe', '/shell.php', '/run.sh']) {
      const answer = await get(path);
      expect(answer.status, path).toBe(404);
      expect(answer.text).toContain('Page not found');
    }
  });

  it('cannot point outside its own files or break the server', async () => {
    for (const index of ['nonsense', '{"files":{"index.html":[0,999999,0]}}', '{"files":{"index.html":[-5,3,0]}}', '{"files":null}']) {
      online({ 'index.html': bytes('x') }, [], index);
      expect((await page('/')).status, index).toBe(404);
    }
  });

  it('shows a page of ours when the storage gives the whole file in place of a part', async () => {
    online({ 'index.html': bytes('x') });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const working = fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.includes('storage') ? new Response(new Uint8Array(stored)) : working(url, init)));
    expect((await page('/')).status).toBe(502);
  });
});
