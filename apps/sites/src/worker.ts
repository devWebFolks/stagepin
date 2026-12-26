import { parseIndex, resolvePath, SITE_INDEX_MAX_BYTES, siteFileType, type HostedSiteResponse, type PackedFile, type PackIndex } from '@stagepin/shared/site-pack';
import { inRegion } from '@stagepin/shared/region';

// Shows sites that were uploaded as a .zip, each on a host of its own, so that the scripts of one
// site can reach neither another site nor the dashboard. Nothing from the archive runs here: the
// worker finds a file in the pack (see site-pack.ts) and passes its bytes on.

export type WorkerEnv = { API_URL: string; API_REGION?: string };
type Ctx = { waitUntil(promise: Promise<unknown>): void };
type LiveSite = Extract<HostedSiteResponse, { state: 'live' }>;

/** How long a page's pictures and scripts go by what the page itself has just asked the API. */
const SITE_SECONDS = 300;
/** Files of one upload never change. */
const FOREVER = 'public, max-age=31536000, immutable';

const COMMON: Record<string, string> = {
  // A copy to review is nobody's public site.
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // The responsive view frames the site in itself; nobody else has to.
  'Content-Security-Policy': "frame-ancestors 'self'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

const cache = (): Cache => (caches as unknown as { default: Cache }).default;

const page = (status: number, title: string, text: string) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:8px;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif;color:#111827}h1{margin:0;font-size:24px}p{margin:0;color:#4b5563}</style>
<h1>${title}</h1><p>${text}</p></html>`,
    { status, headers: { ...COMMON, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );

/**
 * Which upload to show. A page always asks, so that a new version is there at once; what the page
 * loads after that goes by the same answer.
 */
async function siteOf(host: string, isNavigation: boolean, env: WorkerEnv, ctx: Ctx): Promise<HostedSiteResponse> {
  const key = `https://${host}/__stagepin/site`;
  const kept = async () => (await cache().match(key))?.json() as Promise<HostedSiteResponse | undefined>;
  if (!isNavigation) {
    const known = await kept();
    if (known) return known;
  }
  try {
    const res = await fetch(inRegion(`${env.API_URL}/v1/hosted/${encodeURIComponent(host)}`, env.API_REGION));
    if (!res.ok) throw new Error(`API ${res.status}`);
    const site = (await res.json()) as HostedSiteResponse;
    ctx.waitUntil(cache().put(key, Response.json(site, { headers: { 'Cache-Control': `public, max-age=${SITE_SECONDS}` } })));
    return site;
  } catch (error) {
    const known = await kept();
    if (known) return known;
    throw error;
  }
}

/** Part of the pack, from the storage. */
async function part(site: LiveSite, start: number, length: number): Promise<Response> {
  const res = await fetch(site.url, { headers: { Range: `bytes=${start}-${start + length - 1}`, 'Accept-Encoding': 'identity' } });
  // A whole file in answer would put the wrong bytes under every name.
  if (res.status !== 206 || !res.body) throw new Error(`Storage ${res.status}`);
  return res;
}

const indexes = new Map<string, PackIndex>();

async function indexOf(site: LiveSite, host: string, ctx: Ctx): Promise<PackIndex | null> {
  const known = indexes.get(site.id);
  if (known) return known;
  if (site.size - site.indexStart > SITE_INDEX_MAX_BYTES) return null;
  const key = `https://${host}/__stagepin/${site.id}/index`;
  let text = await (await cache().match(key))?.text();
  if (text === undefined) {
    text = await (await part(site, site.indexStart, site.size - site.indexStart)).text();
    ctx.waitUntil(cache().put(key, new Response(text, { headers: { 'Cache-Control': FOREVER } })));
  }
  const index = parseIndex(text, site.indexStart);
  if (index) {
    if (indexes.size >= 20) indexes.delete(indexes.keys().next().value!);
    indexes.set(site.id, index);
  }
  return index;
}

/** `bytes=0-99`, `bytes=100-` or `bytes=-50`, as an offset and a length. Null for none, or for one to ignore. */
function parseRange(header: string | null, size: number): { from: number; length: number } | 'bad' | null {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  if (first === undefined || last === undefined || (!first && !last)) return null;
  const from = first ? Number(first) : Math.max(0, size - Number(last));
  const to = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return from > to ? 'bad' : { from, length: to - from + 1 };
}

const filling = new Set<string>();

