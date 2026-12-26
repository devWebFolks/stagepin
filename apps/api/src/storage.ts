import type { Env } from './env';

export type StoredObject = { body: ReadableStream | ArrayBuffer; contentType: string };

/** Private screenshot storage. Images leave it through the API, or by links the API gives out after its access check. */
export interface ScreenshotStore {
  put(key: string, body: ArrayBuffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  delete(keys: string[]): Promise<void>;
  /** Links that open the images without any other key, for `seconds`. A missing image has none. */
  links(keys: string[], seconds: number): Promise<Map<string, string>>;
}

/** Where uploaded sites are kept. The browser sends the file straight to the storage: it is too large for the API. */
export interface SiteStore extends ScreenshotStore {
  /** A link to PUT one new file to, without any other key. */
  uploadLink(key: string): Promise<string>;
  /** Null when there is no such file. */
  size(key: string): Promise<number | null>;
}

/**
 * Supabase Storage through its REST API, with a server-side secret key on a private bucket.
 * New `sb_secret_…` keys go only in the apikey header; legacy service_role JWTs also go in
 * Authorization.
 */
export function supabaseStore(url: string, key: string, bucket: string, fetcher: typeof fetch = fetch): SiteStore {
  const base = `${url.replace(/\/$/, '')}/storage/v1/object`;
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    apikey: key,
    ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
    ...extra,
  });
  const objectUrl = (k: string) => `${base}/${encodeURIComponent(bucket)}/${k.split('/').map(encodeURIComponent).join('/')}`;

  return {
    async put(k, body, contentType) {
      const res = await fetcher(objectUrl(k), {
        method: 'POST',
        headers: headers({ 'Content-Type': contentType, 'x-upsert': 'false', 'Cache-Control': 'private' }),
        body,
      });
      if (!res.ok) throw new Error(`Storage upload failed: ${res.status}`);
    },
    async get(k) {
      const res = await fetcher(objectUrl(k), { headers: headers() });
      // Storage answers 400 or 404 for a missing object.
      if (res.status === 400 || res.status === 404) return null;
      if (!res.ok || !res.body) throw new Error(`Storage download failed: ${res.status}`);
      return { body: res.body, contentType: res.headers.get('Content-Type') ?? 'application/octet-stream' };
    },
    async delete(keys) {
      if (keys.length === 0) return;
      const res = await fetcher(`${base}/${encodeURIComponent(bucket)}`, {
        method: 'DELETE',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefixes: keys }),
      });
      if (!res.ok) throw new Error(`Storage delete failed: ${res.status}`);
    },
    async links(keys, seconds) {
      if (keys.length === 0) return new Map();
      const res = await fetcher(`${base}/sign/${encodeURIComponent(bucket)}`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expiresIn: seconds, paths: keys }),
      });
      if (!res.ok) throw new Error(`Storage signing failed: ${res.status}`);
      const signed = (await res.json()) as { path: string | null; signedURL: string | null }[];
      return new Map(signed.flatMap((s) => (s.path && s.signedURL ? [[s.path, `${base.slice(0, -'/object'.length)}${s.signedURL}`]] : [])));
    },
    async uploadLink(k) {
      const path = `${encodeURIComponent(bucket)}/${k.split('/').map(encodeURIComponent).join('/')}`;
      const res = await fetcher(`${base}/upload/sign/${path}`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: '{}' });
      if (!res.ok) throw new Error(`Storage upload signing failed: ${res.status}`);
      return `${base.slice(0, -'/object'.length)}${((await res.json()) as { url: string }).url}`;
    },
    async size(k) {
      const res = await fetcher(objectUrl(k).replace(base, `${base}/info`), { headers: headers() });
      if (res.status === 400 || res.status === 404) return null;
      if (!res.ok) throw new Error(`Storage info failed: ${res.status}`);
      return Number(((await res.json()) as { size: number }).size);
    },
  };
}

/** In-memory store for local development and tests. `origin` is where its links lead, see runtime/node.ts. */
export function memoryStore(origin = ''): SiteStore {
  const objects = new Map<string, { body: ArrayBuffer; contentType: string }>();
  return {
    async put(key, body, contentType) {
      objects.set(key, { body: body.slice(0), contentType });
    },
    async get(key) {
      const o = objects.get(key);
      return o ? { body: o.body.slice(0), contentType: o.contentType } : null;
    },
    async delete(keys) {
      for (const k of keys) objects.delete(k);
    },
    async links(keys) {
      return new Map(keys.filter((k) => objects.has(k)).map((k) => [k, `${origin}/storage/${k}`]));
    },
    async uploadLink(key) {
      return `${origin}/storage/${key}`;
    },
    async size(key) {
      return objects.get(key)?.body.byteLength ?? null;
    },
  };
}

/** Supabase Storage when configured; the injected store in dev and tests. */
export function screenshotStore(env: Env): ScreenshotStore {
  if (env.SUPABASE_URL && env.SUPABASE_SECRET_KEY) {
    return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, env.SUPABASE_BUCKET || 'screenshots');
  }
  if (env.STORE) return env.STORE;
  throw new Error('No screenshot storage configured');
}

/** The same storage for uploaded sites, in a bucket of their own. */
export function siteStore(env: Env): SiteStore {
  if (env.SUPABASE_URL && env.SUPABASE_SECRET_KEY) return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, 'sites');
  if (env.STORE) return env.STORE;
  throw new Error('No storage configured for sites');
}
