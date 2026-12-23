import { afterEach, expect, it, vi } from 'vitest';
import { imageLoader, MAX_IMAGE_LINKS } from '../src/image-links';

afterEach(() => vi.unstubAllGlobals());

const linksFor = (paths: string[]) => ({ links: Object.fromEntries(paths.map((p) => [p, `https://storage${p}`])) });

it('asks once for the pictures that come on screen together, and fetches them by their links', async () => {
  const fetched = vi.fn(async (_url: string) => new Response('x'));
  vi.stubGlobal('fetch', fetched);
  const ask = vi.fn(async (paths: string[]) => linksFor(paths));
  const load = imageLoader(ask);
  const blobs = await Promise.all(['/a', '/b', '/a'].map(load));
  expect(blobs.every((b) => b instanceof Blob)).toBe(true);
  expect(ask.mock.calls).toEqual([[['/a', '/b']]]);
  expect(fetched).toHaveBeenCalledWith('https://storage/a');
  await load('/c');
  expect(ask).toHaveBeenLastCalledWith(['/c']);
});

it('splits a long list', async () => {
  vi.stubGlobal('fetch', async () => new Response('x'));
  const ask = vi.fn(async (paths: string[]) => linksFor(paths));
  const load = imageLoader(ask);
  await Promise.all(Array.from({ length: MAX_IMAGE_LINKS + 5 }, (_, i) => load(`/${i}`)));
  expect(ask.mock.calls.map(([paths]) => paths.length)).toEqual([MAX_IMAGE_LINKS, 5]);
});

it('answers null without a link, when the link does not work and when asking fails', async () => {
  vi.stubGlobal('fetch', async () => new Response('gone', { status: 400 }));
  expect(await imageLoader(async () => ({ links: {} }))('/a')).toBeNull();
  expect(await imageLoader(async (paths) => linksFor(paths))('/a')).toBeNull();
  expect(await imageLoader(() => Promise.reject(new Error('down')))('/a')).toBeNull();
});
