// Comment pictures and site previews kept in the browser between visits. The picture behind an
// address never changes, so it is fetched once per browser. Where the browser has no cache
// storage, or it is full, pictures are simply fetched again.

const NAME = 'stagepin-pictures';
/** Past this many the oldest go. */
const MAX_PICTURES = 200;

const open = async (): Promise<Cache | null> => ('caches' in window ? caches.open(NAME).catch(() => null) : null);
/** The cache is keyed by address; this one is never requested. */
const keyOf = (path: string) => `${location.origin}/kept-pictures${path}`;

export async function keptPicture(path: string): Promise<Blob | null> {
  try {
    return (await (await (await open())?.match(keyOf(path)))?.blob()) ?? null;
  } catch {
    return null;
  }
}

export function keepPicture(path: string, blob: Blob): void {
  void (async () => {
    const cache = await open();
    if (!cache) return;
    await cache.put(keyOf(path), new Response(blob, { headers: { 'Content-Type': blob.type } }));
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PICTURES)).map((key) => cache.delete(key)));
  })().catch(() => undefined);
}

/** They belong to whoever was signed in. */
export function forgetPictures(): void {
  if ('caches' in window) void caches.delete(NAME).catch(() => undefined);
}
