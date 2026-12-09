import type { Env } from './env';

export type StoredObject = { body: ReadableStream | ArrayBuffer; contentType: string };

/** Private screenshot storage. Images are only ever served through the API. */
export interface ScreenshotStore {
  put(key: string, body: ArrayBuffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  delete(keys: string[]): Promise<void>;
}

function r2Store(bucket: R2Bucket): ScreenshotStore {
  return {
    async put(key, body, contentType) {
      await bucket.put(key, body, { httpMetadata: { contentType } });
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return { body: object.body, contentType: object.httpMetadata?.contentType ?? 'application/octet-stream' };
    },
    async delete(keys) {
      if (keys.length > 0) await bucket.delete(keys);
    },
  };
}

/**
 * Supabase Storage through its REST API, with a server-side secret key on a private bucket.
 * New `sb_secret_…` keys go only in the apikey header; legacy service_role JWTs also go in
 * Authorization.
 */
export function supabaseStore(url: string, key: string, bucket: string, fetcher: typeof fetch = fetch): ScreenshotStore {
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
  };
}

/** Supabase when it is configured, otherwise the R2 binding. */
export function screenshotStore(env: Env): ScreenshotStore {
  if (env.SUPABASE_URL && env.SUPABASE_SECRET_KEY) {
    return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, env.SUPABASE_BUCKET || 'screenshots');
  }
  if (env.SCREENSHOTS) return r2Store(env.SCREENSHOTS);
  throw new Error('No screenshot storage configured');
}