/** The bytes of a file as they are in the pack, from the cache once somebody has asked for them. */
async function bytesOf(site: LiveSite, host: string, [start, length]: PackedFile, ctx: Ctx, from = 0, count = length): Promise<ReadableStream | null> {
  if (count === 0) return null;
  // Kept as plain bytes, whatever they are, so that the cache does not unpack or convert them.
  const key = `https://${host}/__stagepin/${site.id}/${start}`;
  const whole = count === length;
  const kept = await cache().match(new Request(key, whole ? {} : { headers: { Range: `bytes=${from}-${from + count - 1}` } }));
  if (kept?.body && kept.status === (whole ? 200 : 206)) return kept.body;

  const keep = (res: Response) =>
    cache().put(key, new Response(res.body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(length), 'Cache-Control': FOREVER } }));
  const res = await part(site, start + from, count);
  if (whole) {
    ctx.waitUntil(keep(res.clone()).catch(() => {}));
  } else if (!filling.has(key)) {
    // A video is asked for in pieces: the whole of it goes into the cache once, for all the pieces to come.
    filling.add(key);
    ctx.waitUntil(
      part(site, start, length)
        .then(keep)
        .catch(() => {})
        .finally(() => filling.delete(key)),
    );
  }
  return res.body;
}

async function serve(request: Request, env: WorkerEnv, ctx: Ctx): Promise<Response> {
  const { hostname: host, pathname, search } = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  // A service worker would keep answering for the site after a new version, or after it is gone.
  if (request.headers.has('Service-Worker')) return new Response(null, { status: 403, headers: COMMON });

  const accept = request.headers.get('Accept') ?? '';
  const isNavigation = request.headers.get('Sec-Fetch-Mode') === 'navigate' || accept.includes('text/html');
  const site = await siteOf(host, isNavigation, env, ctx);
  if (site.state === 'archived') return page(410, 'This site is archived', 'Ask the person who sent you the link to restore it.');
  if (site.state !== 'live') return page(404, 'There is no site here', 'Check the address, or ask the person who sent it to you.');

  const index = await indexOf(site, host, ctx);
  const found = index && resolvePath(index, pathname);
  if (!index || !found) return page(404, 'Page not found', 'The uploaded site has no page at this address.');
  if ('redirect' in found) return new Response(null, { status: 302, headers: { ...COMMON, Location: found.redirect + search } });

  const file = index.files[found.path]!;
  const [start, length, gzipped] = file;
  const etag = `"${site.id}.${start}"`;
  const headers = new Headers({
    ...COMMON,
    'Content-Type': siteFileType(found.path)!,
    // Asked about every time, as a new version keeps the same names. Unchanged costs only the question.
    'Cache-Control': 'no-cache',
    ETag: etag,
  });
  if (found.status === 200 && request.headers.get('If-None-Match')?.replace(/W\//g, '').includes(etag)) return new Response(null, { status: 304, headers });

  if (gzipped) {
    // Cloudflare rewrites Accept-Encoding and keeps what the browser sent here.
    const accepts = (request as { cf?: { clientAcceptEncoding?: string } }).cf?.clientAcceptEncoding ?? request.headers.get('Accept-Encoding') ?? '';
    const plain = !/\bgzip\b/.test(accepts);
    if (!plain) headers.set('Content-Encoding', 'gzip');
    headers.set('Vary', 'Accept-Encoding');
    if (request.method === 'HEAD') return new Response(null, { status: found.status, headers });
    const body = await bytesOf(site, host, file, ctx);
    if (plain) return new Response(body?.pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>), { status: found.status, headers });
    // "manual": the bytes are gzipped already.
    return new Response(body, { status: found.status, headers, encodeBody: 'manual' } as ResponseInit);
  }

  headers.set('Accept-Ranges', 'bytes');
  const range = found.status === 200 ? parseRange(request.headers.get('Range'), length) : null;
  if (range === 'bad') {
    headers.set('Content-Range', `bytes */${length}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Length', String(range ? range.length : length));
  if (range) headers.set('Content-Range', `bytes ${range.from}-${range.from + range.length - 1}/${length}`);
  const status = range ? 206 : found.status;
  if (request.method === 'HEAD') return new Response(null, { status, headers });
  return new Response(await bytesOf(site, host, file, ctx, range?.from, range?.length), { status, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: Ctx): Promise<Response> {
    try {
      return await serve(request, env, ctx);
    } catch (error) {
      console.error(error);
      return page(502, 'The site did not open', 'Try again in a minute.');
    }
  },
};
