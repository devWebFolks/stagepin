import { isPage, parseIndex, resolvePath, SITE_INDEX_MAX_BYTES, siteFileType, type HostedSiteResponse, type PackedFile, type PackIndex } from '@stagepin/shared/site-pack';
import { inRegion } from '@stagepin/shared/region';

// Shows sites that were uploaded as a .zip, each on a host of its own, so that the scripts of one
// site can reach neither another site nor the dashboard. Nothing from the archive runs here: the
// server finds a file in the pack (see site-pack.ts) and passes its bytes on. Runs as one function
// on Vercel (vercel.ts, build.mjs), and on plain Node in the e2e tests.

export type SitesEnv = { API_URL: string; API_REGION?: string | undefined };
type LiveSite = Extract<HostedSiteResponse, { state: 'live' }>;

/** What the server needs from where it runs. */
export type Host = {
  /** Small values that outlive a request. Losing one costs a question to the API and nothing more. */
  memory: { get(key: string): Promise<unknown>; set(key: string, value: unknown, seconds: number): Promise<unknown> };
  /** Drops the files that the CDN keeps under a tag. */
  forget(tag: string): Promise<unknown>;
};

/** How long a page's pictures and scripts go by what the page itself has just asked the API. */
const SITE_SECONDS = 300;
/** How long the CDN keeps a file at most. A new version clears it at once, see siteOf(). */
const CDN_SECONDS = 60 * 60;
/** Longer than the CDN keeps a file, so that a change is noticed for as long as an old file may be there. */
const KNOWN_SECONDS = 24 * 60 * 60;

const COMMON: Record<string, string> = {
  // A copy to review is nobody's public site.
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // The responsive view frames the site in itself; nobody else has to.
  'Content-Security-Policy': "frame-ancestors 'self'",
  // The widget records voice together with the screen. The browser still asks the person first.
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()',
};

const page = (status: number, title: string, text: string) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:8px;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif;color:#111827}h1{margin:0;font-size:24px}p{margin:0;color:#4b5563}</style>
<h1>${title}</h1><p>${text}</p></html>`,
    { status, headers: { ...COMMON, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );

type Known = { site: HostedSiteResponse; at: number };
const versionOf = (site: HostedSiteResponse) => (site.state === 'live' ? site.id : site.state);

/**
 * Which upload to show. A page always asks, so that a new version is there at once; what the page
 * loads after that goes by the same answer.
 */
async function siteOf(name: string, isNavigation: boolean, env: SitesEnv, { memory, forget }: Host): Promise<HostedSiteResponse> {
  const key = `site:${name}`;
  const known = (await memory.get(key).catch(() => null)) as Known | null | undefined;
  if (known && !isNavigation && Date.now() - known.at < SITE_SECONDS * 1000) return known.site;
  let site: HostedSiteResponse;
  try {
    const res = await fetch(inRegion(`${env.API_URL}/v1/hosted/${encodeURIComponent(name)}`, env.API_REGION));
    if (!res.ok) throw new Error(`API ${res.status}`);
    site = (await res.json()) as HostedSiteResponse;
  } catch (error) {
    if (known) return known.site;
    throw error;
  }
  try {
    // Before the page goes out: its files keep their names from one version to the next.
    // Anybody can ask for any name: those without a site leave nothing behind.
    if (site.state === 'none' && !known) return site;
    if (!known || versionOf(known.site) !== versionOf(site)) await forget(name);
    await memory.set(key, { site, at: Date.now() } satisfies Known, KNOWN_SECONDS);
  } catch (error) {
    console.error('[sites] the CDN may show the old version for a while', error);
  }
  return site;
}

/** Part of the pack, from the storage. */
async function part(site: LiveSite, start: number, length: number): Promise<Response> {
  const res = await fetch(site.url, { headers: { Range: `bytes=${start}-${start + length - 1}`, 'Accept-Encoding': 'identity' } });
  // A whole file in answer would put the wrong bytes under every name.
  if (res.status !== 206 || !res.body) throw new Error(`Storage ${res.status}`);
  return res;
}

const indexes = new Map<string, PackIndex>();

async function indexOf(site: LiveSite): Promise<PackIndex | null> {
  const known = indexes.get(site.id);
  if (known) return known;
  if (site.size - site.indexStart > SITE_INDEX_MAX_BYTES) return null;
  const index = parseIndex(await (await part(site, site.indexStart, site.size - site.indexStart)).text(), site.indexStart);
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

/** The bytes of a file as they are in the pack, or a part of them. */
const bytesOf = async (site: LiveSite, [start, length]: PackedFile, from = 0, count = length): Promise<ReadableStream | null> =>
  count === 0 ? null : (await part(site, start + from, count)).body;

async function answer(request: Request, env: SitesEnv, host: Host): Promise<Response> {
  const { hostname, pathname, search } = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  // A service worker would keep answering for the site after a new version, or after it is gone.
  if (request.headers.has('Service-Worker')) return new Response(null, { status: 403, headers: COMMON });

  const accept = request.headers.get('Accept') ?? '';
  const isNavigation = request.headers.get('Sec-Fetch-Mode') === 'navigate' || accept.includes('text/html');
  const site = await siteOf(hostname, isNavigation, env, host);
  if (site.state === 'archived') return page(410, 'This site is archived', 'Ask the person who sent you the link to restore it.');
  if (site.state !== 'live') return page(404, 'There is no site here', 'Check the address, or ask the person who sent it to you.');

  const index = await indexOf(site);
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

  // Pages always come from here, as they are what notices a new version. The CDN keeps the rest,
  // apart from parts of a file: it would answer with them for the whole.
  if (request.method === 'GET' && found.status === 200 && !isPage(found.path) && !isNavigation && (gzipped || !request.headers.has('Range'))) {
    headers.set('Vercel-CDN-Cache-Control', `public, max-age=${CDN_SECONDS}`);
    headers.set('Vercel-Cache-Tag', hostname);
  }

  if (gzipped) {
    const accepts = request.headers.get('Accept-Encoding') ?? '';
    const plain = !/\bgzip\b/.test(accepts);
    if (!plain) headers.set('Content-Encoding', 'gzip');
    headers.set('Vary', 'Accept-Encoding');
    if (request.method === 'HEAD') return new Response(null, { status: found.status, headers });
    const body = await bytesOf(site, file);
    if (plain) return new Response(body?.pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>), { status: found.status, headers });
    return new Response(body, { status: found.status, headers });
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
  return new Response(await bytesOf(site, file, range?.from, range?.length), { status, headers });
}

export async function serve(request: Request, env: SitesEnv, host: Host): Promise<Response> {
  try {
    return await answer(request, env, host);
  } catch (error) {
    console.error(error);
    return page(502, 'The site did not open', 'Try again in a minute.');
  }
}
