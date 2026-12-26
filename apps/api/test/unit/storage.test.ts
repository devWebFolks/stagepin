import { describe, expect, it } from 'vitest';
import { supabaseStore } from '../../src/storage';

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { fn, calls };
}

const header = (call: Call, name: string) => new Headers(call.init.headers).get(name);

describe('supabaseStore', () => {
  it('uploads to the private bucket with the secret key only in apikey', async () => {
    const { fn, calls } = fakeFetch(() => new Response('{}', { status: 200 }));
    const store = supabaseStore('https://abc.supabase.co/', 'sb_secret_x', 'screenshots', fn);
    await store.put('proj/a b.png', new ArrayBuffer(3), 'image/png');
    expect(calls[0]!.url).toBe('https://abc.supabase.co/storage/v1/object/screenshots/proj/a%20b.png');
    expect(calls[0]!.init.method).toBe('POST');
    expect(header(calls[0]!, 'apikey')).toBe('sb_secret_x');
    expect(header(calls[0]!, 'Authorization')).toBeNull();
    expect(header(calls[0]!, 'x-upsert')).toBe('false');
    expect(header(calls[0]!, 'Content-Type')).toBe('image/png');
  });

  it('sends a legacy service_role JWT as a bearer token too', async () => {
    const { fn, calls } = fakeFetch(() => new Response('{}'));
    await supabaseStore('https://abc.supabase.co', 'eyJhbGciOi.x.y', 'b', fn).put('k.png', new ArrayBuffer(1), 'image/png');
    expect(header(calls[0]!, 'Authorization')).toBe('Bearer eyJhbGciOi.x.y');
  });

  it('returns null for a missing object and the body otherwise', async () => {
    const missing = fakeFetch(() => new Response('{"error":"not_found"}', { status: 400 }));
    expect(await supabaseStore('https://abc.supabase.co', 'k', 'b', missing.fn).get('x.png')).toBeNull();
    const found = fakeFetch(() => new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/webp' } }));
    const obj = await supabaseStore('https://abc.supabase.co', 'k', 'b', found.fn).get('x.webp');
    expect(obj?.contentType).toBe('image/webp');
  });

  it('signs links in one request and leaves out what is missing', async () => {
    const signed = [
      { path: 'p/1.png', signedURL: '/object/sign/b/p/1.png?token=t', error: null },
      { path: 'p/2.png', signedURL: null, error: 'Either the object does not exist or you do not have access to it' },
    ];
    const { fn, calls } = fakeFetch(() => Response.json(signed));
    const links = await supabaseStore('https://abc.supabase.co', 'k', 'b', fn).links(['p/1.png', 'p/2.png'], 600);
    expect(calls[0]!.url).toBe('https://abc.supabase.co/storage/v1/object/sign/b');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ expiresIn: 600, paths: ['p/1.png', 'p/2.png'] });
    expect([...links]).toEqual([['p/1.png', 'https://abc.supabase.co/storage/v1/object/sign/b/p/1.png?token=t']]);
  });

  it('deletes keys in one request and fails loudly on errors', async () => {
    const { fn, calls } = fakeFetch(() => new Response('[]'));
    await supabaseStore('https://abc.supabase.co', 'k', 'b', fn).delete(['p/1.png', 'p/2.png']);
    expect(calls[0]!.url).toBe('https://abc.supabase.co/storage/v1/object/b');
    expect(calls[0]!.init.method).toBe('DELETE');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ prefixes: ['p/1.png', 'p/2.png'] });
    const failing = fakeFetch(() => new Response('no', { status: 500 }));
    await expect(supabaseStore('https://abc.supabase.co', 'k', 'b', failing.fn).put('a.png', new ArrayBuffer(1), 'image/png')).rejects.toThrow();
  });

  it('signs a link to send one file to, and tells the size of a file', async () => {
    const signing = fakeFetch(() => Response.json({ url: '/object/upload/sign/sites/p/1?token=t' }));
    expect(await supabaseStore('https://abc.supabase.co', 'k', 'sites', signing.fn).uploadLink('p/1')).toBe('https://abc.supabase.co/storage/v1/object/upload/sign/sites/p/1?token=t');
    expect(signing.calls[0]!.url).toBe('https://abc.supabase.co/storage/v1/object/upload/sign/sites/p/1');
    expect(signing.calls[0]!.init.method).toBe('POST');
    const info = fakeFetch(() => Response.json({ size: 42 }));
    expect(await supabaseStore('https://abc.supabase.co', 'k', 'sites', info.fn).size('p/1')).toBe(42);
    expect(info.calls[0]!.url).toBe('https://abc.supabase.co/storage/v1/object/info/sites/p/1');
    const missing = fakeFetch(() => new Response('{}', { status: 404 }));
    expect(await supabaseStore('https://abc.supabase.co', 'k', 'sites', missing.fn).size('p/1')).toBeNull();
  });
});
